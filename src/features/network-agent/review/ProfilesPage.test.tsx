import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateAccount, updateSetup, updateState } from '../data/networkAgentStore'
import { advanceDiscovery, skipDiscovery, startDiscovery } from '../logic/discovery'
import { PING_ALWAYS_ON, setOverride } from '../logic/polling'
import { backPathFrom } from '../logic/profileEditor'
import { completeStep, setSetupMode, setupPath, startSetup } from '../logic/setup'
import { pickSetup, startNewSetup } from '../logic/setups'
import { advance } from '../logic/simulation'
import { connectInRegion, discovered as sampleDiscovered, filledSample } from '../logic/testStates'
import { SetupPage } from '../setup/SetupPage'
import { ProfilesPage } from './ProfilesPage'

beforeEach(() => localStorage.clear())

const EMPTY_MESSAGE = 'Profiles appear here after discovery matches your devices.'
const DEFAULTS = 'How every device is monitored, unless its profile says otherwise'
const DEFAULTS_SIMPLE = 'How every device is monitored'
const PROFILES = '/network-agent/profiles'

// What the editor sends the customer back with after a save.
const SAVED = 'Saved to your account'

// A demo in setup with the presenter's sample in step 2 and discovery started: it is running, and
// has found nothing yet.
function discovering() {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  updateState(startDiscovery)
}

// The same demo with discovery run to the end, so all 10,214 devices are found, and the 31 profiles
// the 9,870 the sample's rules leave use. A new setup is simple, so this is the simple one, which has no
// lists and no Customize, Edit or Reset to standard in its table; `discovered` is the advanced one.
function discoveredSimple() {
  discovering()
  updateState(skipDiscovery)
}

function discovered() {
  discoveredSimple()
  updateState((s) => setSetupMode(s, 'advanced'))
}

// The first tick of the ticker starts the walks, and a walk and a draft take four ticks each: after
// this many, every model discovery found is monitoring with its draft, so its Edit can be pressed.
const ALL_MONITORING = 9

// The discovered demo, and the ticks that build the three drafts.
function draftsBuilt() {
  discovered()
  for (let i = 0; i < ALL_MONITORING; i++) updateState(advance)
}

// A discovered demo with the saved step moved up to Review, as the four Continue buttons before it
// would leave it, so that Review and customize opens.
function atReview() {
  discovered()
  for (const step of ['install', 'monitor', 'discover', 'exclude'] as const) {
    updateState((s) => completeStep(s, step))
  }
}

// Where the router has taken the customer: the address with its query.
function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${pathname}${search}`}</p>
}

const where = () => screen.getByTestId('where').textContent

// The editor, as far as these tests go: a marker, and a Save that leads back the way the real
// editor's does, to the page it was opened from (see backPathFrom) with the notice.
function EditorStandIn() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const save = () => navigate(backPathFrom(params.get('back')), { state: { notice: SAVED } })
  return (
    <>
      <p>The editor</p>
      <button type="button" onClick={save}>Save</button>
    </>
  )
}

// The Profiles page at an address (a path, or a path with the state the router carries to it), with
// the setup steps and a stand-in for the editor at theirs, for the tests that leave the page. The notes
// are off unless the test is about them: their cards are long words that a query could match.
function renderAt(entry: string | Partial<Location> = PROFILES, { notes = false } = {}) {
  setNotesOn(notes)
  return render(
    <TestRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/network-agent/profiles" element={<ProfilesPage />} />
        <Route path="/network-agent/profiles/:profileId/edit" element={<EditorStandIn />} />
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
      </Routes>
      <Where />
    </TestRouter>,
  )
}

const profilesTable = () => screen.getByRole('table', { name: 'Profiles' })

// Whether `b` comes after `a` on the page.
const follows = (a: Element, b: Element) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING

// The three models that had no profile, whose drafts are the first profiles of the table.
const MODELS = ['RUCKUS ICX 8200-48PF', 'Northlink LTE-200', 'Voltrix PDU-24']

// The profiles of the table, in order: a row group each, after the header's.
const bodyRows = () => within(profilesTable()).getAllByRole('rowgroup').slice(1)

// The name of a profile of the table, which is the first line of its first cell.
const nameOf = (row: HTMLElement) => within(row).getAllByRole('cell')[0].firstElementChild?.textContent

// The profile of the table with this name.
function rowOf(name: string): HTMLElement {
  const row = bodyRows().find((r) => nameOf(r) === name)
  if (row === undefined) throw new Error(`The table has no profile ${name}`)
  return row
}

// The cards of the notes, as their names, in the order of their numbers.
const cardNames = () => screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))

// Until discovery is done there is nothing to show, while the scan runs as before it starts: the page is
// its empty state, with no defaults, no table and no Notes switch.
test('before discovery the Profiles page shows its empty state', () => {
  discovering()
  for (let i = 0; i < 20; i++) updateState(advanceDiscovery) // twenty ticks into the scan, models found
  renderAt()

  expect(screen.getByRole('heading', { level: 1, name: 'Profiles' })).toBeInTheDocument()
  expect(screen.getByText(EMPTY_MESSAGE)).toBeInTheDocument()
  // Setup is under way, so the way on leads back to it.
  expect(screen.getByRole('button', { name: 'Resume setup' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Back to setup' })).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: /^How every device is monitored/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Notes: / })).not.toBeInTheDocument()
})

// The page is step 5's screen: the title row with the Notes switch, then the same defaults and the same
// table, with no tabs and no list of models of its own.
test('shows the same defaults and table', () => {
  discovered()
  renderAt()

  // The title and the switch share the row at the top of the page.
  const title = screen.getByRole('heading', { level: 1, name: 'Profiles' })
  const notes = screen.getByRole('button', { name: 'Notes: Off' })
  expect(notes).toHaveAttribute('aria-pressed', 'false')
  expect(title.parentElement).toContainElement(notes)
  // Under the h1 the defaults' title is an h2, so the page goes down one level at a time.
  const defaults = screen.getByRole('heading', { level: 2, name: DEFAULTS })
  expect(screen.getByText(PING_ALWAYS_ON)).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'SNMP' })).toBeChecked()
  // The table of the 31 profiles in use, the drafts first, which are Local profiles.
  expect(bodyRows()).toHaveLength(31)
  expect(bodyRows().slice(0, 3).map(nameOf)).toEqual(MODELS)
  expect(within(rowOf(MODELS[0])).getAllByRole('cell')[1]).toHaveTextContent(/^Local$/)
  expect(follows(title, defaults)).toBeTruthy()
  expect(follows(defaults, profilesTable())).toBeTruthy()
  // No tabs, and no list of the models that had no profile: their drafts are rows like any other.
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Unrecognized devices' })).not.toBeInTheDocument()
  expect(screen.queryAllByRole('region')).toEqual([])

  // The offline count is on the page's panel too, with the line that says what it comes to.
  expect(screen.getByRole('combobox', { name: 'Missed pings before offline' })).toHaveDisplayValue('3 missed pings')
  expect(
    screen.getByText('About 3 min with Ping every 1 min. One answered ping brings it back online.'),
  ).toBeInTheDocument()

  // The names of the defaults' controls are theirs alone beside the lists of the rows. Ping has the
  // word and no box.
  expect(screen.queryByLabelText('Ping')).not.toBeInTheDocument()
  expect(screen.getByLabelText('SNMP')).toBe(screen.getByRole('checkbox', { name: 'SNMP' }))
  expect(screen.getByLabelText('Ping interval')).toBe(screen.getByRole('combobox', { name: 'Ping interval' }))
  expect(screen.getByLabelText('SNMP interval')).toBe(screen.getByRole('combobox', { name: 'SNMP interval' }))
  expect(screen.getAllByRole('combobox', { name: /^SNMP for / })).toHaveLength(31)
})

// A simple setup's page has the same defaults, the offline count included, over a table that says which
// profile each device got and has no lists, no Customize, Edit or Reset to standard, and no note on them.
test('in a simple setup it has the defaults and a table with no lists or customizing', () => {
  discoveredSimple()
  expect(getState().mode).toBe('simple')
  renderAt()

  const defaults = screen.getByRole('heading', { level: 2, name: DEFAULTS_SIMPLE })
  expect(screen.getByRole('checkbox', { name: 'SNMP' })).toBeChecked()
  expect(screen.getByRole('combobox', { name: 'Ping interval' })).toHaveDisplayValue('1 min')
  expect(screen.getByRole('combobox', { name: 'SNMP interval' })).toHaveDisplayValue('1 min')
  expect(screen.getByRole('combobox', { name: 'Missed pings before offline' })).toHaveDisplayValue('3 missed pings')
  expect(follows(defaults, profilesTable())).toBeTruthy()

  expect(bodyRows()).toHaveLength(31)
  expect(bodyRows().slice(0, 3).map(nameOf)).toEqual(MODELS)
  expect(within(profilesTable()).queryAllByRole('combobox')).toHaveLength(0)
  expect(screen.queryAllByRole('combobox', { name: /^(Ping|SNMP) for / })).toEqual([])
  for (const name of ['Customize', 'Edit', 'Reset to standard']) {
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  }
})

test('in a simple setup its notes leave out the one on Customize and Local profiles', () => {
  discoveredSimple()
  for (let i = 0; i < ALL_MONITORING; i++) updateState(advance)
  renderAt(PROFILES, { notes: true })

  expect(cardNames()).toContain('Note 5: Drafted profiles')
  expect(cardNames().join('\n')).not.toContain('Customize and Local profiles')
})

// The page's notes are in one layout with the title row, so that a note in the title row (the setup
// picker's) is numbered with the rest. jsdom does no layout and the layout counts a width it cannot
// measure as wide, so the cards are in its rail, numbered down the page from the defaults: theirs are 1
// to 4, and the table's follow.
test('numbers its notes from the defaults down, and its switch hides them', async () => {
  const user = userEvent.setup()
  draftsBuilt()
  renderAt(PROFILES, { notes: true })

  expect(cardNames()).toEqual([
    'Note 1: Ping and SNMP: one entity',
    'Note 2: Defaults and overrides',
    'Note 3: Ping always on',
    'Note 4: Offline after missed pings',
    'Note 5: Drafted profiles',
    'Note 6: Customize and Local profiles',
  ])
  // The layout's column, beside the rail, holds the title row, the defaults and the table.
  const column = screen.getByLabelText('Notes').previousElementSibling as HTMLElement
  expect(column).toContainElement(screen.getByRole('heading', { level: 1, name: 'Profiles' }))
  expect(column).toContainElement(screen.getByRole('heading', { level: 2, name: DEFAULTS }))
  expect(column).toContainElement(profilesTable())

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))

  expect(cardNames()).toEqual([])
  expect(screen.queryAllByRole('img', { name: /^Note \d+$/ })).toEqual([])
  expect(screen.getByRole('button', { name: 'Notes: Off' })).toHaveAttribute('aria-pressed', 'false')
})

test('links back to setup, under the h1, while setup is under way', async () => {
  const user = userEvent.setup()
  atReview()
  renderAt()

  const back = screen.getByRole('link', { name: 'Back to setup' })
  expect(back).toHaveAttribute('href', setupPath('review'))
  // A ghost button's look: an outline on the page, in the text colour.
  expect(back.style.background).toBe('transparent')
  expect(back).toHaveStyle({ color: 'var(--text)' })
  // Between the h1 and the defaults.
  expect(follows(screen.getByRole('heading', { level: 1 }), back)).toBeTruthy()
  expect(follows(back, screen.getByRole('heading', { level: 2, name: DEFAULTS }))).toBeTruthy()

  await user.click(back)

  expect(screen.getByRole('heading', { level: 2, name: 'Review and customize' })).toBeInTheDocument()
})

test('links back to the step that setup is saved on', () => {
  discovered()
  updateState((s) => ({ ...s, currentStep: 'discover' }))
  renderAt()

  expect(screen.getByRole('link', { name: 'Back to setup' })).toHaveAttribute('href', setupPath('discover'))
})

test('has no link back to setup once setup is over', () => {
  atReview()
  updateState((s) => ({ ...s, status: 'live' }))
  renderAt()

  expect(screen.getByRole('heading', { level: 1, name: 'Profiles' })).toBeInTheDocument()
  expect(bodyRows()).toHaveLength(31)
  expect(screen.queryByRole('link', { name: 'Back to setup' })).not.toBeInTheDocument()
})

// The editor leads back to the page it was opened from: the page itself, which has no tabs.
test('opens the editor and asks it to lead back to the page', async () => {
  const user = userEvent.setup()
  atReview()
  renderAt()

  await user.click(within(rowOf('Ruckus ICX switches')).getByRole('button', { name: 'Customize' }))

  expect(where()).toBe(`/network-agent/profiles/ruckus-icx/edit?back=${encodeURIComponent(PROFILES)}`)
  expect(screen.getByText('The editor')).toBeInTheDocument()
})

// There is no list of the models that had no profile: a draft is a row like any other, a Local
// profile, which opens in the editor once it is built, and the save leads back here with the notice.
test('Edit on a draft opens it in the editor, which leads back to the Profiles page', async () => {
  const user = userEvent.setup()
  draftsBuilt()
  renderAt()
  for (const name of MODELS) {
    expect(within(rowOf(name)).getAllByRole('cell')[1]).toHaveTextContent(/^Local$/)
    expect(within(rowOf(name)).getByRole('button', { name: 'Edit' })).toBeEnabled()
  }
  expect(screen.queryByRole('button', { name: 'View draft' })).not.toBeInTheDocument()

  await user.click(within(rowOf(MODELS[0])).getByRole('button', { name: 'Edit' }))

  expect(where()).toBe(`/network-agent/profiles/ruckus-icx-8200-48pf/edit?back=${encodeURIComponent(PROFILES)}`)
  expect(screen.getByText('The editor')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Save' }))

  expect(where()).toBe(PROFILES)
  expect(screen.getByRole('heading', { level: 1, name: 'Profiles' })).toBeInTheDocument()
  const [notice, ...more] = screen.getAllByRole('status')
  expect(more).toEqual([])
  expect(notice).toHaveTextContent(/^Saved to your account$/)
  expect(follows(notice, profilesTable())).toBeTruthy()
  expect(bodyRows()).toHaveLength(31)
})

// An editor opened before the tabs went can still lead back with ?tab=profiles, which the page takes no
// notice of: the notice shows once, over the table.
test('shows the notice from the editor once, over the table', () => {
  atReview()
  renderAt({ pathname: PROFILES, search: '?tab=profiles', state: { notice: SAVED } })

  const [notice, ...more] = screen.getAllByRole('status')
  expect(more).toEqual([])
  expect(notice).toHaveTextContent(/^Saved to your account$/)
  expect(follows(notice, profilesTable())).toBeTruthy()
  expect(bodyRows()).toHaveLength(31)
})

// Two setups, Production picked: its discovery is done and Poly VVX phones poll every 2 minutes by an
// override of their own, which the Lab has not set. The Lab's discovery is done too, unless `labDone` is
// false, when it has only been added.
const LAB = 'Acme Retail – Lab'
const advancedSample = () => setSetupMode(sampleDiscovered(), 'advanced')
function twoSetups({ labDone = true } = {}) {
  updateAccount((a) => pickSetup(startNewSetup(startNewSetup(a)), 'setup-1'))
  updateSetup('setup-1', (s) => ({
    ...setOverride(advancedSample(), 'poly-vvx', 'snmp', 120), id: s.id, name: s.name,
  }))
  if (labDone) updateSetup('setup-2', (s) => ({ ...advancedSample(), id: s.id, name: s.name }))
}

const setupList = () => screen.getByRole('combobox', { name: 'Setup' })
const polyList = () => screen.getByRole('combobox', { name: 'SNMP for Poly VVX phones' })

// The page shows the picked setup (useNetworkAgent), so the list in its title row is all it takes to
// switch: the overrides in the table are the other setup's, and the page stays where it is.
test("shows the picked setup's overrides, and switches with the picker", async () => {
  const user = userEvent.setup()
  twoSetups()
  renderAt()
  const title = screen.getByRole('heading', { level: 1, name: 'Profiles' })

  // The list and Add a setup are in the title row, before the Notes switch.
  expect(title.parentElement).toContainElement(setupList())
  expect(title.parentElement).toContainElement(screen.getByRole('button', { name: 'Add a setup' }))
  expect(setupList()).toHaveDisplayValue('Acme Retail – Production')
  expect(polyList()).toHaveDisplayValue('Every 2 min')

  await user.selectOptions(setupList(), LAB)

  expect(setupList()).toHaveDisplayValue(LAB)
  expect(polyList()).toHaveDisplayValue('Default')
  expect(where()).toBe(PROFILES)
})

// A setup that has not found its devices has nothing to show, so the page is its empty state, and the
// picker stays in its title row: the way back to the setup that has.
test("the empty state of a picked setup keeps the picker, to get back to one with profiles", async () => {
  const user = userEvent.setup()
  twoSetups({ labDone: false })
  updateAccount((a) => pickSetup(a, 'setup-2'))
  renderAt()

  expect(screen.getByText(EMPTY_MESSAGE)).toBeInTheDocument()
  expect(setupList()).toHaveDisplayValue(LAB)

  await user.selectOptions(setupList(), 'Acme Retail – Production')

  expect(screen.queryByText(EMPTY_MESSAGE)).not.toBeInTheDocument()
  expect(polyList()).toHaveDisplayValue('Every 2 min')
})

// The title row has the heading at the start and one group of controls at the far end: the row spreads
// them apart, and with no room beside the heading the group drops under it as one line. The group never
// wraps, so the picker, Add a setup and the Notes switch stay together whatever a setup is called.
const notesSwitch = () => screen.getByRole('button', { name: /^Notes: / })
const heading = () => screen.getByRole('heading', { level: 1, name: 'Profiles' })

test('the title row keeps the heading at the start and the picker, Add a setup and Notes at the far end', () => {
  twoSetups()
  renderAt()

  const row = heading().parentElement as HTMLElement
  const controls = row.lastElementChild as HTMLElement
  expect(row).toHaveStyle({ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between' })
  expect(row.firstElementChild).toBe(heading())
  expect(row.children).toHaveLength(2)
  expect(controls).toHaveStyle({ display: 'flex', flexWrap: 'nowrap' })
  expect(controls).toContainElement(setupList())
  expect(controls).toContainElement(screen.getByRole('button', { name: 'Add a setup' }))
  expect(controls).toContainElement(notesSwitch())
  // The picker comes before the switch, as on the Overview.
  expect(setupList().compareDocumentPosition(notesSwitch())).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
})

test('with one setup the title row is the heading and the Notes switch, at the far end', () => {
  discovered()
  renderAt()

  const row = heading().parentElement as HTMLElement
  expect(row).toHaveStyle({ display: 'flex', justifyContent: 'space-between' })
  expect(row.firstElementChild).toBe(heading())
  expect(row.lastElementChild).toContainElement(notesSwitch())
  expect(row.children).toHaveLength(2)
})

// The empty state's title row is the heading and, after it, the picker, which the heading's auto margin
// pushes to the far end of the row.
test("the empty state's title row has the heading first and the picker after it", () => {
  twoSetups({ labDone: false })
  updateAccount((a) => pickSetup(a, 'setup-2'))
  renderAt()

  const row = heading().parentElement as HTMLElement
  expect(screen.getByText(EMPTY_MESSAGE)).toBeInTheDocument()
  expect(row).toHaveStyle({ display: 'flex', flexWrap: 'wrap' })
  expect(row.firstElementChild).toBe(heading())
  expect(heading()).toHaveStyle({ marginRight: 'auto' })
  expect(row.lastElementChild).toContainElement(setupList())
  expect(row.children).toHaveLength(2)
})

test('with one setup the title row has neither the list nor Add a setup', () => {
  discovered()
  renderAt()

  expect(screen.queryByRole('combobox', { name: 'Setup' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add a setup' })).not.toBeInTheDocument()
})

// The picker's note is in the title row, in the page's layout: the first note on the page, and the
// defaults' and the table's are numbered after it.
test("the picker's note is Note 1 on Profiles", () => {
  twoSetups()
  renderAt(PROFILES, { notes: true })

  expect(cardNames()).toEqual([
    'Note 1: Setups',
    'Note 2: Ping and SNMP: one entity',
    'Note 3: Defaults and overrides',
    'Note 4: Ping always on',
    'Note 5: Offline after missed pings',
    'Note 6: Drafted profiles',
    'Note 7: Customize and Local profiles',
  ])
  const title = screen.getByRole('heading', { level: 1, name: 'Profiles' })
  expect(title.parentElement).toContainElement(screen.getByRole('img', { name: 'Note 1' }))
})
