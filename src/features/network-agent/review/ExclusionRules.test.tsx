import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from '../logic/discovery'
import { addExclusionRule, macVendorChoices } from '../logic/exclusions'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { ExclusionRules } from './ExclusionRules'

beforeEach(() => localStorage.clear())

const RANGE = '10.64.60.0/24'

// A demo with the presenter's sample in step 2 and discovery run to the end, so all 10,214 devices
// are found. Most of these tests are of the list as a customer builds it, rule by rule, so they start
// from a list of none: the three rules the sample's fill sets are left out, and so is the counter that
// moved past their ids. Without them the 8 cameras in the range below are monitored like the rest, and
// the range holds 240 devices. The sample's own rules have a test at the end.
function discovered(sampleRules = false) {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  if (!sampleRules) updateState((s) => ({ ...s, review: { ...s.review, rules: [], nextRuleSeq: 1 } }))
  updateState(startDiscovery)
  updateState(skipDiscovery)
}

type User = ReturnType<typeof userEvent.setup>

const addButton = () => screen.getByRole('button', { name: 'Add rule' })
const kindPicker = () => screen.getByLabelText('Rule type')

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
const RANGE_RULE = 'Range 10.64.60.0/24'
const VENDOR_RULE = 'MAC vendor Polycom'
const HOSTNAME_RULE = 'Hostname contains _prt'

function threeRules() {
  updateState((s) => addExclusionRule(s, 'range', RANGE))
  updateState((s) => addExclusionRule(s, 'mac-vendor', 'Polycom'))
  updateState((s) => addExclusionRule(s, 'hostname', '_prt'))
}

// The button that takes a rule away is named for the rule: "Remove Range 10.64.60.0/24".
const removeButton = (rule: string) => screen.getByRole('button', { name: `Remove ${rule}` })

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
  render(<ExclusionRules />)

  expect(screen.getByRole('heading', { level: 3, name: 'Exclusion rules' })).toBeInTheDocument()
  expect(screen.getByText('Rules also apply to future discoveries.')).toBeInTheDocument()

  // Nothing typed yet: no line about it, not even a complaint, and nothing to add.
  const range = screen.getByLabelText('Range')
  expect(screen.queryByText(/^Removes /)).not.toBeInTheDocument()
  expect(screen.queryByText(/^Enter /)).not.toBeInTheDocument()
  expect(addButton()).toBeDisabled()

  // A range says how many devices it would remove before it is added, and can be added.
  await enter(user, range, RANGE)
  const preview = screen.getByText('Removes 240 devices')
  expect(preview).toHaveAttribute('aria-live', 'polite')
  expect(addButton()).toBeEnabled()

  // One address is a range of one device.
  await enter(user, range, '10.10.24.1')
  expect(screen.getByText('Removes 1 device')).toBeInTheDocument()

  // Text that is no range gives the problem in place of the count, and cannot be added.
  await enter(user, range, 'banana')
  expect(screen.getByText('Enter a range like 10.64.60.0/24')).toBeInTheDocument()
  expect(screen.queryByText(/^Removes /)).not.toBeInTheDocument()
  expect(addButton()).toBeDisabled()

  // Looking at a rule adds nothing.
  expect(getState().review.rules).toEqual([])
})

test('adds and removes rules', async () => {
  const user = userEvent.setup()
  discovered()
  render(<ExclusionRules />)

  // The range is the first rule. Adding empties the box and keeps the kind.
  await enter(user, screen.getByLabelText('Range'), RANGE)
  await user.click(addButton())
  expect(screen.getByText('Range 10.64.60.0/24 · removes 240 devices')).toBeInTheDocument()
  expect(screen.getByLabelText('Range')).toHaveValue('')
  expect(kindPicker()).toHaveValue('range')
  expect(addButton()).toBeDisabled()

  // Polycom is next. The range already removes 168 of its 5,030 devices, so it removes the other
  // 4,862.
  await user.selectOptions(kindPicker(), 'MAC vendor')
  await user.selectOptions(screen.getByLabelText('MAC vendor'), 'Polycom (5,030)')
  expect(screen.getByText('Removes 4,862 devices')).toBeInTheDocument()
  await user.click(addButton())
  const [range, polycom] = within(screen.getByRole('list')).getAllByRole('listitem')
  expect(range).toHaveTextContent('Range 10.64.60.0/24 · removes 240 devices')
  expect(polycom).toHaveTextContent('MAC vendor Polycom · removes 4,862 devices')

  // The kind stays and the vendor goes, and a rule in the list cannot be added twice.
  expect(kindPicker()).toHaveValue('mac-vendor')
  expect(screen.getByLabelText('MAC vendor')).toHaveValue('')
  await user.selectOptions(screen.getByLabelText('MAC vendor'), 'Polycom (5,030)')
  expect(screen.getByText('This rule is already in the list')).toBeInTheDocument()
  expect(addButton()).toBeDisabled()

  // Taking the range away leaves its Polycom phones to the Polycom rule, which now removes all
  // 5,030, and only that rule is left.
  await user.click(within(range).getByRole('button', { name: 'Remove Range 10.64.60.0/24' }))
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  expect(screen.getByText('MAC vendor Polycom · removes 5,030 devices')).toBeInTheDocument()
  expect(getState().review.rules).toEqual([{ id: 'rule-2', kind: 'mac-vendor', value: 'Polycom' }])
})

test('offers the MAC vendors found', async () => {
  const user = userEvent.setup()
  discovered()
  render(<ExclusionRules />)

  // The kinds, in the order a customer is offered them.
  expect(optionsOf(kindPicker())).toEqual(['Range', 'MAC vendor', 'Hostname contains'])

  // A vendor is chosen from a list, so the box for a range gives way to it. Nothing is chosen yet,
  // and no complaint is made: the one "Choose a vendor" on the screen is the option that asks.
  await user.selectOptions(kindPicker(), 'MAC vendor')
  const vendors = screen.getByLabelText('MAC vendor')
  expect(screen.queryByLabelText('Range')).not.toBeInTheDocument()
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
  await enter(user, screen.getByLabelText('Range'), 'banana')
  expect(screen.getByText('Enter a range like 10.64.60.0/24')).toBeInTheDocument()
  await user.selectOptions(kindPicker(), 'Hostname contains')
  expect(screen.queryByLabelText('Range')).not.toBeInTheDocument()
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
  const { container } = render(<ExclusionRules />)
  const submits = watchSubmits(container)

  await enter(user, screen.getByLabelText('Range'), RANGE)
  await user.keyboard('{Enter}')

  // The rule is in the list as if the button had been pressed, and the box is ready for the next.
  expect(screen.getByText('Range 10.64.60.0/24 · removes 240 devices')).toBeInTheDocument()
  expect(getState().review.rules).toEqual([{ id: 'rule-1', kind: 'range', value: RANGE }])
  expect(screen.getByLabelText('Range')).toHaveValue('')
  expect(screen.getByLabelText('Range')).toHaveFocus()

  // Enter made one submit, and it was stopped before it could reload the page.
  expect(submits).toEqual([true])
})

test('Enter in the box does nothing while the rule has a problem', async () => {
  const user = userEvent.setup()
  discovered()
  const { container } = render(<ExclusionRules />)
  const submits = watchSubmits(container)
  const range = screen.getByLabelText('Range')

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
  render(<ExclusionRules />)

  // The button is off as soon as the rule is in the list, so the focus does not stay on it.
  await enter(user, screen.getByLabelText('Range'), RANGE)
  await user.click(addButton())
  expect(getState().review.rules).toHaveLength(1)
  expect(screen.getByLabelText('Range')).toHaveFocus()

  // The same when the button is reached by Tab and pressed with the space bar.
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
// rule below it, or else of the one above it, so it is not dropped on the page.
test.each<[string, string, string]>([
  ['the first rule', RANGE_RULE, VENDOR_RULE],
  ['a rule in the middle', VENDOR_RULE, HOSTNAME_RULE],
  ['the last rule', HOSTNAME_RULE, VENDOR_RULE],
])('removing %s moves the focus to the Remove beside it', async (_which, gone, beside) => {
  const user = userEvent.setup()
  discovered()
  threeRules()
  render(<ExclusionRules />)

  await user.click(removeButton(gone))
  expect(screen.queryByRole('button', { name: `Remove ${gone}` })).not.toBeInTheDocument()
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  expect(removeButton(beside)).toHaveFocus()
})

test('removing the only rule moves the focus to the rule type', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => addExclusionRule(s, 'range', RANGE))
  render(<ExclusionRules />)

  await user.click(removeButton(RANGE_RULE))
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
  expect(kindPicker()).toHaveFocus()
})

test('every rule can be removed with the Enter key alone', async () => {
  const user = userEvent.setup()
  discovered()
  threeRules()
  render(<ExclusionRules />)

  // Tab reaches the first Remove. Each Enter takes its rule away and leaves the focus on the next.
  await user.tab()
  expect(removeButton(RANGE_RULE)).toHaveFocus()
  await user.keyboard('{Enter}')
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
  render(<ExclusionRules />)

  // The range is whole, so it is a rule to add: devices found later may be in it.
  await enter(user, screen.getByLabelText('Range'), '10.250.0.0/24')
  expect(screen.getByText('Removes 0 devices')).toBeInTheDocument()
  expect(addButton()).toBeEnabled()

  await user.click(addButton())
  expect(screen.getByText('Range 10.250.0.0/24 · removes 0 devices')).toBeInTheDocument()
  expect(getState().review.rules).toEqual([{ id: 'rule-1', kind: 'range', value: '10.250.0.0/24' }])
})

// The rules the sample's fill sets, as the list shows them once discovery is done: each with the devices
// it removes, which add up to the 344 of the 10,214 found that are not monitored.
test("lists the sample's three rules, each with what it removes", () => {
  discovered(true)
  render(<ExclusionRules />)

  const items = within(screen.getByRole('list')).getAllByRole('listitem')
  expect(items.map((item) => item.querySelector('span')?.textContent)).toEqual([
    'Hostname contains printer · removes 38 devices',
    'MAC vendor Axis Communications · removes 242 devices',
    'Range 10.10.30.0/24 · removes 64 devices',
  ])
  expect(getState().review.nextRuleSeq).toBe(4)
})

// Until discovery is done there is nothing to count, and the devices found so far would only give a
// number that grows while the scan runs. So a rule says that it applies as devices are found, and so
// does the add row for a rule that could be added, in place of "Removes 0 devices". When discovery is
// done the lines turn to counts.
const APPLIES = 'Applies as devices are found'
const ruleLines = () =>
  within(screen.getByRole('list')).getAllByRole('listitem')
    .map((item) => item.querySelector('span')?.textContent)

test('until discovery is done a rule applies as devices are found, and then it counts', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  render(<ExclusionRules />)

  expect(ruleLines()).toEqual([
    `Hostname contains printer · ${APPLIES}`,
    `MAC vendor Axis Communications · ${APPLIES}`,
    `Range 10.10.30.0/24 · ${APPLIES}`,
  ])

  // A rule that could be added says the same, and is added the same.
  await enter(user, screen.getByLabelText('Range'), RANGE)
  expect(screen.getByText(APPLIES)).toHaveAttribute('aria-live', 'polite')
  expect(screen.queryByText(/^Removes /)).not.toBeInTheDocument()
  await user.click(addButton())
  expect(ruleLines()).toHaveLength(4)
  expect(ruleLines()[3]).toBe(`Range ${RANGE} · ${APPLIES}`)

  // A scan under way is not done: some devices are found, and the lines still do not count them.
  act(() => { updateState(startDiscovery) })
  act(() => { for (let i = 0; i < 30; i++) updateState(advanceDiscovery) })
  expect(getState().discovery.status).toBe('running')
  expect(foundDevices(getState()).length).toBeGreaterThan(0)
  expect(ruleLines()).toHaveLength(4)
  expect(ruleLines().every((line) => line?.endsWith(`· ${APPLIES}`))).toBe(true)

  act(() => { updateState(skipDiscovery) })
  expect(ruleLines().slice(0, 3)).toEqual([
    'Hostname contains printer · removes 38 devices',
    'MAC vendor Axis Communications · removes 242 devices',
    'Range 10.10.30.0/24 · removes 64 devices',
  ])
  expect(ruleLines()[3]).toMatch(/^Range 10\.64\.60\.0\/24 · removes \d+ devices$/)
  expect(screen.queryByText(APPLIES)).not.toBeInTheDocument()
})
