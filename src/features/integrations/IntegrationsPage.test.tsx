import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { IntegrationsPage } from './IntegrationsPage'
import { createIntegration } from './data/integrationsStore'
import {
  getAccount, getState, initialState, updateAccount, updateState,
} from '../network-agent/data/networkAgentStore'
import { FIRST_MACHINE } from '../network-agent/data/sampleData'
import { skipDiscovery, startDiscovery } from '../network-agent/logic/discovery'
import { connectAgentNow } from '../network-agent/logic/install'
import { fillSampleMonitor } from '../network-agent/logic/monitor'
import { SETUP_SUMMARY_PATH, startSetup } from '../network-agent/logic/setup'
import { pickSetup, startNewSetup } from '../network-agent/logic/setups'
import { fleetOf } from '../network-agent/logic/testStates'
import type { CustomizedProfile, NetworkAgentState } from '../network-agent/types'

beforeEach(() => localStorage.clear())

const seed = () => createIntegration({
  type: 'juniper-mist', name: 'Live Demo Org',
  connection: { region: 'global', tokenLast4: '1234' },
  scope: { orgIds: ['o1'], siteIds: ['s1'], deviceIds: [] }, taggingRules: [],
})

const NAME = 'Acme Retail – Production'

// What the Delete dialog says for each kind of setup, with these numbers.
const LIVE_MESSAGE =
  'This stops monitoring 9,870 devices and disconnects 3 machines. The saved setup and its history are deleted.'
const SETUP_MESSAGE =
  'This stops the setup in progress and disconnects 1 machine. The saved setup and its history are deleted.'

// A demo in setup with the agent connected (one machine) and step 2 filled in with the sample. It
// still stands at step 1.
const settingUp = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo gone live: discovery run to the end (9,870 devices) and three machines.
const live = (): NetworkAgentState => ({
  ...skipDiscovery(startDiscovery(settingUp())),
  status: 'live',
  currentStep: 'go-live',
  machines: ['01', '02', '03'].map((n) => ({ ...FIRST_MACHINE, name: `nyc-netagent-${n}` })),
})

// Shows where the router is, so a test can see where a button took it.
function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}

// The page sits outside the routes, so it stays on screen when the location changes and a test can
// see what it did before leaving. The route for /network-agent shows a marker.
const renderPage = () => render(
  <MemoryRouter>
    <IntegrationsPage />
    <Where />
    <Routes>
      <Route path="/network-agent" element={<div>Network Agent page</div>} />
      <Route path="*" element={null} />
    </Routes>
  </MemoryRouter>,
)

test('shows empty state when there are no integrations', () => {
  renderPage()
  expect(screen.getByText(/connect your first integration/i)).toBeInTheDocument()
})

test('lists integrations when present', () => {
  seed()
  renderPage()
  expect(screen.getByText('Live Demo Org')).toBeInTheDocument()
  expect(screen.getByText('Connected')).toBeInTheDocument()
})

test('clicking Add opens the catalog modal', async () => {
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: /add integration/i }))
  expect(screen.getByText('Add an integration')).toBeInTheDocument()
})

test('delete asks for confirmation, then removes and shows empty state', async () => {
  seed()
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: /delete/i }))
  expect(screen.getByText(/this can.?t be undone/i)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /^delete$/i }))
  expect(screen.getByText(/connect your first integration/i)).toBeInTheDocument()
})

test('edit opens the wizard on the Review step prefilled', async () => {
  seed()
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: /edit/i }))
  expect(screen.getByText('Edit integration')).toBeInTheDocument()
  expect(screen.getByText(/Live Demo Org/)).toBeInTheDocument() // shown in review summary
})

const STEP_1 = '/network-agent/setup/install'

// Opens the catalog and chooses the Network Agent tile.
async function chooseTheTile() {
  await userEvent.click(screen.getByRole('button', { name: /add integration/i }))
  await userEvent.click(screen.getByRole('button', { name: /^network agent/i }))
}

test('on an empty account the tile opens step 1', async () => {
  renderPage()
  await chooseTheTile()

  expect(screen.getByTestId('where')).toHaveTextContent(STEP_1)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument() // the catalog closed, no placeholder
  // The account's one setup is the one started, not a second beside it.
  expect(getAccount().setups).toHaveLength(1)
  expect(getState()).toMatchObject({ id: 'setup-1', status: 'setup', currentStep: 'install' })
})

test('with a setup the tile adds a second and opens its step 1', async () => {
  updateState(() => live())
  renderPage()
  await chooseTheTile()

  expect(screen.getByTestId('where')).toHaveTextContent(STEP_1)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  const account = getAccount()
  expect(account.setups.map((s) => s.name)).toEqual(['Acme Retail – Production', 'Acme Retail – Lab'])
  expect(account.setups[0].status).toBe('live') // the first setup is left as it was
  expect(account.pickedId).toBe('setup-2') // and the new one is the one the pages show
  expect(getState()).toMatchObject({ name: 'Acme Retail – Lab', status: 'setup', currentStep: 'install' })
})

// The tile never resumes a setup in progress: it only ever starts one.
test('a setup still in progress does not stop the tile adding another', async () => {
  updateState(() => settingUp())
  renderPage()
  await chooseTheTile()

  expect(screen.getByTestId('where')).toHaveTextContent(STEP_1)
  const account = getAccount()
  expect(account.setups.map((s) => s.name)).toEqual(['Acme Retail – Production', 'Acme Retail – Lab'])
  expect(account.setups[0].status).toBe('setup')
  expect(account.pickedId).toBe('setup-2')
})

test('selecting an available integration without a wizard shows the coming-soon placeholder', async () => {
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: /add integration/i }))
  await userEvent.click(screen.getByRole('button', { name: /aws vpc flow logs/i }))
  expect(screen.getByText(/setup for aws vpc flow logs is coming soon/i)).toBeInTheDocument()
  expect(screen.queryByText('Network Agent page')).not.toBeInTheDocument()
})

test('selecting Cisco Meraki still opens the real setup wizard', async () => {
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: /add integration/i }))
  await userEvent.click(screen.getByRole('button', { name: /cisco meraki/i }))
  expect(screen.getByText('Set up integration')).toBeInTheDocument()
})

test('lists the Network Agent beside the integrations', () => {
  seed()
  updateState(() => live())
  renderPage()

  // The Network Agent comes first, then the integrations.
  const edits = screen.getAllByRole('button', { name: /^edit /i }).map((b) => b.getAttribute('aria-label'))
  expect(edits).toEqual([`Edit ${NAME}`, 'Edit Live Demo Org'])
  expect(screen.getByText('Running')).toBeInTheDocument()
  expect(screen.getByText('Connected')).toBeInTheDocument()
  expect(screen.queryByText(/connect your first integration/i)).not.toBeInTheDocument()
})

test('the Acme setup live on its 23 machines reads 9,870 devices · 23 machines · flow + syslog', () => {
  updateState(() => ({ ...fleetOf(23), status: 'live', currentStep: 'go-live' }))
  renderPage()

  expect(screen.getByText('9,870 devices · 23 machines · flow + syslog')).toBeInTheDocument()
})

test('a setup in progress shows what it has so far, and the row follows each change', () => {
  renderPage()
  act(() => updateState(startSetup))
  expect(screen.queryByText(/ machine/)).not.toBeInTheDocument() // nothing to say yet

  act(() => updateState(connectAgentNow))
  expect(screen.getByText('1 machine')).toBeInTheDocument()

  act(() => updateState(fillSampleMonitor))
  expect(screen.getByText('1 machine · flow + syslog')).toBeInTheDocument()
})

test('shows the row when there is no other integration', () => {
  updateState(() => live())
  renderPage()

  expect(screen.getByText(NAME)).toBeInTheDocument()
  expect(screen.queryByText(/connect your first integration/i)).not.toBeInTheDocument()
  // The empty state's own button is gone, so the header's is the one way to add an integration.
  expect(screen.getByRole('button', { name: /add integration/i })).toBeInTheDocument()
})

test('a setup that has only just started is listed, and Resume opens its step', async () => {
  updateState(startSetup) // step 1, nothing connected: the summary has nothing to say yet
  renderPage()

  expect(screen.getByText('Setting up · step 1 of 6')).toBeInTheDocument()
  expect(screen.queryByText(/connect your first integration/i)).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: `Resume ${NAME}` }))

  expect(screen.getByTestId('where')).toHaveTextContent('/network-agent/setup/install')
})

test('follows the setup as it changes', () => {
  renderPage()
  expect(screen.queryByText(NAME)).not.toBeInTheDocument()

  act(() => updateState(startSetup))
  expect(screen.getByText('Setting up · step 1 of 6')).toBeInTheDocument()

  act(() => updateState(connectAgentNow))
  expect(screen.getByText('1 machine')).toBeInTheDocument()
})

// The row that holds `text`: the nearest ancestor that lays out columns.
const rowOf = (text: string) =>
  screen.getByText(text).closest<HTMLElement>('[style*="grid-template-columns"]') as HTMLElement

// Each row is its own grid, so its columns only line up with the other rows' if nothing in a row
// sizes them. While Resume shows, the Network Agent has three buttons where the others have two.
test('every row lays out its columns the same way, even while Resume shows', () => {
  seed()
  updateState(() => settingUp())
  renderPage()

  expect(screen.getByRole('button', { name: `Resume ${NAME}` })).toBeInTheDocument()
  const template = rowOf('Live Demo Org').style.gridTemplateColumns
  expect(rowOf(NAME).style.gridTemplateColumns).toBe(template)
  expect(template).not.toMatch(/auto|content/) // no column sizes itself to what is in its row
  expect(template).toMatch(/ \d+px$/) // the buttons get a fixed width, wide enough for all three
  // The buttons sit at the right end of that column, so Edit and Delete line up whether or not
  // Resume is beside them.
  expect(rowOf(NAME).lastElementChild).toHaveStyle({ justifyContent: 'flex-end' })
  expect(rowOf('Live Demo Org').lastElementChild).toHaveStyle({ justifyContent: 'flex-end' })
})

test("a row's status pill does not wrap", () => {
  seed()
  updateState(() => settingUp())
  renderPage()

  // The Network Agent's longest label and an integration's: both cells stay on one line.
  expect(screen.getByText('Setting up · step 1 of 6').parentElement).toHaveStyle({ whiteSpace: 'nowrap' })
  expect(screen.getByText('Connected').parentElement).toHaveStyle({ whiteSpace: 'nowrap' })
})

test.each([
  { label: 'a live setup', state: live, message: LIVE_MESSAGE },
  { label: 'a setup in progress', state: settingUp, message: SETUP_MESSAGE },
])('deletes the setup after confirming: $label', async ({ state, message }) => {
  updateState(() => state())
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: `Delete ${NAME}` }))
  const dialog = screen.getByRole('dialog', { name: `Delete ${NAME}?` })
  expect(within(dialog).getByText(message)).toBeInTheDocument()
  expect(getState().status).not.toBe('empty') // asking deletes nothing

  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

  expect(getState()).toEqual(initialState()) // the Network Agent is empty again
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByText(NAME)).not.toBeInTheDocument()
  expect(screen.getByText(/connect your first integration/i)).toBeInTheDocument()
})

test('Cancel keeps it', async () => {
  updateState(() => live())
  const before = getState()
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: `Delete ${NAME}` }))
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText(NAME)).toBeInTheDocument()
  expect(getState()).toBe(before) // the setup is exactly as it was
})

test("the dialog's close button keeps it too", async () => {
  updateState(() => live())
  const before = getState()
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: `Delete ${NAME}` }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText(NAME)).toBeInTheDocument()
  expect(getState()).toBe(before) // the setup is exactly as it was
})

test('deleting the Network Agent keeps the integrations listed', async () => {
  seed()
  updateState(() => live())
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: `Delete ${NAME}` }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))

  expect(screen.queryByText(NAME)).not.toBeInTheDocument()
  expect(screen.getByText('Live Demo Org')).toBeInTheDocument()
  expect(screen.queryByText(/connect your first integration/i)).not.toBeInTheDocument()
})

test('deleting the last integration leaves the Network Agent, not the empty state', async () => {
  seed()
  updateState(() => live())
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: 'Delete Live Demo Org' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))

  expect(screen.queryByText('Live Demo Org')).not.toBeInTheDocument()
  expect(screen.getByText(NAME)).toBeInTheDocument()
  expect(screen.queryByText(/connect your first integration/i)).not.toBeInTheDocument()
  expect(getState().status).toBe('live') // the Network Agent isn't touched
})

// Several setups: Production live and the Lab still in step 1, with a profile of the customer's that
// both can use. Production is the picked setup, as when the customer came from its pages.
const LAB = 'Acme Retail – Lab'
const RUCKUS: CustomizedProfile = {
  selection: {
    version: 1, device: 'RUCKUS ICX 7150-48P', sys_object_id: '', selected_oids: [], extends: [],
    static_tags: [],
  },
  metrics: 111,
  customMetrics: 0,
}

function twoSetups() {
  updateState(() => live())
  updateAccount(startNewSetup) // adds the Lab at step 1 and picks it
  updateAccount((a) => ({ ...pickSetup(a, 'setup-1'), localProfiles: { RUCKUS } }))
}

test('one row per setup, named by the setup', () => {
  seed()
  twoSetups()
  renderPage()

  // The setups come first, in the order they were added, then the integrations.
  const edits = screen.getAllByRole('button', { name: /^edit /i }).map((b) => b.getAttribute('aria-label'))
  expect(edits).toEqual([`Edit ${NAME}`, `Edit ${LAB}`, 'Edit Live Demo Org'])
  expect(screen.getByText('Running')).toBeInTheDocument() // Production
  expect(screen.getByText('Setting up · step 1 of 6')).toBeInTheDocument() // the Lab
  expect(screen.getAllByText('Network Agent')).toHaveLength(2) // the type line of each
})

test("each row follows its own setup, picked or not", () => {
  twoSetups()
  renderPage()
  expect(screen.getByText('Setting up · step 1 of 6')).toBeInTheDocument()

  // The Lab connects its machine while Production is the picked setup.
  act(() => updateAccount((a) => ({
    ...a, setups: a.setups.map((s) => (s.id === 'setup-2' ? connectAgentNow(s) : s)),
  })))

  expect(screen.getByText('1 machine')).toBeInTheDocument()
  expect(screen.getByText('Running')).toBeInTheDocument()
})

test('Edit opens that setup: a live one at its setup summary, picked first', async () => {
  twoSetups()
  updateAccount((a) => pickSetup(a, 'setup-2')) // the Lab is picked, and Edit is for Production
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: `Edit ${NAME}` }))

  expect(screen.getByTestId('where')).toHaveTextContent(SETUP_SUMMARY_PATH)
  expect(getAccount().pickedId).toBe('setup-1')
})

test('Edit opens that setup: one in setup at its Overview, picked first', async () => {
  twoSetups()
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: `Edit ${LAB}` }))

  expect(screen.getByTestId('where')).toHaveTextContent(/^\/network-agent$/)
  expect(getAccount().pickedId).toBe('setup-2')
})

test('Delete removes only that setup, with its own message', async () => {
  twoSetups()
  const lab = getAccount().setups[1]
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: `Delete ${LAB}` }))
  const dialog = screen.getByRole('dialog', { name: `Delete ${LAB}?` })
  expect(within(dialog).getByText(
    'This stops the setup in progress. The saved setup and its history are deleted.',
  )).toBeInTheDocument()
  expect(getAccount().setups).toHaveLength(2) // asking deletes nothing

  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

  const account = getAccount()
  expect(account.setups.map((s) => s.id)).toEqual(['setup-1']) // not resetNetworkAgent
  expect(account.setups.some((s) => s === lab)).toBe(false)
  expect(account.setups[0].status).toBe('live') // Production is as it was
  expect(account.localProfiles).toEqual({ RUCKUS }) // so are the profiles the setups share
  expect(account.nextSetupSeq).toBe(3) // and the Lab's id is not used again
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByText(LAB)).not.toBeInTheDocument()
  expect(screen.getByText(NAME)).toBeInTheDocument()
})

test('deleting the picked setup picks another, whose pages then show', async () => {
  twoSetups()
  expect(getAccount().pickedId).toBe('setup-1')
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: `Delete ${NAME}` }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))

  expect(getAccount().pickedId).toBe('setup-2')
  expect(getState()).toMatchObject({ id: 'setup-2', name: LAB, status: 'setup' })
  expect(screen.queryByText(NAME)).not.toBeInTheDocument()
  expect(screen.getByText(LAB)).toBeInTheDocument()
})

test('deleting the last setup leaves the empty state, as Reset does', async () => {
  twoSetups()
  renderPage()

  for (const name of [NAME, LAB]) {
    await userEvent.click(screen.getByRole('button', { name: `Delete ${name}` }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
  }

  expect(getAccount().setups).toHaveLength(1)
  expect(getState()).toEqual(initialState()) // the Network Agent is empty again
  expect(screen.getByText(/connect your first integration/i)).toBeInTheDocument()
})

test('the dialog says the numbers of the setup it was opened for', async () => {
  twoSetups()
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: `Delete ${NAME}` }))

  expect(within(screen.getByRole('dialog', { name: `Delete ${NAME}?` })).getByText(LIVE_MESSAGE)).toBeInTheDocument()
})
