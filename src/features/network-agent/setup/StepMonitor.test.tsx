import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateState } from '../data/networkAgentStore'
import { SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import { advanceDiscovery, applyLiveMonitor, skipDiscovery, startDiscovery } from '../logic/discovery'
import { recordVersions } from '../logic/history'
import { addCredential, replaceCredential } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { trapsInForce } from '../logic/traps'
import { connectInRegion, filledSample, liveOver, testCluster, withCluster } from '../logic/testStates'
import { boxOfPin, pin } from '../testing'
import type { DiscoveryState } from '../types'
import { StepMonitor } from './StepMonitor'

beforeEach(() => {
  localStorage.clear()
  updateState(startSetup)
  updateState(connectInRegion)
})

type User = ReturnType<typeof userEvent.setup>

const NEED_TARGET = 'Add at least one IP range or address.'
const FIX_LINES = 'Fix the lines marked in red.'
const NEED_CREDENTIAL = 'Add at least one complete SNMP credential.'

function renderStep(onContinue: () => void = () => {}, onBack: () => void = () => {}) {
  return render(<StepMonitor onBack={onBack} onContinue={onContinue} />)
}

// A box's hint sits inside its label, so the boxes are found by the start of their name.
const targetsBox = () => screen.getByRole('textbox', { name: /^IP ranges and individual IPs/ })
const neverScanBox = () => screen.getByRole('textbox', { name: /^Never scan/ })
const flowBox = () => screen.getByRole('textbox', { name: /^Expected flow records per second/ })
const syslogBox = () => screen.getByRole('textbox', { name: /^Expected syslog messages per second/ })

const FLOW_QUESTION = 'Collect flow from your devices?'
const SYSLOG_QUESTION = 'Collect syslog from your devices?'
const TRAPS_QUESTION = 'Receive SNMP traps from your devices?'

// A question's Yes or No button. Both questions have the pair, so the group is found by its question.
const answer = (question: string, name: 'Yes' | 'No') =>
  within(screen.getByRole('group', { name: question })).getByRole('button', { name })

const startButton = () => screen.getByRole('button', { name: 'Start discovery' })
const backButton = () => screen.getByRole('button', { name: 'Back' })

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

test('opens with its heading, an intro line and all its sections', () => {
  renderStep()

  expect(screen.getByRole('heading', { level: 2, name: 'Tell us what to monitor' })).toBeInTheDocument()
  // What is needed before discovery, now that a Yes to flow or syslog needs its volume.
  expect(
    screen.getByText(
      'Discovery needs the ranges to scan and the credentials to try, and the volume of any flow or syslog you collect.',
    ),
  ).toBeInTheDocument()
  // Each section puts its own heading over its card.
  const headings = [
    'IP ranges and individual IPs', 'Exclude IP ranges (optional)', 'SNMP credentials to try, in order',
    'Also collect',
  ]
  for (const heading of headings) {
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

// Start discovery is the step's main action, so it stands where Continue stands on the other steps: in the
// footer, after Back, with the problem beside it while it is off. Pressing it starts discovery and goes on.
test("Start discovery is the footer's Continue: off with the problem beside it, then it starts and goes on", async () => {
  const user = userEvent.setup()
  const onBack = vi.fn()
  const onContinue = vi.fn()
  renderStep(onContinue, onBack)

  const footer = backButton().parentElement as HTMLElement
  expect(within(footer).getAllByRole('button')).toEqual([backButton(), startButton()])
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
  // Off, with the first problem right after it, and the button points to those words.
  expect(startButton()).toBeDisabled()
  expect(startButton().nextElementSibling).toHaveTextContent(NEED_TARGET)
  expect(startButton()).toHaveAccessibleDescription(NEED_TARGET)

  // Back is never held back, and it goes back without starting anything.
  await user.click(backButton())
  expect(onBack).toHaveBeenCalledTimes(1)
  expect(onContinue).not.toHaveBeenCalled()
  expect(getState().discovery.status).toBe('idle')

  // With the ranges and a credential in, the same button is on with nothing beside it. Pressing it starts
  // the discovery and opens the next step.
  act(() => updateState(filledSample))
  expect(startButton()).toBeEnabled()
  expect(startButton().nextElementSibling).toBeNull()
  await user.click(startButton())
  expect(getState().discovery.status).toBe('running')
  expect(onContinue).toHaveBeenCalledTimes(1)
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

test('a Yes needs its number before Start discovery, and the footer says which one', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  addCompleteCredential()
  renderStep(onContinue)
  await enter(user, targetsBox(), '10.10.0.0/16')
  // Both answers open on No, which need no number.
  expect(startButton()).toBeEnabled()

  // A Yes with no number holds it back, flow first.
  await user.click(answer(FLOW_QUESTION, 'Yes'))
  await user.click(answer(SYSLOG_QUESTION, 'Yes'))
  expect(startButton()).toBeDisabled()
  expect(startButton().nextElementSibling).toHaveTextContent('Enter the flow records you expect each second.')

  await enter(user, flowBox(), '12,000')
  expect(startButton()).toBeDisabled()
  expect(startButton().nextElementSibling).toHaveTextContent('Enter the syslog messages you expect each second.')

  // Something that is not a number holds it back as well, and its box says what is wrong.
  await enter(user, syslogBox(), '3.5')
  expect(startButton()).toBeDisabled()
  expect(syslogBox().nextElementSibling).toHaveTextContent('Enter a whole number above 0.')

  await user.clear(syslogBox())
  await enter(user, syslogBox(), '3,000')
  expect(startButton()).toBeEnabled()
  expect(startButton().nextElementSibling).toBeNull()

  await user.click(startButton())
  expect(onContinue).toHaveBeenCalledTimes(1)
  expect(getState().discovery.snapshot).toMatchObject({ flowRate: '12,000', syslogRate: '3,000' })
})

test('step 2 asks for volumes and shows no listener card, address or flow-type question', async () => {
  const user = userEvent.setup()
  // Notes are off: the card of a note can use these words too (the volumes note names the flow types),
  // and it is the step that must not show them.
  setNotesOn(false)
  updateState(filledSample)
  renderStep()

  expect(flowBox()).toHaveValue('12,000')
  expect(syslogBox()).toHaveValue('3,000')
  expect(
    screen.getByText("You'll get the addresses to send to as the machines connect, in step 6."),
  ).toBeInTheDocument()
  expect(screen.queryByRole('list', { name: 'Running listeners' })).not.toBeInTheDocument()
  expect(screen.queryByText(/10\.20\.0\.15/)).not.toBeInTheDocument()
  expect(screen.queryByText('Also sending Cisco ASA, NBAR or Palo Alto flow?')).not.toBeInTheDocument()

  await user.click(answer(FLOW_QUESTION, 'No'))
  expect(screen.queryByRole('textbox', { name: /^Expected flow records per second/ })).not.toBeInTheDocument()
  expect(syslogBox()).toBeInTheDocument()
})

test('Start discovery starts discovery over what step 2 holds, before it moves on', async () => {
  const user = userEvent.setup()
  // What the discovery says at the moment the step is told to continue: the page saves the next
  // step then, so the snapshot has to be saved already for a reload on step 3 to find it.
  const atContinue: DiscoveryState[] = []
  updateState(filledSample)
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
      traps: false,
      credentialsFingerprint: expect.stringMatching(/^[0-9a-f]{1,8}$/),
      flowRate: '12,000',
      syslogRate: '3,000',
      clusters: [],
      credentialMatches: { 'cred-1': 'acme-community', 'cred-2': 'nr-poller' },
      credentialFingerprints: {
        'cred-1': expect.stringMatching(/^[0-9a-f]{1,8}$/), 'cred-2': expect.stringMatching(/^[0-9a-f]{1,8}$/),
      },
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

test('before the first discovery there is no Save changes or Discover the new ranges', () => {
  renderStep()

  expect(startButton()).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Discover the new ranges' })).not.toBeInTheDocument()
})

// Once monitoring has started, step 2 is opened from the setup summary's Edit link and the footer's
// Continue saves what changed. The step is mounted in a router, because saving goes to the summary.
const STEP_2 = '/network-agent/setup/monitor'
const SUMMARY = '/network-agent/setup-summary'
const NEW_RANGE = '192.168.50.0/24'
const APPLIES = 'Applies at once, with no restarts.'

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
// The footer's main button is worded by what pressing it does: Continue when there is nothing to save.
const continueButton = () => screen.getByRole('button', { name: 'Continue' })
const saveButton = () => screen.getByRole('button', { name: 'Save changes' })
const discoverButton = () => screen.getByRole('button', { name: 'Discover the new ranges' })
const discardButton = () => screen.getByRole('button', { name: 'Discard changes' })
const noDiscard = () => expect(screen.queryByRole('button', { name: 'Discard changes' })).not.toBeInTheDocument()
// The line a live footer gives under its buttons: the next row of the footer, after the box of its buttons.
const lineUnder = (button: HTMLElement) => button.parentElement?.nextElementSibling

// Step 2 of the sample demo with monitoring started and discovery done over its three /16 ranges, so
// the answers on the screen are the ones in force and there is nothing to save yet.
function renderLive(onContinue: () => void = () => {}, onBack: () => void = () => {}) {
  updateState(() => liveOver())
  return render(
    <TestRouter initialEntries={[STEP_2]}>
      <StepMonitor onBack={onBack} onContinue={onContinue} />
      <Where />
    </TestRouter>,
  )
}

// Types these lines into the ranges box in place of what it holds.
async function typeTargets(user: User, text: string) {
  await user.clear(targetsBox())
  await enter(user, targetsBox(), text)
}

// The button is off with aria-disabled and not the disabled attribute, because an off button that is
// disabled cannot hold the focus, and Discard changes hands the focus to this one when it goes.
const isOff = (button: HTMLElement) => button.getAttribute('aria-disabled') === 'true'

test('after go live with nothing changed, the footer is Back and a Continue that is on', async () => {
  const user = userEvent.setup()
  const onBack = vi.fn()
  renderLive(() => {}, onBack)

  // Nothing to save, so the main button is plain Continue and it is on. Start discovery, Save changes and
  // Discover the new ranges are not offered, and there is nothing to say beside it or to discard.
  expect(continueButton()).toBeEnabled()
  expect(isOff(continueButton())).toBe(false)
  expect(screen.queryByRole('button', { name: 'Start discovery' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Discover the new ranges' })).not.toBeInTheDocument()
  expect(continueButton()).not.toHaveAttribute('aria-describedby')
  noDiscard()
  // It is in the footer, after Back.
  const footer = backButton().parentElement as HTMLElement
  expect(within(footer).getAllByRole('button')).toEqual([backButton(), continueButton()])

  await user.click(backButton())
  expect(onBack).toHaveBeenCalledTimes(1)
})

test('Continue with nothing to save changes nothing and opens step 3', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  renderLive(onContinue)
  const before = getState()

  await user.click(continueButton())

  // The page's Continue opens step 3. Step 2 saves nothing and does not go to the summary.
  expect(onContinue).toHaveBeenCalledTimes(1)
  expect(getState()).toBe(before)
  expect(where()).toBe(STEP_2)
})

// Each change to step 2 that the button is worded by, made the way a customer makes it.
const ADD_RANGE = (user: User) => typeTargets(user, `${SAMPLE_TARGETS_TEXT}\n${NEW_RANGE}`)
const ADD_IP = (user: User) => typeTargets(user, `${SAMPLE_TARGETS_TEXT}\n192.168.50.9`)
const REMOVE_RANGE = (user: User) => typeTargets(user, '10.10.0.0/16\n10.64.0.0/16')
const NEVER_SCAN = (user: User) => enter(user, neverScanBox(), '10.10.5.0/24')
const FLOW_OFF = (user: User) => user.click(answer(FLOW_QUESTION, 'No'))
const SYSLOG_OFF = (user: User) => user.click(answer(SYSLOG_QUESTION, 'No'))
const SYSLOG_ON = (user: User) => user.click(answer(SYSLOG_QUESTION, 'Yes'))
const TRAPS_ON = (user: User) => user.click(answer(TRAPS_QUESTION, 'Yes'))

test.each([
  ['a range is added', ADD_RANGE],
  ['an individual IP is added', ADD_IP],
])('after go live, %s and the button reads Discover the new ranges', async (_change, change) => {
  const user = userEvent.setup()
  renderLive()

  await change(user)

  expect(discoverButton()).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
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
  expect(screen.queryByRole('button', { name: 'Discover the new ranges' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
})

test('after go live, an address a range covers already is saved and not discovered', async () => {
  const user = userEvent.setup()
  renderLive()

  await typeTargets(user, `${SAMPLE_TARGETS_TEXT}\n10.10.5.20`)

  // The list changed, but no address in it is new, so there is nothing to scan.
  expect(saveButton()).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Discover the new ranges' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
})

test('after go live, blank lines and spaces are not a change', async () => {
  const user = userEvent.setup()
  renderLive()

  await typeTargets(user, `${SAMPLE_TARGETS_TEXT}\n\n   \n`)

  expect(continueButton()).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  noDiscard()
})

test('after go live, the button follows the ranges as they are typed and taken out again', async () => {
  const user = userEvent.setup()
  renderLive()

  await ADD_RANGE(user)
  expect(discoverButton()).toBeEnabled()

  // Taken out again, there is nothing to save and the button is Continue, with nothing said beside it.
  await typeTargets(user, SAMPLE_TARGETS_TEXT)
  expect(continueButton()).toBeEnabled()
  expect(continueButton()).not.toHaveAttribute('aria-describedby')
})

// With nothing that can be saved, Continue is held back as it is before go live, by the same reason: the
// step can't be saved while it can't start a discovery. It is off with aria-disabled and not the disabled
// attribute, because Discard changes hands the focus to this button and a disabled one can't hold it.
test('after go live, a step 2 that cannot be saved holds Continue back with the reason under it', async () => {
  const user = userEvent.setup()
  renderLive()

  await user.clear(targetsBox())

  expect(continueButton()).toBeInTheDocument()
  expect(isOff(continueButton())).toBe(true)
  expect(continueButton()).toHaveStyle({ opacity: '0.5' })
  expect(screen.getByText(NEED_TARGET)).toHaveStyle({ color: 'var(--muted)' })
  expect(lineUnder(continueButton())).toBe(screen.getByText(NEED_TARGET))
  expect(continueButton()).toHaveAccessibleDescription(NEED_TARGET)
})

test('Discover the new ranges saves step 2, scans only what was added and opens the setup summary', async () => {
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

// Traps wait for Save changes once live, as flow and syslog do: the answer is in force only once saved.
test('after go live, traps turned on are saved with no scan and in force then, and Discard drops them', async () => {
  const user = userEvent.setup()
  renderLive()
  await TRAPS_ON(user)

  expect(saveButton()).toBeEnabled()
  expect(trapsInForce(getState())).toBe(false)
  await user.click(discardButton())
  expect(answer(TRAPS_QUESTION, 'No')).toHaveAttribute('aria-pressed', 'true')
  expect(getState().monitor.traps).toBe(false)
  noDiscard()

  await TRAPS_ON(user)
  await user.click(saveButton())

  expect(trapsInForce(getState())).toBe(true)
  expect(getState().discovery.extraScan).toBeNull()
  expect(newestVersion().what).toBe('Turned traps on')
  expect(where()).toBe(SUMMARY)
})

// The volumes size the plan once live, so a new number in a box is a change to save, with no scan, and the
// number put back is not.
test('after go live, a changed volume is saved without a scan, and putting it back is no change', async () => {
  const user = userEvent.setup()
  renderLive()
  expect(flowBox()).toHaveValue('12,000')
  expect(continueButton()).toBeEnabled()

  await user.clear(flowBox())
  await enter(user, flowBox(), '15,000')
  expect(saveButton()).toBeEnabled()
  // The line under it names the change, from the volume saved to the one typed.
  expect(saveButton()).toHaveAccessibleDescription(`${APPLIES} Expected flow: 12,000 → 15,000 records a second.`)

  await user.clear(flowBox())
  await enter(user, flowBox(), '12,000')
  expect(continueButton()).toBeEnabled()

  // A number typed without its comma reads as the number it is.
  await user.clear(syslogBox())
  await enter(user, syslogBox(), '4000')
  expect(saveButton()).toHaveAccessibleDescription(`${APPLIES} Expected syslog: 3,000 → 4,000 messages a second.`)
  await user.click(saveButton())

  expect(getState().discovery.snapshot).toMatchObject({ flowRate: '12,000', syslogRate: '4000' })
  expect(getState().discovery.extraScan).toBeNull()
  expect(getState().discovery.status).toBe('done')
  expect(where()).toBe(SUMMARY)
})

// A save is not a Continue: it never opens step 3 (the page's Continue does that), and it opens the setup
// summary, which the change came from.
test('after go live a change is saved from the footer, with its line and Discard beside it, and not on to step 3', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  renderLive(onContinue)
  await REMOVE_RANGE(user)

  // The footer is two rows: Back, then the main button in place of Continue with Discard changes beside
  // it, and under those the line saying what pressing does, on the right.
  const footer = backButton().parentElement as HTMLElement
  expect(within(footer).getAllByRole('button')).toEqual([backButton(), saveButton(), discardButton()])
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
  const line = screen.getByText(`${APPLIES} Stops monitoring 10.200.0.0/16.`)
  expect(saveButton().nextElementSibling).toBe(discardButton())
  expect(saveButton().parentElement).toBe(discardButton().parentElement)
  expect([...footer.children]).toEqual([backButton(), saveButton().parentElement, line])
  expect(line).toHaveStyle({ flexBasis: '100%', textAlign: 'right' })
  expect(saveButton()).toHaveAccessibleDescription(`${APPLIES} Stops monitoring 10.200.0.0/16.`)

  await user.click(saveButton())

  expect(getState().discovery.snapshot?.targetsText).toBe('10.10.0.0/16\n10.64.0.0/16')
  expect(onContinue).not.toHaveBeenCalled()
})

test('after go live the footer keeps one solid blue button, with Discard changes last when there is a change', async () => {
  const user = userEvent.setup()
  renderLive()
  const solidButtons = () =>
    screen.getAllByRole('button').filter((button) => button.style.background === 'var(--blue)')
  const lastButton = () => {
    const buttons = screen.getAllByRole('button')
    return buttons[buttons.length - 1]
  }

  expect(solidButtons()).toEqual([continueButton()])
  expect(lastButton()).toBe(continueButton())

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
  expect(discardButton().parentElement).toBe(discoverButton().parentElement)
  expect(discardButton().style.background).toBe('transparent')

  // Taking the change back by hand takes the button away too.
  await typeTargets(user, SAMPLE_TARGETS_TEXT)
  noDiscard()
})

// Discard changes shows only when pressing it would change step 2. A credential can't be put back (the
// saved answers keep no secrets), so an edit of one waits for Save changes and can't be discarded.
const communityBox = () => screen.getByLabelText('Community string')
const EDIT_COMMUNITY = async (user: User) => {
  await user.clear(communityBox())
  await enter(user, communityBox(), 'acme-rw-4Tn8')
}

test('a flow change after go live shows Save changes and Discard changes, and Discard puts it back', async () => {
  const user = userEvent.setup()
  renderLive()
  const saved = getState()

  await FLOW_OFF(user)
  expect(saveButton()).toBeInTheDocument()
  expect(discardButton()).toBeEnabled()

  await user.click(discardButton())
  expect(answer(FLOW_QUESTION, 'Yes')).toHaveAttribute('aria-pressed', 'true')
  expect(getState()).toEqual(saved)
  noDiscard()
})

test('a community edit alone shows Save changes and no Discard changes', async () => {
  const user = userEvent.setup()
  renderLive()

  await EDIT_COMMUNITY(user)

  expect(saveButton()).toBeInTheDocument()
  noDiscard()
})

test('a community edit with a flow change shows both, and Discard puts the flow back and keeps the edit', async () => {
  const user = userEvent.setup()
  renderLive()
  await EDIT_COMMUNITY(user)
  await FLOW_OFF(user)
  expect(saveButton()).toBeInTheDocument()
  expect(discardButton()).toBeEnabled()

  await user.click(discardButton())

  expect(answer(FLOW_QUESTION, 'Yes')).toHaveAttribute('aria-pressed', 'true')
  expect(communityBox()).toHaveValue('acme-rw-4Tn8')
  expect(saveButton()).toBeInTheDocument()
  noDiscard()
})

// Once live, the button that applies step 2's change is off while a credential in step 2 is unfinished, with
// the reason under it: applying would drop the credential, and the devices that answered to it would answer
// to nothing. Start discovery's rule (one complete credential is enough) is not this one, so its words are not.
const UNFINISHED = 'Finish or remove the unfinished SNMP credential.'
const UNFINISHED_MANY = 'Finish or remove the unfinished SNMP credentials.'
const addEmptyCommunity = (user: User) => user.click(screen.getByRole('button', { name: '+ Add SNMPv2c community' }))

test('Save changes is off, with its reason, while one credential is unfinished beside a complete one, and on once it is finished', async () => {
  const user = userEvent.setup()
  renderLive()

  await user.clear(communityBox())
  expect(isOff(saveButton())).toBe(true)
  expect(lineUnder(saveButton())).toBe(screen.getByText(UNFINISHED))
  expect(screen.queryByText(NEED_CREDENTIAL)).not.toBeInTheDocument()
  const before = getState()
  await user.click(saveButton())
  expect(getState()).toBe(before)
  expect(where()).toBe(STEP_2)

  await enter(user, communityBox(), 'acme-rw-4Tn8')
  expect(isOff(saveButton())).toBe(false)
  expect(screen.queryByText(UNFINISHED)).not.toBeInTheDocument()
  await user.click(saveButton())
  expect(where()).toBe(SUMMARY)
})

test('with two credentials unfinished the reason says credentials, and goes once they are finished or removed', async () => {
  const user = userEvent.setup()
  renderLive()
  await user.clear(communityBox())
  await addEmptyCommunity(user)

  expect(isOff(saveButton())).toBe(true)
  expect(lineUnder(saveButton())).toBe(screen.getByText(UNFINISHED_MANY))

  await user.click(screen.getByRole('button', { name: 'Remove SNMPv2c community 3' }))
  expect(lineUnder(saveButton())).toBe(screen.getByText(UNFINISHED))
  await enter(user, communityBox(), 'acme-rw-4Tn8')
  expect(isOff(saveButton())).toBe(false)
  expect(screen.queryByText(UNFINISHED)).not.toBeInTheDocument()
})

test('Discover the new ranges has the same gate and reason as Save changes', async () => {
  const user = userEvent.setup()
  renderLive()
  await ADD_RANGE(user)
  expect(isOff(discoverButton())).toBe(false)
  await addEmptyCommunity(user)

  expect(isOff(discoverButton())).toBe(true)
  expect(lineUnder(discoverButton())).toBe(screen.getByText(UNFINISHED))
  const before = getState()
  await user.click(discoverButton())
  expect(getState()).toBe(before)

  await user.click(screen.getByRole('button', { name: 'Remove SNMPv2c community 3' }))
  expect(isOff(discoverButton())).toBe(false)
  expect(screen.queryByText(UNFINISHED)).not.toBeInTheDocument()
})

// Before go live the footer keeps Start discovery's rule: one complete credential is enough, so the button
// that applies the change stays on beside an unfinished one.
test('before go live, Continue stays on beside an unfinished credential', async () => {
  const user = userEvent.setup()
  renderDiscovered()
  await user.clear(communityBox())

  expect(isOff(continueButton())).toBe(false)
  expect(screen.queryByText(UNFINISHED)).not.toBeInTheDocument()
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
  for (const question of [FLOW_QUESTION, SYSLOG_QUESTION]) {
    expect(answer(question, 'Yes')).toHaveAttribute('aria-pressed', 'true')
  }
  // Nothing was saved or recorded: the state is the one the step opened with.
  expect(getState()).toEqual(saved)
  expect(where()).toBe(STEP_2)
  // Nothing is left to drop or to save, so the button now reads Continue, and it holds the focus the
  // dropped button had.
  noDiscard()
  expect(continueButton()).toBeEnabled()
  expect(continueButton()).toHaveFocus()
})

// The button is one element whatever its label, so the focus stays on it when the label changes.
test('the focus lands on the main button when Discard changes is pressed from the keyboard', async () => {
  const user = userEvent.setup()
  renderLive()
  await ADD_RANGE(user)
  const main = discoverButton()
  discardButton().focus()

  await user.keyboard('{Enter}')

  expect(continueButton()).toBe(main)
  expect(continueButton()).toHaveFocus()
  expect(targetsBox()).toHaveValue(SAMPLE_TARGETS_TEXT)
})

test('a step 2 that cannot be saved can still be dropped, and the focus lands on the button that was off', async () => {
  const user = userEvent.setup()
  renderLive()
  await user.clear(targetsBox())
  const main = continueButton()

  expect(isOff(main)).toBe(true)
  expect(lineUnder(main)).toBe(screen.getByText(NEED_TARGET))
  await user.click(discardButton())

  expect(targetsBox()).toHaveValue(SAMPLE_TARGETS_TEXT)
  expect(screen.queryByText(NEED_TARGET)).not.toBeInTheDocument()
  // The button was off while Discard changes had the focus. Being aria-disabled and not disabled, it took
  // the focus Discard handed it, and it keeps it now that it is on.
  expect(continueButton()).toBe(main)
  expect(isOff(main)).toBe(false)
  expect(main).toHaveFocus()
  noDiscard()
})

test('an off button is pressed with no effect, from the mouse or the keyboard', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  renderLive(onContinue)
  await user.clear(targetsBox())
  const before = getState()
  continueButton().focus()

  await user.keyboard('{Enter}')
  await user.click(continueButton())

  expect(getState()).toBe(before)
  expect(onContinue).not.toHaveBeenCalled()
  expect(where()).toBe(STEP_2)
})

test('before the first discovery there is no Discard changes and no line about what pressing does', async () => {
  const user = userEvent.setup()
  updateState(filledSample)
  renderStep()
  await user.clear(targetsBox())
  await enter(user, targetsBox(), '10.99.0.0/16')

  noDiscard()
  expect(screen.queryByText(/Applies at once/)).not.toBeInTheDocument()
})

// What pressing does: while the button is on, the words under it are one quiet line saying so.
const mainButton = () => screen.getByRole('button', { name: /^(Save changes|Discover the new ranges)$/ })

test.each([
  ['a range is added', ADD_RANGE, `Scans ${NEW_RANGE}.`],
  ['a range is taken out', REMOVE_RANGE, 'Stops monitoring 10.200.0.0/16.'],
  ['syslog is turned off', SYSLOG_OFF, 'Stops collecting syslog.'],
])('when %s, the line under the buttons says what pressing does', async (_change, change, words) => {
  const user = userEvent.setup()
  renderLive()
  await change(user)

  const line = screen.getByText(`${APPLIES} ${words}`)
  // Quiet, under the buttons and on the right, and the button points to it.
  expect(line).toHaveStyle({ color: 'var(--muted)', fontSize: '13px', textAlign: 'right' })
  expect(lineUnder(mainButton())).toBe(line)
  expect(mainButton()).toHaveAccessibleDescription(`${APPLIES} ${words}`)
})

test('the line follows the changes as they are made, and goes when the last is taken back', async () => {
  const user = userEvent.setup()
  renderLive()

  await ADD_RANGE(user)
  expect(screen.getByText(`${APPLIES} Scans ${NEW_RANGE}.`)).toBeInTheDocument()
  await SYSLOG_OFF(user)
  expect(screen.getByText(`${APPLIES} Scans ${NEW_RANGE}; stops collecting syslog.`)).toBeInTheDocument()
  await typeTargets(user, SAMPLE_TARGETS_TEXT)
  expect(screen.getByText(`${APPLIES} Stops collecting syslog.`)).toBeInTheDocument()
  expect(saveButton()).toHaveAccessibleDescription(`${APPLIES} Stops collecting syslog.`)

  // With the last change taken back the line goes, and the button is Continue with nothing beside it.
  await SYSLOG_ON(user)
  expect(screen.queryByText(/Applies at once/)).not.toBeInTheDocument()
  expect(continueButton()).not.toHaveAttribute('aria-describedby')
})

test('after go live the labels are Discover the new ranges and Save changes, and saving opens the setup summary', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  renderLive(onContinue)

  await ADD_RANGE(user)
  expect(discoverButton()).toBeEnabled()
  await typeTargets(user, SAMPLE_TARGETS_TEXT)
  await FLOW_OFF(user)
  expect(saveButton()).toBeEnabled()

  await user.click(saveButton())
  expect(where()).toBe(SUMMARY)
  expect(routerState()).toBe('{"focus":"monitor"}')
  expect(onContinue).not.toHaveBeenCalled()
})

// Step 2 in setup once the first discovery is done, before go live. Its footer applies an edit and goes on to
// step 3, which shows the scan of what was added, and it never starts that discovery again. It is mounted in
// a router as the live step is, so a test can tell it stays off the setup summary.
function renderDiscovered(onContinue: () => void = () => {}) {
  updateState(filledSample)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  return render(
    <TestRouter initialEntries={[STEP_2]}>
      <StepMonitor onBack={() => {}} onContinue={onContinue} />
      <Where />
    </TestRouter>,
  )
}

test("step 2's footer reads Discover the new ranges, then Continue", async () => {
  const user = userEvent.setup()
  renderDiscovered()
  // With nothing changed it is Continue, and Start discovery is not offered again.
  expect(continueButton()).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Start discovery' })).not.toBeInTheDocument()
  noDiscard()

  await ADD_RANGE(user)
  expect(discoverButton()).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
  // Nothing runs yet, so nothing is said about restarts, and the change can be dropped.
  expect(screen.queryByText(/Applies at once/)).not.toBeInTheDocument()
  expect(discardButton()).toBeEnabled()

  // With what was added taken out again, the label is Continue.
  await typeTargets(user, SAMPLE_TARGETS_TEXT)
  expect(continueButton()).toBeEnabled()
  noDiscard()

  // A change that scans nothing new is applied by Continue too: before go live there is no Save changes.
  await REMOVE_RANGE(user)
  expect(continueButton()).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  expect(discardButton()).toBeEnabled()
})

test('before go live, Discover the new ranges applies the edit and opens step 3', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  renderDiscovered(onContinue)
  await ADD_RANGE(user)
  const before = getState()

  await user.click(discoverButton())

  // The first discovery stays done and only the added range is scanned. The page's Continue opens step 3.
  expect(getState()).toEqual(applyLiveMonitor(before))
  expect(getState().discovery).toMatchObject({ status: 'done', extraScan: { ranges: [NEW_RANGE], ticks: 0 } })
  expect(onContinue).toHaveBeenCalledTimes(1)
  expect(where()).toBe(STEP_2)
})

test('before go live, Continue applies a change that scans nothing new and opens step 3', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  renderDiscovered(onContinue)
  await REMOVE_RANGE(user)
  await SYSLOG_OFF(user)

  await user.click(continueButton())

  expect(getState().discovery).toMatchObject({ status: 'done', extraScan: null })
  expect(getState().discovery.snapshot).toMatchObject({ targetsText: '10.10.0.0/16\n10.64.0.0/16', syslog: false })
  expect(onContinue).toHaveBeenCalledTimes(1)
  expect(where()).toBe(STEP_2)
})

test('before go live, Discard changes puts back the answers discovery ran on, and the focus lands on Continue', async () => {
  const user = userEvent.setup()
  renderDiscovered()
  const saved = getState()
  await ADD_RANGE(user)
  await FLOW_OFF(user)

  await user.click(discardButton())

  expect(targetsBox()).toHaveValue(SAMPLE_TARGETS_TEXT)
  expect(answer(FLOW_QUESTION, 'Yes')).toHaveAttribute('aria-pressed', 'true')
  expect(getState()).toEqual(saved)
  noDiscard()
  expect(continueButton()).toHaveFocus()
})

test('while the first discovery runs the footer is still Start discovery, and a changed scan starts it again', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  updateState(filledSample)
  updateState(startDiscovery)
  for (let i = 0; i < 10; i++) updateState(advanceDiscovery)
  renderStep(onContinue)
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()

  await ADD_RANGE(user)
  await user.click(startButton())

  expect(getState().discovery).toMatchObject({ status: 'running', ticks: 0, extraScan: null })
  expect(getState().discovery.snapshot?.targetsText).toBe(`${SAMPLE_TARGETS_TEXT}\n${NEW_RANGE}`)
  expect(onContinue).toHaveBeenCalledTimes(1)
})

// The IP exclusions are in step 2, in a card of their own under the one with Never scan. They are the
// rules by range of the one list that step 4 reads. Each line says that the exclusion applies as devices
// are found until discovery is done, and then how many devices it excludes.
const APPLIES_AS_FOUND = 'Applies as devices are found'
const rulesCard = () =>
  screen.getByRole('heading', { level: 3, name: 'Exclude IP ranges (optional)' }).closest('section') as HTMLElement
const ruleLines = () =>
  within(rulesCard()).getAllByRole('listitem').map((item) => item.querySelector('span')?.textContent)
const credentialsHeading = () =>
  screen.getByRole('heading', { level: 3, name: 'SNMP credentials to try, in order' })
// Whether `later` comes after `earlier` in the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

test('step 2 lists the IP exclusions', () => {
  updateState(filledSample)
  renderStep()

  // Only the sample's range, not counted yet: nothing has been discovered. The other two rules of
  // the one list are step 4's.
  expect(ruleLines()).toEqual([`IP range 10.10.30.0/24 · ${APPLIES_AS_FOUND}`])
  // Under the box for Never scan, and ahead of the credentials.
  expect(follows(neverScanBox(), rulesCard())).toBe(true)
  expect(follows(rulesCard(), credentialsHeading())).toBe(true)
})

test('after discovery each IP exclusion says how many it excludes', () => {
  renderDiscovered()

  expect(ruleLines()).toEqual(['IP range 10.10.30.0/24 · removes 64 devices'])
})

test('an IP exclusion added in step 2 is in the one saved list', async () => {
  const user = userEvent.setup()
  updateState(filledSample)
  renderStep()

  await enter(user, within(rulesCard()).getByLabelText('IP range'), '10.64.60.0/24')
  await user.click(within(rulesCard()).getByRole('button', { name: 'Add range' }))

  // It is in the saved list, after the sample's three: the list step 4 reads and edits.
  expect(getState().review.rules).toEqual([
    { id: 'rule-1', kind: 'hostname', value: 'printer' },
    { id: 'rule-2', kind: 'mac-vendor', value: 'Axis Communications' },
    { id: 'rule-3', kind: 'range', value: '10.10.30.0/24' },
    { id: 'rule-4', kind: 'range', value: '10.64.60.0/24' },
  ])
  // The card shows the two ranges, and not the sample's other two rules.
  expect(ruleLines()).toEqual([
    `IP range 10.10.30.0/24 · ${APPLIES_AS_FOUND}`,
    `IP range 10.64.60.0/24 · ${APPLIES_AS_FOUND}`,
  ])

  // Taking it away here takes it out of that list too.
  await user.click(within(rulesCard()).getByRole('button', { name: 'Remove IP range 10.64.60.0/24' }))
  expect(getState().review.rules.map(({ id }) => id)).toEqual(['rule-1', 'rule-2', 'rule-3'])
})

// An IP exclusion applies at once, in step 2 as in step 4. Once discovery is done, one added or taken away
// here is counted there and then, and it leaves the footer nothing to apply or drop, before go live and after.
test.each([
  ['before go live', () => renderDiscovered()],
  ['after go live', () => renderLive()],
])('%s, an IP exclusion changed in step 2 is counted at once and the footer stays at Continue', async (_when, renderIt) => {
  const user = userEvent.setup()
  renderIt()
  await enter(user, within(rulesCard()).getByLabelText('IP range'), '10.64.60.0/24')
  await user.click(within(rulesCard()).getByRole('button', { name: 'Add range' }))

  expect(ruleLines()[1]).toMatch(/^IP range 10\.64\.60\.0\/24 · removes \d+ devices?$/)
  expect(continueButton()).toBeEnabled()
  noDiscard()

  await user.click(within(rulesCard()).getByRole('button', { name: 'Remove IP range 10.10.30.0/24' }))
  expect(ruleLines()).toHaveLength(1)
  expect(continueButton()).toBeEnabled()
  noDiscard()
})

// Step 2 as the setup page shows it, inside the notes layout that numbers its pins. jsdom does no layout and
// the layout counts a width it cannot measure as wide, so the notes are listed in its rail. The pins are found
// by their names ("Note 1") and the cards by their labels ("Note 1: SNMP credentials"), and not by a role.
function renderNoted() {
  return render(
    <NotesLayout>
      <StepMonitor onBack={() => {}} onContinue={() => {}} />
    </NotesLayout>,
  )
}

const cardNames = () =>
  screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))

// The notes are numbered down the page: Never scan and the rules come first, then the credentials, then the
// volumes that Also collect pins, and inside that card the traps question's. The first note is round the card
// with Never scan and the card of the rules. A simple setup has no Clusters section, so no note for it.
test('step 2 pins the credentials, never-scan, volumes and traps notes', () => {
  renderNoted()

  expect(cardNames()).toEqual([
    'Note 1: Never scan and IP exclusions',
    'Note 2: SNMP credentials',
    'Note 3: Expected flow and syslog volumes',
    'Note 4: SNMP traps',
  ])
  expect(boxOfPin(1)).toContainElement(neverScanBox())
  expect(boxOfPin(1)).toContainElement(rulesCard())
  expect(boxOfPin(1)).not.toContainElement(credentialsHeading())
  expect(boxOfPin(2)).toContainElement(credentialsHeading())
  expect(boxOfPin(3)).toContainElement(screen.getByRole('heading', { level: 3, name: 'Also collect' }))
  // The traps note is on the words of its question, which carry their pin beside them and not over the
  // Yes and No buttons, and not on the flow or syslog questions above it.
  const trapsBox = pin(4)!.parentElement!
  expect(trapsBox).toContainElement(screen.getByText(TRAPS_QUESTION))
  expect(trapsBox).not.toContainElement(screen.getByRole('group', { name: TRAPS_QUESTION }))
  expect(trapsBox).not.toContainElement(screen.getByRole('group', { name: FLOW_QUESTION }))
  expect(screen.queryByRole('heading', { name: 'Clusters (optional)' })).not.toBeInTheDocument()
})

// An advanced setup that collects flow, with one cluster: the clusters' note is round their section, which
// follows the questions about flow, syslog and traps.
test('an advanced step 2 pins the clusters note on the Clusters section', () => {
  updateState((s) => withCluster(
    { ...filledSample(s), mode: 'advanced' as const },
    testCluster('dc', 'Data center', '10.10.0.0/20'),
  ))
  renderNoted()

  expect(cardNames()).toEqual([
    'Note 1: Never scan and IP exclusions',
    'Note 2: SNMP credentials',
    'Note 3: Kept in your secret manager',
    'Note 4: Expected flow and syslog volumes',
    'Note 5: SNMP traps',
    'Note 6: Clusters',
  ])
  const clusters = screen.getByRole('heading', { level: 3, name: 'Clusters (optional)' })
  expect(boxOfPin(6)).toContainElement(clusters)
  expect(boxOfPin(6)).toContainElement(screen.getByRole('button', { name: '+ Add cluster' }))
  expect(boxOfPin(6)).not.toContainElement(screen.getByText(TRAPS_QUESTION))
  // The secret manager's note is on the first SNMPv3 row's choice, inside the credentials' box.
  expect(boxOfPin(3)).toContainElement(screen.getByRole('radiogroup', { name: /^Where SNMPv3 user \d+ is kept$/ }))
})

// Notes off takes the pins and the cards away and leaves the step as it was: what was typed is still in the
// box, and it is the box that was there, not a new one.
test('notes off takes the four notes away and leaves step 2 as it was', async () => {
  const user = userEvent.setup()
  renderNoted()
  const box = neverScanBox()
  await enter(user, box, '10.10.5.0/24')
  expect(cardNames()).toHaveLength(4)

  act(() => setNotesOn(false))

  expect(cardNames()).toEqual([])
  expect([1, 2, 3, 4].map(pin)).toEqual([null, null, null, null])
  expect(neverScanBox()).toBe(box)
  expect(box).toHaveValue('10.10.5.0/24')
  expect(rulesCard()).toBeInTheDocument()
  expect(screen.getByRole('group', { name: TRAPS_QUESTION })).toBeInTheDocument()
})

// The margin under an element, in px. None set reads as 0.
const spaceBelow = (el: HTMLElement) => parseFloat(getComputedStyle(el).marginBottom) || 0

// A note's card follows what it notes inside the note's box, so a margin on the last section in the box would
// sit between the section and its card (20px off, where a card sits 8px under what it notes, as the volumes'
// does). The 20px under the box is on a box outside the note instead, which puts it after the card. The two
// ranges cards share a box, so the 20px between them stays inside it, on the first.
test('the space under the ranges and the credentials is outside their notes, and notes off keeps it', () => {
  renderStep()
  const panel = (name: string) =>
    screen.getByRole('heading', { level: 3, name }).closest('section') as HTMLElement
  const targets = panel('IP ranges and individual IPs')
  const exclusions = panel('Exclude IP ranges (optional)')
  const credentials = panel('SNMP credentials to try, in order')
  const rangesNote = exclusions.parentElement as HTMLElement
  const credentialsNote = credentials.parentElement as HTMLElement

  expect(targets.parentElement).toBe(rangesNote)
  expect(within(rangesNote).getByRole('note', { name: /^Note \d+: Never scan and IP exclusions$/ })).toBeInTheDocument()
  expect(within(credentialsNote).getByRole('note', { name: /^Note \d+: SNMP credentials$/ })).toBeInTheDocument()
  for (const [last, note] of [[exclusions, rangesNote], [credentials, credentialsNote]]) {
    expect(spaceBelow(last)).toBe(0)
    expect(spaceBelow(note)).toBe(0)
    expect(spaceBelow(note.parentElement as HTMLElement)).toBe(20)
  }
  expect(spaceBelow(targets)).toBe(20)

  // Notes off take the pins and the cards away, and the space stays where it was.
  act(() => setNotesOn(false))
  expect(spaceBelow(targets)).toBe(20)
  expect(spaceBelow(rangesNote.parentElement as HTMLElement)).toBe(20)
  expect(spaceBelow(credentialsNote.parentElement as HTMLElement)).toBe(20)
})
