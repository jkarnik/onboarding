import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { MAC_VENDORS } from '../logic/devices'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from '../logic/discovery'
import { addExclusionRule, macVendorChoices } from '../logic/exclusions'
import { startSetup } from '../logic/setup'
import { connectInRegion, filledSample } from '../logic/testStates'
import { ExclusionRules, IpExclusions } from './ExclusionRules'

beforeEach(() => localStorage.clear())

const RANGE = '10.64.60.0/24'

// A demo with the presenter's sample in step 2, before any discovery. Most of these tests are of the
// list as a customer builds it, rule by rule, so they start from a list of none: the sample's three
// rules (the fill's IP exclusion and step 4's two) are left out, and so is the counter that moved past
// their ids. Without them the 8 cameras in the range below are monitored like the rest, and the range
// holds 240 devices. The sample's own rules have a test at the end.
function filled(sampleRules = false) {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  if (!sampleRules) updateState((s) => ({ ...s, review: { ...s.review, rules: [], nextRuleSeq: 1 } }))
}

// The same demo with discovery run to the end, so all 10,214 devices are found.
function discovered(sampleRules = false) {
  filled(sampleRules)
  updateState(startDiscovery)
  updateState(skipDiscovery)
}

type User = ReturnType<typeof userEvent.setup>

const addButton = () => screen.getByRole('button', { name: 'Add rule' })
const addRangeButton = () => screen.getByRole('button', { name: 'Add range' })
const kindPicker = () => screen.getByLabelText('Rule type')

// The tests that show both cards read one list of rules, and make each rule in the card of its kind. A
// card is found by its heading, and a button, a box or a list is asked for inside its card, so the one
// of the same name in the other card is never the one found.
const cardOf = (heading: string) =>
  screen.getByRole('heading', { level: 3, name: heading }).parentElement as HTMLElement
const ipCard = () => cardOf('Exclude IP ranges (optional)')
const rulesCard = () => cardOf('Exclusion rules')
type Scope = Pick<typeof screen, 'getByRole'>

// The words on the options of a picker, top to bottom.
const optionsOf = (picker: HTMLElement) =>
  within(picker).getAllByRole('option').map((option) => option.textContent)

// Text goes in by pasting, so a longer value lands in the field in one go. What was in the field
// goes first.
async function enter(user: User, field: HTMLElement, text: string) {
  await user.clear(field)
  await user.click(field)
  await user.paste(text)
}

// The three rules of a customer who has added a range, a vendor and a part of a hostname, in that
// order, as the list shows them.
const RANGE_RULE = 'IP range 10.64.60.0/24'
const VENDOR_RULE = 'MAC vendor Polycom'
const HOSTNAME_RULE = 'Hostname contains _prt'

function threeRules() {
  updateState((s) => addExclusionRule(s, 'range', RANGE))
  updateState((s) => addExclusionRule(s, 'mac-vendor', 'Polycom'))
  updateState((s) => addExclusionRule(s, 'hostname', '_prt'))
}

// The button that takes a rule away is named for the rule: "Remove IP range 10.64.60.0/24".
const removeButton = (rule: string, scope: Scope = screen) =>
  scope.getByRole('button', { name: `Remove ${rule}` })

// The lines of a list of rules, each the rule and then what it does, of a card or of the only list.
const ruleLines = (card?: HTMLElement) =>
  within(card ? within(card).getByRole('list') : screen.getByRole('list')).getAllByRole('listitem')
    .map((item) => item.querySelector('span')?.textContent)

// Each form submit that reaches the page, as whether it was stopped before the browser could load
// a page for it. It is listened for on the container, which React has listened on first.
function watchSubmits(container: HTMLElement) {
  const stopped: boolean[] = []
  container.addEventListener('submit', (event) => stopped.push(event.defaultPrevented))
  return stopped
}

test('previews a rule before adding it', async () => {
  const user = userEvent.setup()
  discovered()
  render(<IpExclusions />)

  expect(
    screen.getByRole('heading', { level: 3, name: 'Exclude IP ranges (optional)' }),
  ).toBeInTheDocument()
  expect(
    screen.getByText('Devices in these ranges are discovered but not monitored, such as a lab.'),
  ).toBeInTheDocument()

  // Nothing typed yet: no line about it, not even a complaint, and nothing to add.
  const range = screen.getByLabelText('IP range')
  expect(screen.queryByText(/^Removes /)).not.toBeInTheDocument()
  expect(screen.queryByText(/^Enter /)).not.toBeInTheDocument()
  expect(addRangeButton()).toBeDisabled()

  // A range says how many devices it would remove before it is added, and can be added.
  await enter(user, range, RANGE)
  const preview = screen.getByText('Removes 240 devices')
  expect(preview).toHaveAttribute('aria-live', 'polite')
  expect(addRangeButton()).toBeEnabled()

  // One address is a range of one device.
  await enter(user, range, '10.10.24.1')
  expect(screen.getByText('Removes 1 device')).toBeInTheDocument()

  // Text that is no range gives the problem in place of the count, and cannot be added.
  await enter(user, range, 'banana')
  expect(screen.getByText('Enter a range like 10.64.60.0/24')).toBeInTheDocument()
  expect(screen.queryByText(/^Removes /)).not.toBeInTheDocument()
  expect(addRangeButton()).toBeDisabled()

  // Looking at a rule adds nothing.
  expect(getState().review.rules).toEqual([])
})

test('adds and removes rules', async () => {
  const user = userEvent.setup()
  discovered()
  render(<><IpExclusions /><ExclusionRules /></>)
  const ip = within(ipCard())
  const rules = within(rulesCard())

  // The range is the first rule, made in step 2's card. Adding empties the box.
  await enter(user, ip.getByLabelText('IP range'), RANGE)
  await user.click(addRangeButton())
  expect(ip.getByText('IP range 10.64.60.0/24 · removes 240 devices')).toBeInTheDocument()
  expect(ip.getByLabelText('IP range')).toHaveValue('')
  expect(addRangeButton()).toBeDisabled()

  // Polycom is next, made in step 4's card. The range already removes 168 of its 5,030 devices, so it
  // removes the other 4,862.
  await user.selectOptions(kindPicker(), 'MAC vendor')
  await user.selectOptions(rules.getByLabelText('MAC vendor'), 'Polycom (5,030)')
  expect(rules.getByText('Removes 4,862 devices')).toBeInTheDocument()
  await user.click(addButton())
  expect(ruleLines(ipCard())).toEqual(['IP range 10.64.60.0/24 · removes 240 devices'])
  expect(ruleLines(rulesCard())).toEqual(['MAC vendor Polycom · removes 4,862 devices'])

  // The kind stays and the vendor goes, and a rule in the list cannot be added twice.
  expect(kindPicker()).toHaveValue('mac-vendor')
  expect(rules.getByLabelText('MAC vendor')).toHaveValue('')
  await user.selectOptions(rules.getByLabelText('MAC vendor'), 'Polycom (5,030)')
  expect(rules.getByText('This rule is already in the list')).toBeInTheDocument()
  expect(addButton()).toBeDisabled()

  // Taking the range away leaves its Polycom phones to the Polycom rule, which now removes all
  // 5,030, and only that rule is left.
  await user.click(removeButton(RANGE_RULE, ip))
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  expect(screen.getByText('MAC vendor Polycom · removes 5,030 devices')).toBeInTheDocument()
  expect(getState().review.rules).toEqual([{ id: 'rule-2', kind: 'mac-vendor', value: 'Polycom' }])
})

test("step 4's card offers only MAC vendor and hostname rules, MAC vendor first", async () => {
  const user = userEvent.setup()
  discovered()
  render(<ExclusionRules />)

  // No range: a customer makes those in step 2. The card starts on the first kind, with its vendors.
  expect(optionsOf(kindPicker())).toEqual(['MAC vendor', 'Hostname contains'])
  expect(kindPicker()).toHaveValue('mac-vendor')
  expect(screen.getByLabelText('MAC vendor')).toBeInTheDocument()
  expect(screen.queryByLabelText('IP range')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add range' })).not.toBeInTheDocument()

  await user.selectOptions(kindPicker(), 'Hostname contains')
  expect(screen.getByLabelText('Hostname contains')).toBeInTheDocument()
  expect(screen.queryByLabelText('IP range')).not.toBeInTheDocument()
})

test('offers the MAC vendors found', async () => {
  discovered()
  render(<ExclusionRules />)

  // Step 4's card, by its heading and its hint.
  expect(screen.getByRole('heading', { level: 3, name: 'Exclusion rules' })).toBeInTheDocument()
  expect(screen.getByText('Rules also apply to future discoveries.')).toBeInTheDocument()

  // A vendor is chosen from a list, which the card shows at once, as MAC vendor is its first kind.
  // Nothing is chosen yet, and no complaint is made: the one "Choose a vendor" on the screen is the
  // option that asks.
  const vendors = screen.getByLabelText('MAC vendor')
  expect(vendors).toHaveValue('')
  expect(screen.getAllByText('Choose a vendor')).toHaveLength(1)
  expect(addButton()).toBeDisabled()

  // Every vendor found is there with its device count, after the line that asks for a choice.
  const options = optionsOf(vendors)
  expect(options[0]).toBe('Choose a vendor')
  expect(options).toContain('Polycom (5,030)')
  expect(options).toHaveLength(macVendorChoices(getState()).length + 1)
})

test('matches hostnames', async () => {
  const user = userEvent.setup()
  discovered()
  render(<ExclusionRules />)

  // A value typed for one kind is not carried over to another.
  await user.selectOptions(kindPicker(), 'Hostname contains')
  await enter(user, screen.getByLabelText('Hostname contains'), 'banana')
  await user.selectOptions(kindPicker(), 'MAC vendor')
  expect(screen.queryByLabelText('Hostname contains')).not.toBeInTheDocument()
  expect(screen.getByLabelText('MAC vendor')).toHaveValue('')
  await user.selectOptions(kindPicker(), 'Hostname contains')
  expect(screen.getByLabelText('Hostname contains')).toHaveValue('')
  expect(screen.queryByText(/^Enter /)).not.toBeInTheDocument()

  // Part of a name is enough: the lab store's three printers are lab_prt_01 to 03.
  await enter(user, screen.getByLabelText('Hostname contains'), '_prt')
  expect(screen.getByText('Removes 3 devices')).toBeInTheDocument()
  await user.click(addButton())
  expect(screen.getByText('Hostname contains _prt · removes 3 devices')).toBeInTheDocument()
  expect(getState().review.rules).toEqual([{ id: 'rule-1', kind: 'hostname', value: '_prt' }])
})

test('Enter in the box adds a rule that can be added, without loading a page', async () => {
  const user = userEvent.setup()
  discovered()
  const { container } = render(<IpExclusions />)
  const submits = watchSubmits(container)

  await enter(user, screen.getByLabelText('IP range'), RANGE)
  await user.keyboard('{Enter}')

  // The rule is in the list as if the button had been pressed, and the box is ready for the next.
  expect(screen.getByText('IP range 10.64.60.0/24 · removes 240 devices')).toBeInTheDocument()
  expect(getState().review.rules).toEqual([{ id: 'rule-1', kind: 'range', value: RANGE }])
  expect(screen.getByLabelText('IP range')).toHaveValue('')
  expect(screen.getByLabelText('IP range')).toHaveFocus()

  // Enter made one submit, and it was stopped before it could reload the page.
  expect(submits).toEqual([true])
})

test('Enter in the box does nothing while the rule has a problem', async () => {
  const user = userEvent.setup()
  discovered()
  const { container } = render(<IpExclusions />)
  const submits = watchSubmits(container)
  const range = screen.getByLabelText('IP range')

  // Nothing typed, then text that is no range: no rule is added, and the text stays where it is.
  await user.click(range)
  await user.keyboard('{Enter}')
  await enter(user, range, 'banana')
  await user.keyboard('{Enter}')
  expect(range).toHaveValue('banana')
  expect(screen.getByText('Enter a range like 10.64.60.0/24')).toBeInTheDocument()
  expect(getState().review.rules).toEqual([])

  // A rule that Enter has added is not added again by typing it and pressing Enter once more.
  await enter(user, range, RANGE)
  await user.keyboard('{Enter}')
  await enter(user, range, RANGE)
  await user.keyboard('{Enter}')
  expect(screen.getByText('This rule is already in the list')).toBeInTheDocument()
  expect(getState().review.rules).toEqual([{ id: 'rule-1', kind: 'range', value: RANGE }])

  // Whatever submits there were, none of them was left to reload the page.
  expect(submits).not.toContain(false)
})

test('the focus goes back to the value after the button adds a rule', async () => {
  const user = userEvent.setup()
  discovered()
  render(<><IpExclusions /><ExclusionRules /></>)

  // The button is off as soon as the rule is in the list, so the focus does not stay on it.
  await enter(user, within(ipCard()).getByLabelText('IP range'), RANGE)
  await user.click(addRangeButton())
  expect(getState().review.rules).toHaveLength(1)
  expect(within(ipCard()).getByLabelText('IP range')).toHaveFocus()

  // The same when the button is reached by Tab and pressed with the space bar, in step 4's card.
  await user.selectOptions(kindPicker(), 'Hostname contains')
  await enter(user, screen.getByLabelText('Hostname contains'), '_prt')
  await user.tab()
  expect(addButton()).toHaveFocus()
  await user.keyboard(' ')
  expect(getState().review.rules).toHaveLength(2)
  expect(screen.getByLabelText('Hostname contains')).toHaveFocus()

  // A vendor is chosen from a list, so the focus goes back to the list.
  await user.selectOptions(kindPicker(), 'MAC vendor')
  await user.selectOptions(screen.getByLabelText('MAC vendor'), 'Polycom (5,030)')
  await user.click(addButton())
  expect(getState().review.rules).toHaveLength(3)
  expect(screen.getByLabelText('MAC vendor')).toHaveFocus()
})

// The Remove of a rule that is clicked is gone with its rule. The focus goes to the Remove of the
// rule below it, or else of the one above it, so it is not dropped on the page. The range is the only
// rule of step 2's card, so with it gone the focus goes to the card's box for the range.
test.each<[string, string, () => HTMLElement]>([
  ['the first rule', RANGE_RULE, () => within(ipCard()).getByLabelText('IP range')],
  ['a rule in the middle', VENDOR_RULE, () => removeButton(HOSTNAME_RULE)],
  ['the last rule', HOSTNAME_RULE, () => removeButton(VENDOR_RULE)],
])('removing %s moves the focus to the next Remove or add row', async (_which, gone, beside) => {
  const user = userEvent.setup()
  discovered()
  threeRules()
  render(<><IpExclusions /><ExclusionRules /></>)

  const card = gone === RANGE_RULE ? ipCard() : rulesCard()
  await user.click(removeButton(gone, within(card)))
  expect(within(card).queryByRole('button', { name: `Remove ${gone}` })).not.toBeInTheDocument()
  expect(getState().review.rules).toHaveLength(2)
  expect(beside()).toHaveFocus()
})

test('removing the only rule moves the focus to the rule type', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => addExclusionRule(s, 'hostname', '_prt'))
  render(<ExclusionRules />)

  await user.click(removeButton(HOSTNAME_RULE))
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
  expect(kindPicker()).toHaveFocus()
})

test('every rule can be removed with the Enter key alone', async () => {
  const user = userEvent.setup()
  discovered()
  threeRules()
  render(<><IpExclusions /><ExclusionRules /></>)

  // Tab reaches the Edit of the first rule and then its Remove. The Enter on the Remove of the range,
  // the only rule of step 2's card, takes it away and leaves the focus on the card's box for the range.
  await user.tab()
  expect(within(ipCard()).getByRole('button', { name: `Edit ${RANGE_RULE}` })).toHaveFocus()
  await user.tab()
  expect(removeButton(RANGE_RULE, within(ipCard()))).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(within(ipCard()).getByLabelText('IP range')).toHaveFocus()

  // Tab goes on to step 4's card. Each Enter on a Remove takes its rule away and leaves the focus on
  // the next one.
  await user.tab()
  expect(screen.getByRole('button', { name: `Edit ${VENDOR_RULE}` })).toHaveFocus()
  await user.tab()
  expect(removeButton(VENDOR_RULE)).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(removeButton(HOSTNAME_RULE)).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(getState().review.rules).toEqual([])
  expect(kindPicker()).toHaveFocus()
})

test('a box of spaces shows no problem and cannot be added', async () => {
  const user = userEvent.setup()
  discovered()
  const { container } = render(<ExclusionRules />)

  // Spaces are nothing yet, as an empty box is: no complaint, no count, and the button is off.
  await user.selectOptions(kindPicker(), 'Hostname contains')
  const hostname = screen.getByLabelText('Hostname contains')
  await enter(user, hostname, '   ')
  expect(hostname).toHaveValue('   ')
  expect(container.querySelector('[aria-live]')).toBeEmptyDOMElement()
  expect(addButton()).toBeDisabled()
  await user.keyboard('{Enter}')
  expect(getState().review.rules).toEqual([])

  // A name with spaces around it is a rule, and the spaces are not part of it.
  await enter(user, hostname, '  _prt  ')
  expect(screen.getByText('Removes 3 devices')).toBeInTheDocument()
  await user.click(addButton())
  expect(getState().review.rules).toEqual([{ id: 'rule-1', kind: 'hostname', value: '_prt' }])
})

test('a range with no device found in it removes none and can still be added', async () => {
  const user = userEvent.setup()
  discovered()
  render(<IpExclusions />)

  // The range is whole, so it is a rule to add: devices found later may be in it.
  await enter(user, screen.getByLabelText('IP range'), '10.250.0.0/24')
  expect(screen.getByText('Removes 0 devices')).toBeInTheDocument()
  expect(addRangeButton()).toBeEnabled()

  await user.click(addRangeButton())
  expect(screen.getByText('IP range 10.250.0.0/24 · removes 0 devices')).toBeInTheDocument()
  expect(getState().review.rules).toEqual([{ id: 'rule-1', kind: 'range', value: '10.250.0.0/24' }])
})

// The sample's three rules (filledSample), as the cards show them once discovery is done: each with the
// devices it removes, which add up to the 344 of the 10,214 found that are not monitored.
test("lists the sample's three rules, each with what it removes", () => {
  discovered(true)
  render(<><IpExclusions /><ExclusionRules /></>)

  // The range is listed in step 2's card, and the printers and the Axis cameras in step 4's.
  expect(ruleLines(ipCard())).toEqual(['IP range 10.10.30.0/24 · removes 64 devices'])
  expect(ruleLines(rulesCard())).toEqual([
    'Hostname contains printer · removes 38 devices',
    'MAC vendor Axis Communications · removes 242 devices',
  ])
  expect(getState().review.nextRuleSeq).toBe(4)
})

// Until discovery is done there is nothing to count, and the devices found so far would only give a
// number that grows while the scan runs. So a rule says that it applies as devices are found, and so
// does the add row for a rule that could be added, in place of "Removes 0 devices". When discovery is
// done the lines turn to counts.
const APPLIES = 'Applies as devices are found'

test('until discovery is done a rule applies as devices are found, and then it counts', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  render(<><IpExclusions /><ExclusionRules /></>)

  expect(ruleLines(ipCard())).toEqual([`IP range 10.10.30.0/24 · ${APPLIES}`])
  expect(ruleLines(rulesCard())).toEqual([
    `Hostname contains printer · ${APPLIES}`,
    `MAC vendor Axis Communications · ${APPLIES}`,
  ])

  // A rule that could be added says the same, and is added the same.
  await enter(user, within(ipCard()).getByLabelText('IP range'), RANGE)
  expect(screen.getByText(APPLIES)).toHaveAttribute('aria-live', 'polite')
  expect(screen.queryByText(/^Removes /)).not.toBeInTheDocument()
  await user.click(addRangeButton())
  expect(ruleLines(ipCard())).toHaveLength(2)
  expect(ruleLines(ipCard())[1]).toBe(`IP range ${RANGE} · ${APPLIES}`)

  // A scan under way is not done: some devices are found, and the lines still do not count them.
  act(() => { updateState(startDiscovery) })
  act(() => { for (let i = 0; i < 30; i++) updateState(advanceDiscovery) })
  expect(getState().discovery.status).toBe('running')
  expect(foundDevices(getState()).length).toBeGreaterThan(0)
  expect(ruleLines(ipCard())).toHaveLength(2)
  expect(ruleLines(ipCard()).every((line) => line?.endsWith(`· ${APPLIES}`))).toBe(true)
  expect(ruleLines(rulesCard()).every((line) => line?.endsWith(`· ${APPLIES}`))).toBe(true)

  act(() => { updateState(skipDiscovery) })
  expect(ruleLines(ipCard())).toEqual([
    'IP range 10.10.30.0/24 · removes 64 devices',
    'IP range 10.64.60.0/24 · removes 232 devices',
  ])
  expect(ruleLines(rulesCard())).toEqual([
    'Hostname contains printer · removes 38 devices',
    'MAC vendor Axis Communications · removes 242 devices',
  ])
  // A line is the rule and then what it does, so no line is just the words: look inside each.
  expect([...ruleLines(ipCard()), ...ruleLines(rulesCard())].some((line) => line?.includes(APPLIES)))
    .toBe(false)
})

// Step 2 shows this card before any discovery, when nothing is found and so no vendor could be
// counted. The vendors to choose from are then every vendor a discovery can find, by name, with no
// count, and a rule on one of them applies as devices are found. When discovery is done the list
// counts the devices found with each vendor.
const vendorPicker = () => screen.getByLabelText('MAC vendor')

test('before discovery the vendors to choose from are every vendor a discovery can find', async () => {
  const user = userEvent.setup()
  filled()
  render(<ExclusionRules />)

  await user.selectOptions(kindPicker(), 'MAC vendor')
  const options = optionsOf(vendorPicker())
  // The line that asks for a choice, then each owner of a MAC address block once, in alphabetical
  // order and with no count.
  const vendors = [...new Set(Object.values(MAC_VENDORS))].sort((a, b) => a.localeCompare(b, 'en'))
  expect(options).toEqual(['Choose a vendor', ...vendors])
  expect(options).toEqual(expect.arrayContaining(['Axis Communications', 'Polycom']))
  expect(options.some((option) => option?.includes('('))).toBe(false)

  // Axis Communications can be chosen and added, and the rule says when it applies.
  await user.selectOptions(vendorPicker(), 'Axis Communications')
  expect(screen.getByText(APPLIES)).toHaveAttribute('aria-live', 'polite')
  expect(addButton()).toBeEnabled()
  await user.click(addButton())
  expect(ruleLines()).toEqual([`MAC vendor Axis Communications · ${APPLIES}`])
  expect(getState().review.rules).toEqual([
    { id: 'rule-1', kind: 'mac-vendor', value: 'Axis Communications' },
  ])
})

test('the vendors have no counts until discovery is done, and then they have', async () => {
  const user = userEvent.setup()
  filled()
  render(<ExclusionRules />)
  await user.selectOptions(kindPicker(), 'MAC vendor')

  // A scan under way has found some of the devices, and a count would only grow.
  act(() => { updateState(startDiscovery) })
  act(() => { for (let i = 0; i < 30; i++) updateState(advanceDiscovery) })
  expect(getState().discovery.status).toBe('running')
  expect(optionsOf(vendorPicker())).toContain('Polycom')
  expect(optionsOf(vendorPicker()).some((option) => option?.includes('('))).toBe(false)

  // When it is done only the vendors with a device found are listed, each with how many.
  act(() => { updateState(skipDiscovery) })
  const counted = optionsOf(vendorPicker())
  expect(counted).toContain('Polycom (5,030)')
  expect(counted).toContain('Axis Communications (242)')
  expect(counted).toEqual(['Choose a vendor', ...macVendorChoices(getState()).map(
    ({ vendor, devices }) => `${vendor} (${devices.toLocaleString('en-US')})`,
  )])
  expect(counted.some((option) => option?.startsWith('Linkwave'))).toBe(false)
})

// Editing a rule. Edit turns the line of a rule into the fields of the add row, filled in with the
// rule, and Save and Cancel. The button and the form are named for the rule they are about, "Edit
// IP range 10.10.30.0/24", like the Remove beside it.
const SAMPLE_RANGE_LINE = 'IP range 10.10.30.0/24 · removes 64 devices'
const PRINTERS = 'Hostname contains printer'
const AXIS = 'MAC vendor Axis Communications'
const PRINTERS_LINE = `${PRINTERS} · removes 38 devices`
const SAMPLE_RANGE = 'IP range 10.10.30.0/24'
const editButton = (rule: string, scope: Scope = screen) =>
  scope.getByRole('button', { name: `Edit ${rule}` })
const editForm = (rule: string) => screen.getByRole('form', { name: `Edit ${rule}` })
const saveButton = (rule: string) => within(editForm(rule)).getByRole('button', { name: 'Save' })
const cancelButton = (rule: string) => within(editForm(rule)).getByRole('button', { name: 'Cancel' })

test('a rule is edited in place', async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<IpExclusions />)

  // The line turns into the fields of the add row, with the rule in them and the focus on its value.
  await user.click(editButton(SAMPLE_RANGE))
  const form = editForm(SAMPLE_RANGE)
  expect(within(form).queryByLabelText('Rule type')).not.toBeInTheDocument()
  const range = within(form).getByLabelText('IP range')
  expect(range).toHaveValue('10.10.30.0/24')
  expect(range).toHaveFocus()
  expect(screen.queryByRole('button', { name: `Remove ${SAMPLE_RANGE}` })).not.toBeInTheDocument()

  // Saved, the rule is the third still, as rule-3, with the count of its new range: none of the 10,214
  // devices is in 10.10.31.0/24, so the 64 of the lab store are monitored again.
  await enter(user, range, '10.10.31.0/24')
  await user.click(saveButton(SAMPLE_RANGE))
  expect(screen.queryByRole('form', { name: /^Edit / })).not.toBeInTheDocument()
  expect(getState().review.rules).toEqual([
    { id: 'rule-1', kind: 'hostname', value: 'printer' },
    { id: 'rule-2', kind: 'mac-vendor', value: 'Axis Communications' },
    { id: 'rule-3', kind: 'range', value: '10.10.31.0/24' },
  ])
  expect(getState().review.nextRuleSeq).toBe(4)
  expect(ruleLines()).toEqual(['IP range 10.10.31.0/24 · removes 0 devices'])
})

test('Save is off while the value has a problem', async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<IpExclusions />)

  // The rule as it is has no problem, though it is in the list: it is not the same rule as itself.
  await user.click(editButton(SAMPLE_RANGE))
  const range = within(editForm(SAMPLE_RANGE)).getByLabelText('IP range')
  expect(saveButton(SAMPLE_RANGE)).toBeEnabled()
  expect(within(editForm(SAMPLE_RANGE)).queryByText(/^This rule |^Enter /)).not.toBeInTheDocument()

  // Text that is no range is named as it is for a rule being added, and Save is off.
  await enter(user, range, 'banana')
  const problem = within(editForm(SAMPLE_RANGE)).getByText('Enter a range like 10.64.60.0/24')
  expect(problem).toHaveAttribute('aria-live', 'polite')
  expect(saveButton(SAMPLE_RANGE)).toBeDisabled()

  // Enter in the box does nothing either, and the line stays a form with what was typed in it.
  await user.keyboard('{Enter}')
  expect(editForm(SAMPLE_RANGE)).toBeInTheDocument()
  expect(range).toHaveValue('banana')
  expect(getState().review.rules[2]).toEqual({ id: 'rule-3', kind: 'range', value: '10.10.30.0/24' })
})

test("Save is off for another rule's value and an empty box, and on for a good value", async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<ExclusionRules />)

  // The sample's hostname rule is "printer": that is another rule's value, in any case. The Axis rule
  // is turned into a hostname rule with it.
  await user.click(editButton(AXIS))
  const form = editForm(AXIS)
  await user.selectOptions(within(form).getByLabelText('Rule type'), 'Hostname contains')
  await enter(user, within(form).getByLabelText('Hostname contains'), ' PRINTER')
  expect(within(form).getByText('This rule is already in the list')).toBeInTheDocument()
  expect(saveButton(AXIS)).toBeDisabled()

  // An empty box is not wrong yet, as in the add row: no complaint, and Save is off all the same.
  await user.clear(within(form).getByLabelText('Hostname contains'))
  expect(within(form).queryByText(/^This rule |^Enter /)).not.toBeInTheDocument()
  expect(saveButton(AXIS)).toBeDisabled()

  await enter(user, within(form).getByLabelText('Hostname contains'), 'plotter')
  expect(saveButton(AXIS)).toBeEnabled()
})

test('Cancel leaves the rule as it was', async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<IpExclusions />)
  const before = getState()

  await user.click(editButton(SAMPLE_RANGE))
  await enter(user, within(editForm(SAMPLE_RANGE)).getByLabelText('IP range'), '10.10.31.0/24')
  await user.click(cancelButton(SAMPLE_RANGE))

  // The line is a line again, as it was, and nothing was saved: the state is the very one it was.
  expect(screen.queryByRole('form', { name: /^Edit / })).not.toBeInTheDocument()
  expect(ruleLines()).toEqual([SAMPLE_RANGE_LINE])
  expect(getState()).toBe(before)

  // What was typed is gone: the form opens again on the rule.
  await user.click(editButton(SAMPLE_RANGE))
  expect(within(editForm(SAMPLE_RANGE)).getByLabelText('IP range')).toHaveValue('10.10.30.0/24')
})

test('Escape cancels the edit as Cancel does, from either field of the form', async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<><IpExclusions /><ExclusionRules /></>)
  const before = getState()
  const ip = within(ipCard())

  // Escape in the value closes the form without saving what was typed, and the focus goes back to
  // the Edit of the rule.
  await user.click(editButton(SAMPLE_RANGE, ip))
  await enter(user, within(editForm(SAMPLE_RANGE)).getByLabelText('IP range'), '10.10.31.0/24')
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('form', { name: /^Edit / })).not.toBeInTheDocument()
  expect(ruleLines(ipCard())).toEqual([SAMPLE_RANGE_LINE])
  expect(getState()).toBe(before)
  expect(editButton(SAMPLE_RANGE, ip)).toHaveFocus()

  // So does Escape in the other field, the kind of rule, which only the form of step 4's card has.
  const printer = 'Hostname contains printer'
  await user.click(editButton(printer))
  await user.click(within(editForm(printer)).getByLabelText('Rule type'))
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('form', { name: /^Edit / })).not.toBeInTheDocument()
  expect(editButton(printer)).toHaveFocus()
})

test('Escape in the add row does not close the form being edited', async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<IpExclusions />)

  // The card has two boxes for a range now: the form's, first, and the add row's.
  await user.click(editButton(SAMPLE_RANGE))
  const [, addBox] = screen.getAllByLabelText('IP range')
  await enter(user, addBox, '10.10.31.0/24')
  await user.keyboard('{Escape}')

  expect(editForm(SAMPLE_RANGE)).toBeInTheDocument()
  expect(addBox).toHaveValue('10.10.31.0/24')
})

test('Save on a rule that was not changed closes the form and saves nothing', async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<IpExclusions />)
  const before = getState()

  await user.click(editButton(SAMPLE_RANGE))
  await user.click(saveButton(SAMPLE_RANGE))
  expect(screen.queryByRole('form', { name: /^Edit / })).not.toBeInTheDocument()
  expect(getState()).toBe(before)
  expect(editButton(SAMPLE_RANGE)).toHaveFocus()
})

test("the focus returns to the rule's Edit button after Save or Cancel", async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<ExclusionRules />)
  const printer = 'Hostname contains printer'

  // Cancel: the button of the form is gone, and the focus is on the Edit of the same rule.
  await user.click(editButton(printer))
  await user.click(cancelButton(printer))
  expect(editButton(printer)).toHaveFocus()

  // Save by its button: the Edit is named for the rule as it is now.
  await user.click(editButton(printer))
  await enter(user, within(editForm(printer)).getByLabelText('Hostname contains'), 'plotter')
  await user.click(saveButton(printer))
  expect(editButton('Hostname contains plotter')).toHaveFocus()

  // Save by Enter in the box, with the keyboard alone: the focus is on the Edit again.
  await user.click(editButton('Hostname contains plotter'))
  const form = editForm('Hostname contains plotter')
  await enter(user, within(form).getByLabelText('Hostname contains'), 'copier')
  await user.keyboard('{Enter}')
  expect(getState().review.rules[0].value).toBe('copier')
  expect(editButton('Hostname contains copier')).toHaveFocus()
})

test('a vendor rule is edited with the vendors found, and its own vendor is among them', async () => {
  const user = userEvent.setup()
  discovered(true)
  // No device of Linkwave Technologies is found by this discovery, so the list of vendors found has
  // not got it, and a rule on it has still to show it when it is edited.
  updateState((s) => addExclusionRule(s, 'mac-vendor', 'Linkwave Technologies'))
  render(<ExclusionRules />)
  const linkwave = 'MAC vendor Linkwave Technologies'

  await user.click(editButton(AXIS))
  const vendors = within(editForm(AXIS)).getByLabelText('MAC vendor')
  expect(vendors).toHaveValue('Axis Communications')
  expect(optionsOf(vendors)).toContain('Polycom (5,030)')
  expect(optionsOf(vendors)).not.toContain('Linkwave Technologies')
  await user.selectOptions(vendors, 'Polycom (5,030)')
  await user.click(saveButton(AXIS))
  expect(ruleLines()).toEqual([
    PRINTERS_LINE,
    'MAC vendor Polycom · removes 5,030 devices',
    'MAC vendor Linkwave Technologies · removes 0 devices',
  ])
  expect(getState().review.rules[1]).toEqual({ id: 'rule-2', kind: 'mac-vendor', value: 'Polycom' })

  await user.click(editButton(linkwave))
  expect(within(editForm(linkwave)).getByLabelText('MAC vendor')).toHaveValue('Linkwave Technologies')
  expect(saveButton(linkwave)).toBeEnabled()
})

test('a new kind starts with no value in the form, as in the add row', async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<ExclusionRules />)

  await user.click(editButton(PRINTERS))
  const form = editForm(PRINTERS)
  await user.selectOptions(within(form).getByLabelText('Rule type'), 'MAC vendor')
  expect(within(form).queryByLabelText('Hostname contains')).not.toBeInTheDocument()
  expect(within(form).getByLabelText('MAC vendor')).toHaveValue('')
  expect(saveButton(PRINTERS)).toBeDisabled()

  // The kind of the rule changes with its value, and the rule keeps its id and its place.
  await user.selectOptions(within(form).getByLabelText('MAC vendor'), 'Cisco Systems (686)')
  await user.click(saveButton(PRINTERS))
  expect(getState().review.rules[0]).toEqual({
    id: 'rule-1', kind: 'mac-vendor', value: 'Cisco Systems',
  })
  expect(ruleLines()[0]).toBe('MAC vendor Cisco Systems · removes 686 devices')
})

test('before discovery an edited rule applies as devices are found, vendors by name', async () => {
  const user = userEvent.setup()
  filled(true)
  render(<ExclusionRules />)
  const axis = 'MAC vendor Axis Communications'

  await user.click(editButton(axis))
  const vendors = within(editForm(axis)).getByLabelText('MAC vendor')
  expect(vendors).toHaveValue('Axis Communications')
  expect(optionsOf(vendors)).toContain('Polycom')
  await user.selectOptions(vendors, 'Polycom')
  await user.click(saveButton(axis))

  expect(getState().review.rules[1]).toEqual({ id: 'rule-2', kind: 'mac-vendor', value: 'Polycom' })
  expect(ruleLines()[1]).toBe(`MAC vendor Polycom · ${APPLIES}`)
})

test('one rule is edited at a time, and taking another away leaves the form as it is', async () => {
  const user = userEvent.setup()
  discovered(true)
  updateState((s) => addExclusionRule(s, 'hostname', '_prt'))
  render(<ExclusionRules />)
  const lab = 'Hostname contains _prt'

  // Editing a second rule puts the first line back as it was, and what was typed in it is not saved.
  await user.click(editButton(PRINTERS))
  await enter(user, within(editForm(PRINTERS)).getByLabelText('Hostname contains'), 'plotter')
  await user.click(editButton(lab))
  expect(screen.getAllByRole('form', { name: /^Edit / })).toHaveLength(1)
  expect(editButton(PRINTERS)).toBeInTheDocument()
  expect(getState().review.rules[0].value).toBe('printer')

  // Taking the first rule away leaves the form of the last, with what was typed in it, and the
  // focus goes to the Remove beside the rule that went, as it does without a form.
  await enter(user, within(editForm(lab)).getByLabelText('Hostname contains'), '_cam')
  await user.click(removeButton(PRINTERS))
  expect(removeButton(AXIS)).toHaveFocus()
  expect(within(editForm(lab)).getByLabelText('Hostname contains')).toHaveValue('_cam')

  // Saved, the rule is changed where it is, after step 2's range.
  await user.click(saveButton(lab))
  expect(getState().review.rules).toEqual([
    { id: 'rule-2', kind: 'mac-vendor', value: 'Axis Communications' },
    { id: 'rule-3', kind: 'range', value: '10.10.30.0/24' },
    { id: 'rule-4', kind: 'hostname', value: '_cam' },
  ])
})

// A rule being edited is a form, which has no Remove. When a rule is taken away the focus walks
// past the form to the nearest line that has one, below the rule first and then above it, and only
// when no line has one does it go to the rule type of the add row. Step 4's rules in these tests are
// the printers and the Axis cameras of the sample, and the hostname part `_prt` added after them.
const PRT = 'Hostname contains _prt'

test('removing a rule moves the focus past a form to the Remove below it', async () => {
  const user = userEvent.setup()
  discovered(true)
  updateState((s) => addExclusionRule(s, 'hostname', '_prt'))
  render(<ExclusionRules />)

  // The line below the printers is the form of the Axis rule: the focus goes on to the last rule.
  await user.click(editButton(AXIS))
  await user.click(removeButton(PRINTERS))
  expect(removeButton(PRT)).toHaveFocus()
  expect(editForm(AXIS)).toBeInTheDocument()
})

test('with nothing below the form, the focus goes to the Remove above the rule', async () => {
  const user = userEvent.setup()
  discovered(true)
  updateState((s) => addExclusionRule(s, 'hostname', '_prt'))
  render(<ExclusionRules />)

  // The last rule is edited, so below the Axis rule is a form and nothing after it. The printers are
  // above.
  await user.click(editButton(PRT))
  await user.click(removeButton(AXIS))
  expect(removeButton(PRINTERS)).toHaveFocus()
})

test('with no other Remove, the focus goes to the rule type of the add row', async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<ExclusionRules />)

  // Two rules are in step 4's card, the printers and the Axis one that is edited. The printers go,
  // and no line is left with a Remove. The card has two rule types now, the form's and the add row's,
  // last.
  await user.click(editButton(AXIS))
  await user.click(removeButton(PRINTERS))
  const [, addRowKind] = screen.getAllByLabelText('Rule type')
  expect(addRowKind).toHaveFocus()
})

// Step 2's card, which lists, adds, edits and removes only the IP exclusions: the rules by range of
// the one list. It has no "Rule type", as it offers one kind, and its last line says where the other
// rules are made. The sample's rules are the printers, the Axis cameras and the lab's range, so the
// card lists the range and the 8 Axis cameras in 10.64.60.0/24 are already out of the count.
const TO_STEP_4 = 'Rules by MAC vendor or hostname come in step 4, once devices are found.'

test("step 2's card lists only the IP exclusions and points to step 4", () => {
  discovered(true)
  render(<IpExclusions />)

  expect(
    screen.getByRole('heading', { level: 3, name: 'Exclude IP ranges (optional)' }),
  ).toBeInTheDocument()
  expect(
    screen.getByText('Devices in these ranges are discovered but not monitored, such as a lab.'),
  ).toBeInTheDocument()

  // The one range of the sample, and neither of the rules step 4 makes.
  expect(ruleLines()).toEqual(['IP range 10.10.30.0/24 · removes 64 devices'])
  expect(screen.queryByText(/printer|Axis/)).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Rule type')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add rule' })).not.toBeInTheDocument()
  expect(addRangeButton()).toBeDisabled()

  // The line to step 4 is the last thing in the card.
  const card = screen.getByRole('heading', { level: 3 }).parentElement
  expect(card?.lastElementChild).toHaveTextContent(TO_STEP_4)
})

test('step 2 adds, edits and removes an IP exclusion', async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<IpExclusions />)

  // Add: the range says what it would remove, less the 8 Axis cameras the sample's rule has taken.
  await enter(user, screen.getByLabelText('IP range'), RANGE)
  expect(screen.getByText('Removes 232 devices')).toBeInTheDocument()
  await user.click(addRangeButton())
  expect(ruleLines()).toEqual([
    'IP range 10.10.30.0/24 · removes 64 devices',
    'IP range 10.64.60.0/24 · removes 232 devices',
  ])
  expect(getState().review.rules[3]).toEqual({ id: 'rule-4', kind: 'range', value: RANGE })

  // Edit: only the IP range box, with the rule in it, and Save puts the new value in the one list.
  await user.click(editButton(RANGE_RULE))
  const form = editForm(RANGE_RULE)
  expect(within(form).queryByLabelText('Rule type')).not.toBeInTheDocument()
  const range = within(form).getByLabelText('IP range')
  expect(range).toHaveValue(RANGE)
  await enter(user, range, '10.64.61.0/24')
  await user.click(saveButton(RANGE_RULE))
  expect(ruleLines()[1]).toMatch(/^IP range 10\.64\.61\.0\/24 · removes /)
  expect(getState().review.rules[3]).toEqual({ id: 'rule-4', kind: 'range', value: '10.64.61.0/24' })

  // Remove: the rule goes from the card and from the list, and the others stay.
  await user.click(removeButton('IP range 10.64.61.0/24'))
  expect(ruleLines()).toEqual(['IP range 10.10.30.0/24 · removes 64 devices'])
  expect(getState().review.rules.map((rule) => rule.id)).toEqual(['rule-1', 'rule-2', 'rule-3'])
})

test('removing the only IP exclusion moves the focus to the Range box', async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<IpExclusions />)

  // There is no rule type here, so the first field of the add row is the box for the range.
  await user.click(removeButton(SAMPLE_RANGE))
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
  expect(screen.getByLabelText('IP range')).toHaveFocus()
})

test('with no other Remove, the focus goes to the Range box of the add row', async () => {
  const user = userEvent.setup()
  discovered(true)
  updateState((s) => addExclusionRule(s, 'range', RANGE))
  render(<IpExclusions />)

  // The other range is edited, so it has a form and no Remove, and the IP range box of the add row is
  // where the picker would be. With a rule being edited there are two IP range boxes, the add row's last.
  await user.click(editButton(RANGE_RULE))
  await user.click(removeButton(SAMPLE_RANGE))
  const [, addRowRange] = screen.getAllByLabelText('IP range')
  expect(addRowRange).toHaveFocus()
})

// Step 4's card, which lists, adds, edits and removes only the rules by MAC vendor and hostname. The
// IP exclusions of step 2 are in the same list, so a line under the rules, above the add row, counts
// the devices they remove, as step 2's rows do, with no count until discovery is done.
const SAMPLE_ALSO = 'Also excluded: 64 devices in 10.10.30.0/24, set in step 2.'

test("step 4 lists its two rules and one line for step 2's", () => {
  discovered(true)
  render(<ExclusionRules />)

  // The two rules and not the range, then the line, then the add row, which holds the rule type.
  expect(ruleLines()).toEqual([
    'Hostname contains printer · removes 38 devices',
    'MAC vendor Axis Communications · removes 242 devices',
  ])
  expect(screen.queryByText(/^IP range /)).not.toBeInTheDocument()
  const line = screen.getByText(SAMPLE_ALSO)
  expect(line.previousElementSibling).toBe(screen.getByRole('list'))
  expect(line.nextElementSibling).toContainElement(kindPicker())
})

test("an IP exclusion added in step 2 shows in step 4's line at once", async () => {
  const user = userEvent.setup()
  discovered(true)
  render(<><IpExclusions /><ExclusionRules /></>)
  expect(within(rulesCard()).getByText(SAMPLE_ALSO)).toBeInTheDocument()

  // 10.64.60.0/24 removes 232 devices after the sample's rules, which with the 64 are 296.
  await enter(user, within(ipCard()).getByLabelText('IP range'), RANGE)
  await user.click(addRangeButton())
  expect(within(rulesCard()).queryByText(SAMPLE_ALSO)).not.toBeInTheDocument()
  expect(
    within(rulesCard()).getByText(
      'Also excluded: 296 devices in 10.10.30.0/24 and 10.64.60.0/24, set in step 2.',
    ),
  ).toBeInTheDocument()

  // The card's own list is as it was, and taking the exclusions away takes the line away.
  expect(ruleLines(rulesCard())).toHaveLength(2)
  await user.click(removeButton('IP range 10.10.30.0/24', within(ipCard())))
  await user.click(removeButton(RANGE_RULE, within(ipCard())))
  expect(within(rulesCard()).queryByText(/^Also excluded/)).not.toBeInTheDocument()
})

test('with no IP exclusion there is no line', () => {
  discovered()
  updateState((s) => addExclusionRule(s, 'hostname', '_prt'))
  render(<ExclusionRules />)

  expect(ruleLines()).toEqual(['Hostname contains _prt · removes 3 devices'])
  expect(screen.queryByText(/^Also excluded/)).not.toBeInTheDocument()
})

test('before discovery ends the line names the range with no count', () => {
  filled(true)
  render(<ExclusionRules />)

  expect(screen.getByText('Also excluded: devices in 10.10.30.0/24, set in step 2.')).toBeInTheDocument()
  expect(ruleLines()).toEqual([
    `Hostname contains printer · ${APPLIES}`,
    `MAC vendor Axis Communications · ${APPLIES}`,
  ])
})

test('with no rule in step 4 the line still shows, with no list above it', () => {
  discovered()
  updateState((s) => addExclusionRule(s, 'range', '10.10.30.0/24'))
  render(<ExclusionRules />)

  expect(screen.queryByRole('list')).not.toBeInTheDocument()
  expect(screen.getByText(SAMPLE_ALSO)).toBeInTheDocument()
})
