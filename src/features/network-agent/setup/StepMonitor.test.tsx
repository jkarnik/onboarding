import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import { applyLiveMonitor } from '../logic/discovery'
import { recordVersions } from '../logic/history'
import { connectAgentNow } from '../logic/install'
import { addCredential, fillSampleMonitor, replaceCredential } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { liveOver } from '../logic/testStates'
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
      flowRate: '12,000',
      syslogRate: '3,000',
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

test('during setup there is no Save changes or Discover it now', () => {
  renderStep()

  expect(startButton()).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Discover it now' })).not.toBeInTheDocument()
})

// Once monitoring has started, step 2 is opened from the setup summary's Edit link and its button
// saves what changed. The step is mounted in a router, because the button goes to the summary.
const STEP_2 = '/network-agent/setup/monitor'
const SUMMARY = '/network-agent/setup-summary'
const NO_CHANGES = 'No changes to save.'
const NEW_RANGE = '192.168.50.0/24'

// Says where the router is, and the state the button handed to the page it opened, so a test can read
// where the button took it.
function Where() {
  const { pathname, state } = useLocation()
  return (
    <>
      <p data-testid="where">{pathname}</p>
      <p data-testid="router-state">{JSON.stringify(state)}</p>
    </>
  )
}

const where = () => screen.getByTestId('where').textContent
const routerState = () => screen.getByTestId('router-state').textContent
const newestVersion = () => getState().history.versions[getState().history.versions.length - 1]
const saveButton = () => screen.getByRole('button', { name: 'Save changes' })
const discoverButton = () => screen.getByRole('button', { name: 'Discover it now' })
const discardButton = () => screen.getByRole('button', { name: 'Discard changes' })
const noDiscard = () => expect(screen.queryByRole('button', { name: 'Discard changes' })).not.toBeInTheDocument()

// Switching on the router's two coming behaviors keeps its warnings about them out of the test output.
const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true }

// Step 2 of the sample demo with monitoring started and discovery done over its three /16 ranges, so
// the answers on the screen are the ones in force and there is nothing to save yet.
function renderLive(onContinue: () => void = () => {}) {
  updateState(() => liveOver())
  return render(
    <MemoryRouter initialEntries={[STEP_2]} future={ROUTER_FUTURE}>
      <StepMonitor onContinue={onContinue} />
      <Where />
    </MemoryRouter>,
  )
}

// Types these lines into the ranges box in place of what it holds.
async function typeTargets(user: User, text: string) {
  await user.clear(targetsBox())
  await enter(user, targetsBox(), text)
}

// The button is off with aria-disabled and not the disabled attribute, because an off button that is
// disabled cannot hold the focus, and Discard changes hands the focus to this one when it goes. It is
// dimmed as a disabled Button is, by the box it stands in.
const isOff = (button: HTMLElement) => button.getAttribute('aria-disabled') === 'true'

test('after go live with nothing changed, Save changes is off and says why', () => {
  renderLive()

  expect(isOff(saveButton())).toBe(true)
  expect(saveButton().parentElement).toHaveStyle({ opacity: '0.5' })
  expect(screen.queryByRole('button', { name: 'Start discovery' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Discover it now' })).not.toBeInTheDocument()
  // The reason is in the same quiet words as beside Start discovery, right after the button, and the
  // button points to it for a screen reader.
  expect(screen.getByText(NO_CHANGES)).toHaveStyle({ color: 'var(--muted)' })
  expect(saveButton().parentElement?.nextElementSibling).toBe(screen.getByText(NO_CHANGES))
  expect(saveButton()).toHaveAccessibleDescription(NO_CHANGES)
})

test('Save changes with nothing to save changes nothing and goes nowhere', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  renderLive(onContinue)
  const before = getState()

  await user.click(saveButton()) // off, so nothing happens

  expect(getState()).toBe(before)
  expect(where()).toBe(STEP_2)
  expect(onContinue).not.toHaveBeenCalled()
})

// Each change to step 2 that the button is worded by, made the way a customer makes it.
const ADD_RANGE = (user: User) => typeTargets(user, `${SAMPLE_TARGETS_TEXT}\n${NEW_RANGE}`)
const ADD_IP = (user: User) => typeTargets(user, `${SAMPLE_TARGETS_TEXT}\n192.168.50.9`)
const REMOVE_RANGE = (user: User) => typeTargets(user, '10.10.0.0/16\n10.64.0.0/16')
const NEVER_SCAN = (user: User) => enter(user, neverScanBox(), '10.10.5.0/24')
const FLOW_OFF = (user: User) =>
  user.click(within(screen.getByRole('group', { name: 'Collect flow?' })).getByRole('button', { name: 'No' }))
const SYSLOG_OFF = (user: User) =>
  user.click(within(screen.getByRole('group', { name: 'Collect syslog?' })).getByRole('button', { name: 'No' }))
const SYSLOG_ON = (user: User) =>
  user.click(within(screen.getByRole('group', { name: 'Collect syslog?' })).getByRole('button', { name: 'Yes' }))

test.each([
  ['a range is added', ADD_RANGE],
  ['an individual IP is added', ADD_IP],
])('after go live, %s and the button reads Discover it now', async (_change, change) => {
  const user = userEvent.setup()
  renderLive()

  await change(user)

  expect(discoverButton()).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  expect(screen.queryByText(NO_CHANGES)).not.toBeInTheDocument()
})

test.each([
  ['a range is taken out', REMOVE_RANGE],
  ['an address is never scanned', NEVER_SCAN],
  ['flow is turned off', FLOW_OFF],
])('after go live, %s and the button reads Save changes', async (_change, change) => {
  const user = userEvent.setup()
  renderLive()

  await change(user)

  expect(saveButton()).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Discover it now' })).not.toBeInTheDocument()
  expect(screen.queryByText(NO_CHANGES)).not.toBeInTheDocument()
})

test('after go live, an address a range covers already is saved and not discovered', async () => {
  const user = userEvent.setup()
  renderLive()

  await typeTargets(user, `${SAMPLE_TARGETS_TEXT}\n10.10.5.20`)

  // The list changed, but no address in it is new, so there is nothing to scan.
  expect(saveButton()).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Discover it now' })).not.toBeInTheDocument()
  expect(screen.queryByText(NO_CHANGES)).not.toBeInTheDocument()
})

test('after go live, blank lines and spaces are not a change', async () => {
  const user = userEvent.setup()
  renderLive()

  await typeTargets(user, `${SAMPLE_TARGETS_TEXT}\n\n   \n`)

  expect(isOff(saveButton())).toBe(true)
  expect(screen.getByText(NO_CHANGES)).toBeInTheDocument()
})

test('after go live, the button follows the ranges as they are typed and taken out again', async () => {
  const user = userEvent.setup()
  renderLive()

  await ADD_RANGE(user)
  expect(discoverButton()).toBeEnabled()

  await typeTargets(user, SAMPLE_TARGETS_TEXT)
  expect(isOff(saveButton())).toBe(true)
  expect(saveButton()).toHaveAccessibleDescription(NO_CHANGES)
})

test('after go live, a step 2 that cannot be saved says what is wrong, not that nothing changed', async () => {
  const user = userEvent.setup()
  renderLive()

  await user.clear(targetsBox())

  expect(isOff(saveButton())).toBe(true)
  expect(screen.getByText(NEED_TARGET)).toHaveStyle({ color: 'var(--muted)' })
  expect(screen.queryByText(NO_CHANGES)).not.toBeInTheDocument()
  expect(saveButton()).toHaveAccessibleDescription(NEED_TARGET)
})

test('Discover it now saves step 2, scans only what was added and opens the setup summary', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  renderLive(onContinue)
  await ADD_RANGE(user)
  const before = getState()

  await user.click(discoverButton())

  const { discovery } = getState()
  // The discovery is not started over: it stays done, and only the added range is scanned.
  expect(discovery.status).toBe('done')
  expect(discovery.extraScan).toEqual({ ranges: [NEW_RANGE], ticks: 0 })
  expect(discovery.snapshot?.targetsText).toBe(`${SAMPLE_TARGETS_TEXT}\n${NEW_RANGE}`)
  // The store records the save too: it is a version of the setup history, saved today.
  expect(getState()).toEqual(recordVersions(before, applyLiveMonitor(before)))
  expect(newestVersion()).toEqual({
    step: 'liveEdits', key: `range:${NEW_RANGE}`, what: `Added ${NEW_RANGE} to what's monitored`, today: true,
  })
  expect(getState()).not.toEqual(before)
  expect(where()).toBe(SUMMARY)
  // The summary is told the save came from What to monitor, so it can move the focus to that section.
  expect(routerState()).toBe('{"focus":"monitor"}')
  // The setup page's own Continue would go to step 3, which is not where this goes.
  expect(onContinue).not.toHaveBeenCalled()
})

test('Save changes applies the change at once and opens the setup summary', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  renderLive(onContinue)
  await REMOVE_RANGE(user)
  const before = getState()

  await user.click(saveButton())

  const { discovery } = getState()
  expect(discovery.status).toBe('done')
  expect(discovery.extraScan).toBeNull()
  expect(discovery.snapshot?.targetsText).toBe('10.10.0.0/16\n10.64.0.0/16')
  expect(getState()).toEqual(recordVersions(before, applyLiveMonitor(before)))
  expect(newestVersion()).toEqual({
    step: 'liveEdits', key: 'range:10.200.0.0/16', what: 'Stopped monitoring 10.200.0.0/16', today: true,
  })
  expect(getState()).not.toEqual(before)
  expect(where()).toBe(SUMMARY)
  expect(routerState()).toBe('{"focus":"monitor"}')
  expect(onContinue).not.toHaveBeenCalled()
})

test('after go live, turning flow off is saved without a scan', async () => {
  const user = userEvent.setup()
  renderLive()
  await FLOW_OFF(user)

  await user.click(saveButton())

  expect(getState().discovery.snapshot?.flow).toBe(false)
  expect(getState().discovery.extraScan).toBeNull()
  expect(getState().discovery.status).toBe('done')
  expect(where()).toBe(SUMMARY)
})

test('after go live the button keeps its place and look: the one solid blue button, in the last row', async () => {
  const user = userEvent.setup()
  renderLive()
  const solidButtons = () =>
    screen.getAllByRole('button').filter((button) => button.style.background === 'var(--blue)')
  const lastButton = () => {
    const buttons = screen.getAllByRole('button')
    return buttons[buttons.length - 1]
  }

  expect(solidButtons()).toEqual([saveButton()])
  expect(lastButton()).toBe(saveButton())

  // With a change, Discard changes stands beside it, after it and in the ghost look, so this is still
  // the only solid button, and the two are the last in the step.
  await ADD_RANGE(user)
  expect(solidButtons()).toEqual([discoverButton()])
  expect(screen.getAllByRole('button').slice(-2)).toEqual([discoverButton(), discardButton()])
})

// Dropping an edit: while live, Discard changes stands beside the button whenever step 2 has a change to
// drop, and puts step 2's answers back to the ones saved last. It saves nothing.
test('Discard changes shows with a change to drop and not without one', async () => {
  const user = userEvent.setup()
  renderLive()
  noDiscard()

  await ADD_RANGE(user)
  // Beside the main button, after it, in the ghost look, so the main button stays the one solid blue.
  expect(discardButton()).toBeEnabled()
  expect(discoverButton().compareDocumentPosition(discardButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(discardButton().parentElement).toBe(discoverButton().parentElement?.parentElement)
  expect(discardButton().style.background).toBe('transparent')

  // Taking the change back by hand takes the button away too.
  await typeTargets(user, SAMPLE_TARGETS_TEXT)
  noDiscard()
})

test('Discard changes puts the saved ranges and listeners back, goes, and the focus lands on the main button', async () => {
  const user = userEvent.setup()
  renderLive()
  const saved = getState()
  await ADD_RANGE(user)
  await NEVER_SCAN(user)
  await FLOW_OFF(user)
  await SYSLOG_OFF(user)
  expect(targetsBox()).toHaveValue(`${SAMPLE_TARGETS_TEXT}\n${NEW_RANGE}`)

  await user.click(discardButton())

  expect(targetsBox()).toHaveValue(SAMPLE_TARGETS_TEXT)
  expect(neverScanBox()).toHaveValue('')
  for (const question of ['Collect flow?', 'Collect syslog?']) {
    const yes = within(screen.getByRole('group', { name: question })).getByRole('button', { name: 'Yes' })
    expect(yes).toHaveAttribute('aria-pressed', 'true')
  }
  // Nothing was saved or recorded: the state is the one the step opened with.
  expect(getState()).toEqual(saved)
  expect(where()).toBe(STEP_2)
  // Nothing is left to drop or to save, and the button says so. It holds the focus the dropped button
  // had, which a button that is off with the disabled attribute could not.
  noDiscard()
  expect(isOff(saveButton())).toBe(true)
  expect(saveButton()).toHaveAccessibleDescription(NO_CHANGES)
  expect(saveButton()).toHaveFocus()
})

test('the focus lands on the main button when Discard changes is pressed from the keyboard', async () => {
  const user = userEvent.setup()
  renderLive()
  await ADD_RANGE(user)
  discardButton().focus()

  await user.keyboard('{Enter}')

  expect(saveButton()).toHaveFocus()
  expect(targetsBox()).toHaveValue(SAMPLE_TARGETS_TEXT)
})

test('a step 2 that cannot be saved can still be dropped, and the reason stays beside the button', async () => {
  const user = userEvent.setup()
  renderLive()
  await user.clear(targetsBox())

  expect(isOff(saveButton())).toBe(true)
  expect(saveButton().parentElement?.nextElementSibling).toBe(screen.getByText(NEED_TARGET))
  await user.click(discardButton())

  expect(targetsBox()).toHaveValue(SAMPLE_TARGETS_TEXT)
  expect(screen.getByText(NO_CHANGES)).toBeInTheDocument()
  expect(saveButton()).toHaveFocus()
  noDiscard()
})

test('an off button is pressed with no effect, from the mouse or the keyboard', async () => {
  const user = userEvent.setup()
  renderLive()
  const before = getState()
  saveButton().focus()

  await user.keyboard('{Enter}')
  await user.click(saveButton())

  expect(getState()).toBe(before)
  expect(where()).toBe(STEP_2)
})

test('during setup there is no Discard changes and no line about what pressing does', async () => {
  const user = userEvent.setup()
  updateState(fillSampleMonitor)
  renderStep()
  await user.clear(targetsBox())
  await enter(user, targetsBox(), '10.99.0.0/16')

  noDiscard()
  expect(screen.queryByText(/Applies at once/)).not.toBeInTheDocument()
})

// What pressing does: while the button is on, the reason slot under it carries one quiet line.
const APPLIES = 'Applies at once, with no restarts.'
const mainButton = () => screen.getByRole('button', { name: /^(Save changes|Discover it now)$/ })

test.each([
  ['a range is added', ADD_RANGE, `Scans ${NEW_RANGE}.`],
  ['a range is taken out', REMOVE_RANGE, 'Stops monitoring 10.200.0.0/16.'],
  ['syslog is turned off', SYSLOG_OFF, 'Stops the syslog listener.'],
])('when %s, the line under the button says what pressing does', async (_change, change, words) => {
  const user = userEvent.setup()
  renderLive()
  await change(user)

  const line = screen.getByText(`${APPLIES} ${words}`)
  // Quiet, on a row of its own under the two buttons, and the button points to it.
  expect(line).toHaveStyle({ color: 'var(--muted)', fontSize: '13px' })
  expect(line.style.flexBasis).toBe('100%')
  expect(mainButton().parentElement?.parentElement).toBe(line.parentElement)
  expect(mainButton()).toHaveAccessibleDescription(`${APPLIES} ${words}`)
  // It takes the place of "No changes to save.", which only an off button gives.
  expect(screen.queryByText(NO_CHANGES)).not.toBeInTheDocument()
})

test('the line follows the changes as they are made, and goes when the last is taken back', async () => {
  const user = userEvent.setup()
  renderLive()

  await ADD_RANGE(user)
  expect(screen.getByText(`${APPLIES} Scans ${NEW_RANGE}.`)).toBeInTheDocument()
  await SYSLOG_OFF(user)
  expect(screen.getByText(`${APPLIES} Scans ${NEW_RANGE}; stops the syslog listener.`)).toBeInTheDocument()
  await typeTargets(user, SAMPLE_TARGETS_TEXT)
  expect(screen.getByText(`${APPLIES} Stops the syslog listener.`)).toBeInTheDocument()
  expect(saveButton()).toHaveAccessibleDescription(`${APPLIES} Stops the syslog listener.`)

  await SYSLOG_ON(user)
  expect(screen.queryByText(/Applies at once/)).not.toBeInTheDocument()
  expect(screen.getByText(NO_CHANGES)).toBeInTheDocument()
  expect(saveButton()).toHaveAccessibleDescription(NO_CHANGES)
})
