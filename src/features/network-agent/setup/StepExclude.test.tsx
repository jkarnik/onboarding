import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateAccount, updateSetup, updateState } from '../data/networkAgentStore'
import { advanceDiscovery, skipDiscovery, startDiscovery } from '../logic/discovery'
import { excludeDevices } from '../logic/exclusions'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setTargetsText } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { pickSetup } from '../logic/setups'
import { labLive } from '../logic/testStates'
import { StepExclude } from './StepExclude'

beforeEach(() => localStorage.clear())

const LEAD =
  "Exclude what you don't want monitored. Excluded devices stay excluded in later discoveries."
const COUNT_LINE = 'Discovery found 10,214 devices · 9,870 to monitor · 344 excluded'
const NOT_FOUND = "Discovery hasn't found any devices yet."
const APPLIES = 'Applies as devices are found'
const ROUTER_1 = 'NY-NYC-HQ01-RTR1'
const ROUTER_2 = 'NY-NYC-HQ01-RTR2'
// The first of the 38 devices that the sample's rule "hostname contains printer" excludes.
const PRINTER = 'printer-hq-01'

// The presenter's sample in step 2, before discovery has started.
function sampled() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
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

  // The rules are the card step 2 shows, so they read as they do there, each with the devices it
  // excludes: 38 + 242 + 64 are the 344.
  expect(screen.getByText(COUNT_LINE)).toBeInTheDocument()
  expect(ruleLines()).toEqual([
    'Hostname contains printer · removes 38 devices',
    'MAC vendor Axis Communications · removes 242 devices',
    'Range 10.10.30.0/24 · removes 64 devices',
  ])

  // The devices found are the table's rows, 50 to a page in the order they were found, with the
  // search and the range above.
  const table = screen.getByRole('table', { name: 'Devices found' })
  const [, body] = within(table).getAllByRole('rowgroup')
  const rows = within(body).getAllByRole('row')
  expect(rows).toHaveLength(50)
  expect(within(rows[0]).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
    '', ROUTER_1, '10.10.24.1', 'Cisco ISR4451-X', 'Monitored',
  ])
  expect(screen.getByText('Showing 1–50 of 10,214')).toBeInTheDocument()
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

// Exclude and Include give no spoken confirmation of their own, so the line that follows them is a
// polite live region, read whole: a change in one number is announced with the other two.
test('the count line is a polite live region, read whole', () => {
  discovered()
  renderStep()

  const line = screen.getByText(COUNT_LINE)
  expect(line).toHaveAttribute('aria-live', 'polite')
  expect(line).toHaveAttribute('aria-atomic', 'true')
})

// Each way of taking a device out or bringing it back changes the line as soon as it is done, and
// the line stays the one element throughout: a region that is replaced is not announced.
test('excluding updates the count line at once', async () => {
  const user = userEvent.setup()
  discovered()
  renderStep()
  const line = screen.getByText(COUNT_LINE)
  const says = (monitored: string, excluded: string) =>
    expect(line).toHaveTextContent(
      `Discovery found 10,214 devices · ${monitored} to monitor · ${excluded} excluded`,
    )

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
  expect(screen.getByText(/^Discovery found /)).toBe(line)
})

// The rules are step 2's list, so a rule added here counts like one added there: in the line over
// them, and in the status of the devices it takes.
test('a rule added here is in the count line and in the table', async () => {
  const user = userEvent.setup()
  discovered()
  renderStep()

  // 58 of the 60 kiosks are monitored, and the other 2 are excluded already by an earlier rule.
  await user.selectOptions(screen.getByLabelText('Rule type'), 'Hostname contains')
  await enter(user, screen.getByLabelText('Hostname contains'), 'kiosk')
  await user.click(press('Add rule'))

  expect(screen.getByText(/^Discovery found /)).toHaveTextContent(
    'Discovery found 10,214 devices · 9,812 to monitor · 402 excluded',
  )
  expect(ruleLines()[3]).toBe('Hostname contains kiosk · removes 58 devices')

  // None of the kiosks is monitored now: the first page of them is all excluded by a rule.
  await enter(user, search(), 'kiosk')
  const table = screen.getByRole('table', { name: 'Devices found' })
  expect(screen.getByText('Showing 1–50 of 60')).toBeInTheDocument()
  expect(within(table).getAllByText(/^Excluded by rule: /)).toHaveLength(50)
  expect(within(table).queryByText('Monitored')).not.toBeInTheDocument()
})

// One address in step 2, and the router at it is the only device found.
test('says "1 device" when discovery found one', () => {
  sampled()
  updateState((s) => setTargetsText(s, '10.10.24.1'))
  updateState(startDiscovery)
  updateState(skipDiscovery)
  renderStep()

  expect(screen.getByText('Discovery found 1 device · 1 to monitor · 0 excluded')).toBeInTheDocument()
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
  expect(
    screen.getByText('Discovery found 10,214 devices · 0 to monitor · 10,214 excluded'),
  ).toBeInTheDocument()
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
    `Range 10.10.30.0/24 · ${APPLIES}`,
  ])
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
// found by its name ("Note 1") and a card by its label ("Note 1: Exclude devices"), and not by a role.
function renderNoted() {
  return render(
    <NotesLayout>
      <StepExclude onBack={() => {}} onContinue={() => {}} />
    </NotesLayout>,
  )
}

const pin = (n: number) => screen.queryByRole('img', { name: `Note ${n}` })
// The box a `Noted` puts round a block: the pin is in a corner span, inside the box.
const boxOfPin = (n: number) => pin(n)!.parentElement!.parentElement!
const cardNames = () =>
  screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))

// The note is on the heading over the table, not on the table: a card shown under its element would
// otherwise land in a cell or between rows.
test("pins the step's note on the table", () => {
  discovered()
  renderNoted()

  expect(cardNames()).toEqual(['Note 1: Exclude devices'])
  const heading = screen.getByRole('heading', { level: 3, name: 'Devices found' })
  const table = screen.getByRole('table', { name: 'Devices found' })
  expect(boxOfPin(1)).toContainElement(heading)
  expect(boxOfPin(1)).not.toContainElement(table)
  expect(follows(boxOfPin(1), table)).toBe(true)
  expect(within(table).queryByRole('img')).not.toBeInTheDocument()
})

// With no table there is nothing to pin the note on, so the step has none yet.
test('has no note until there is a table', () => {
  sampled()
  renderNoted()

  expect(screen.getByText(NOT_FOUND)).toBeInTheDocument()
  expect(cardNames()).toEqual([])
  expect(pin(1)).not.toBeInTheDocument()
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
  const labLine = 'Discovery found 68 devices · 68 to monitor · 0 excluded'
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
