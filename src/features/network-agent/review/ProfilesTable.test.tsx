import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateState } from '../data/networkAgentStore'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { draftedProfilePath } from '../logic/draftedProfile'
import { mergeDraftPr } from '../logic/drafts'
import { setTargetsText } from '../logic/monitor'
import { collectorPlan } from '../logic/plan'
import { setDefault, setOverride } from '../logic/polling'
import { saveCustomizedProfile } from '../logic/profileEditor'
import { profileRows } from '../logic/profiles'
import { setSetupMode, startSetup } from '../logic/setup'
import { advance } from '../logic/simulation'
import { connectInRegion, customizedOf, filledSample } from '../logic/testStates'
import { PollingDefaults } from './PollingDefaults'
import { ProfilesTable } from './ProfilesTable'

beforeEach(() => localStorage.clear())

const RUCKUS = 'ruckus-icx'
const POLY = 'poly-vvx'
const RUCKUS_NAME = 'Ruckus ICX switches'
const RUCKUS_LOCAL = 'Ruckus ICX switches (Acme)'
const POLY_NAME = 'Poly VVX phones'
const LTE_NAME = 'Northlink LTE-200'
const REVIEW = '/network-agent/setup/review'
const PROFILES = '/network-agent/profiles'

// The first tick of the ticker starts the walks, and a walk and a draft take four ticks each: after
// this many, every model discovery found is monitoring with its draft, and the draft's pull request
// is open.
const ALL_MONITORING = 9

// A demo with the presenter's sample in step 2 and discovery run to the end, so all 10,214 devices
// are found, and with them the 31 profiles in use (the cameras' is not one: the sample's rules exclude
// every camera). Then `ticks` ticks of the ticker. With none, the three drafts have not started, and
// their rows say they are being drafted. After ALL_MONITORING each row says it is proposed to the
// library and has Edit. A new setup is simple, so this is the simple one; `discovered` is the advanced
// one, where the table has its lists and its buttons.
function discoveredSimple(ticks = 0) {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  for (let i = 0; i < ticks; i++) updateState(advance)
}

function discovered(ticks = 0) {
  discoveredSimple(ticks)
  updateState((s) => setSetupMode(s, 'advanced'))
}

// A new scan of only these targets, run to the end, in place of the one before.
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
function Carried() {
  const { state } = useLocation()
  return <p data-testid="carried">{JSON.stringify(state)}</p>
}

const where = () => screen.getByTestId('where').textContent
const carried = () => screen.getByTestId('carried').textContent
// Where the editor was asked to send the customer back to, as the address says it.
const backOf = () => new URLSearchParams(where()?.split('?')[1]).get('back')

// The table, as a page that sends the editor back to `backTo` shows it. The notes are off: the tests
// that are not about them would otherwise find their cards, which are long text that a query could
// match.
function renderTable(backTo = REVIEW, entry: string | Partial<Location> = REVIEW) {
  setNotesOn(false)
  return render(
    <TestRouter initialEntries={[entry]}>
      <ProfilesTable backTo={backTo} />
      <Where />
      <Carried />
    </TestRouter>,
  )
}

const profilesTable = () => screen.getByRole('table', { name: 'Profiles' })

// The profiles of the table, in order. Each is a row group of its own, after the header's: a line with
// what the table says about the profile and, under it, a line with its lists and its buttons.
const bodyRows = () => within(profilesTable()).getAllByRole('rowgroup').slice(1)

// The cells of a profile: Profile, Type, Devices and Metrics on its first line, and on the second line,
// which a greyed profile has not, the one cell that holds its lists and its buttons.
const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell')

// A profile's lines.
const linesOf = (row: HTMLElement) => within(row).getAllByRole('row')

// The name a row gives its profile, which is the first line of its first cell.
const nameOf = (row: HTMLElement) => cellsOf(row)[0].firstElementChild?.textContent

// The row of one profile, found by its name.
function rowOf(name: string): HTMLElement {
  const row = bodyRows().find((r) => nameOf(r) === name)
  if (row === undefined) throw new Error(`The table has no row for ${name}`)
  return row
}

// A row's lists, named for its profile so that they stay apart from the defaults' own.
const pingOf = (name: string) => within(rowOf(name)).getByRole('combobox', { name: `Ping for ${name}` })
const snmpOf = (name: string) => within(rowOf(name)).getByRole('combobox', { name: `SNMP for ${name}` })

// The words on the options of a list, top to bottom.
const wordsOf = (list: HTMLElement) =>
  within(list).getAllByRole('option').map((option) => option.textContent)

// The buttons of a row, as the words on them.
const actionsOf = (name: string) =>
  within(rowOf(name)).queryAllByRole('button').map((button) => button.textContent)

// The lists of a row say what the logic says the row's Ping and SNMP cells say (profiles.ts): the same
// words, so what the table shows and what the logic reports can't drift apart.
function expectListsToSayWhatTheRowSays(name: string, profileId: string) {
  const row = profileRows(getState()).find((r) => r.id === profileId)
  expect(row).toBeDefined()
  expect(pingOf(name)).toHaveDisplayValue(row!.ping)
  expect(snmpOf(name)).toHaveDisplayValue(row!.snmp)
}

test('lists the profiles in use with type, devices and metrics', () => {
  discovered()
  renderTable()

  // A column for each thing the table says about a profile. What is set and done for it is on a line
  // of its own, under them.
  const headers = within(profilesTable()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual(['Profile', 'Type', 'Devices', 'Metrics'])

  // The three drafts are Local profiles, so they come first. The Standard profiles follow, the one used
  // by the most devices first.
  const rows = bodyRows()
  expect(rows).toHaveLength(31)
  expect(rows.slice(0, 5).map(nameOf)).toEqual([
    'RUCKUS ICX 8200-48PF', LTE_NAME, 'Voltrix PDU-24', POLY_NAME, 'Ruckus R-series access points',
  ])
  expect(rows.slice(0, 5).map((row) => cellsOf(row)[1].textContent)).toEqual([
    'Local', 'Local', 'Local', 'Standard', 'Standard',
  ])
  expect(cellsOf(rows[3])[2]).toHaveTextContent(/^5,030 devices$/)

  // A Standard row: the name with nothing under it, the type in a pill, the devices and the metrics it
  // ships with, Default for Ping and SNMP, and Customize to open it in the editor.
  const [profile, type, devices, metrics, controls] = cellsOf(rowOf(RUCKUS_NAME))
  expect(profile).toHaveTextContent(/^Ruckus ICX switches$/)
  expect(type).toHaveTextContent(/^Standard$/)
  expect(within(type).getByText('Standard').style.borderRadius).toBe('999px')
  expect(devices).toHaveTextContent(/^192 devices$/)
  expect(metrics).toHaveTextContent(/^110$/)
  expect(pingOf(RUCKUS_NAME)).toHaveDisplayValue('Default')
  expect(snmpOf(RUCKUS_NAME)).toHaveDisplayValue('Default')
  expect(actionsOf(RUCKUS_NAME)).toEqual(['Customize'])
  // The lists say which they are in words before them, as the headings of their columns did, and the
  // button comes after them.
  const inOrder = [
    within(controls).getByText('Ping'), pingOf(RUCKUS_NAME),
    within(controls).getByText('SNMP'), snmpOf(RUCKUS_NAME),
    within(controls).getByRole('button', { name: 'Customize' }),
  ]
  inOrder.slice(1).forEach((later, i) => {
    expect(inOrder[i].compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

// With the notes on, the column step 5 has is 583px wide at a 1280px window and 635px at 1366, and the
// table's box takes 2px of it for its border. So what is set and done for a profile is on a second line
// of its own, under the cells of the first, and the table scrolls sideways only below 520px: less than
// the column the notes leave at any width that has their rail (528px, at a layout 900px wide).
test('fits the column of step 5 with the notes on: the lists and the buttons have a line of their own', () => {
  discovered(ALL_MONITORING)
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  renderTable()

  expect(profilesTable().style.minWidth).toBe('520px')
  const widths = within(profilesTable()).getAllByRole('columnheader').map((header) => header.style.width)
  expect(widths).toEqual(['47%', '17%', '21%', '15%'])

  // Every profile that can be set has two lines: its words, and a line of a single cell as wide as the
  // table with its lists and its buttons. A greyed profile has its words alone.
  for (const row of bodyRows()) {
    const [first, second] = linesOf(row)
    expect(within(first).getAllByRole('cell')).toHaveLength(4)
    expect(within(first).queryAllByRole('combobox')).toHaveLength(0)
    expect(within(first).queryAllByRole('button')).toHaveLength(0)
    if (nameOf(row) === RUCKUS_NAME) {
      expect(linesOf(row)).toHaveLength(1)
      continue
    }
    expect(within(second).getAllByRole('cell')).toHaveLength(1)
    expect(within(second).getByRole('cell')).toHaveAttribute('colspan', '4')
    expect(within(second).getAllByRole('combobox')).toHaveLength(2)
  }
  expect(within(linesOf(rowOf(RUCKUS_LOCAL))[1]).getAllByRole('button').map((b) => b.textContent))
    .toEqual(['Edit', 'Reset to standard'])
})

test('a Standard profile used by one device says "1 device"', () => {
  // No profile has a single device in the full scan, so the scan is of one address: the Ruckus ICX
  // switch at 10.64.0.10.
  discovered()
  scanOnly('10.64.0.10')
  renderTable()

  expect(bodyRows()).toHaveLength(1)
  expect(cellsOf(rowOf(RUCKUS_NAME))[2]).toHaveTextContent(/^1 device$/)
})

test('a draft still being drafted is a Local row with its devices and lists, and nothing to edit', () => {
  discovered()
  renderTable()

  // Being drafted, a draft already has the devices that will use it, and Ping and SNMP can be set for
  // it. There is nothing to edit yet, but its screen can be viewed.
  const [profile, type, devices] = cellsOf(rowOf(LTE_NAME))
  expect(profile.textContent).toBe(`${LTE_NAME}being drafted from an SNMP walk`)
  expect(within(profile).getByText('being drafted from an SNMP walk').style.color).toBe('var(--muted)')
  expect(type).toHaveTextContent(/^Local$/)
  expect(devices).toHaveTextContent(/^30 devices$/)
  expect(pingOf(LTE_NAME)).toBeEnabled()
  expect(snmpOf(LTE_NAME)).toBeEnabled()
  expect(actionsOf(LTE_NAME)).toEqual(['View drafted profile'])
})

test('a draft that is in use says it is proposed to the library, and has Edit', () => {
  discovered(ALL_MONITORING)
  renderTable()

  expect(cellsOf(rowOf(LTE_NAME))[0].textContent)
    .toBe(`${LTE_NAME}drafted for you from an SNMP walk · proposed to New Relic's library`)
  expect(actionsOf(LTE_NAME)).toEqual(['View drafted profile', 'Edit'])
  // Every standard profile has Customize, the three drafts have Edit, and the drafts' screens have a button
  // of their own.
  const buttons = bodyRows().flatMap((row) => within(row).queryAllByRole('button').map((b) => b.textContent))
  expect(buttons.sort()).toEqual([
    ...Array(28).fill('Customize'), 'Edit', 'Edit', 'Edit',
    'View drafted profile', 'View drafted profile', 'View drafted profile',
  ])
})

test('an override changes the row and re-sizes the plan', async () => {
  const user = userEvent.setup()
  discovered()
  const before = collectorPlan(getState())
  renderTable()

  // Poly VVX phones are the busiest profile, 5,030 devices, and polled every minute like the rest.
  expect(snmpOf(POLY_NAME)).toHaveDisplayValue('Default')
  const shipped = cellsOf(rowOf(POLY_NAME))[3].textContent
  await user.selectOptions(snmpOf(POLY_NAME), 'Every 2 min')

  // The cell says so, and what is saved is the profile's own override, in seconds.
  expect(snmpOf(POLY_NAME)).toHaveDisplayValue('Every 2 min')
  expect(getState().polling.overrides).toEqual({ [POLY]: { snmp: 120 } })
  expectListsToSayWhatTheRowSays(POLY_NAME, POLY)

  // The plan is sized again from it. The same devices, but half the load of 5,030 of them is gone, so a
  // collector takes more of them.
  const after = collectorPlan(getState())
  expect(after).not.toBe(before)
  expect(after.devices).toBe(before.devices)
  expect(after.load).toBe(before.load - 5030 / 2)
  expect(after.capacity).toBeGreaterThan(before.capacity)

  // It is a setting of the row and not a change to the profile: Poly VVX phones are Standard still,
  // with the metrics they ship with, and nothing else moved.
  const [, type, , metrics] = cellsOf(rowOf(POLY_NAME))
  expect(type).toHaveTextContent(/^Standard$/)
  expect(metrics.textContent).toBe(shipped)
  expect(actionsOf(POLY_NAME)).toEqual(['Customize'])
  expect(snmpOf(RUCKUS_NAME)).toHaveDisplayValue('Default')
  expect(pingOf(POLY_NAME)).toHaveDisplayValue('Default')

  // Back to Default: the override is taken out and the plan is what it was.
  await user.selectOptions(snmpOf(POLY_NAME), 'Default')
  expect(getState().polling.overrides).toEqual({})
  expect(collectorPlan(getState()).load).toBe(before.load)
})

test("sets a row's Ping from the table, and Default gives it back", async () => {
  const user = userEvent.setup()
  discovered()
  renderTable()

  await user.selectOptions(pingOf(RUCKUS_NAME), 'Every 30 s')
  expect(pingOf(RUCKUS_NAME)).toHaveDisplayValue('Every 30 s')
  expect(snmpOf(RUCKUS_NAME)).toHaveDisplayValue('Default')
  expect(getState().polling.overrides).toEqual({ [RUCKUS]: { ping: 30 } })

  expectListsToSayWhatTheRowSays(RUCKUS_NAME, RUCKUS)

  await user.selectOptions(pingOf(RUCKUS_NAME), 'Default')
  expect(getState().polling.overrides).toEqual({})
})

test('SNMP off reads Off · Ping only', async () => {
  const user = userEvent.setup()
  discovered()
  const before = collectorPlan(getState())
  renderTable()

  // The lists: Default, the intervals of the kind, and for SNMP Off, which says that the devices are
  // only pinged. Ping has no Off, since it is always on, and goes down to every 10 s, which SNMP does not.
  expect(wordsOf(snmpOf(RUCKUS_NAME))).toEqual([
    'Default', 'Every 30 s', 'Every 1 min', 'Every 2 min', 'Every 5 min', 'Off · Ping only',
  ])
  expect(wordsOf(pingOf(RUCKUS_NAME))).toEqual([
    'Default', 'Every 10 s', 'Every 30 s', 'Every 1 min', 'Every 2 min', 'Every 5 min',
  ])

  await user.selectOptions(snmpOf(RUCKUS_NAME), 'Off · Ping only')

  expect(snmpOf(RUCKUS_NAME)).toHaveDisplayValue('Off · Ping only')
  expect(pingOf(RUCKUS_NAME)).toHaveDisplayValue('Default')
  expect(getState().polling.overrides).toEqual({ [RUCKUS]: { snmp: 'off' } })
  expectListsToSayWhatTheRowSays(RUCKUS_NAME, RUCKUS)
  // The profile's devices are pinged now and not polled, so they load the plan less.
  expect(collectorPlan(getState()).load).toBeLessThan(before.load)
})

// The names SNMP, Ping interval and SNMP interval are the defaults' own (Ping has the word and no box).
// The lists on the rows are named for their profiles, so a page with the defaults and the table has
// each of the three once.
test("the rows' lists are named for their profiles, apart from the defaults' own", () => {
  discovered()
  setNotesOn(false)
  render(
    <TestRouter>
      <PollingDefaults />
      <ProfilesTable backTo={REVIEW} />
    </TestRouter>,
  )

  // Ping has no box: only SNMP does, and the lists on the rows are not named Ping or SNMP alone.
  expect(screen.queryByLabelText('Ping')).not.toBeInTheDocument()
  expect(screen.getByLabelText('SNMP')).toBe(screen.getByRole('checkbox', { name: 'SNMP' }))
  expect(screen.getByLabelText('Ping interval')).toBe(screen.getByRole('combobox', { name: 'Ping interval' }))
  expect(screen.getByLabelText('SNMP interval')).toBe(screen.getByRole('combobox', { name: 'SNMP interval' }))

  // Each of the 31 rows has a list for each kind, with its profile's name.
  expect(screen.getAllByRole('combobox', { name: /^Ping for / })).toHaveLength(31)
  expect(screen.getAllByRole('combobox', { name: /^SNMP for / })).toHaveLength(31)
  expect(pingOf(POLY_NAME)).toBe(screen.getByLabelText(`Ping for ${POLY_NAME}`))
})

test('a customized profile shows its Local row and the greyed base row', () => {
  discovered()
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  renderTable()

  // The Local profile has the devices and the metrics the customer saved, the ones they added counted
  // apart under the total, and it can be edited and reset.
  const local = rowOf(RUCKUS_LOCAL)
  const [profile, type, devices, metrics] = cellsOf(local)
  expect(profile.textContent).toBe(`${RUCKUS_LOCAL}extends ${RUCKUS_NAME} · +4 metrics`)
  expect(type).toHaveTextContent(/^Local$/)
  expect(devices).toHaveTextContent(/^192 devices$/)
  expect(metrics.textContent).toBe('114+4 added')
  expect(within(metrics).getByText('+4 added').style.color).toBe('var(--muted)')
  expect(pingOf(RUCKUS_LOCAL)).toBeEnabled()
  expect(snmpOf(RUCKUS_LOCAL)).toBeEnabled()
  expect(actionsOf(RUCKUS_LOCAL)).toEqual(['Edit', 'Reset to standard'])

  // The standard profile is the row under it, greyed: no devices, and nothing to set or press, so it
  // is its line of words alone.
  const greyed = rowOf(RUCKUS_NAME)
  expect(local.nextElementSibling).toBe(greyed)
  expect(linesOf(greyed)).toHaveLength(1)
  const [greyProfile, greyType, greyDevices, greyMetrics] = cellsOf(greyed)
  expect(cellsOf(greyed)).toHaveLength(4)
  expect(greyProfile.textContent).toBe(`${RUCKUS_NAME}customized as ${RUCKUS_LOCAL}`)
  expect(greyType).toHaveTextContent(/^Standard$/)
  expect(greyDevices).toHaveTextContent(/^0 devices$/)
  expect(greyMetrics).toHaveTextContent(/^110$/)
  expect(within(greyed).queryAllByRole('combobox')).toHaveLength(0)
  expect(actionsOf(RUCKUS_NAME)).toEqual([])
  expect(greyed.style.opacity).toBe('0.55')
  expect(greyed.style.color).toBe('var(--muted)')
  expect(local.style.opacity).toBe('')
  expect(bodyRows()).toHaveLength(32)
})

// The Local row keeps the profile's id and the greyed row has one of its own, so what a row does it
// does for its own profile: the buttons of the Local row are described by its name, and not by the
// greyed row's, and the lists save to the profile the Local row stands for.
test("each row's controls are its own, as the Local row and the greyed one are neighbours", async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  renderTable()

  const edit = within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Edit' })
  expect(edit).toHaveAccessibleDescription(RUCKUS_LOCAL)
  expect(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' }))
    .toHaveAccessibleDescription(RUCKUS_LOCAL)
  expect(screen.queryByRole('combobox', { name: `SNMP for ${RUCKUS_NAME}` })).not.toBeInTheDocument()

  await user.selectOptions(snmpOf(RUCKUS_LOCAL), 'Every 2 min')
  expect(getState().polling.overrides).toEqual({ [RUCKUS]: { snmp: 120 } })
  expect(snmpOf(RUCKUS_LOCAL)).toHaveDisplayValue('Every 2 min')
})

test('Reset to standard moves the devices back', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => setOverride(saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)), RUCKUS, 'snmp', 120))
  renderTable()

  // The dialog asks first. Cancel leaves the profile as it was.
  await user.click(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' }))
  const dialog = screen.getByRole('dialog', { name: 'Reset Ruckus ICX switches (Acme)?' })
  expect(within(dialog).getByText('Your changes are removed from your account.')).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(getState().profiles.customized[RUCKUS]).toBeDefined()
  expect(bodyRows()).toHaveLength(32)

  // Reset removes the copy from the account: the Local row and the greyed one go, and the Standard
  // profile has its devices and the metrics it ships with again.
  await user.click(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(getState().profiles.customized).toEqual({})
  expect(bodyRows()).toHaveLength(31)
  expect(screen.queryByText(RUCKUS_LOCAL)).not.toBeInTheDocument()
  const [profile, type, devices, metrics] = cellsOf(rowOf(RUCKUS_NAME))
  expect(profile).toHaveTextContent(/^Ruckus ICX switches$/)
  expect(type).toHaveTextContent(/^Standard$/)
  expect(devices).toHaveTextContent(/^192 devices$/)
  expect(metrics).toHaveTextContent(/^110$/)
  expect(actionsOf(RUCKUS_NAME)).toEqual(['Customize'])

  // The interval set for the profile is a setting of its row and not a part of the copy: it stays.
  expect(getState().polling.overrides).toEqual({ [RUCKUS]: { snmp: 120 } })
  expect(snmpOf(RUCKUS_NAME)).toHaveDisplayValue('Every 2 min')
})

test("Ping is never off for a row, whatever its SNMP is", async () => {
  const user = userEvent.setup()
  discovered()
  renderTable()

  // No row's Ping list offers Off, and SNMP's list still does, for a row with a Ping interval of its own
  // as for any other.
  await user.selectOptions(pingOf(RUCKUS_NAME), 'Every 30 s')
  expect(wordsOf(pingOf(RUCKUS_NAME))).not.toContain('Off')
  expect(wordsOf(pingOf(POLY_NAME))).not.toContain('Off')
  expect(wordsOf(snmpOf(RUCKUS_NAME))).toContain('Off · Ping only')
  expect(wordsOf(snmpOf(POLY_NAME))).toContain('Off · Ping only')

  // With SNMP off for a row its Ping list is the same, and its interval still changes.
  await user.selectOptions(snmpOf(RUCKUS_NAME), 'Off · Ping only')
  expect(wordsOf(pingOf(RUCKUS_NAME))).toEqual([
    'Default', 'Every 10 s', 'Every 30 s', 'Every 1 min', 'Every 2 min', 'Every 5 min',
  ])
  await user.selectOptions(pingOf(RUCKUS_NAME), 'Every 10 s')
  expect(getState().polling.overrides).toEqual({ [RUCKUS]: { ping: 10, snmp: 'off' } })
  expectListsToSayWhatTheRowSays(RUCKUS_NAME, RUCKUS)
})

test('a row keeps the Ping interval it has, though SNMP has since gone off by default', () => {
  discovered()
  updateState((s) => setOverride(s, RUCKUS, 'ping', 30))
  updateState((s) => setDefault(s, 'snmp', { on: false, seconds: 60 }))
  renderTable()

  // Ruckus still says what the customer set, and a row that follows the defaults has SNMP off already,
  // and Ping with no Off.
  expect(pingOf(RUCKUS_NAME)).toHaveDisplayValue('Every 30 s')
  expect(wordsOf(pingOf(POLY_NAME))).not.toContain('Off')
  expect(wordsOf(snmpOf(POLY_NAME))).toContain('Off · Ping only')
})

// The table inside the notes layout that numbers its pins, with the notes on. jsdom does no layout,
// and the layout counts a width it cannot measure as wide, so the cards are listed in its rail. The
// pins are found by their names ("Note 1") and the cards by their labels ("Note 1: Drafted profiles").
function renderNoted() {
  setNotesOn(true)
  return render(
    <TestRouter>
      <NotesLayout><ProfilesTable backTo={REVIEW} /></NotesLayout>
    </TestRouter>,
  )
}

const pin = (n: number) => screen.getByRole('img', { name: `Note ${n}` })
const cardNames = () =>
  screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))

// A note can't go inside a cell: on a narrow page its card would go under the pin, in the cell. So
// the note on Customize and Edit is round the table and the one on drafts is on the line above it.
test('pins the customize and drafts notes', () => {
  discovered()
  renderNoted()

  // The line above the table comes first in the page, then the table.
  expect(cardNames()).toEqual([
    'Note 1: Drafted profiles',
    'Note 2: Customize and Local profiles',
  ])

  // The drafts note is on the line above the table, with its pin right after the words.
  const line = screen.getByText('Every profile in use').parentElement!
  expect(line).toContainElement(pin(1))
  expect(line).not.toContainElement(profilesTable())
  expect(line.compareDocumentPosition(profilesTable()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  // The customize note is round the whole table, whose rows it describes.
  const box = profilesTable().parentElement!.parentElement!
  expect(box).toContainElement(pin(2))
  expect(box).toContainElement(screen.getAllByRole('button', { name: 'Customize' })[0])
  expect(box).not.toContainElement(pin(1))

  // Neither pin is in a cell.
  expect(pin(1).closest('td, th')).toBeNull()
  expect(pin(2).closest('td, th')).toBeNull()
})

test('has no note on drafts when no profile in use is one', () => {
  discovered()
  scanOnly('10.64.0.10')
  renderNoted()

  expect(cardNames()).toEqual(['Note 1: Customize and Local profiles'])
  expect(screen.queryByRole('img', { name: 'Note 2' })).not.toBeInTheDocument()
})

test('with the notes off the table has no pin and no card', () => {
  discovered()
  renderNoted()
  expect(cardNames()).toHaveLength(2)

  // Turned off, they go; the table is the same.
  act(() => setNotesOn(false))
  expect(screen.queryAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(0)
  expect(cardNames()).toEqual([])
  expect(bodyRows()).toHaveLength(31)
})

// The two pages the table is on: step 5, and the Profiles page. The editor is told to lead back to
// the page the table is on, as it was given.
test.each([REVIEW, PROFILES])('Customize opens the editor, and Back leads to the page it was opened from: %s', async (page) => {
  const user = userEvent.setup()
  discovered()
  renderTable(page, page)

  await user.click(within(rowOf(RUCKUS_NAME)).getByRole('button', { name: 'Customize' }))

  expect(where()).toMatch(/^\/network-agent\/profiles\/ruckus-icx\/edit\?back=/)
  expect(backOf()).toBe(page)
})

// Every standard profile has Customize, not only the Ruckus ICX switches, and it opens the editor for that
// profile. What is saved comes back as that profile's Local row, with Edit and Reset to standard.
test.each([[POLY_NAME, POLY], ['Cisco ASA firewalls', 'cisco-asa']])('Customize on %s opens the editor for it', async (name, id) => {
  const user = userEvent.setup()
  discovered()
  renderTable()

  expect(actionsOf(name)).toEqual(['Customize'])
  await user.click(within(rowOf(name)).getByRole('button', { name: 'Customize' }))

  expect(where()).toMatch(new RegExp(`^/network-agent/profiles/${id}/edit\\?back=`))
  expect(backOf()).toBe(REVIEW)
})

test("a customized profile other than Ruckus is a Local row with Edit and Reset to standard, and Reset gives it back", async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => saveCustomizedProfile(s, POLY, customizedOf(80, 3)))
  renderTable()

  const local = `${POLY_NAME} (Acme)`
  expect(cellsOf(rowOf(local))[1]).toHaveTextContent(/^Local$/)
  expect(cellsOf(rowOf(local))[3]).toHaveTextContent(/^80\+3 added$/)
  expect(actionsOf(local)).toEqual(['Edit', 'Reset to standard'])
  // The standard row stays under it, greyed, with nothing to press.
  expect(actionsOf(POLY_NAME)).toEqual([])

  await user.click(within(rowOf(local)).getByRole('button', { name: 'Reset to standard' }))
  await user.click(screen.getByRole('button', { name: 'Reset' }))
  expect(getState().profiles.customized).toEqual({})
  expect(actionsOf(POLY_NAME)).toEqual(['Customize'])
})

test('Edit on a draft opens it in the editor', async () => {
  const user = userEvent.setup()
  discovered(ALL_MONITORING)
  renderTable()

  await user.click(within(rowOf(LTE_NAME)).getByRole('button', { name: 'Edit' }))

  expect(where()).toMatch(/^\/network-agent\/profiles\/northlink-lte-200\/edit\?back=/)
  expect(backOf()).toBe(REVIEW)
})

test('Edit on a Local row opens the profile by its own id, not the greyed row\'s', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  renderTable()

  await user.click(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Edit' }))

  expect(where()).toMatch(/^\/network-agent\/profiles\/ruckus-icx\/edit\?back=/)
})

// The drafted profile's screen opens from a draft's row, whatever the draft's stage, on step 5 and on
// the Profiles page, and leads back to the page it was opened from.
const VIEW = 'View drafted profile'
const LTE_ID = 'northlink-lte-200'

test.each([REVIEW, PROFILES])("a drafted profile's row opens its screen, with the way back to the table's page: %s", async (page) => {
  const user = userEvent.setup()
  discovered()
  renderTable(page, page)

  // Being drafted, the row has the button alone; once the draft is in use it is first, before Edit,
  // and described by the row's name.
  expect(actionsOf(LTE_NAME)).toEqual([VIEW])
  act(() => { for (let i = 0; i < ALL_MONITORING; i++) updateState(advance) })
  expect(actionsOf(LTE_NAME)).toEqual([VIEW, 'Edit'])
  const button = within(rowOf(LTE_NAME)).getByRole('button', { name: VIEW })
  expect(button).toHaveAccessibleDescription(LTE_NAME)

  await user.click(button)

  expect(where()).toBe(draftedProfilePath(LTE_ID, page))
  expect(backOf()).toBe(page)
})

test('a merged draft keeps it; a library profile and a greyed row have none', () => {
  discovered(ALL_MONITORING)
  // The Northlink draft merges as it was, so it is a Standard profile now; the Ruckus 8200 draft was
  // changed first, so it stays Local; the Ruckus ICX switches are customized, a library profile with a
  // greyed row under its Local one.
  updateState((s) => saveCustomizedProfile(s, 'ruckus-icx-8200-48pf', customizedOf(112, 2)))
  updateState((s) => mergeDraftPr(s, LTE_ID))
  updateState((s) => mergeDraftPr(s, 'ruckus-icx-8200-48pf'))
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  renderTable()

  expect(cellsOf(rowOf(LTE_NAME))[1]).toHaveTextContent(/^Standard$/)
  expect(actionsOf(LTE_NAME)).toEqual([VIEW, 'Customize'])
  expect(cellsOf(rowOf('RUCKUS ICX 8200-48PF'))[1]).toHaveTextContent(/^Local$/)
  expect(actionsOf('RUCKUS ICX 8200-48PF')).toEqual([VIEW, 'Edit'])
  expect(actionsOf(POLY_NAME)).toEqual(['Customize'])
  expect(actionsOf(RUCKUS_LOCAL)).toEqual(['Edit', 'Reset to standard'])
  expect(actionsOf(RUCKUS_NAME)).toEqual([])
})

test('a customized merged draft has the button on its Local row, and its greyed row none', () => {
  discovered(ALL_MONITORING)
  updateState((s) => mergeDraftPr(s, LTE_ID))
  updateState((s) => saveCustomizedProfile(s, LTE_ID, customizedOf(37, 2)))
  renderTable()

  expect(actionsOf(`${LTE_NAME} (Acme)`)).toEqual([VIEW, 'Edit', 'Reset to standard'])
  expect(actionsOf(LTE_NAME)).toEqual([])
})

const SAVED = { pathname: REVIEW, state: { notice: 'Saved to your account' } }

test('shows the notice the editor sent back once, above the table', async () => {
  const user = userEvent.setup()
  discovered()
  renderTable(REVIEW, SAVED)

  // It shows over the table, and the history entry no longer holds it, so a reload, or Back to the
  // entry, would not bring it back. The address is as it was.
  const notice = screen.getByRole('status')
  expect(notice).toHaveTextContent(/^Saved to your account$/)
  expect(notice.style.color).toBe('var(--green)')
  expect(notice.compareDocumentPosition(profilesTable()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(carried()).toBe('null')
  expect(where()).toBe(REVIEW)

  // Changing an interval is the customer moving on: the notice is gone.
  await user.selectOptions(snmpOf(RUCKUS_NAME), 'Every 2 min')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('the notice goes when a reset is confirmed, and stays when it is cancelled', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  renderTable(REVIEW, SAVED)

  await user.click(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('status')).toBeInTheDocument()

  await user.click(within(rowOf(RUCKUS_LOCAL)).getByRole('button', { name: 'Reset to standard' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('has no notice unless the router carries one as text', () => {
  discovered()
  const { unmount } = renderTable()
  expect(profilesTable()).toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  unmount()

  renderTable(PROFILES, { pathname: PROFILES, state: { notice: 42 } })
  expect(profilesTable()).toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('says so when no profile is in use yet', () => {
  renderTable()

  expect(screen.getByText('No profiles in use yet.')).toBeInTheDocument()
  expect(screen.queryByRole('table', { name: 'Profiles' })).not.toBeInTheDocument()
})

// Step 5 in a simple setup (spec §10): what a simple setup does not have is not shown, not even folded
// away. A new setup is simple, so these tests leave the mode as `discoveredSimple` has it. A simple
// setup can still have a Local profile made by customizing, from when it was advanced or from another
// setup, so each of these adds one (the Ruckus ICX switches'), lets every draft come into use and merges
// the Northlink draft, so that a standard profile that can be customized is in the table too.
const CUSTOMIZING = ['Customize', 'Edit', 'Reset to standard']
const DRAFT_NAMES = ['RUCKUS ICX 8200-48PF', LTE_NAME, 'Voltrix PDU-24']

function simpleWithLocalProfile() {
  discoveredSimple(ALL_MONITORING)
  updateState((s) => saveCustomizedProfile(s, RUCKUS, customizedOf(114, 4)))
  updateState((s) => mergeDraftPr(s, LTE_ID))
  expect(getState().mode).toBe('simple')
}

// Every button in the table's rows, as the words on it, once each.
const buttonWords = () => [...new Set(
  bodyRows().flatMap((row) => within(row).queryAllByRole('button').map((button) => button.textContent)),
)].sort()

test('a simple setup has no Customize, Edit or Reset to standard, and no Ping or SNMP list', () => {
  simpleWithLocalProfile()
  renderTable()

  for (const name of CUSTOMIZING) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  expect(buttonWords()).toEqual(['View drafted profile'])
  // The lists, with the words before them and the Default they start at, are not in the table.
  expect(within(profilesTable()).queryAllByRole('combobox')).toHaveLength(0)
  for (const words of ['Ping', 'SNMP', 'Default']) {
    expect(within(profilesTable()).queryByText(words)).not.toBeInTheDocument()
  }
  // Which profile each device got is still the table's: the same 32 rows as the advanced one has.
  expect(bodyRows()).toHaveLength(32)
  expect(cellsOf(rowOf(POLY_NAME))[2]).toHaveTextContent(/^5,030 devices$/)
})

test("the same table in an advanced setup has the buttons and the lists a simple one hasn't", () => {
  simpleWithLocalProfile()
  updateState((s) => setSetupMode(s, 'advanced'))
  renderTable()

  expect(buttonWords()).toEqual(['Customize', 'Edit', 'Reset to standard', 'View drafted profile'])
  expect(actionsOf(RUCKUS_LOCAL)).toEqual(['Edit', 'Reset to standard'])
  expect(actionsOf(LTE_NAME)).toEqual([VIEW, 'Customize'])
  expect(pingOf(POLY_NAME)).toHaveDisplayValue('Default')
  expect(snmpOf(POLY_NAME)).toHaveDisplayValue('Default')
  expect(within(profilesTable()).getAllByRole('combobox')).toHaveLength(2 * 31)
  expect(bodyRows()).toHaveLength(32)
})

// A row keeps a second line only for View drafted profile, so the three drafts have two lines and every
// other profile one, as a greyed row has.
test('in a simple setup a row has a second line only for View drafted profile', () => {
  simpleWithLocalProfile()
  renderTable()

  for (const row of bodyRows()) {
    const name = nameOf(row) as string
    if (DRAFT_NAMES.includes(name)) {
      expect(linesOf(row)).toHaveLength(2)
      expect(within(linesOf(row)[1]).getAllByRole('button').map((b) => b.textContent)).toEqual(['View drafted profile'])
    } else {
      expect(linesOf(row)).toHaveLength(1)
    }
    expect(within(linesOf(row)[0]).queryAllByRole('button')).toHaveLength(0)
  }
})

// A Local profile made by customizing shows read-only in a simple setup: its row as an advanced setup
// draws it, with Edit and Reset to standard gone, over the greyed row of the profile it extends.
test('in a simple setup a Local profile made by customizing shows read-only', () => {
  simpleWithLocalProfile()
  renderTable()

  const local = rowOf(RUCKUS_LOCAL)
  const [profile, type, devices, metrics] = cellsOf(local)
  expect(profile.textContent).toBe(`${RUCKUS_LOCAL}extends ${RUCKUS_NAME} · +4 metrics`)
  expect(type).toHaveTextContent(/^Local$/)
  expect(devices).toHaveTextContent(/^192 devices$/)
  expect(metrics.textContent).toBe('114+4 added')
  expect(linesOf(local)).toHaveLength(1)
  expect(within(local).queryAllByRole('button')).toHaveLength(0)
  expect(within(local).queryAllByRole('combobox')).toHaveLength(0)
  expect(local.nextElementSibling).toBe(rowOf(RUCKUS_NAME))
  expect(rowOf(RUCKUS_NAME).style.opacity).toBe('0.55')
})

// The draft of pull request #482 (the Ruckus ICX 8200-48PF's) keeps its way to the drafted profile
// screen: the screen is in both kinds of setup, and only its Edit goes.
test.each([REVIEW, PROFILES])("in a simple setup the draft of pull request #482 still opens its screen: %s", async (page) => {
  const user = userEvent.setup()
  discoveredSimple(ALL_MONITORING)
  renderTable(page, page)

  expect(getState().mode).toBe('simple')
  expect(actionsOf('RUCKUS ICX 8200-48PF')).toEqual([VIEW])
  const button = within(rowOf('RUCKUS ICX 8200-48PF')).getByRole('button', { name: VIEW })
  expect(button).toHaveAccessibleDescription('RUCKUS ICX 8200-48PF')

  await user.click(button)

  expect(where()).toBe(draftedProfilePath('ruckus-icx-8200-48pf', page))
  expect(backOf()).toBe(page)
})

test("in a simple setup a draft still being drafted has View drafted profile and its words alone", () => {
  discoveredSimple()
  renderTable()

  expect(cellsOf(rowOf(LTE_NAME))[0].textContent).toBe(`${LTE_NAME}being drafted from an SNMP walk`)
  expect(actionsOf(LTE_NAME)).toEqual([VIEW])
  expect(within(rowOf(LTE_NAME)).queryAllByRole('combobox')).toHaveLength(0)
})

test('a simple setup pins the drafts note and not the customize one', () => {
  simpleWithLocalProfile()
  renderNoted()

  expect(cardNames()).toEqual(['Note 1: Drafted profiles'])
  expect(screen.queryByRole('img', { name: 'Note 2' })).not.toBeInTheDocument()
})
