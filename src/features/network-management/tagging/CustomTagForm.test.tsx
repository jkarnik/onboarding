import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { SAMPLE_RULES } from '../data/sampleData'
import type { CustomTagRule } from '../types'
import { CustomTagForm } from './CustomTagForm'

type User = ReturnType<typeof userEvent.setup>

// The sample custom tag, with the guard that fails loudly if the samples ever change order.
const secondSample = SAMPLE_RULES[1]
if (secondSample.kind !== 'custom') throw new Error('SAMPLE_RULES[1] should be the custom tag')
const sampleTag: CustomTagRule = secondSample
const sampleTarget = sampleTag.target
if (sampleTarget.kind !== 'metrics') throw new Error('The sample custom tag should be on metrics')

const RANGE_MESSAGE = 'Enter an IPv4 range like 10.64.0.0/16.'

// A message from the range field sits inside its label, so the label is matched by its start.
const rangeField = () => screen.getByLabelText(/^IP range/)
const saveButton = () => screen.getByRole('button', { name: 'Save tag' })

const renderForm = (initial?: CustomTagRule) => {
  const onSave = vi.fn()
  const onCancel = vi.fn()
  render(<CustomTagForm initial={initial} onSave={onSave} onCancel={onCancel} />)
  return { onSave, onCancel }
}

async function fillBasics(user: User) {
  await user.type(screen.getByLabelText('Rule name'), 'Owner tag')
  await user.type(screen.getByLabelText('Tag key'), 'owner')
  await user.type(screen.getByLabelText('Tag value'), 'netops')
}

async function chooseDevices(user: User, how: string) {
  await user.click(screen.getByRole('radio', { name: 'Devices' }))
  await user.selectOptions(screen.getByLabelText('Choose devices'), how)
}

// The range goes in by pasting, like the regex pattern in the regex form's tests.
async function enterRange(user: User, text: string) {
  await user.click(rangeField())
  await user.paste(text)
}

test('tags devices in an IP range and counts them', async () => {
  const user = userEvent.setup()
  renderForm()
  await chooseDevices(user, 'IP range')

  await enterRange(user, '10.64.0.0/16')
  expect(screen.getByText('Applies to 10 devices')).toBeInTheDocument()

  await user.selectOptions(screen.getByLabelText('Apply to devices from'), 'Juniper Mist only')
  expect(screen.getByText('Applies to 3 devices')).toBeInTheDocument()
})

test('rejects a bad range', async () => {
  const user = userEvent.setup()
  renderForm()
  await fillBasics(user)
  await chooseDevices(user, 'IP range')
  expect(screen.queryByText(RANGE_MESSAGE)).not.toBeInTheDocument() // nothing typed yet
  expect(screen.queryByText('Pick at least one device.')).not.toBeInTheDocument()
  expect(saveButton()).toBeDisabled()

  await enterRange(user, 'banana')
  expect(screen.getByText(RANGE_MESSAGE)).toBeInTheDocument()
  expect(screen.getByText('Applies to 0 devices')).toBeInTheDocument()
  expect(saveButton()).toBeDisabled()

  await user.clear(rangeField())
  await enterRange(user, '10.64.0.0/33')
  expect(screen.getByText(RANGE_MESSAGE)).toBeInTheDocument()
  expect(saveButton()).toBeDisabled()

  await user.clear(rangeField())
  await enterRange(user, '10.64.0.0/16')
  expect(screen.queryByText(RANGE_MESSAGE)).not.toBeInTheDocument()
  expect(saveButton()).toBeEnabled()
})

test('picks metrics by group', async () => {
  const user = userEvent.setup()
  renderForm()
  await user.click(screen.getByRole('radio', { name: 'Metrics' }))

  await user.click(screen.getByRole('checkbox', { name: 'Optics' }))
  expect(screen.getByText('Applies to 3 metrics')).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'Optics' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Optic laser bias current' })).toBeChecked()

  await user.click(screen.getByRole('checkbox', { name: 'Optic laser bias current' }))
  expect(screen.getByRole('checkbox', { name: 'Optics' })).toBePartiallyChecked()
  expect(screen.getByRole('checkbox', { name: 'Optics' })).not.toBeChecked()
  expect(screen.getByText('Applies to 2 metrics')).toBeInTheDocument()
})

test('needs a name, a key, a value and something to tag before it can be saved', async () => {
  const user = userEvent.setup()
  renderForm()
  expect(saveButton()).toBeDisabled()

  await fillBasics(user)
  expect(saveButton()).toBeDisabled()
  expect(screen.getByText('Pick at least one device.')).toBeInTheDocument()

  await user.click(screen.getByRole('checkbox', { name: 'TX-DAL-STR405-SW1' }))
  expect(screen.queryByText('Pick at least one device.')).not.toBeInTheDocument()
  expect(saveButton()).toBeEnabled()

  await user.clear(screen.getByLabelText('Tag value'))
  expect(saveButton()).toBeDisabled()
  await user.type(screen.getByLabelText('Tag value'), '   ')
  expect(saveButton()).toBeDisabled() // spaces are not a value
  await user.type(screen.getByLabelText('Tag value'), 'netops')
  expect(saveButton()).toBeEnabled()

  await user.clear(screen.getByLabelText('Tag key'))
  expect(saveButton()).toBeDisabled()
  await user.type(screen.getByLabelText('Tag key'), 'owner')
  await user.clear(screen.getByLabelText('Rule name'))
  expect(saveButton()).toBeDisabled()
})

test('picks devices one by one and counts them', async () => {
  const user = userEvent.setup()
  renderForm()
  expect(screen.getByRole('radio', { name: 'Devices' })).toBeChecked()
  expect(screen.getByLabelText('Choose devices')).toHaveValue('selection')
  expect(screen.getAllByRole('checkbox')).toHaveLength(16)
  expect(screen.getByText('Applies to 0 devices')).toBeInTheDocument()

  await user.click(screen.getByRole('checkbox', { name: 'TX-DAL-STR405-SW1' }))
  expect(screen.getByText('Applies to 1 device')).toBeInTheDocument()

  await user.click(screen.getByRole('checkbox', { name: 'NY-NYC-HQ01-RTR1' }))
  await user.click(screen.getByRole('checkbox', { name: 'lab-switch-old' }))
  expect(screen.getByText('Applies to 3 devices')).toBeInTheDocument()

  await user.click(screen.getByRole('checkbox', { name: 'NY-NYC-HQ01-RTR1' }))
  expect(screen.getByText('Applies to 2 devices')).toBeInTheDocument()
})

test('drops picked devices that are no longer in the source', async () => {
  const user = userEvent.setup()
  const { onSave } = renderForm()
  await fillBasics(user)
  await user.click(screen.getByRole('checkbox', { name: 'FL-MIA-STR207-MX1' })) // Cisco Meraki
  await user.click(screen.getByRole('checkbox', { name: 'WA-SEA-STR420-AP1' })) // Juniper Mist
  await user.click(screen.getByRole('checkbox', { name: 'TX-DAL-STR405-SW1' })) // Network Agent
  expect(screen.getByText('Applies to 3 devices')).toBeInTheDocument()

  await user.selectOptions(screen.getByLabelText('Apply to devices from'), 'Cisco Meraki only')
  expect(screen.getAllByRole('checkbox')).toHaveLength(3)
  expect(screen.queryByRole('checkbox', { name: 'WA-SEA-STR420-AP1' })).not.toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'FL-MIA-STR207-MX1' })).toBeChecked()
  expect(screen.getByText('Applies to 1 device')).toBeInTheDocument()

  // The dropped picks stay dropped when the source widens again.
  await user.selectOptions(screen.getByLabelText('Apply to devices from'), 'All sources')
  expect(screen.getByRole('checkbox', { name: 'WA-SEA-STR420-AP1' })).not.toBeChecked()
  expect(screen.getByText('Applies to 1 device')).toBeInTheDocument()

  await user.click(saveButton())
  expect(onSave.mock.calls[0][0].target).toStrictEqual({
    kind: 'devices', by: 'selection', hostnames: ['FL-MIA-STR207-MX1'],
  })
})

test('saves the range without the spaces around it', async () => {
  const user = userEvent.setup()
  const { onSave } = renderForm()
  await fillBasics(user)
  await chooseDevices(user, 'IP range')

  await enterRange(user, '  10.64.0.0/16  ')
  expect(screen.getByText('Applies to 10 devices')).toBeInTheDocument()
  await user.click(saveButton())

  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave.mock.calls[0][0]).toStrictEqual({
    kind: 'custom',
    name: 'Owner tag',
    source: 'all',
    key: 'owner',
    value: 'netops',
    target: { kind: 'devices', by: 'range', cidr: '10.64.0.0/16' },
  })
})

test('tags every device in the chosen source', async () => {
  const user = userEvent.setup()
  const { onSave } = renderForm()
  await fillBasics(user)
  await user.selectOptions(screen.getByLabelText('Apply to devices from'), 'Cisco Meraki only')

  await chooseDevices(user, 'All devices in these sources')
  expect(screen.getByText('Applies to 3 devices')).toBeInTheDocument()
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  await user.click(saveButton())

  expect(onSave.mock.calls[0][0]).toStrictEqual({
    kind: 'custom',
    name: 'Owner tag',
    source: 'cisco-meraki',
    key: 'owner',
    value: 'netops',
    target: { kind: 'devices', by: 'source' },
  })
})

test('counts one metric as 1 metric and saves the metrics in the picker order', async () => {
  const user = userEvent.setup()
  const { onSave } = renderForm()
  await fillBasics(user)
  await user.click(screen.getByRole('radio', { name: 'Metrics' }))
  expect(screen.getByText('Applies to 0 metrics')).toBeInTheDocument()
  expect(screen.getByText('Pick at least one metric.')).toBeInTheDocument()
  expect(saveButton()).toBeDisabled()

  await user.click(screen.getByRole('checkbox', { name: 'Temperature' }))
  expect(screen.getByText('Applies to 1 metric')).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'System' })).toBePartiallyChecked()
  expect(saveButton()).toBeEnabled()

  await user.click(screen.getByRole('checkbox', { name: 'CPU utilization' }))
  await user.click(saveButton())
  expect(onSave.mock.calls[0][0].target).toStrictEqual({
    kind: 'metrics', metrics: ['CPU utilization', 'Temperature'],
  })
})

test('opens with the tag it is editing', () => {
  renderForm(sampleTag)
  expect(screen.getByLabelText('Rule name')).toHaveValue('Optics team owns optic metrics')
  expect(screen.getByLabelText('Apply to devices from')).toHaveValue('all')
  expect(screen.getByLabelText('Tag key')).toHaveValue('owner')
  expect(screen.getByLabelText('Tag value')).toHaveValue('optics-team')
  expect(screen.getByRole('radio', { name: 'Metrics' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Optic receive power' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Optic transmit power' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Optic laser bias current' })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Optics' })).toBePartiallyChecked()
  expect(screen.getByText('Applies to 2 metrics')).toBeInTheDocument()
  expect(saveButton()).toBeEnabled()
})

const onDevices = (target: Extract<CustomTagRule['target'], { kind: 'devices' }>): CustomTagRule => ({
  ...sampleTag, source: 'cisco-meraki', target,
})

test('opens a tag on picked devices, counting only the ones in its source', () => {
  renderForm(onDevices({
    kind: 'devices', by: 'selection', hostnames: ['FL-MIA-STR207-MX1', 'WA-SEA-STR420-AP1', 'no-such-device'],
  }))
  expect(screen.getByRole('radio', { name: 'Devices' })).toBeChecked()
  expect(screen.getByLabelText('Choose devices')).toHaveValue('selection')
  expect(screen.getByRole('checkbox', { name: 'FL-MIA-STR207-MX1' })).toBeChecked()
  expect(screen.getByText('Applies to 1 device')).toBeInTheDocument()
})

test('opens a tag on an IP range', () => {
  // FL-MIA-STR207-MX1 (10.64.1.1) is the only Meraki device in store FL-MIA-STR207's /26.
  renderForm(onDevices({ kind: 'devices', by: 'range', cidr: '10.64.1.0/26' }))
  expect(screen.getByLabelText('Choose devices')).toHaveValue('range')
  expect(rangeField()).toHaveValue('10.64.1.0/26')
  expect(screen.getByText('Applies to 1 device')).toBeInTheDocument()
})

test('opens a tag on every device in its source', () => {
  renderForm(onDevices({ kind: 'devices', by: 'source' }))
  expect(screen.getByLabelText('Choose devices')).toHaveValue('source')
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  expect(screen.getByText('Applies to 3 devices')).toBeInTheDocument()
})

test('saves a new rule and leaves the one it was given alone', async () => {
  const user = userEvent.setup()
  const before = JSON.stringify(sampleTag)
  const { onSave } = renderForm(sampleTag)

  await user.click(saveButton())
  const unchanged = onSave.mock.calls[0][0]
  expect(unchanged).toStrictEqual({
    kind: 'custom',
    name: sampleTag.name,
    source: 'all',
    key: 'owner',
    value: 'optics-team',
    target: { kind: 'metrics', metrics: ['Optic receive power', 'Optic transmit power'] },
  })
  expect(unchanged).not.toBe(sampleTag)
  expect(unchanged.target).not.toBe(sampleTag.target)
  expect(unchanged.target.metrics).not.toBe(sampleTarget.metrics)

  await user.click(screen.getByRole('checkbox', { name: 'Optic laser bias current' }))
  await user.click(saveButton())
  expect(onSave.mock.calls[1][0].target.metrics).toHaveLength(3)
  expect(JSON.stringify(sampleTag)).toBe(before)
})

test('keeps what was picked for devices and for metrics when switching between them', async () => {
  const user = userEvent.setup()
  renderForm()
  await user.click(screen.getByRole('checkbox', { name: 'TX-DAL-STR405-SW1' }))
  await user.click(screen.getByRole('radio', { name: 'Metrics' }))
  await user.click(screen.getByRole('checkbox', { name: 'Power' }))
  expect(screen.getByText('Applies to 2 metrics')).toBeInTheDocument()

  await user.click(screen.getByRole('radio', { name: 'Devices' }))
  expect(screen.getByText('Applies to 1 device')).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'TX-DAL-STR405-SW1' })).toBeChecked()
})

test('cancel hands control back without saving', async () => {
  const user = userEvent.setup()
  const { onSave, onCancel } = renderForm()
  await fillBasics(user)
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onCancel).toHaveBeenCalledTimes(1)
  expect(onSave).not.toHaveBeenCalled()
})
