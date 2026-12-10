import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getAccount, getState, updateAccount, updateSetup, updateState } from '../data/networkAgentStore'
import { advanceDiscovery, skipDiscovery, startDiscovery } from '../logic/discovery'
import { excludeDevices } from '../logic/exclusions'
import { setTargetsText } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { pickSetup } from '../logic/setups'
import { alsoMonitoredBy } from '../logic/sharedDevices'
import { connectInRegion, filledSample, labLive, liveOver } from '../logic/testStates'
import { StepExclude } from './StepExclude'

// Notes are on until someone turns them off, and their cards say some of the words the other tests look for,
// so those tests start with them off. The notes tests turn them on, in renderNoted.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

const LEAD =
  "Exclude what you don't want monitored. Excluded devices stay excluded in later discoveries."
// The count line, with the devices that answer SNMP and those that answer only ping, and under it the
// line of what is monitored and what is excluded, which says so of ping only when any device is.
const FOUND_LINE = 'Discovery found 10,756 devices · 10,214 answer SNMP · 542 answer ping only'
const COUNT_LINE = '9,870 to monitor · 344 excluded'
// The count line is made of spans, one for each count, so a count is never parted from what it counts. It is
// found by its whole text.
const foundLine = (text = FOUND_LINE) =>
  screen.getByText((_, element) => element?.textContent === text)
const NOT_FOUND = "Discovery hasn't found any devices yet."
const APPLIES = 'Applies as devices are found'
// What step 4's card says of step 2's IP exclusion in the sample, once discovery is done and before.
const ALSO_EXCLUDED = 'Also excluded: 64 devices in 10.10.30.0/24, set in step 2.'
const ALSO_EXCLUDED_UNCOUNTED = 'Also excluded: devices in 10.10.30.0/24, set in step 2.'
// What the line under the count line says of Production alone (its 2 routers polled from outside),
// of Production with the Lab (the Lab's 4 core switches too), and of the Lab (those 4).
const PRODUCTION_SHARED =
  '2 devices are also monitored by another agent · their data is sent once by each'
const WITH_LAB_SHARED =
  '6 devices are also monitored by another agent · their data is sent once by each'
const LAB_SHARED =
  '4 devices are also monitored by another agent · their data is sent once by each'
const ROUTER_1 = 'NY-NYC-HQ01-RTR1'
const ROUTER_2 = 'NY-NYC-HQ01-RTR2'
// The first of the 38 devices that the sample's rule "hostname contains printer" excludes.
const PRINTER = 'printer-hq-01'

// The presenter's sample in step 2, before discovery has started.
function sampled() {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
}

// The sample with discovery run to the end, so all 10,214 devices are found, 344 of them excluded
// by the sample's three rules.
function discovered() {
  sampled()
  updateState(startDiscovery)
  updateState(skipDiscovery)
}

function renderStep(onContinue: () => void = () => {}, onBack: () => void = () => {}) {
  return render(<StepExclude onBack={onBack} onContinue={onContinue} />)
}

type User = ReturnType<typeof userEvent.setup>

// Text goes in by pasting, so a longer value lands in the field in one go. What was in the field
// goes first, and an empty text leaves the field empty.
async function enter(user: User, field: HTMLElement, text: string) {
  await user.clear(field)
  if (text === '') return
  await user.click(field)
  await user.paste(text)
}

const rulesCard = () =>
  screen.getByRole('heading', { level: 3, name: 'Exclusion rules' }).closest('section') as HTMLElement
const ruleLines = () =>
  within(rulesCard()).getAllByRole('listitem').map((item) => item.querySelector('span')?.textContent)
const box = (hostname: string) => screen.getByRole('checkbox', { name: `Select ${hostname}` })
const press = (name: string) => screen.getByRole('button', { name })
const search = () => screen.getByLabelText('Search devices')
const rangeBox = () => screen.getByLabelText('Select by range')

// Whether `later` comes after `earlier` in the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

test('opens with its heading and the lead that says what excluding does', () => {
  discovered()
  renderStep()

  expect(screen.getByRole('heading', { level: 2, name: 'Exclude devices' })).toBeInTheDocument()
  expect(screen.getByText(LEAD)).toHaveStyle({ color: 'var(--muted)' })
})

test('shows the count line, the rules and the devices', () => {
  discovered()
  renderStep()

  // The rules are the card's two, each with the devices it excludes, and under them one line for the
  // range of step 2, as the card of step 2 shows it: 38 + 242 + 64 are the 344.
  expect(foundLine()).toBeInTheDocument()
  expect(screen.getByText(COUNT_LINE)).toBeInTheDocument()
  expect(ruleLines()).toEqual([
    'Hostname contains printer · removes 38 devices',
    'MAC vendor Axis Communications · removes 242 devices',
  ])
  expect(within(rulesCard()).getByText(ALSO_EXCLUDED)).toBeInTheDocument()

  // The devices found are the table's rows, 50 to a page in the order they were found, with the
  // search and the range above.
  const table = screen.getByRole('table', { name: 'Devices found' })
  const [, body] = within(table).getAllByRole('rowgroup')
  const rows = within(body).getAllByRole('row')
  expect(rows).toHaveLength(50)
  expect(within(rows[0]).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
    '', ROUTER_1, '10.10.24.1', 'Cisco ISR4451-X', 'SNMPv3 user nr-poller', 'SNMP and ping',
  ])
  // The 542 devices that answer only ping follow the 10,214 that answer SNMP.
  expect(screen.getByText('Showing 1–50 of 10,756')).toBeInTheDocument()
  expect(search()).toBeInTheDocument()
  expect(rangeBox()).toBeInTheDocument()
})

// Top to bottom: the heading and the lead, the count line, the rules, the table under a heading of its
// own, and the footer last.
test('puts the count line over the rules, the table under them and the footer last', () => {
  discovered()
  renderStep()

  const order = [
    screen.getByRole('heading', { level: 2, name: 'Exclude devices' }),
    screen.getByText(LEAD),
    foundLine(),
    screen.getByText(COUNT_LINE),
    rulesCard(),
    screen.getByRole('heading', { level: 3, name: 'Devices found' }),
    screen.getByRole('table', { name: 'Devices found' }),
    press('Back'),
    press('Continue'),
  ]
  order.slice(1).forEach((element, i) => expect(follows(order[i], element)).toBe(true))
})

// The heading and the table are about the same list, so the table takes its name from the heading.
// A label of the table's own, in the same words, would be read out as a second landmark alike.
test('names the table by the heading over it, not by a label of its own', () => {
  discovered()
  renderStep()

  const heading = screen.getByRole('heading', { level: 3, name: 'Devices found' })
  const table = screen.getByRole('table', { name: 'Devices found' })
  expect(heading.id).not.toBe('')
  expect(table).toHaveAttribute('aria-labelledby', heading.id)
  expect(table).not.toHaveAttribute('aria-label')
})

// The two lines of counts, in the element that holds them.
const countRegion = () => foundLine().closest('[aria-live]') as HTMLElement

// The first line names the devices that answer SNMP and those that answer only ping, which add up to the
// devices found. The second says what is monitored and what is excluded, and names the monitored
// devices that are ping only once there are any.
test('the count line names the devices that answer only ping', () => {
  discovered()
  renderStep()
  expect(foundLine('Discovery found 10,756 devices · 10,214 answer SNMP · 542 answer ping only'))
    .toBeInTheDocument()
  expect(screen.queryByText(/to monitor · \d[\d,]* excluded · /)).not.toBeInTheDocument()
})

// A count keeps its words together, so the line breaks only at a " · " and a number is never parted from
// what it counts, as the notes on make the line too long for one row at 1280px.
test('each count of the count line keeps its words together', () => {
  discovered()
  renderStep()
  for (const count of ['Discovery found 10,756 devices', '10,214 answer SNMP', '542 answer ping only']) {
    expect(screen.getByText(count)).toHaveStyle({ whiteSpace: 'nowrap' })
  }
})

test('the count lines follow devices moved to ping only, and chosen from those that answer only ping', async () => {
  const user = userEvent.setup()
  discovered()
  renderStep()

  // Two devices moved to ping only are still monitored: they are in the 9,870, and named after.
  await user.click(box(ROUTER_1))
  await user.click(box(ROUTER_2))
  await user.click(press('Ping only 2 selected'))
  expect(foundLine()).toBeInTheDocument()
  expect(screen.getByText('9,870 to monitor · 344 excluded · 2 ping only')).toBeInTheDocument()

  // One of those that answer only ping is chosen: it is one more to monitor, and one more ping only,
  // and the devices found and those that answer only ping do not move.
  await user.selectOptions(screen.getByLabelText('Show'), 'Answer only ping (542)')
  await user.click(screen.getAllByRole('button', { name: 'Monitor with ping only' })[0])
  expect(foundLine()).toBeInTheDocument()
  expect(screen.getByText('9,871 to monitor · 344 excluded · 3 ping only')).toBeInTheDocument()

  // Moved back, the router leaves the count.
  await user.selectOptions(screen.getByLabelText('Show'), 'Monitored (9,871)')
  await user.click(screen.getAllByRole('button', { name: 'SNMP again' })[0])
  expect(screen.getByText('9,871 to monitor · 344 excluded · 2 ping only')).toBeInTheDocument()

  // The device that was chosen is taken back: it is no longer monitored, and the lines are as they were
  // with the router still moved.
  await user.selectOptions(screen.getByLabelText('Show'), 'Answer only ping (542)')
  await user.click(screen.getByRole('button', { name: "Don't monitor" }))
  expect(foundLine()).toBeInTheDocument()
  expect(screen.getByText('9,870 to monitor · 344 excluded · 1 ping only')).toBeInTheDocument()
})

test('a device that answers only ping and is excluded by a rule is counted once, as excluded', async () => {
  const user = userEvent.setup()
  discovered()
  renderStep()

  // The rule's hostname for a device that answers only ping is its address.
  await user.selectOptions(screen.getByLabelText('Rule type'), 'Hostname contains')
  await enter(user, screen.getByLabelText('Hostname contains'), '10.10.2.199')
  await user.click(press('Add rule'))
  expect(foundLine()).toBeInTheDocument()
  expect(screen.getByText('9,870 to monitor · 345 excluded')).toBeInTheDocument()
})

// Exclude and Include give no spoken confirmation of their own, so the lines that follow them are a
// polite live region, read whole: a change in one number is announced with the other two.
test('the count lines are one polite live region, read whole', () => {
  discovered()
  renderStep()

  const region = countRegion()
  expect(region).toHaveAttribute('aria-live', 'polite')
  expect(region).toHaveAttribute('aria-atomic', 'true')
  expect(region).toContainElement(foundLine())
  expect(region).toContainElement(screen.getByText(COUNT_LINE))
})

// Each way of taking a device out or bringing it back changes the lines as soon as it is done, and
// the region stays the one element throughout: a region that is replaced is not announced.
test('excluding updates the count lines at once', async () => {
  const user = userEvent.setup()
  discovered()
  renderStep()
  const region = countRegion()
  const says = (monitored: string, excluded: string) => {
    expect(region).toHaveTextContent(FOUND_LINE)
    expect(region).toHaveTextContent(`${monitored} to monitor · ${excluded} excluded`)
  }

  // Two devices excluded one by one, then one of them back.
  await user.click(box(ROUTER_1))
  await user.click(box(ROUTER_2))
  await user.click(press('Exclude 2 selected'))
  says('9,868', '346')
  await user.click(press(`Include ${ROUTER_2}`))
  says('9,869', '345')

  // A device a rule excludes says which rule, and included it is an exception to the rule: monitored.
  await enter(user, search(), 'printer')
  expect(screen.getAllByText('Excluded by rule: hostname contains printer')).toHaveLength(38)
  await user.click(press(`Include ${PRINTER}`))
  says('9,870', '344')
  expect(screen.getAllByText('Excluded by rule: hostname contains printer')).toHaveLength(37)

  // The monitored devices of a range, 232 of the 240 in it, selected together and excluded.
  await enter(user, search(), '')
  await enter(user, rangeBox(), '10.64.60.0/24')
  await user.click(press('Select'))
  await user.click(press('Exclude 232 selected'))
  says('9,638', '576')
  expect(countRegion()).toBe(region)
})

// The rules are one list with step 2's, so a rule added here counts like one added there: in the line
// over them, and in the status of the devices it takes.
test('a rule added here is in the count line and in the table', async () => {
  const user = userEvent.setup()
  discovered()
  renderStep()

  // 58 of the 60 kiosks are monitored, and the other 2 are excluded already by an earlier rule.
  await user.selectOptions(screen.getByLabelText('Rule type'), 'Hostname contains')
  await enter(user, screen.getByLabelText('Hostname contains'), 'kiosk')
  await user.click(press('Add rule'))

  expect(countRegion()).toHaveTextContent('9,812 to monitor · 402 excluded')
  expect(ruleLines()[2]).toBe('Hostname contains kiosk · removes 58 devices')

  // None of the kiosks is monitored now: the first page of them is all excluded by a rule.
  await enter(user, search(), 'kiosk')
  const table = screen.getByRole('table', { name: 'Devices found' })
  expect(screen.getByText('Showing 1–50 of 60')).toBeInTheDocument()
  expect(within(table).getAllByText(/^Excluded by rule: /)).toHaveLength(50)
  expect(within(table).queryByText('SNMP and ping')).not.toBeInTheDocument()
})

// One address in step 2, and the router at it is the only device found.
test('says "1 device" when discovery found one', () => {
  sampled()
  updateState((s) => setTargetsText(s, '10.10.24.1'))
  updateState(startDiscovery)
  updateState(skipDiscovery)
  renderStep()

  expect(foundLine('Discovery found 1 device · 1 answers SNMP · 0 answer ping only'))
    .toBeInTheDocument()
  expect(screen.getByText('1 to monitor · 0 excluded')).toBeInTheDocument()
  expect(screen.getByText('Showing 1–1 of 1')).toBeInTheDocument()
})

// Nothing here is required, so the way on is never held back, and it has no reason to give: not
// with nothing excluded, and not with everything excluded.
test('Continue is always available', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  discovered()
  renderStep(onContinue)

  const next = press('Continue')
  expect(next).toBeEnabled()
  expect(next).not.toHaveAttribute('aria-describedby')

  // Every device that was monitored, excluded: nothing is left to monitor, and it is step 6 that says so.
  await enter(user, rangeBox(), '10.0.0.0/8')
  await user.click(press('Select'))
  await user.click(press('Exclude 9,870 selected'))
  expect(screen.getByText('0 to monitor · 10,214 excluded')).toBeInTheDocument()
  expect(next).toBeEnabled()
  expect(next).not.toHaveAttribute('aria-describedby')

  await user.click(next)
  expect(onContinue).toHaveBeenCalledTimes(1)
})

test('Back is there and goes back', async () => {
  const user = userEvent.setup()
  const onBack = vi.fn()
  discovered()
  renderStep(() => {}, onBack)

  await user.click(press('Back'))

  expect(onBack).toHaveBeenCalledTimes(1)
})

// What the step shows while discovery has not found all its devices: the line in place of the counts,
// the rules with no count to give them, and the way on. There is no table or search to show nothing in.
function expectNothingToList() {
  expect(screen.getByText(NOT_FOUND)).toBeInTheDocument()
  expect(screen.queryByText(/^Discovery found /)).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Search devices')).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 3, name: 'Devices found' })).not.toBeInTheDocument()
  expect(ruleLines()).toEqual([
    `Hostname contains printer · ${APPLIES}`,
    `MAC vendor Axis Communications · ${APPLIES}`,
  ])
  expect(within(rulesCard()).getByText(ALSO_EXCLUDED_UNCOUNTED)).toBeInTheDocument()
  expect(press('Continue')).toBeEnabled()
}

test('before discovery is done there is nothing to list', () => {
  sampled()
  renderStep()
  const line = screen.getByText(NOT_FOUND)
  expectNothingToList()

  // A scan under way has found some devices and is not done either: the list waits for all of them.
  act(() => { updateState(startDiscovery) })
  act(() => { for (let i = 0; i < 30; i++) updateState(advanceDiscovery) })
  expect(getState().discovery.status).toBe('running')
  expectNothingToList()

  // When it is done the same line turns to the counts, and the table comes.
  act(() => { updateState(skipDiscovery) })
  expect(line).toHaveTextContent(COUNT_LINE)
  expect(screen.getByRole('table', { name: 'Devices found' })).toBeInTheDocument()
})

// Step 4 as the setup page shows it, inside the notes layout that numbers its pins. jsdom does no layout
// and the layout counts a width it cannot measure as wide, so the notes are listed in its rail. A pin is
// found by its name ("Note 1") and a card by its label ("Note 1: Monitored by more than one agent"), and not
// by a role.
function renderNoted() {
  act(() => setNotesOn(true))
  return render(
    <NotesLayout>
      <StepExclude onBack={() => {}} onContinue={() => {}} />
    </NotesLayout>,
  )
}

const pin = (n: number) => screen.queryByRole('img', { name: `Note ${n}` })
// The box a `Noted` puts round a block: the pin is in a corner span, inside the box.
const boxOfPin = (n: number) => pin(n)!.parentElement!.parentElement!
// The box a `Noted` puts round an inline element (a button): the pin is directly in it.
const inlineBoxOfPin = (n: number) => pin(n)!.parentElement!
const cardNames = () =>
  screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))
// The engineering note on the count line, which comes first on the page and so is always Note 1.
const CREDENTIAL_CARD = "Note 1: Each device's credential"
// The notes of the table and what is over it, numbered from `first`: the credential a device answered to on
// the heading, then Show and the button that moves devices to ping only.
const tableCards = (first: number) => [
  `Note ${first}: Answered to`,
  `Note ${first + 1}: Devices that answer only ping`,
  `Note ${first + 2}: Ping only`,
]

// The rules card's note is on the card, which is its own block, and not on the table: a card shown under
// the table's element would land between its rows. Production alone shares its 2 devices polled from
// outside, so the count line has the engineering note first, the line under it its note, and this is the third.
test("pins the step's note on the rules card", () => {
  discovered()
  renderNoted()

  expect(cardNames()).toEqual([
    CREDENTIAL_CARD,
    'Note 2: Monitored by more than one agent',
    'Note 3: Exclusion rules and excluded devices',
    ...tableCards(4),
  ])
  const heading = screen.getByRole('heading', { level: 3, name: 'Devices found' })
  const table = screen.getByRole('table', { name: 'Devices found' })
  expect(boxOfPin(3)).toContainElement(rulesCard())
  expect(boxOfPin(3)).not.toContainElement(heading)
  expect(boxOfPin(3)).not.toContainElement(table)
  expect(follows(boxOfPin(3), table)).toBe(true)
  expect(within(table).queryByRole('img')).not.toBeInTheDocument()
})

// The notes of the table go on what is over it and never in it: the credential a device answered to on the
// heading, the devices that answer only ping on Show, and ping only on the button that moves devices there.
// A pin in a cell would stand inside a row, and its card, shown under its element where there is no rail,
// would land between two rows. Each place has one note, so the numbers follow the page from top to bottom.
test('pins the notes of the table on its heading, Show and the Ping only button, never in it', () => {
  discovered()
  renderNoted()

  expect(cardNames().slice(3)).toEqual(tableCards(4))
  const heading = screen.getByRole('heading', { level: 3, name: 'Devices found' })
  const table = screen.getByRole('table', { name: 'Devices found' })
  expect(boxOfPin(4)).toContainElement(heading)
  expect(boxOfPin(5)).toContainElement(screen.getByLabelText('Show'))
  expect(inlineBoxOfPin(6)).toContainElement(press('Ping only selected'))
  expect(inlineBoxOfPin(6)).not.toContainElement(press('Exclude selected'))
  for (const box of [boxOfPin(4), boxOfPin(5), inlineBoxOfPin(6)]) {
    expect(box).not.toContainElement(table)
  }
  expect(within(table).queryByRole('img')).not.toBeInTheDocument()
  // The heading keeps its words, so the table keeps its name, and the notes follow the page's order: the
  // rules card, the heading, Show, then the button.
  expect(heading).toHaveTextContent(/^Devices found$/)
  expect(follows(boxOfPin(3), boxOfPin(4))).toBe(true)
  expect(follows(boxOfPin(4), boxOfPin(5))).toBe(true)
  expect(follows(boxOfPin(5), inlineBoxOfPin(6))).toBe(true)
  expect(follows(inlineBoxOfPin(6), table)).toBe(true)
})

// The engineering note is on the count line, the line that says what discovery found, and not on the
// heading with the behaviour note on the credential a device answered to. The count line is the one live
// region of the step, so its box holds it whole and nothing else: the line under it and the rules after it
// are outside.
test('pins the engineering note on the count line', () => {
  discovered()
  renderNoted()

  expect(cardNames()[0]).toBe(CREDENTIAL_CARD)
  const countLine = countRegion()
  expect(boxOfPin(1)).toContainElement(countLine)
  expect(boxOfPin(1)).not.toContainElement(screen.getByText(PRODUCTION_SHARED))
  expect(boxOfPin(1)).not.toContainElement(rulesCard())
  expect(follows(boxOfPin(1), boxOfPin(2))).toBe(true)
  expect(follows(boxOfPin(1), screen.getByRole('heading', { level: 3, name: 'Devices found' }))).toBe(true)
  expect(countLine).toHaveAttribute('aria-live', 'polite')
})

// The cards are the texts the vision words, the engineering note with its two parts and the ping-only note
// with the question it asks.
test("the table's cards carry their parts", () => {
  discovered()
  renderNoted()

  const credential = screen.getByLabelText(CREDENTIAL_CARD)
  const [answered, responders, pingOnly] = tableCards(4).map((name) => screen.getByLabelText(name))
  expect(answered).toHaveTextContent('a community string is never shown. From now on the device is polled')
  expect(credential).toHaveTextContent('Today')
  expect(credential).toHaveTextContent('Must get right')
  expect(responders).toHaveTextContent('many could be servers or printers')
  expect(pingOnly).toHaveTextContent('Open question: Can the ping-only work be merged into the SNMP poller?')
})

// The rules card stands before discovery is done, since a rule can be written before the devices are found,
// so the note does too. So does the count line, which is the one element whose words change from the devices
// not yet found to the counts, so its note is on it from the start. The line under the count line waits for
// discovery, and so does the table, which is where the notes of the heading, Show and the button are.
test('the notes of the count line and the rules card show before discovery is done', () => {
  sampled()
  renderNoted()

  expect(screen.getByText(NOT_FOUND)).toBeInTheDocument()
  expect(cardNames()).toEqual([CREDENTIAL_CARD, 'Note 2: Exclusion rules and excluded devices'])
  expect(boxOfPin(1)).toContainElement(screen.getByText(NOT_FOUND))
  expect(boxOfPin(2)).toContainElement(rulesCard())
  expect(screen.queryByRole('table', { name: 'Devices found' })).not.toBeInTheDocument()
})

// Notes off takes the pin and the card away and leaves the step as it was, with the same heading and table.
test('notes off takes the pin and the card away and leaves the table as it was', () => {
  discovered()
  renderNoted()
  const heading = screen.getByRole('heading', { level: 3, name: 'Devices found' })
  const table = screen.getByRole('table', { name: 'Devices found' })

  act(() => setNotesOn(false))

  expect(cardNames()).toEqual([])
  expect(pin(1)).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 3, name: 'Devices found' })).toBe(heading)
  expect(screen.getByRole('table', { name: 'Devices found' })).toBe(table)
  expect(screen.getByText(PRODUCTION_SHARED)).toBeInTheDocument()
})

// Several setups. A device that another setup monitors too is monitored here, so the count line
// counts it with the others. The Lab is the second setup, live over its two ranges with no rule: it
// monitors the 64 devices that Production excludes and HQ01's 4 core switches, which Production
// monitors as well.
function addLab() {
  updateAccount((a) => ({ ...a, setups: [...a.setups, labLive()], nextSetupSeq: 3 }))
}

test("the count line is Production's as before with the Lab beside it", () => {
  discovered()
  addLab()
  renderStep()

  // The Lab's 64 devices are among the 344 Production excludes by its own rule, and its 4 switches
  // are among the 9,870 it monitors, so nothing moves.
  expect(screen.getByText(COUNT_LINE)).toBeInTheDocument()
  expect(screen.getByRole('option', { name: 'Excluded (344)' })).toBeInTheDocument()
  expect(screen.getByRole('option', { name: 'Monitored by more than one agent (6)' }))
    .toBeInTheDocument()
})

test('the count line counts a shared device as monitored', () => {
  discovered()
  addLab()
  updateAccount((a) => pickSetup(a, 'setup-2'))
  renderStep()

  // The Lab monitors its 64 devices and the 4 switches, whatever Production does about them.
  const labLine = '68 to monitor · 0 excluded'
  expect(foundLine('Discovery found 68 devices · 68 answer SNMP · 0 answer ping only'))
    .toBeInTheDocument()
  expect(screen.getByText(labLine)).toBeInTheDocument()
  expect(screen.getByRole('option', { name: 'Monitored by more than one agent (4)' }))
    .toBeInTheDocument()

  // Production excludes SW1, which only the Lab monitors now: the line does not move, and Show's
  // fourth choice has one device fewer.
  act(() => updateSetup('setup-1', (s) => excludeDevices(s, ['dev-9'])))
  expect(screen.getByText(labLine)).toBeInTheDocument()
  expect(screen.getByRole('option', { name: 'Monitored (68)' })).toBeInTheDocument()
  expect(screen.getByRole('option', { name: 'Monitored by more than one agent (3)' }))
    .toBeInTheDocument()
})

// The line under the count line: how many devices another agent monitors too, and that each agent
// sends their data. Production alone shares the 2 routers an agent outside the setups polls; the
// Lab shares its 4 core switches with Production, which makes Production's 6.
const sharedLine = () => screen.queryByText(/also monitored by another agent/)

test('the line under the count line says how many another agent monitors too', () => {
  discovered()
  renderStep()

  // Directly under the count line (each in the box its note makes) and over the rules, in amber, as a
  // polite live region read whole like the count line, so a new number is read out.
  const countLine = countRegion()
  const line = screen.getByText(PRODUCTION_SHARED)
  expect(countLine.parentElement?.nextElementSibling).toContainElement(line)
  expect(follows(line, rulesCard())).toBe(true)
  expect(line).toHaveStyle({ color: 'var(--amber)', margin: '0 0 12px' })
  expect(line).toHaveAttribute('aria-live', 'polite')
  expect(line).toHaveAttribute('aria-atomic', 'true')

  // The Lab joins and monitors the same 4 switches: the same line says 6, and the count line
  // does not move.
  act(() => addLab())
  expect(line).toHaveTextContent(WITH_LAB_SHARED)
  expect(screen.getByText(COUNT_LINE)).toBeInTheDocument()
})

// The line is of the setup that is picked: the Lab's differs from Production's on screen, so a
// step that handed the table and the line the wrong setup's devices would show it.
test("the line is the picked setup's own", () => {
  discovered()
  addLab()
  renderStep()
  expect(screen.getByText(WITH_LAB_SHARED)).toBeInTheDocument()

  act(() => updateAccount((a) => pickSetup(a, 'setup-2')))
  expect(screen.getByText(LAB_SHARED)).toBeInTheDocument()
  expect(screen.queryByText(WITH_LAB_SHARED)).not.toBeInTheDocument()
  expect(screen.queryByText(PRODUCTION_SHARED)).not.toBeInTheDocument()
})

// With only two setups, a map taken from the wrong one would count the same devices in this
// setup's table: what two setups share, each sees. A third setup that monitors the Lab's devices
// too tells them apart: the Lab shares its 68 devices with the Annex, and 4 of them with Production.
test("the line is the picked setup's own when there are three setups", () => {
  discovered()
  addLab()
  updateAccount((a) => ({
    ...a,
    setups: [...a.setups, { ...labLive(), id: 'setup-3', name: 'Acme Retail – Annex' }],
    nextSetupSeq: 4,
  }))
  renderStep()
  expect(screen.getByText(WITH_LAB_SHARED)).toBeInTheDocument()

  act(() => updateAccount((a) => pickSetup(a, 'setup-2')))
  expect(screen.getByText(
    '68 devices are also monitored by another agent · their data is sent once by each',
  )).toBeInTheDocument()
})

test("the line follows another setup's exclusions", () => {
  discovered()
  addLab()
  renderStep()
  expect(screen.getByText(WITH_LAB_SHARED)).toBeInTheDocument()

  // The Lab excludes SW1, so only the 2 devices polled from outside and 3 switches are shared.
  act(() => updateSetup('setup-2', (s) => excludeDevices(s, ['dev-9'])))
  expect(screen.getByText(
    '5 devices are also monitored by another agent · their data is sent once by each',
  )).toBeInTheDocument()
})

// One address in step 2, the first of the 2 routers an agent outside the setups polls.
test('says "1 device" when one is shared', () => {
  sampled()
  updateState((s) => setTargetsText(s, '10.10.16.1'))
  updateState(startDiscovery)
  updateState(skipDiscovery)
  renderStep()

  expect(screen.getByText('1 to monitor · 0 excluded')).toBeInTheDocument()
  expect(screen.getByText('1 device is also monitored by another agent · its data is sent once by each'))
    .toBeInTheDocument()
})

test('no line when the setup shares nothing, or before discovery is done', () => {
  // Live over a range no other agent monitors a device in.
  updateState(() => liveOver('10.64.0.0/16'))
  renderStep()
  expect(screen.getByText(/^Discovery found /)).toBeInTheDocument()
  expect(sharedLine()).not.toBeInTheDocument()
})

test('no line while discovery is still under way, though the setup shares devices', () => {
  sampled()
  addLab()
  updateState(startDiscovery)
  act(() => { for (let i = 0; i < 30; i++) updateState(advanceDiscovery) })
  expect(getState().discovery.status).toBe('running')
  // The devices found so far already include some that the Lab monitors too, so it is the step
  // that holds the line back, not an empty map.
  expect(alsoMonitoredBy(getAccount(), 'setup-1').size).toBeGreaterThan(0)

  renderStep()
  expect(screen.getByText(NOT_FOUND)).toBeInTheDocument()
  expect(sharedLine()).not.toBeInTheDocument()
})

// The line is a line of text of its own, so its note is pinned on the line and its box holds
// nothing else: the count line before it and the rules after it are outside. Its note comes after the
// count line's and before the rules card's, as the line stands between them.
test("the line carries its note between the count line's and the rules card's", () => {
  discovered()
  renderNoted()

  expect(cardNames()).toEqual([
    CREDENTIAL_CARD,
    'Note 2: Monitored by more than one agent',
    'Note 3: Exclusion rules and excluded devices',
    ...tableCards(4),
  ])
  const line = screen.getByText(PRODUCTION_SHARED)
  expect(boxOfPin(2)).toContainElement(line)
  expect(boxOfPin(2)).not.toContainElement(screen.getByText(COUNT_LINE))
  expect(boxOfPin(2)).not.toContainElement(rulesCard())
  expect(follows(screen.getByText(COUNT_LINE), boxOfPin(2))).toBe(true)
  expect(follows(boxOfPin(2), rulesCard())).toBe(true)
  expect(follows(boxOfPin(2), boxOfPin(3))).toBe(true)
})

test("a setup that shares nothing has no line, and its notes are the count line's, the rules card's and the table's", () => {
  updateState(() => liveOver('10.64.0.0/16'))
  renderNoted()

  expect(sharedLine()).not.toBeInTheDocument()
  expect(cardNames()).toEqual([
    CREDENTIAL_CARD, 'Note 2: Exclusion rules and excluded devices', ...tableCards(3),
  ])
})

// Notes off takes the pin and the card and leaves the line, with the same words, where it was.
test('notes off leaves the line and takes its pin away', () => {
  discovered()
  renderNoted()
  const line = screen.getByText(PRODUCTION_SHARED)

  act(() => setNotesOn(false))

  expect(cardNames()).toEqual([])
  expect(pin(1)).not.toBeInTheDocument()
  expect(screen.getByText(PRODUCTION_SHARED)).toBe(line)
})
