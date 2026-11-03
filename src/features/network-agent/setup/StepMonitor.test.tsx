import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import { connectAgentNow } from '../logic/install'
import { addCredential, fillSampleMonitor, replaceCredential } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import type { DiscoveryState } from '../types'
import { StepMonitor } from './StepMonitor'

beforeEach(() => {
  localStorage.clear()
  updateState(startSetup)
  updateState(connectAgentNow)
})

type User = ReturnType<typeof userEvent.setup>

const NEED_TARGET = 'Add at least one IP range or address.'
const FIX_LINES = 'Fix the lines marked in red.'
const NEED_CREDENTIAL = 'Add at least one complete SNMP credential.'

function renderStep(onContinue: () => void = () => {}) {
  return render(<StepMonitor onContinue={onContinue} />)
}

// A box's hint sits inside its label, so the boxes are found by the start of their name.
const targetsBox = () => screen.getByRole('textbox', { name: /^IP ranges and individual IPs/ })
const neverScanBox = () => screen.getByRole('textbox', { name: /^Never scan/ })
const startButton = () => screen.getByRole('button', { name: 'Start discovery' })

async function enter(user: User, box: HTMLElement, text: string) {
  await user.click(box)
  await user.paste(text)
}

// Lists one complete v2c credential straight in the saved state, so a test about the ranges does
// not have to fill in the credentials editor.
function addCompleteCredential() {
  updateState((s) => addCredential(s, 'v2c'))
  updateState((s) => replaceCredential(s, { id: 'cred-1', version: 'v2c', community: 'acme-ro-7Rq2' }))
}

test('opens with its heading, an intro line and all three sections', () => {
  renderStep()

  expect(screen.getByRole('heading', { level: 2, name: 'Tell us what to monitor' })).toBeInTheDocument()
  expect(
    screen.getByText('Nothing else is needed before discovery: the ranges to scan and the credentials to try.'),
  ).toBeInTheDocument()
  // Each of the three sections puts its own heading over its card.
  for (const heading of ['IP ranges and individual IPs', 'SNMP credentials to try, in order', 'Flow and syslog']) {
    expect(screen.getByRole('heading', { level: 3, name: heading })).toBeInTheDocument()
  }
  expect(targetsBox()).toBeInTheDocument()
  expect(neverScanBox()).toBeInTheDocument()
})

test('Start discovery is the only solid blue button, whatever is answered', async () => {
  const user = userEvent.setup()
  renderStep()
  const solidButtons = () =>
    screen.getAllByRole('button').filter((button) => button.style.background === 'var(--blue)')

  // Both questions open on No, and that answer is outlined rather than filled.
  expect(solidButtons()).toEqual([startButton()])

  for (const yes of screen.getAllByRole('button', { name: 'Yes' })) await user.click(yes)
  expect(solidButtons()).toEqual([startButton()])
})

test('Start discovery is blocked until there is something to scan', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  renderStep(onContinue)

  // Nothing typed yet.
  expect(startButton()).toBeDisabled()
  expect(screen.getByText(NEED_TARGET)).toBeInTheDocument()

  // Blank lines and spaces are not a target either, and are not a mistake to fix.
  await enter(user, targetsBox(), '\n   \n\n')
  expect(startButton()).toBeDisabled()
  expect(screen.getByText(NEED_TARGET)).toBeInTheDocument()
  expect(screen.queryByText(FIX_LINES)).not.toBeInTheDocument()

  await user.click(startButton())
  expect(onContinue).not.toHaveBeenCalled()
})

test('shows the reason beside the button in muted text', () => {
  renderStep()

  expect(screen.getByText(NEED_TARGET)).toHaveStyle({ color: 'var(--muted)' })
  // The reason sits right after the button.
  expect(startButton().nextElementSibling).toBe(screen.getByText(NEED_TARGET))
})

test('Start discovery stays blocked while a line in either box needs fixing', async () => {
  const user = userEvent.setup()
  addCompleteCredential()
  renderStep()

  await enter(user, targetsBox(), '10.10.0.0/16\nbanana')
  expect(startButton()).toBeDisabled()
  expect(screen.getByText(FIX_LINES)).toBeInTheDocument()

  // The bad line is fixed, so the credential and the range are enough.
  await user.clear(targetsBox())
  await enter(user, targetsBox(), '10.10.0.0/16')
  expect(startButton()).toBeEnabled()
  expect(screen.queryByText(FIX_LINES)).not.toBeInTheDocument()

  // Now the never-scan box has one: the range is fine, and the bad line is the only problem.
  await enter(user, neverScanBox(), 'nope')
  expect(screen.getByText(/^Line 1: nope — /)).toHaveStyle({ color: 'var(--red)' })
  expect(startButton()).toBeDisabled()
  expect(screen.getByText(FIX_LINES)).toBeInTheDocument()
})

test('says so when never-scan takes off every address', async () => {
  const user = userEvent.setup()
  addCompleteCredential()
  renderStep()

  await enter(user, targetsBox(), '10.10.5.0/24')
  await enter(user, neverScanBox(), '10.10.0.0/16')

  expect(startButton()).toBeDisabled()
  expect(screen.getByText('Every address you listed is on the never-scan list.')).toBeInTheDocument()
})

test('asks for a credential once there is something to scan', async () => {
  const user = userEvent.setup()
  renderStep()

  await enter(user, targetsBox(), '10.10.0.0/16')

  expect(startButton()).toBeDisabled()
  expect(screen.getByText('Add at least one complete SNMP credential.')).toBeInTheDocument()
})

test('Start discovery runs onContinue once the ranges and a credential are in', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  addCompleteCredential()
  renderStep(onContinue)
  expect(startButton()).toBeDisabled()

  await enter(user, targetsBox(), '10.10.0.0/16\n10.10.5.20')

  expect(startButton()).toBeEnabled()
  // With nothing in the way, no reason is shown.
  expect(screen.queryByText(NEED_TARGET)).not.toBeInTheDocument()
  expect(screen.queryByText(FIX_LINES)).not.toBeInTheDocument()
  expect(onContinue).not.toHaveBeenCalled()

  await user.click(startButton())
  expect(onContinue).toHaveBeenCalledTimes(1)
})

test('one complete credential unblocks Start discovery', async () => {
  const user = userEvent.setup()
  renderStep()
  await enter(user, targetsBox(), '10.10.0.0/16')
  expect(startButton()).toBeDisabled()
  expect(screen.getByText(NEED_CREDENTIAL)).toBeInTheDocument()

  // A credential that is added but not filled in does not count.
  await user.click(screen.getByRole('button', { name: '+ Add SNMPv2c community' }))
  expect(screen.getByText('1. SNMPv2c community')).toBeInTheDocument()
  expect(startButton()).toBeDisabled()
  expect(screen.getByText(NEED_CREDENTIAL)).toBeInTheDocument()

  await enter(user, screen.getByLabelText('Community string'), 'acme-ro-7Rq2')
  expect(startButton()).toBeEnabled()
  expect(screen.queryByText(NEED_CREDENTIAL)).not.toBeInTheDocument()

  // One that is still being filled in beside it does not hold Start discovery back.
  await user.click(screen.getByRole('button', { name: '+ Add SNMPv3 user' }))
  expect(screen.getByText('Enter the user name.')).toBeInTheDocument()
  expect(startButton()).toBeEnabled()
})

test('removing it blocks again', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  renderStep(onContinue)
  await enter(user, targetsBox(), '10.10.0.0/16')
  await user.click(screen.getByRole('button', { name: '+ Add SNMPv2c community' }))
  await enter(user, screen.getByLabelText('Community string'), 'acme-ro-7Rq2')
  expect(startButton()).toBeEnabled()

  await user.click(screen.getByRole('button', { name: 'Remove SNMPv2c community 1' }))

  expect(screen.getByText('No credentials yet.')).toBeInTheDocument()
  expect(startButton()).toBeDisabled()
  expect(screen.getByText(NEED_CREDENTIAL)).toBeInTheDocument()
  await user.click(startButton())
  expect(onContinue).not.toHaveBeenCalled()
})

test('Start discovery starts discovery over what step 2 holds, before it moves on', async () => {
  const user = userEvent.setup()
  // What the discovery says at the moment the step is told to continue: the page saves the next
  // step then, so the snapshot has to be saved already for a reload on step 3 to find it.
  const atContinue: DiscoveryState[] = []
  updateState(fillSampleMonitor)
  renderStep(() => atContinue.push(getState().discovery))
  expect(getState().discovery.status).toBe('idle')

  await user.click(startButton())

  const expected = {
    status: 'running',
    ticks: 0,
    snapshot: {
      targetsText: SAMPLE_TARGETS_TEXT,
      neverScanText: '',
      credentialIds: ['cred-1', 'cred-2'],
      flow: true,
      syslog: true,
      credentialsFingerprint: expect.stringMatching(/^[0-9a-f]{1,8}$/),
      extraFlowListener: false,
    },
    extraScan: null,
  }
  expect(getState().discovery).toEqual(expected)
  expect(atContinue).toEqual([expected])
})

test('a blocked Start discovery starts nothing', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  renderStep(onContinue)

  await user.click(startButton()) // disabled, so nothing happens

  expect(getState().discovery).toEqual({ status: 'idle', ticks: 0, snapshot: null, extraScan: null })
  expect(onContinue).not.toHaveBeenCalled()
})
