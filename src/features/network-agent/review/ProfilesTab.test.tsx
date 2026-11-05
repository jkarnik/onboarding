import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { DRAFT_MODELS } from '../data/profiles'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { mergeDraftPr } from '../logic/drafts'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setTargetsText } from '../logic/monitor'
import { setDefault, setOverride } from '../logic/polling'
import { saveCustomizedProfile } from '../logic/profileEditor'
import { startSetup } from '../logic/setup'
import { advance } from '../logic/simulation'
import { customizedOf } from '../logic/testStates'
import { ProfilesTab } from './ProfilesTab'

beforeEach(() => localStorage.clear())

const RUCKUS = 'ruckus-icx'
const LTE = 'northlink-lte-200'
const RUCKUS_NAME = 'Ruckus ICX switches'
const RUCKUS_LOCAL = 'Ruckus ICX switches (Acme)'
const LTE_NAME = 'Northlink LTE-200'
const REVIEW = '/network-agent/setup/review?tab=profiles'

// The first tick of the ticker starts the walks, and a walk and a draft take four ticks each: after
// this many, every model discovery found is monitoring with its draft, and the draft's pull request
// is open.
const ALL_MONITORING = 9

// A demo with the presenter's sample in step 2 and discovery run to the end, so all 10,214 devices
// are found, and with them the 31 profiles in use (the cameras' is not one: the sample's rules exclude
// every camera). Then `ticks` ticks of the ticker. With none, the three drafts have not started, and
// their rows say they are being drafted. After ALL_MONITORING they exist, and each row says it is
// proposed to the library and has Edit.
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

// The cells of a row: Profile, Type, Devices, Metrics, Ping, SNMP and the actions.
const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell')

// The name a row gives its profile, which is the first line of its first cell. A Local profile has a
// second line under it.
const nameOf = (row: HTMLElement) => cellsOf(row)[0].firstElementChild?.textContent

// The row of one profile, found by its name.
function rowOf(name: string): HTMLElement {
  const row = bodyRows().find((r) => nameOf(r) === name)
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
    'Profile', 'Type', 'Devices', 'Metrics', 'Ping', 'SNMP', '',
  ])
  expect(headers[6]).toHaveAccessibleName('Actions')

  const rows = bodyRows()
  expect(rows).toHaveLength(31)
  // The three drafts are Local profiles, so they come first. The standard profiles follow, the one used
  // by the most devices first.
  expect(rows.slice(0, 5).map(nameOf)).toEqual([
    'RUCKUS ICX 8200-48PF', LTE_NAME, 'Voltrix PDU-24', 'Poly VVX phones', 'Ruckus R-series access points',
  ])
  expect(rows.slice(0, 5).map((row) => cellsOf(row)[1].textContent)).toEqual([
    'Local', 'Local', 'Local', 'Standard', 'Standard',
  ])
  expect(cellsOf(rows[3])[2]).toHaveTextContent(/^5,030 devices$/)
})

test('the Ruckus ICX switches row', () => {
  discovered()
  renderAt()

  const [profile, type, devices, metrics, ping, snmp, actions] = cellsOf(rowOf(RUCKUS_NAME))
  expect(profile).toHaveTextContent(/^Ruckus ICX switches$/) // a Standard profile has no line under its name
  expect(type).toHaveTextContent(/^Standard$/)
  expect(devices).toHaveTextContent(/^192 devices$/)
  expect(metrics).toHaveTextContent(/^110$/)
  expect(ping).toHaveTextContent(/^Default$/)
  expect(within(snmp).getByRole('combobox')).toHaveValue('60')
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
  // One is "1 device", not "1 devices".
  expect(cellsOf(rowOf(RUCKUS_NAME))[2]).toHaveTextContent(/^1 device$/)
})

// The rows of the three drafts, as the table names them: Local profiles named for their models. The
// line under the name says where they are in being drafted and proposed to New Relic's library.
const DRAFT_NAMES = ['RUCKUS ICX 8200-48PF', LTE_NAME, 'Voltrix PDU-24']
const BEING_DRAFTED = 'being drafted from an SNMP walk'
const PROPOSED = "drafted for you from an SNMP walk · proposed to New Relic's library"

// Checks that every draft row is a Local profile still being drafted: its line says so, and its last
// column has no button.
function expectBeingDrafted() {
  for (const name of DRAFT_NAMES) {
    const [profile, type, , , , , actions] = cellsOf(rowOf(name))
    expect(profile.textContent).toBe(`${name}${BEING_DRAFTED}`)
    expect(type).toHaveTextContent(/^Local$/)
    expect(within(actions).queryAllByRole('button')).toHaveLength(0)
  }
}

test('a draft is a Local row that says it is being drafted, with no button until its draft exists', () => {
  discovered()
  renderAt()

  // Discovery found the devices, but no draft has started: there is nothing to open yet.
  expectBeingDrafted()

  // A tick short of the end of the walks and the drafting, the drafts are still not there.
  for (let i = 0; i < ALL_MONITORING - 1; i++) act(() => updateState(advance))
  expectBeingDrafted()

  // The last tick builds the drafts: each is in use and proposed to the library, and has Edit.
  act(() => updateState(advance))
  const [profile, , , , , , actions] = cellsOf(rowOf(LTE_NAME))
  expect(profile.textContent).toBe(`${LTE_NAME}${PROPOSED}`)
  expect(within(actions).getAllByRole('button').map((b) => b.textContent)).toEqual(['Edit'])
})

// A draft still being drafted is a row like any other: the devices that will use it are counted, and
// its interval can be set.
test('a draft still being drafted has its devices and an interval', () => {
  discovered()
  renderAt()

  for (const name of DRAFT_NAMES) {
    expect(within(cellsOf(rowOf(name))[5]).getByRole('combobox')).toHaveValue('60')
  }
  expect(cellsOf(rowOf(LTE_NAME))[2]).toHaveTextContent(/^30 devices$/)
})

test('a draft in use is a Local row with its own metrics and Edit', () => {
  discovered(ALL_MONITORING)
  renderAt()

  const [profile, type, devices, metrics, , , actions] = cellsOf(rowOf(LTE_NAME))
  expect(profile.textContent).toBe(`${LTE_NAME}${PROPOSED}`)
  expect(within(profile).getByText(PROPOSED).style.color).toBe('var(--muted)')
  expect(type).toHaveTextContent(/^Local$/)
  expect(devices).toHaveTextContent(/^30 devices$/)
  expect(metrics).toHaveTextContent(new RegExp(`^${DRAFT_MODELS[1].metrics}$`))
  expect(within(actions).getAllByRole('button').map((button) => button.textContent)).toEqual(['Edit'])
})

test('only the profiles the editor opens have a button, and none has Reset to standard yet', () => {
  discovered(ALL_MONITORING)
  renderAt()

  // Ruckus ICX switches and the three drafts open in the editor: the other 27 rows have no action.
  const buttons = bodyRows().map((row) => within(row).queryAllByRole('button').map((b) => b.textContent))
  expect(buttons.filter((labels) => labels.length === 0)).toHaveLength(27)
  expect(buttons.flat().sort()).toEqual(['Customize', 'Edit', 'Edit', 'Edit'])
})

test('keeps the columns where they are, with the whole text in the title of a line', () => {
  discovered()
  renderAt()

  expect(profilesTable().style.tableLayout).toBe('fixed')
  // jsdom can't measure text, so this pins the widths. They must add up to 100%, or a browser
  // squeezes every column to make them.
  const widths = within(profilesTable()).getAllByRole('columnheader').map((h) => parseFloat(h.style.width))
  expect(widths).toHaveLength(7)
  expect(widths.reduce((sum, width) => sum + width, 0)).toBe(100)

  // One line to a line of text: what does not fit ends in dots, and the title has all of it.
  const row = rowOf(RUCKUS_NAME)
  for (const text of [RUCKUS_NAME, 'Standard', '192 devices', '110', 'Default']) {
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
  // The interval is a setting of the row, not a change to the profile: it is Standard still, with the
  // metrics it ships with, and has nothing to reset.
  const [, type, , metrics, ping, , actions] = cellsOf(rowOf(RUCKUS_NAME))
  expect(type).toHaveTextContent(/^Standard$/)
  expect(metrics).toHaveTextContent(/^110$/)
  expect(ping).toHaveTextContent(/^Default$/)
  expect(within(actions).getAllByRole('button').map((b) => b.textContent)).toEqual(['Customize'])
  // No other profile moves.
  expect(pollingOf('Cisco ASA firewalls')).toHaveValue('60')

  // Back to 60 s, which the setup's SNMP default is: nothing is kept.
  await user.selectOptions(pollingOf(RUCKUS_NAME), '60 s')
  expect(getState().polling.overrides).toEqual({})
})

test("sets a draft's interval from the table", async () => {
  const user = userEvent.setup()
  discovered(ALL_MONITORING)
  renderAt()

  await user.selectOptions(pollingOf(LTE_NAME), '300 s')

  expect(getState().polling.overrides).toEqual({ [LTE]: { snmp: 300 } })
  // The draft is Local as it was, with the line it had: an interval changes nothing about the profile.
  const [profile, type, , , , , actions] = cellsOf(rowOf(LTE_NAME))
  expect(profile.textContent).toBe(`${LTE_NAME}${PROPOSED}`)
  expect(type).toHaveTextContent(/^Local$/)
  expect(within(actions).getAllByRole('button').map((b) => b.textContent)).toEqual(['Edit'])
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

test('Edit on a draft row opens it in the editor', async () => {
  const user = userEvent.setup()
  discovered(ALL_MONITORING)
  renderAt()

  await user.click(within(rowOf(LTE_NAME)).getByRole('button', { name: 'Edit' }))

  expect(where()).toMatch(/^\/network-agent\/profiles\/northlink-lte-200\/edit\?back=/)
  expect(backOf()).toBe(REVIEW)
})

test('a button says which profile it is for, as every row has the same words', () => {
  discovered(ALL_MONITORING)
  renderAt()

  const customize = within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Customize' })
  expect(customize).toHaveAccessibleDescription(RUCKUS_NAME)
  const edit = within(rowOf(LTE_NAME)).getByRole('button', { name: 'Edit' })
  expect(edit).toHaveAccessibleDescription(LTE_NAME)
})

// The buttons of a row, as the words on them.
const actionsOf = (name: string) =>
  within(cellsOf(rowOf(name))[6]).getAllByRole('button').map((button) => button.textContent)

test('customizing makes a Local row, and the standard profile is greyed below it', () => {
  discovered()
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  renderAt()

  // The Local profile has the devices and the metrics the customer saved, the ones they added counted
  // apart, and it can be edited and reset.
  const [profile, type, devices, metrics, , , actions] = cellsOf(rowOf(RUCKUS_LOCAL))
  expect(profile.textContent).toBe(`${RUCKUS_LOCAL}extends ${RUCKUS_NAME} · +4 metrics`)
  expect(type).toHaveTextContent(/^Local$/)
  expect(devices).toHaveTextContent(/^192 devices$/)
  expect(metrics).toHaveTextContent(/^114 · 4 custom$/)
  expect(within(actions).getAllByRole('button').map((b) => b.textContent)).toEqual(['Edit', 'Reset to standard'])

  // The standard profile is the row under it, greyed: no devices, and nothing to set or press.
  const greyed = rowOf(RUCKUS_NAME)
  expect(rowOf(RUCKUS_LOCAL).nextElementSibling).toBe(greyed)
  const [greyProfile, greyType, greyDevices, , greyPing, greySnmp, greyActions] = cellsOf(greyed)
  expect(greyProfile.textContent).toBe(`${RUCKUS_NAME}customized as ${RUCKUS_LOCAL}`)
  expect(greyType).toHaveTextContent(/^Standard$/)
  expect(greyDevices).toHaveTextContent(/^0 devices$/)
  expect(greyPing).toHaveTextContent(/^$/)
  expect(within(greySnmp).queryByRole('combobox')).not.toBeInTheDocument()
  expect(within(greyActions).queryAllByRole('button')).toHaveLength(0)
  expect(greyed.style.opacity).toBe('0.55')
  expect(bodyRows()).toHaveLength(32)
})

test('resets a Local profile after confirming', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  renderAt()

  // The dialog asks first. Cancel leaves the profile as it was.
  await user.click(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' }))
  const dialog = screen.getByRole('dialog', { name: 'Reset Ruckus ICX switches (Acme)?' })
  expect(within(dialog).getByText('Your changes are removed from your account.')).toBeInTheDocument()
  expect(getState().profiles.customized[RUCKUS]).toBeDefined()
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(getState().profiles.customized[RUCKUS]).toBeDefined()
  expect(cellsOf(rowOf(RUCKUS_LOCAL))[3]).toHaveTextContent(/^114 · 4 custom$/)

  // Reset removes the copy from the account: the Local row and the greyed one go, and the Standard
  // profile has its devices and the metrics it ships with.
  await user.click(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(getState().profiles.customized).toEqual({})
  expect(bodyRows()).toHaveLength(31)
  const [, type, devices, metrics] = cellsOf(rowOf(RUCKUS_NAME))
  expect(type).toHaveTextContent(/^Standard$/)
  expect(devices).toHaveTextContent(/^192 devices$/)
  expect(metrics).toHaveTextContent(/^110$/)
  expect(actionsOf(RUCKUS_NAME)).toEqual(['Customize'])
})

test('Reset to standard leaves the interval set for the profile', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => setOverride(saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)), RUCKUS, 'snmp', 120))
  renderAt()
  expect(pollingOf(RUCKUS_LOCAL)).toHaveValue('120')

  await user.click(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }))

  // The copy is gone and the interval is not: it is a setting of the row, not a part of the copy.
  expect(getState().profiles).toEqual({ customized: {} })
  expect(getState().polling.overrides).toEqual({ [RUCKUS]: { snmp: 120 } })
  expect(pollingOf(RUCKUS_NAME)).toHaveValue('120')
})

test('a draft the customer changed says so, and has no Reset to standard', () => {
  discovered(ALL_MONITORING)
  const lte = DRAFT_MODELS[1]
  updateState((s) => saveCustomizedProfile(s, LTE, customizedOf(lte.metrics + 5, 5)))
  renderAt()

  const [profile, type, , metrics] = cellsOf(rowOf(LTE_NAME))
  expect(profile.textContent).toBe(`${LTE_NAME}drafted for you from an SNMP walk · changed by you`)
  expect(type).toHaveTextContent(/^Local$/)
  expect(metrics).toHaveTextContent(new RegExp(`^${lte.metrics + 5} · 5 custom$`))
  // It stays Local and in use, and nothing more happens to it: Edit is all it has.
  expect(actionsOf(LTE_NAME)).toEqual(['Edit'])
})

// Once the library has taken a draft it is a Standard profile, with Customize. A copy the customer saves
// then customizes it like any other: the Local profile, the greyed row, and Reset to standard.
test('a merged draft the customer customizes can be reset to standard', async () => {
  const user = userEvent.setup()
  discovered(ALL_MONITORING)
  const lte = DRAFT_MODELS[1]
  updateState((s) => mergeDraftPr(s, LTE))
  renderAt()
  expect(actionsOf(LTE_NAME)).toEqual(['Customize'])

  act(() => updateState((s) => saveCustomizedProfile(s, LTE, customizedOf(lte.metrics + 2, 2))))

  const local = `${LTE_NAME} (Acme)`
  expect(cellsOf(rowOf(local))[0].textContent).toBe(`${local}extends ${LTE_NAME} · +2 metrics`)
  expect(cellsOf(rowOf(local))[1]).toHaveTextContent(/^Local$/)
  expect(actionsOf(local)).toEqual(['Edit', 'Reset to standard'])
  expect(rowOf(local).nextElementSibling).toBe(rowOf(LTE_NAME)) // the greyed Standard row
  expect(cellsOf(rowOf(LTE_NAME))[0].textContent).toBe(`${LTE_NAME}customized as ${local}`)

  await user.click(within(rowOf(local)).getByRole('button', { name: 'Reset to standard' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }))

  expect(getState().profiles.customized).toEqual({})
  expect(actionsOf(LTE_NAME)).toEqual(['Customize'])
  expect(bodyRows()).toHaveLength(31)
})

test('a Local profile with no device found', () => {
  discovered()
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  // Scanning 10.10.0.0/16 alone this time finds no Ruckus ICX switch.
  scanOnly('10.10.0.0/16')
  renderAt()

  // The customer's changes do not drop out of sight: the Local row is there with no device under it,
  // with its saved metrics, and can be edited and reset.
  const [, type, devices, metrics] = cellsOf(rowOf(RUCKUS_LOCAL))
  expect(type).toHaveTextContent(/^Local$/)
  expect(devices).toHaveTextContent(/^0 devices$/)
  expect(metrics).toHaveTextContent(/^114 · 4 custom$/)
  expect(actionsOf(RUCKUS_LOCAL)).toEqual(['Edit', 'Reset to standard'])
  // Only that profile is kept without a device, with the greyed row of the standard one it extends:
  // the others are listed for the devices they have.
  const withNoDevice = bodyRows().filter((row) => cellsOf(row)[2].textContent === '0 devices')
  expect(withNoDevice.map(nameOf)).toEqual([RUCKUS_LOCAL, RUCKUS_NAME])
})

test('the dialog has a danger Reset and a ghost Cancel', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  renderAt()

  await user.click(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' }))

  const dialog = screen.getByRole('dialog', { name: 'Reset Ruckus ICX switches (Acme)?' })
  expect(within(dialog).getByRole('button', { name: 'Reset' })).toHaveStyle({ background: 'var(--red)' })
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveStyle({ background: 'transparent' })
  // The window's own close box leaves things as they were too.
  await user.click(within(dialog).getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(getState().profiles.customized[RUCKUS]).toBeDefined()
})

test('the reset dialog closes from its backdrop', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => setOverride(saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)), RUCKUS, 'snmp', 120))
  const saved = getState()
  renderAt()

  await user.click(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' }))
  const dialog = screen.getByRole('dialog', { name: 'Reset Ruckus ICX switches (Acme)?' })
  // A click on the panel is not one outside it.
  await user.click(within(dialog).getByText('Your changes are removed from your account.'))
  expect(dialog).toBeInTheDocument()

  // The backdrop is the dialog's outer box. Clicking it answers no: nothing is reset.
  await user.click(dialog)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(getState().profiles).toEqual(saved.profiles)
  expect(getState().polling).toEqual(saved.polling)
  expect(cellsOf(rowOf(RUCKUS_LOCAL))[3]).toHaveTextContent(/^114 · 4 custom$/)
  expect(pollingOf(RUCKUS_LOCAL)).toHaveValue('120')
  expect(actionsOf(RUCKUS_LOCAL)).toEqual(['Edit', 'Reset to standard'])
})

test('the reset dialog takes focus and gives it back', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  renderAt()

  // From the keyboard: the row's button has the focus, and Enter opens the dialog.
  const reset = within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' })
  reset.focus()
  await user.keyboard('{Enter}')
  const dialog = screen.getByRole('dialog', { name: 'Reset Ruckus ICX switches (Acme)?' })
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

  await user.click(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('status')).toBeInTheDocument()

  await user.click(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' }))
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
