import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { macVendorChoices } from '../logic/exclusions'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { ExclusionRules } from './ExclusionRules'

beforeEach(() => localStorage.clear())

const RANGE = '10.64.60.0/24'

// A demo with the presenter's sample in step 2 and discovery run to the end, so all 9,870 devices
// are found.
function discovered() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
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
  const preview = screen.getByText('Removes 232 devices')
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
  expect(screen.getByText('Range 10.64.60.0/24 · removes 232 devices')).toBeInTheDocument()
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
  expect(range).toHaveTextContent('Range 10.64.60.0/24 · removes 232 devices')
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

  // Part of a name is enough.
  await enter(user, screen.getByLabelText('Hostname contains'), '_Printer')
  expect(screen.getByText('Removes 3 devices')).toBeInTheDocument()
  await user.click(addButton())
  expect(screen.getByText('Hostname contains _Printer · removes 3 devices')).toBeInTheDocument()
  expect(getState().review.rules).toEqual([{ id: 'rule-1', kind: 'hostname', value: '_Printer' }])
})
