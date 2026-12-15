import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { TestRouter } from '../../../test/router'
import { NETWORK_AGENT_KEY, getAccount, getState } from '../data/networkAgentStore'
import { initialState } from '../data/initialState'
import { SAMPLE_EXCLUSION_RULES } from '../data/sampleData'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { startSetup } from '../logic/setup'
import { connectInRegion, filledSample } from '../logic/testStates'
import { StepExclude } from './StepExclude'
import { StepMonitor } from './StepMonitor'

beforeEach(() => localStorage.clear())

const COUNT_LINE = '9,870 to monitor · 828 excluded'

// What a demo saved before 2026-11-30 holds, for a customer who got as far as step 4: one setup, saved
// in the shape from before an account had setups, with the sample's two rules in the one list
// (`filledSample`) and the IP exclusion that step 2 used to have as a third rule of the list, a `range`
// rule under rule-3 with the rule counter past it, discovery done and the saved step 'exclude'. It is
// written to storage as a hand edit or an older version would write it (the way loadSaved in
// networkAgentStore.test.ts does), so the store has to read it, not the code that built it.
function savedBefore1130(): string {
  const found = skipDiscovery(startDiscovery(filledSample(connectInRegion(startSetup(initialState())))))
  const review = {
    ...found.review,
    rules: [...found.review.rules, { id: 'rule-3', kind: 'range', value: '10.10.30.0/24' }],
    nextRuleSeq: 4,
  }
  return JSON.stringify({ ...found, review, currentStep: 'exclude' })
}

// A card is found by its heading, as the tests of each step find it.
const cardOf = (name: string) =>
  screen.getByRole('heading', { level: 3, name }).closest('section') as HTMLElement
const linesOf = (card: HTMLElement) =>
  within(card).getAllByRole('listitem').map((item) => item.querySelector('span')?.textContent)

// Guards Tasks 3 and 9: step 2 has no exclusion of its own any more, so an old save that holds one, as
// a range rule, still loads: the range is let go, the rules of step 4 are kept, and step 4 reads them
// from the one list.
test('a save from before 2026-11-30, with an IP exclusion made in step 2, loads with it let go and step 4\'s rules kept', () => {
  localStorage.setItem(NETWORK_AGENT_KEY, savedBefore1130())

  // The one setup it held, still at step 4 with its discovery, and the two rules of step 4 in the order
  // they were made, under the ids they had. The range under rule-3 is not kept, and the counter stays
  // past it, so a rule added next does not take its id.
  expect(getAccount().setups).toHaveLength(1)
  expect(getState()).toMatchObject({ status: 'setup', currentStep: 'exclude' })
  expect(getState().discovery.status).toBe('done')
  expect(getState().review.rules).toEqual(SAMPLE_EXCLUSION_RULES)
  expect(getState().review.nextRuleSeq).toBe(4)

  // Step 2 has Never scan alone: no card for IP ranges to exclude.
  const monitor = render(
    <TestRouter initialEntries={['/network-agent/setup/monitor']}>
      <StepMonitor onBack={() => {}} onContinue={() => {}} />
    </TestRouter>,
  )
  expect(screen.queryByRole('heading', { name: 'Exclude IP ranges (optional)' })).toBeNull()
  expect(screen.getByRole('textbox', { name: /^Never scan/ })).toBeInTheDocument()
  monitor.unmount()

  // Step 4's card lists its two rules, with no line for a range under them, and the count line over
  // them counts the 38 and 242 they remove: the 280.
  render(<StepExclude onBack={() => {}} onContinue={() => {}} />)
  const rules = cardOf('Exclusion rules')
  expect(linesOf(rules)).toEqual([
    'Hostname contains printer · removes 38 devices',
    'MAC vendor Axis Communications · removes 242 devices',
  ])
  expect(within(rules).queryByText(/set in step 2/)).toBeNull()
  expect(screen.getByText(COUNT_LINE)).toBeInTheDocument()
})
