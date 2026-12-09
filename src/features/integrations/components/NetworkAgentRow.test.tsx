import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import {
  getAccount, getState, initialState, updateAccount, updateState, useNetworkAgentAccount,
} from '../../network-agent/data/networkAgentStore'
import { FIRST_MACHINE } from '../../network-agent/data/sampleData'
import { skipDiscovery, startDiscovery } from '../../network-agent/logic/discovery'
import { connectAgentNow } from '../../network-agent/logic/install'
import { fillSampleMonitor } from '../../network-agent/logic/monitor'
import { REPLACE_WAIT_TICKS, failMachine, startReplacement } from '../../network-agent/logic/recovery'
import {
  SETUP_STEPS, SETUP_SUMMARY_PATH, completeStep, startSetup,
} from '../../network-agent/logic/setup'
import { advance } from '../../network-agent/logic/simulation'
import { startNewSetup } from '../../network-agent/logic/setups'
import { agentIntegration, agentIntegrations } from '../../network-agent/logic/summary'
import { running } from '../../network-agent/logic/testStates'
import type { NetworkAgentState } from '../../network-agent/types'
import { NetworkAgentDemoControls } from '../../network-agent/NetworkAgentDemoControls'
import { ProtocolIcon } from '../catalog/ProtocolIcon'
import { NetworkAgentRow } from './NetworkAgentRow'

beforeEach(() => localStorage.clear())

const NAME = 'Acme Retail – Production'

// Shows where the router is, so a test can see where a button took it.
function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}
const where = () => screen.getByTestId('where').textContent

// The page works the row out from the saved setups and passes it, so this does the same, for a
// setup that is `state` and has its id.
function renderRow(state: NetworkAgentState, onDelete: () => void = vi.fn()) {
  const agent = agentIntegration(state)
  if (agent === null) throw new Error('an empty setup has no row')
  return render(
    <MemoryRouter>
      <NetworkAgentRow agent={{ ...agent, setupId: state.id }} onDelete={onDelete} />
      <Where />
    </MemoryRouter>,
  )
}

const button = (verb: 'Resume' | 'Edit' | 'Delete') =>
  screen.getByRole('button', { name: `${verb} ${NAME}` })
const resumeButton = () => screen.queryByRole('button', { name: `Resume ${NAME}` })

// A demo in setup with the agent connected (one machine) and step 2 filled in with the sample:
// flow and syslog on. It still stands at step 1.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with the first `n` steps finished, so it stands at step n + 1.
const finished = (s: NetworkAgentState, n: number): NetworkAgentState =>
  SETUP_STEPS.slice(0, n).reduce((acc, { key }) => completeStep(acc, key), s)

// A demo that has gone live: discovery run to the end (9,870 devices) and three machines.
const live = (): NetworkAgentState => ({
  ...skipDiscovery(startDiscovery(sampleReady())),
  status: 'live',
  currentStep: 'go-live',
  machines: ['01', '02', '03'].map((n) => ({ ...FIRST_MACHINE, name: `nyc-netagent-${n}` })),
})

test('shows the setup in progress', async () => {
  const user = userEvent.setup()
  renderRow(finished(sampleReady(), 2)) // stands at step 3, Discover

  expect(screen.getByText(NAME)).toBeInTheDocument()
  expect(screen.getByText('Network Agent')).toBeInTheDocument() // the type line
  expect(screen.getByText('Setting up · step 3 of 6')).toHaveStyle({ color: 'var(--muted)' })
  expect(screen.getByText('1 machine · flow + syslog')).toBeInTheDocument()
  expect(screen.getByText('2 min ago')).toBeInTheDocument()

  await user.click(button('Resume'))

  expect(where()).toBe('/network-agent/setup/discover') // the step setup got to
})

test("draws the catalog's Network Agent glyph, not a monogram", () => {
  const { container } = renderRow(live())
  const catalog = render(<ProtocolIcon type="network-agent" />).container.querySelector('svg')

  const glyph = container.querySelector('svg')
  expect(glyph).toBeInTheDocument()
  expect(glyph?.innerHTML).toBe(catalog?.innerHTML) // the same drawing as the catalog tile
  expect(screen.queryByText('NA')).not.toBeInTheDocument()
})

test('shows a running setup', () => {
  renderRow(live())

  expect(screen.getByText('Running')).toHaveStyle({ color: 'var(--green)' })
  expect(screen.getByText('9,870 devices · 3 machines · flow + syslog')).toBeInTheDocument()
  expect(resumeButton()).not.toBeInTheDocument() // nothing left to resume
  expect(button('Edit')).toBeInTheDocument()
  expect(button('Delete')).toBeInTheDocument()
})

// The presenter's three machines hold the 12 collectors 3 / 5 / 4. When the second stops responding
// the first is full and the third has room for one of its five, so four collectors wait: nothing
// covers the failure. With a fourth machine the 12 are held 3 / 3 / 3 / 3, so the second holds only
// three, and the third and fourth have room for all of them: data goes on.
const SECOND = 'nyc-netagent-02'

test('shows a setup that needs attention in red, with nothing to resume', () => {
  renderRow(failMachine(running(), SECOND))

  expect(screen.getByText('Needs attention')).toHaveStyle({ color: 'var(--red)' })
  // The machine that stopped responding is still one of the setup's, so it still counts.
  expect(screen.getByText('9,870 devices · 3 machines · flow + syslog')).toBeInTheDocument()
  expect(resumeButton()).not.toBeInTheDocument()
})

test('a failure that the other machines have room for leaves the row running', () => {
  renderRow(failMachine(running(4), SECOND))

  expect(screen.getByText('Running')).toHaveStyle({ color: 'var(--green)' })
  expect(screen.queryByText('Needs attention')).not.toBeInTheDocument()
})

// The row the way the Integrations page keeps it: worked out from the saved setup again each time
// that changes, so what happens to the fleet reaches it without a reload.
function LiveRow() {
  const [agent] = agentIntegrations(useNetworkAgentAccount())
  return agent === undefined ? null : <NetworkAgentRow agent={agent} onDelete={() => {}} />
}

// Start to end on the presenter's three machines: the Demo's Fail stops the second, which leaves
// collectors waiting, so the row is red; asking for a replacement (the Overview's Replace machine)
// keeps it red while the new machine is on its way; and it is green again the moment the machine
// joins, with a tick every half second as in the app.
test("the Demo's Fail turns the row red until the replacement has joined", async () => {
  const user = userEvent.setup()
  updateState(() => running())
  render(
    <MemoryRouter>
      <LiveRow />
      <NetworkAgentDemoControls />
    </MemoryRouter>,
  )
  expect(screen.getByText('Running')).toHaveStyle({ color: 'var(--green)' })

  await user.click(screen.getByRole('button', { name: 'Fail' })) // the list starts on the second machine
  act(() => updateState(advance))
  expect(getState().recovery.failed).toEqual([SECOND])
  expect(screen.getByText('Needs attention')).toHaveStyle({ color: 'var(--red)' })

  act(() => updateState((s) => startReplacement(s, SECOND)))
  for (let i = 0; i < REPLACE_WAIT_TICKS - 1; i++) act(() => updateState(advance))
  expect(screen.getByText('Needs attention')).toHaveStyle({ color: 'var(--red)' }) // still on its way

  act(() => updateState(advance)) // the last tick of the wait: the new machine joins
  expect(screen.getByText('Running')).toHaveStyle({ color: 'var(--green)' })
  expect(screen.queryByText('Needs attention')).not.toBeInTheDocument()
})

// Once monitoring has started Edit opens the setup summary, which has one section for each part of
// the setup and a link back into the step that changes it. A live setup that needs attention is live
// as much as a running one.
test.each<[string, () => NetworkAgentState]>([
  ['a running setup', live],
  ['a setup that needs attention', () => failMachine(running(), SECOND)],
])('Edit opens the setup summary for %s', async (_case, build) => {
  const user = userEvent.setup()
  renderRow(build())

  await user.click(button('Edit'))

  expect(where()).toBe(SETUP_SUMMARY_PATH)
})

// During setup there is no summary yet, so Edit opens the Overview, which resumes the step setup is
// on, and Resume stays beside it.
test('during setup Edit opens the Overview, beside Resume', async () => {
  const user = userEvent.setup()
  renderRow(finished(sampleReady(), 2))

  expect(resumeButton()).toBeInTheDocument()
  await user.click(button('Edit'))

  expect(where()).toBe('/network-agent')
})

test('Delete calls onDelete', async () => {
  const user = userEvent.setup()
  const onDelete = vi.fn()
  updateState(() => live())
  renderRow(getState(), onDelete)

  await user.click(button('Delete'))

  expect(onDelete).toHaveBeenCalledOnce()
  expect(onDelete).toHaveBeenCalledWith() // not the click event: the page asks for confirmation
  expect(getState().status).toBe('live') // nothing is deleted here
})

test('before the agent connects the summary is blank, its cell stays, and Resume opens step 1', async () => {
  const user = userEvent.setup()
  const { container } = renderRow(startSetup(initialState()))

  const row = container.firstElementChild as HTMLElement
  expect(row.children).toHaveLength(5) // name, status, summary, last updated, buttons
  expect(row.children[2]).toBeEmptyDOMElement() // the summary

  await user.click(button('Resume'))

  expect(where()).toBe('/network-agent/setup/install')
})

// Production is live and the Lab is still in step 1, with Production picked. Renders the row of the
// setup at `index` (0 Production, 1 the Lab) and gives back its row.
function renderRowOf(index: 0 | 1) {
  updateState(() => live())
  updateAccount(startNewSetup) // adds the Lab at step 1 and picks it
  updateAccount((a) => ({ ...a, pickedId: 'setup-1' }))
  const row = agentIntegrations(getAccount())[index]
  render(
    <MemoryRouter>
      <NetworkAgentRow agent={row} onDelete={vi.fn()} />
      <Where />
    </MemoryRouter>,
  )
  return row
}

test("the row is named by its setup, and so are its buttons", () => {
  const { name } = renderRowOf(1)

  expect(name).toBe('Acme Retail – Lab')
  expect(screen.getByText('Acme Retail – Lab')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Edit Acme Retail – Lab' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Delete Acme Retail – Lab' })).toBeInTheDocument()
})

test("Edit opens that setup: it picks it, then goes to its Overview while it is in setup", async () => {
  const user = userEvent.setup()
  renderRowOf(1)
  expect(getAccount().pickedId).toBe('setup-1')

  await user.click(screen.getByRole('button', { name: 'Edit Acme Retail – Lab' }))

  expect(getAccount().pickedId).toBe('setup-2')
  expect(where()).toBe('/network-agent')
})

test('Edit on a live setup that is not the picked one picks it and opens its setup summary', async () => {
  const user = userEvent.setup()
  updateState(() => live())
  updateAccount(startNewSetup) // the Lab is picked now, and Production is the one that is not
  render(
    <MemoryRouter>
      <NetworkAgentRow agent={agentIntegrations(getAccount())[0]} onDelete={vi.fn()} />
      <Where />
    </MemoryRouter>,
  )
  expect(getAccount().pickedId).toBe('setup-2')

  await user.click(screen.getByRole('button', { name: 'Edit Acme Retail – Production' }))

  expect(getAccount().pickedId).toBe('setup-1')
  expect(where()).toBe(SETUP_SUMMARY_PATH)
})

test('Resume picks that setup too, then opens the step it got to', async () => {
  const user = userEvent.setup()
  renderRowOf(1)

  await user.click(screen.getByRole('button', { name: 'Resume Acme Retail – Lab' }))

  expect(getAccount().pickedId).toBe('setup-2')
  expect(where()).toBe('/network-agent/setup/install')
})
