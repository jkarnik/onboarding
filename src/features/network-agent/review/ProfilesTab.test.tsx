import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { DRAFT_MODELS } from '../data/profiles'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setTargetsText } from '../logic/monitor'
import { setDefault, setOverride } from '../logic/polling'
import { saveCustomizedProfile } from '../logic/profileEditor'
import { startSetup } from '../logic/setup'
import { advance } from '../logic/simulation'
import type { CustomizedProfile } from '../types'
import { ProfilesTab } from './ProfilesTab'

beforeEach(() => localStorage.clear())

const RUCKUS = 'ruckus-icx'
const LTE = 'northlink-lte-200'
const RUCKUS_NAME = 'Ruckus ICX switches'
const LTE_NAME = 'Northlink LTE-200 (draft)'
const REVIEW = '/network-agent/setup/review?tab=profiles'

// The first tick of the ticker starts the walks, and a walk and a draft take four ticks each: after
// this many, every model discovery found is monitoring with its draft, and the draft's pull request
// is open.
const ALL_MONITORING = 9

// A demo with the presenter's sample in step 2 and discovery run to the end, so all 10,214 devices
// are found, and with them the 31 profiles in use (the cameras' is not one: the sample's rules exclude
// every camera). Then `ticks` ticks of the ticker. With none, the
// three drafts have not started, and their rows say they are being built. After ALL_MONITORING they
// exist, and each row names its pull request and has View draft.
function discovered(ticks = 0) {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  for (let i = 0; i < ticks; i++) updateState(advance)
}

// A new scan of only these targets, run to the end, in place of the one before: the customer goes
// back to step 2, narrows the ranges and discovers again, so only the devices in them are found.
function scanOnly(targets: string) {
  updateState((s) => setTargetsText(s, targets))
  updateState(startDiscovery)
  updateState(skipDiscovery)
}

// A profile as the editor's save gives it, with the counts the test says: the four IF-MIB counters
// make 114 metrics for Ruckus ICX switches, 4 of them custom. The table does not read the selection.
const customizedOf = (metrics: number, customMetrics: number): CustomizedProfile => ({
  selection: {
    version: 1, device: 'RUCKUS ICX 7150-48P', sys_object_id: '', selected_oids: [], extends: [],
    static_tags: [],
  },
  metrics,
  customMetrics,
})

// Where the router has taken the customer: the address with its query.
function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${pathname}${search}`}</p>
}

// What the router keeps with the address: the state of the history entry the customer is on, as text.
// "null" is an entry with none.
function Carried() {
  const { state } = useLocation()
  return <p data-testid="carried">{JSON.stringify(state)}</p>
}

// The tab at an address, which is a path or a path with the state the router carries to it.
function renderAt(entry: string | Partial<Location> = REVIEW) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <ProfilesTab />
      <Where />
      <Carried />
    </MemoryRouter>,
  )
}

const where = () => screen.getByTestId('where').textContent
const carried = () => screen.getByTestId('carried').textContent
// Where the editor was asked to send the customer back to, as the address says it.
const backOf = () => new URLSearchParams(where()?.split('?')[1]).get('back')

const profilesTable = () => screen.getByRole('table', { name: 'Profiles' })

// The rows of the table's body: its first row group holds the header.
function bodyRows() {
  const [, body] = within(profilesTable()).getAllByRole('rowgroup')
  return within(body).getAllByRole('row')
}

// The cells of a row: Profile, Used by, Metrics, Polling, Source and the actions.
const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell')

// The row of one profile, found by its name.
function rowOf(name: string): HTMLElement {
  const row = bodyRows().find((r) => cellsOf(r)[0].textContent === name)
  if (row === undefined) throw new Error(`The table has no row for ${name}`)
  return row
}

const pollingOf = (name: string) =>
  within(rowOf(name)).getByRole('combobox', { name: `Polling interval for ${name}` })

test('lists the profiles', () => {
  discovered()
  renderAt()

  // A column for each thing the table says about a profile, and a last one for what can be done.
  const headers = within(profilesTable()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual([
    'Profile', 'Used by', 'Metrics', 'Polling', 'Source', '',
  ])
  expect(headers[5]).toHaveAccessibleName('Actions')

  const rows = bodyRows()
  expect(rows).toHaveLength(31)
  // The three drafts come first, then the standard profiles, the one used by the most devices first.
  expect(rows.slice(0, 5).map((row) => cellsOf(row)[0].textContent)).toEqual([
    'RUCKUS ICX 8200-48PF (draft)', 'Northlink LTE-200 (draft)', 'Voltrix PDU-24 (draft)',
    'Poly VVX phones', 'Ruckus R-series access points',
  ])
  expect(within(cellsOf(rows[3])[1]).getByText('5,030 devices')).toBeInTheDocument()
})

test('the Ruckus ICX switches row', () => {
  discovered()
  renderAt()

  const [profile, usedBy, metrics, , source, actions] = cellsOf(rowOf(RUCKUS_NAME))
  expect(profile).toHaveTextContent(/^Ruckus ICX switches$/)
  // The devices on a line, and the model under it, quieter.
  expect(within(usedBy).getByText('192 devices').style.color).toBe('')
  expect(within(usedBy).getByText('ICX 7150-48P').style.color).toBe('var(--muted)')
  expect(metrics).toHaveTextContent(/^110$/)
  expect(pollingOf(RUCKUS_NAME)).toHaveValue('60')
  expect(source).toHaveTextContent(/^Standard$/)
  // It opens in the editor, and there is nothing to reset.
  expect(within(actions).getAllByRole('button').map((button) => button.textContent)).toEqual(['Customize'])
})

test('a profile used by one device', () => {
  // No profile has a single device in the full scan, so the scan is of one address: the Ruckus ICX
  // switch at 10.64.0.10.
  discovered()
  scanOnly('10.64.0.10')
  renderAt()

  expect(bodyRows()).toHaveLength(1)
  const usedBy = cellsOf(rowOf(RUCKUS_NAME))[1]
  // One is "1 device", not "1 devices", and the model is still under it.
  expect(within(usedBy).getByText('1 device')).toBeInTheDocument()
  expect(within(usedBy).getByText('ICX 7150-48P')).toBeInTheDocument()
})

// The rows of the three drafts, as the table names them.
const DRAFT_NAMES = ['RUCKUS ICX 8200-48PF (draft)', LTE_NAME, 'Voltrix PDU-24 (draft)']

// Checks that every draft row is a draft being built: its Source column says so, with no pull
// request, and its last column has no button, not View draft nor Reset.
function expectBeingBuilt() {
  for (const name of DRAFT_NAMES) {
    const [, , , , source, actions] = cellsOf(rowOf(name))
    expect(source).toHaveTextContent(/^Draft · being built$/)
    expect(within(actions).queryAllByRole('button')).toHaveLength(0)
  }
}

test('a draft row reads "Draft · being built" and has no button until its draft exists', () => {
  discovered()
  renderAt()

  // Discovery found the devices, but no draft has started: there is no pull request to name and no
  // draft to open yet.
  expectBeingBuilt()

  // A tick short of the end of the walks and the drafting, the drafts are still not there.
  for (let i = 0; i < ALL_MONITORING - 1; i++) act(() => updateState(advance))
  expectBeingBuilt()

  // The last tick builds the drafts: the row names its pull request and has View draft.
  act(() => updateState(advance))
  const [, , , , source, actions] = cellsOf(rowOf(LTE_NAME))
  expect(source).toHaveTextContent(/^Draft · PR #483 open · your account$/)
  expect(within(actions).getAllByRole('button').map((b) => b.textContent)).toEqual(['View draft'])
})

// A draft still being built has no pull request to name and nothing to open. Its Source cell holds
// that one line and no other, not even an empty line kept for the pull request, and the last column
// has no button, not View draft nor Reset. The row is otherwise a row like any other: the devices
// that will use the draft are counted, and its interval can be set.
test('a draft row still being built has one line and no button, and is a row like any other', () => {
  discovered()
  renderAt()

  for (const name of DRAFT_NAMES) {
    const row = rowOf(name)
    const [, usedBy, , polling, source, actions] = cellsOf(row)
    expect([...source.children].map((line) => line.textContent)).toEqual(['Draft · being built'])
    expect(row).not.toHaveTextContent(/PR #/)
    expect(actions).toHaveTextContent(/^$/)
    expect(within(actions).queryAllByRole('button')).toHaveLength(0)
    expect(usedBy.children).toHaveLength(2) // the devices, and the model under them
    expect(within(polling).getByRole('combobox')).toHaveValue('60')
  }
  expect(within(cellsOf(rowOf(LTE_NAME))[1]).getByText('30 devices')).toBeInTheDocument()
})

// The customer can change the interval of a draft that is still being built, and then it reads
// Customized. There is still no pull request to name, so there is still no second line, and still
// nothing to open: only the change can be given back. Once the draft is built, its pull request is
// named under Customized, and View draft is there.
test('a draft still being built with its interval changed has no pull request line yet', async () => {
  const user = userEvent.setup()
  discovered()
  renderAt()

  await user.selectOptions(pollingOf(LTE_NAME), '300 s')

  const [, , , , source, actions] = cellsOf(rowOf(LTE_NAME))
  expect([...source.children].map((line) => line.textContent)).toEqual(['Customized · your account'])
  expect(within(actions).getAllByRole('button').map((b) => b.textContent)).toEqual(['Reset to draft'])

  for (let i = 0; i < ALL_MONITORING; i++) act(() => updateState(advance))

  const [, , , , builtSource, builtActions] = cellsOf(rowOf(LTE_NAME))
  expect([...builtSource.children].map((line) => line.textContent)).toEqual([
    'Customized · your account', 'Draft · PR #483 open',
  ])
  expect(within(builtActions).getAllByRole('button').map((b) => b.textContent)).toEqual([
    'View draft', 'Reset to draft',
  ])
})

test('a draft row names its pull request and has View draft', () => {
  discovered(ALL_MONITORING)
  renderAt()

  const [profile, usedBy, metrics, , source, actions] = cellsOf(rowOf(LTE_NAME))
  expect(profile).toHaveTextContent(/^Northlink LTE-200 \(draft\)$/)
  expect(within(usedBy).getByText('30 devices')).toBeInTheDocument()
  expect(within(usedBy).getByText('LTE-200')).toBeInTheDocument()
  expect(metrics).toHaveTextContent(new RegExp(`^${DRAFT_MODELS[1].metrics}$`))
  expect(source).toHaveTextContent(/^Draft · PR #483 open · your account$/)
  expect(within(actions).getAllByRole('button').map((button) => button.textContent)).toEqual(['View draft'])
  expect(within(cellsOf(rowOf('RUCKUS ICX 8200-48PF (draft)'))[4]).getByText(/PR #482 open/)).toBeInTheDocument()
  expect(within(cellsOf(rowOf('Voltrix PDU-24 (draft)'))[4]).getByText(/PR #484 open/)).toBeInTheDocument()
})

test('only the profiles the editor opens have a button, and none has Reset yet', () => {
  discovered(ALL_MONITORING)
  renderAt()

  // Ruckus ICX switches and the three drafts open in the editor: the other 27 rows have no action.
  const buttons = bodyRows().map((row) => within(row).queryAllByRole('button').map((b) => b.textContent))
  expect(buttons.filter((labels) => labels.length === 0)).toHaveLength(27)
  expect(buttons.flat().sort()).toEqual(['Customize', 'View draft', 'View draft', 'View draft'])
})

test('keeps the columns where they are, with the whole text in the title of a line', () => {
  discovered()
  renderAt()

  expect(profilesTable().style.tableLayout).toBe('fixed')
  // jsdom can't measure text, so this pins the widths. They must add up to 100%, or a browser
  // squeezes every column to make them.
  const widths = within(profilesTable()).getAllByRole('columnheader').map((h) => parseFloat(h.style.width))
  expect(widths).toHaveLength(6)
  expect(widths.reduce((sum, width) => sum + width, 0)).toBe(100)

  // One line to a line of text: what does not fit ends in dots, and the title has all of it.
  const row = rowOf(RUCKUS_NAME)
  for (const text of [RUCKUS_NAME, '192 devices', 'ICX 7150-48P', '110', 'Standard']) {
    const line = within(row).getByTitle(text)
    expect(line).toHaveTextContent(text)
    expect(line.style.whiteSpace).toBe('nowrap')
    expect(line.style.textOverflow).toBe('ellipsis')
  }
})

test("sets a profile's interval from the table", async () => {
  const user = userEvent.setup()
  discovered()
  renderAt()

  // Every profile polls once a minute until the customer says otherwise.
  const list = pollingOf(RUCKUS_NAME)
  expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['30 s', '60 s', '120 s', '300 s'])
  expect(list).toHaveValue('60')

  await user.selectOptions(list, '120 s')

  expect(getState().polling.overrides[RUCKUS]).toEqual({ snmp: 120 })
  expect(getState().polling.overrides).toEqual({ [RUCKUS]: { snmp: 120 } })
  expect(pollingOf(RUCKUS_NAME)).toHaveValue('120')
  // The interval is the customer's own change: the profile is Customized, with the metrics it ships with.
  const [, , metrics, , source, actions] = cellsOf(rowOf(RUCKUS_NAME))
  expect(source).toHaveTextContent(/^Customized · your account$/)
  expect(metrics).toHaveTextContent(/^110$/)
  expect(within(actions).getAllByRole('button').map((b) => b.textContent)).toEqual(['Customize', 'Reset to standard'])
  // No other profile moves.
  expect(pollingOf('Cisco ASA firewalls')).toHaveValue('60')
  expect(cellsOf(rowOf('Cisco ASA firewalls'))[4]).toHaveTextContent(/^Standard$/)

  // Back to 60 s, which the setup's SNMP default is: nothing is kept, and the profile is Standard again.
  await user.selectOptions(pollingOf(RUCKUS_NAME), '60 s')
  expect(getState().polling.overrides).toEqual({})
  expect(cellsOf(rowOf(RUCKUS_NAME))[4]).toHaveTextContent(/^Standard$/)
})

test("sets a draft's interval from the table", async () => {
  const user = userEvent.setup()
  discovered(ALL_MONITORING)
  renderAt()

  await user.selectOptions(pollingOf(LTE_NAME), '300 s')

  expect(getState().polling.overrides).toEqual({ [LTE]: { snmp: 300 } })
  // The draft reads Customized, with the line that names its pull request under it, quieter.
  const [, , , , source, actions] = cellsOf(rowOf(LTE_NAME))
  expect(within(source).getByText('Customized · your account')).toBeInTheDocument()
  expect(within(source).getByText('Draft · PR #483 open').style.color).toBe('var(--muted)')
  expect(within(actions).getAllByRole('button').map((b) => b.textContent)).toEqual(['View draft', 'Reset to draft'])
})

// Picking the interval of the SNMP default gives a profile back to the default only while that default
// is on. With it off there is no default interval to go back to, so the pick is the profile's own.
test('with the SNMP default off, picking its interval turns SNMP on for that profile', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => setDefault(s, 'snmp', { on: false, seconds: 60 }))
  renderAt()

  await user.selectOptions(pollingOf(RUCKUS_NAME), '60 s')

  expect(getState().polling.overrides).toEqual({ [RUCKUS]: { snmp: 60 } })
  expect(pollingOf(RUCKUS_NAME)).toHaveValue('60')
})

// The two pages the tab is on: step 4, which is told to open Profiles, and the Profiles page.
const PAGES: Array<[string, string]> = [
  ['/network-agent/setup/review?tab=profiles', '/network-agent/setup/review?tab=profiles'],
  ['/network-agent/profiles', '/network-agent/profiles?tab=profiles'],
]

test.each(PAGES)('Customize opens the editor, and Back leads to the tab it was opened from: %s', async (page, back) => {
  const user = userEvent.setup()
  discovered()
  renderAt(page)

  await user.click(within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Customize' }))

  expect(where()).toMatch(/^\/network-agent\/profiles\/ruckus-icx\/edit\?back=/)
  expect(backOf()).toBe(back)
})

test('View draft on a draft row opens it in the editor', async () => {
  const user = userEvent.setup()
  discovered(ALL_MONITORING)
  renderAt()

  await user.click(within(rowOf(LTE_NAME)).getByRole('button', { name: 'View draft' }))

  expect(where()).toMatch(/^\/network-agent\/profiles\/northlink-lte-200\/edit\?back=/)
  expect(backOf()).toBe(REVIEW)
})

test('a button says which profile it is for, as every row has the same words', () => {
  discovered(ALL_MONITORING)
  renderAt()

  const customize = within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Customize' })
  expect(customize).toHaveAccessibleDescription(RUCKUS_NAME)
  const view = within(rowOf(LTE_NAME)).getByRole('button', { name: 'View draft' })
  expect(view).toHaveAccessibleDescription(LTE_NAME)
})

// The buttons of a row, as the words on them.
const actionsOf = (name: string) =>
  within(cellsOf(rowOf(name))[5]).getAllByRole('button').map((button) => button.textContent)

test('resets a Customized profile after confirming', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  renderAt()

  // The custom metrics are counted apart from the rest, and the profile can be reset.
  expect(cellsOf(rowOf(RUCKUS_NAME))[2]).toHaveTextContent(/^114 · 4 custom$/)
  expect(cellsOf(rowOf(RUCKUS_NAME))[4]).toHaveTextContent(/^Customized · your account$/)
  expect(actionsOf(RUCKUS_NAME)).toEqual(['Customize', 'Reset to standard'])

  // The dialog asks first. Cancel leaves the profile as it was.
  await user.click(within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Reset to standard' }))
  const dialog = screen.getByRole('dialog', { name: 'Reset Ruckus ICX switches?' })
  expect(within(dialog).getByText('Your changes are removed from your account.')).toBeInTheDocument()
  expect(getState().profiles.customized[RUCKUS]).toBeDefined()
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(getState().profiles.customized[RUCKUS]).toBeDefined()
  expect(cellsOf(rowOf(RUCKUS_NAME))[2]).toHaveTextContent(/^114 · 4 custom$/)

  // Reset removes it from the account: the profile is Standard again, with the metrics it ships with.
  await user.click(within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Reset to standard' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(getState().profiles.customized).toEqual({})
  expect(cellsOf(rowOf(RUCKUS_NAME))[4]).toHaveTextContent(/^Standard$/)
  expect(cellsOf(rowOf(RUCKUS_NAME))[2]).toHaveTextContent(/^110$/)
  expect(actionsOf(RUCKUS_NAME)).toEqual(['Customize'])
})

test('Reset also gives the interval back to 60 s', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => setOverride(saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)), RUCKUS, 'snmp', 120))
  renderAt()
  expect(pollingOf(RUCKUS_NAME)).toHaveValue('120')

  await user.click(within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Reset to standard' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }))

  expect(getState().profiles).toEqual({ customized: {} })
  expect(getState().polling.overrides).toEqual({})
  expect(pollingOf(RUCKUS_NAME)).toHaveValue('60')
  expect(cellsOf(rowOf(RUCKUS_NAME))[4]).toHaveTextContent(/^Standard$/)
})

test('resets a Customized draft to its draft', async () => {
  const user = userEvent.setup()
  discovered(ALL_MONITORING)
  const lte = DRAFT_MODELS[1]
  updateState((s) => saveCustomizedProfile(s, LTE, customizedOf(lte.metrics + 5, 5)))
  renderAt()

  const [, , metrics, , source] = cellsOf(rowOf(LTE_NAME))
  expect(metrics).toHaveTextContent(new RegExp(`^${lte.metrics + 5} · 5 custom$`))
  expect(within(source).getByText('Customized · your account')).toBeInTheDocument()
  expect(actionsOf(LTE_NAME)).toEqual(['View draft', 'Reset to draft'])

  await user.click(within(rowOf(LTE_NAME)).getByRole('button', { name: 'Reset to draft' }))
  const dialog = screen.getByRole('dialog', { name: 'Reset Northlink LTE-200 (draft)?' })
  await user.click(within(dialog).getByRole('button', { name: 'Reset' }))

  expect(getState().profiles.customized).toEqual({})
  const [, , metricsAfter, , sourceAfter] = cellsOf(rowOf(LTE_NAME))
  expect(metricsAfter).toHaveTextContent(new RegExp(`^${lte.metrics}$`))
  expect(sourceAfter).toHaveTextContent(/^Draft · PR #483 open · your account$/)
  expect(actionsOf(LTE_NAME)).toEqual(['View draft'])
})

test('a Customized profile with no device found', () => {
  discovered()
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  // Scanning 10.10.0.0/16 alone this time finds no Ruckus ICX switch.
  scanOnly('10.10.0.0/16')
  renderAt()

  // The customer's changes do not drop out of sight: the row is there with no device under it, and
  // is still Customized, with its saved metrics, and can be opened and reset.
  const [, usedBy, metrics, , source] = cellsOf(rowOf(RUCKUS_NAME))
  expect(within(usedBy).getByText('0 devices')).toBeInTheDocument()
  expect(within(usedBy).getByText('ICX 7150-48P')).toBeInTheDocument()
  expect(metrics).toHaveTextContent(/^114 · 4 custom$/)
  expect(source).toHaveTextContent(/^Customized · your account$/)
  expect(actionsOf(RUCKUS_NAME)).toEqual(['Customize', 'Reset to standard'])
  // Only that profile is kept without a device: the others are listed for the devices they have.
  const withNoDevice = bodyRows().filter((row) => within(cellsOf(row)[1]).queryByText('0 devices'))
  expect(withNoDevice).toHaveLength(1)
})

test('the dialog has a danger Reset and a ghost Cancel', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => setOverride(s, RUCKUS, 'snmp', 300))
  renderAt()

  await user.click(within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Reset to standard' }))

  const dialog = screen.getByRole('dialog', { name: 'Reset Ruckus ICX switches?' })
  expect(within(dialog).getByRole('button', { name: 'Reset' })).toHaveStyle({ background: 'var(--red)' })
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveStyle({ background: 'transparent' })
  // The window's own close box leaves things as they were too.
  await user.click(within(dialog).getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(getState().polling.overrides).toEqual({ [RUCKUS]: { snmp: 300 } })
})

test('the reset dialog closes from its backdrop', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => setOverride(saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)), RUCKUS, 'snmp', 120))
  const saved = getState()
  renderAt()

  await user.click(within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Reset to standard' }))
  const dialog = screen.getByRole('dialog', { name: 'Reset Ruckus ICX switches?' })
  // A click on the panel is not one outside it.
  await user.click(within(dialog).getByText('Your changes are removed from your account.'))
  expect(dialog).toBeInTheDocument()

  // The backdrop is the dialog's outer box. Clicking it answers no: nothing is reset.
  await user.click(dialog)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(getState().profiles).toEqual(saved.profiles)
  expect(getState().polling).toEqual(saved.polling)
  expect(cellsOf(rowOf(RUCKUS_NAME))[2]).toHaveTextContent(/^114 · 4 custom$/)
  expect(pollingOf(RUCKUS_NAME)).toHaveValue('120')
  expect(actionsOf(RUCKUS_NAME)).toEqual(['Customize', 'Reset to standard'])
})

test('the reset dialog takes focus and gives it back', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => setOverride(s, RUCKUS, 'snmp', 300))
  renderAt()

  // From the keyboard: the row's button has the focus, and Enter opens the dialog.
  const reset = within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Reset to standard' })
  reset.focus()
  await user.keyboard('{Enter}')
  const dialog = screen.getByRole('dialog', { name: 'Reset Ruckus ICX switches?' })
  expect(dialog).toContainElement(document.activeElement as HTMLElement)

  // Cancel closes it, and the focus is back on the button that opened it.
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(reset).toHaveFocus()
})

test('shows the saved notice above the table', () => {
  discovered()
  renderAt({ pathname: '/network-agent/setup/review', search: '?tab=profiles', state: { notice: 'Saved to your account' } })

  const notice = screen.getByRole('status')
  expect(notice).toHaveTextContent(/^Saved to your account$/)
  expect(notice.style.color).toBe('var(--green)')
  // It comes before the table in the page.
  expect(notice.compareDocumentPosition(profilesTable()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('has no notice unless the router carries one as text', () => {
  discovered()
  const { unmount } = renderAt()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  unmount()

  renderAt({ pathname: '/network-agent/profiles', state: { notice: 42 } })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('the saved notice shows once', async () => {
  const user = userEvent.setup()
  discovered()
  renderAt({ pathname: '/network-agent/setup/review', search: '?tab=profiles', state: { notice: 'Saved to your account' } })

  // It shows, and the history entry no longer holds it, so a reload, or Back to the entry, would not
  // bring it back. The address is as it was, with its tab.
  expect(screen.getByRole('status')).toHaveTextContent(/^Saved to your account$/)
  expect(carried()).toBe('null')
  expect(where()).toBe(REVIEW)

  // Changing an interval is the customer moving on: the notice is gone.
  await user.selectOptions(pollingOf(RUCKUS_NAME), '120 s')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('the saved notice goes when a reset is confirmed, and stays when it is cancelled', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  renderAt({ pathname: '/network-agent/setup/review', search: '?tab=profiles', state: { notice: 'Saved to your account' } })

  await user.click(within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Reset to standard' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('status')).toBeInTheDocument()

  await user.click(within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Reset to standard' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

// The editor's page, as far as this test goes: a way back, as the browser's Back button leads.
function EditorStandIn() {
  const navigate = useNavigate()
  return <button onClick={() => navigate(-1)}>Back</button>
}

test('the saved notice does not come back after the customer leaves the page and returns', async () => {
  const user = userEvent.setup()
  discovered()
  const entry = { pathname: '/network-agent/profiles', search: '?tab=profiles', state: { notice: 'Saved to your account' } }
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/network-agent/profiles" element={<ProfilesTab />} />
        <Route path="/network-agent/profiles/:profileId/edit" element={<EditorStandIn />} />
      </Routes>
    </MemoryRouter>,
  )
  expect(screen.getByRole('status')).toBeInTheDocument()

  // The editor is a page of its own, so the tab is gone from the page, and its notice with it.
  await user.click(within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Customize' }))
  expect(screen.queryByRole('table', { name: 'Profiles' })).not.toBeInTheDocument()
  // Back leads to the same entry, which no longer has the notice.
  await user.click(screen.getByRole('button', { name: 'Back' }))
  expect(profilesTable()).toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('says so when no profile is in use yet', () => {
  renderAt()

  expect(screen.getByText('No profiles in use yet.')).toBeInTheDocument()
  expect(screen.queryByRole('table', { name: 'Profiles' })).not.toBeInTheDocument()
})
