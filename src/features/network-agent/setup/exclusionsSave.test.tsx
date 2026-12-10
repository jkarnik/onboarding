import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { NETWORK_AGENT_KEY, getAccount, getState } from '../data/networkAgentStore'
import { initialState } from '../data/initialState'
import { SAMPLE_EXCLUSION_RULES } from '../data/sampleData'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { startSetup } from '../logic/setup'
import { filledSample } from '../logic/testStates'
import { StepExclude } from './StepExclude'
import { StepMonitor } from './StepMonitor'

beforeEach(() => localStorage.clear())

const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true }
const COUNT_LINE = 'Discovery found 10,214 devices · 9,870 to monitor · 344 excluded'
const ALSO_EXCLUDED = 'Also excluded: 64 devices in 10.10.30.0/24, set in step 2.'

// What a demo saved before 2026-11-30 holds, for a customer who got as far as step 4: one setup, saved
// in the shape from before an account had setups, with the sample's three rules in the one list
// (`filledSample`), discovery done and the saved step 'exclude'. It is written to storage as a hand
// edit or an older version would write it (the way loadSaved in networkAgentStore.test.ts does), so
// the store has to read it, not the code that built it.
function savedBefore1130(): string {
  const found = skipDiscovery(startDiscovery(filledSample(connectAgentNow(startSetup(initialState())))))
  return JSON.stringify({ ...found, currentStep: 'exclude' })
}

// A card is found by its heading, as the tests of each step find it.
const cardOf = (name: string) =>
  screen.getByRole('heading', { level: 3, name }).closest('section') as HTMLElement
const linesOf = (card: HTMLElement) =>
  within(card).getAllByRole('listitem').map((item) => item.querySelector('span')?.textContent)

// Guards Tasks 3 and 9: step 2 shows only the range and step 4 only the other two, so an old save
// keeps every rule and each screen reads its own from the one list.
test('a save from before 2026-11-30, with every kind of rule made in step 2, loads with every rule kept', () => {
  localStorage.setItem(NETWORK_AGENT_KEY, savedBefore1130())

  // The one setup it held, still at step 4 with its discovery, and all three rules in the order they
  // were made, under the ids they had.
  expect(getAccount().setups).toHaveLength(1)
  expect(getState()).toMatchObject({ status: 'setup', currentStep: 'exclude' })
  expect(getState().discovery.status).toBe('done')
  expect(getState().review.rules).toEqual(SAMPLE_EXCLUSION_RULES)

  // Step 2's card lists the range alone, with what it removes.
  const monitor = render(
    <MemoryRouter initialEntries={['/network-agent/setup/monitor']} future={ROUTER_FUTURE}>
      <StepMonitor onBack={() => {}} onContinue={() => {}} />
    </MemoryRouter>,
  )
  expect(linesOf(cardOf('Exclude IP ranges (optional)'))).toEqual([
    'Range 10.10.30.0/24 · removes 64 devices',
  ])
  monitor.unmount()

  // Step 4's card lists the two rules of its own, the line for step 2's range under them, and the
  // count line over them counts all three: 64 + 38 + 242 are the 344.
  render(<StepExclude onBack={() => {}} onContinue={() => {}} />)
  const rules = cardOf('Exclusion rules')
  expect(linesOf(rules)).toEqual([
    'Hostname contains printer · removes 38 devices',
    'MAC vendor Axis Communications · removes 242 devices',
  ])
  expect(within(rules).getByText(ALSO_EXCLUDED)).toBeInTheDocument()
  expect(screen.getByText(COUNT_LINE)).toBeInTheDocument()
})
