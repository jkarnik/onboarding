import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { FIRST_MACHINE } from '../data/sampleData'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setFlow, setSyslog } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { joined, liveOver } from '../logic/testStates'
import { ListenersSection } from './ListenersSection'

beforeEach(() => {
  localStorage.clear()
  updateState(startSetup)
  updateState(connectAgentNow)
})

const EXTRA_LABEL = 'Also sending Cisco ASA, NBAR or Palo Alto flow?'
const DNS_TIP =
  'Tip: point devices at a DNS name or virtual IP for this address, like netagent-ingest.acme.internal. ' +
  'A replacement machine can then take over without changing any device.'

// A question's Yes or No button. Both questions have the pair, so the group is found by its question.
const answer = (question: string, name: 'Yes' | 'No') =>
  within(screen.getByRole('group', { name: question })).getByRole('button', { name })

// The list of running listeners, which is not on the screen while nothing is running.
const listenerList = () => screen.queryByRole('list', { name: 'Running listeners' })

// The card of each running listener, top to bottom, and the title on each.
const cards = () => within(listenerList() as HTMLElement).getAllByRole('listitem')
const titles = () =>
  cards().map((card) => within(card).getByText(/ listener running on /).textContent)

test('opens with its heading, an intro line and both questions answered No', () => {
  render(<ListenersSection />)

  expect(screen.getByRole('heading', { level: 3, name: 'Flow and syslog' })).toBeInTheDocument()
  expect(
    screen.getByText('Devices send flow and syslog to the agent. Nothing to set up here beyond yes or no.'),
  ).toBeInTheDocument()
  for (const question of ['Collect flow?', 'Collect syslog?']) {
    expect(answer(question, 'No')).toHaveAttribute('aria-pressed', 'true')
    expect(answer(question, 'Yes')).toHaveAttribute('aria-pressed', 'false')
  }

  // Nothing is collected, so nothing is running and there is nothing to send to.
  expect(listenerList()).not.toBeInTheDocument()
  expect(screen.queryByText(/listener running/)).not.toBeInTheDocument()
  expect(screen.queryByText(DNS_TIP)).not.toBeInTheDocument()
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
})

test('marks the answer with an outline, bold text and a check, and leaves the other plain', async () => {
  const user = userEvent.setup()
  render(<ListenersSection />)
  const PRESSED = { background: 'transparent', border: '2px solid var(--blue)', fontWeight: '700' }
  const PLAIN = { background: 'transparent', border: '1px solid var(--border)' }

  // Both questions open on No.
  for (const question of ['Collect flow?', 'Collect syslog?']) {
    expect(answer(question, 'No')).toHaveStyle(PRESSED)
    expect(answer(question, 'No').textContent).toBe('✓ No')
    expect(answer(question, 'Yes')).toHaveStyle(PLAIN)
    expect(answer(question, 'Yes').textContent).toBe('Yes')
  }

  // Yes moves the look over on flow only.
  await user.click(answer('Collect flow?', 'Yes'))

  expect(answer('Collect flow?', 'Yes')).toHaveStyle(PRESSED)
  expect(answer('Collect flow?', 'Yes').textContent).toBe('✓ Yes')
  expect(answer('Collect flow?', 'No')).toHaveStyle(PLAIN)
  expect(answer('Collect flow?', 'No').textContent).toBe('No')
  expect(answer('Collect syslog?', 'No').textContent).toBe('✓ No')
})

test('the check mark is for the eye: the buttons are still named Yes and No', async () => {
  const user = userEvent.setup()
  render(<ListenersSection />)
  await user.click(answer('Collect flow?', 'Yes'))

  // aria-pressed says which is the answer, so a screen reader is not also told "check mark".
  expect(answer('Collect flow?', 'Yes')).toHaveAccessibleName('Yes')
  expect(answer('Collect flow?', 'No')).toHaveAccessibleName('No')
  expect(answer('Collect flow?', 'Yes')).toHaveAttribute('aria-pressed', 'true')
  expect(within(answer('Collect flow?', 'Yes')).getByText('✓')).toHaveAttribute('aria-hidden', 'true')
})

test('yes on flow shows its running listener and address', async () => {
  const user = userEvent.setup()
  render(<ListenersSection />)

  await user.click(answer('Collect flow?', 'Yes'))

  expect(answer('Collect flow?', 'Yes')).toHaveAttribute('aria-pressed', 'true')
  expect(answer('Collect flow?', 'No')).toHaveAttribute('aria-pressed', 'false')
  expect(getState().monitor.flow).toBe(true)
  // The list is a live region, so a screen reader hears that the listener started.
  expect(listenerList()?.closest('[aria-live]')).toHaveAttribute('aria-live', 'polite')

  expect(titles()).toEqual(['Flow listener running on nyc-netagent-01'])
  const [card] = cards()
  expect(within(card).getByText('10.20.0.15 UDP 9995')).toBeInTheDocument()
  // The whole "Send to" line is in a fixed-width face, and the dot beside the title is green.
  expect(within(card).getByText('Send to').style.fontFamily).toContain('monospace')
  expect(card.querySelector('[aria-hidden="true"]')).toHaveStyle({ background: 'var(--green)' })

  await user.click(within(card).getByRole('button', { name: 'Copy' }))
  expect(await navigator.clipboard.readText()).toBe('10.20.0.15 UDP 9995')
  expect(await within(card).findByRole('button', { name: 'Copied' })).toBeInTheDocument()
})

test('syslog adds its own card', async () => {
  const user = userEvent.setup()
  render(<ListenersSection />)

  await user.click(answer('Collect syslog?', 'Yes'))

  expect(getState().monitor.syslog).toBe(true)
  expect(titles()).toEqual(['Syslog listener running on nyc-netagent-01'])
  const [card] = cards()
  expect(within(card).getByText('10.20.0.15 UDP 514')).toBeInTheDocument()
  await user.click(within(card).getByRole('button', { name: 'Copy' }))
  expect(await navigator.clipboard.readText()).toBe('10.20.0.15 UDP 514')
  // Flow was not asked for, so it has no card, and syslog has no extra listener to ask about.
  expect(screen.queryByText(/^Flow listener/)).not.toBeInTheDocument()
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()

  // Both answered Yes: one card each, flow first.
  await user.click(answer('Collect flow?', 'Yes'))
  expect(titles()).toEqual([
    'Flow listener running on nyc-netagent-01',
    'Syslog listener running on nyc-netagent-01',
  ])
  // Each Copy button has the address of its own card.
  await user.click(within(cards()[0]).getByRole('button', { name: 'Copy' }))
  expect(await navigator.clipboard.readText()).toBe('10.20.0.15 UDP 9995')

  // No stops that listener, and only that one.
  await user.click(answer('Collect syslog?', 'No'))
  expect(answer('Collect syslog?', 'No')).toHaveAttribute('aria-pressed', 'true')
  expect(titles()).toEqual(['Flow listener running on nyc-netagent-01'])
  expect(getState().monitor.syslog).toBe(false)
})

test('the extra flow checkbox adds UDP 9996 and goes away with flow', async () => {
  const user = userEvent.setup()
  render(<ListenersSection />)
  // The extra listener runs beside the flow one, so it is not offered without flow.
  expect(screen.queryByRole('checkbox', { name: EXTRA_LABEL })).not.toBeInTheDocument()

  await user.click(answer('Collect flow?', 'Yes'))
  const extra = screen.getByRole('checkbox', { name: EXTRA_LABEL })
  expect(extra).not.toBeChecked()
  expect(titles()).toEqual(['Flow listener running on nyc-netagent-01'])

  await user.click(extra)
  expect(extra).toBeChecked()
  expect(getState().monitor.extraFlowListener).toBe(true)
  expect(titles()).toEqual([
    'Flow listener running on nyc-netagent-01',
    'Cisco ASA, NBAR and Palo Alto flow listener running on nyc-netagent-01',
  ])
  const card = cards()[1]
  expect(within(card).getByText('10.20.0.15 UDP 9996')).toBeInTheDocument()
  await user.click(within(card).getByRole('button', { name: 'Copy' }))
  expect(await navigator.clipboard.readText()).toBe('10.20.0.15 UDP 9996')

  // Unticking it stops that listener alone.
  await user.click(extra)
  expect(titles()).toEqual(['Flow listener running on nyc-netagent-01'])
  await user.click(extra)
  expect(titles()).toHaveLength(2)

  // No on flow takes the extra listener and its checkbox with it, and it comes back unticked.
  await user.click(answer('Collect flow?', 'No'))
  expect(screen.queryByRole('checkbox', { name: EXTRA_LABEL })).not.toBeInTheDocument()
  expect(listenerList()).not.toBeInTheDocument()
  expect(getState().monitor.extraFlowListener).toBe(false)
  await user.click(answer('Collect flow?', 'Yes'))
  expect(screen.getByRole('checkbox', { name: EXTRA_LABEL })).not.toBeChecked()
  expect(titles()).toEqual(['Flow listener running on nyc-netagent-01'])
})

test('the DNS tip appears with a listener', async () => {
  const user = userEvent.setup()
  render(<ListenersSection />)
  expect(screen.queryByText(DNS_TIP)).not.toBeInTheDocument()

  await user.click(answer('Collect syslog?', 'Yes'))
  expect(screen.getByText(DNS_TIP)).toHaveStyle({ color: 'var(--muted)' })

  // One tip, however many listeners are running.
  await user.click(answer('Collect flow?', 'Yes'))
  expect(screen.getAllByText(DNS_TIP)).toHaveLength(1)

  // It stays while any listener runs and goes with the last one.
  await user.click(answer('Collect syslog?', 'No'))
  expect(screen.getByText(DNS_TIP)).toBeInTheDocument()
  await user.click(answer('Collect flow?', 'No'))
  expect(screen.queryByText(DNS_TIP)).not.toBeInTheDocument()
})

test('renders without a machine', () => {
  // A hand-edited save may have no machine, or one with no name. The listeners still run.
  updateState((s) => setSyslog(setFlow({ ...s, machines: [] }, true), true))
  const { unmount } = render(<ListenersSection />)

  expect(titles()).toEqual([
    'Flow listener running on the first machine',
    'Syslog listener running on the first machine',
  ])
  expect(screen.getByText('10.20.0.15 UDP 9995')).toBeInTheDocument()
  expect(screen.getByText('10.20.0.15 UDP 514')).toBeInTheDocument()
  unmount()

  updateState((s) => ({ ...s, machines: [{ ...FIRST_MACHINE, name: ' ' }] }))
  render(<ListenersSection />)
  expect(titles()[0]).toBe('Flow listener running on the first machine')
})

// Once monitoring has started the listeners that run are the ones step 2 was saved with, and an answer
// that differs from them is pending until step 2 is saved: a listener turned on says it starts when
// the customer saves, and one turned off stays, saying it stops then. The sample is saved with flow and
// syslog on.
const PENDING_START = 'Starts when you save'
const PENDING_STOP = 'Stops when you save'
const startLive = () => updateState(() => joined(liveOver(), 1))

// What the card of each listener says it is doing: its title, and the pending line if it has one.
const cardTitles = () =>
  cards().map((card) => (card.querySelector('div > div') as HTMLElement).textContent)
const pendingOf = (card: HTMLElement) =>
  within(card).queryByText(PENDING_START) ?? within(card).queryByText(PENDING_STOP)

test('once live, listeners that are saved read as running, and nothing is pending', () => {
  startLive()
  render(<ListenersSection />)

  expect(titles()).toEqual([
    'Flow listener running on nyc-netagent-01',
    'Syslog listener running on nyc-netagent-01',
  ])
  expect(screen.queryByText(PENDING_START)).not.toBeInTheDocument()
  expect(screen.queryByText(PENDING_STOP)).not.toBeInTheDocument()
})

test('once live, a listener turned off stays until it is saved and says it stops then', async () => {
  const user = userEvent.setup()
  startLive()
  render(<ListenersSection />)

  await user.click(answer('Collect syslog?', 'No'))

  // The answer is No, but the listener still runs: its card stays with the running line replaced.
  expect(answer('Collect syslog?', 'No')).toHaveAttribute('aria-pressed', 'true')
  expect(cardTitles()).toEqual(['Flow listener running on nyc-netagent-01', 'Syslog listener'])
  const [flow, syslog] = cards()
  expect(pendingOf(flow)).toBeNull()
  expect(within(syslog).getByText(PENDING_STOP)).toHaveStyle({ color: 'var(--muted)' })
  expect(within(syslog).queryByText(/running on/)).not.toBeInTheDocument()
  // It is still the address that devices send to, with its Copy, and the dot is no longer the green of
  // a listener that runs. The tip stays while a card does.
  expect(within(syslog).getByText('10.20.0.15 UDP 514')).toBeInTheDocument()
  expect(within(syslog).getByRole('button', { name: 'Copy' })).toBeInTheDocument()
  expect(syslog.querySelector('[aria-hidden="true"]')).not.toHaveStyle({ background: 'var(--green)' })
  expect(screen.getByText(DNS_TIP)).toBeInTheDocument()

  // Saving takes the card away, as the Overview takes the listener.
  act(() => updateState(applyLiveMonitor))
  expect(cardTitles()).toEqual(['Flow listener running on nyc-netagent-01'])
  expect(screen.queryByText(PENDING_STOP)).not.toBeInTheDocument()
})

test('once live, a listener turned on says it starts when saved, and then runs', async () => {
  const user = userEvent.setup()
  updateState(() => joined(applyLiveMonitor(setSyslog(liveOver(), false)), 1))
  render(<ListenersSection />)
  expect(cardTitles()).toEqual(['Flow listener running on nyc-netagent-01'])

  await user.click(answer('Collect syslog?', 'Yes'))

  expect(cardTitles()).toEqual(['Flow listener running on nyc-netagent-01', 'Syslog listener'])
  const syslog = cards()[1]
  expect(within(syslog).getByText(PENDING_START)).toBeInTheDocument()
  expect(within(syslog).queryByText(/running on/)).not.toBeInTheDocument()
  expect(within(syslog).getByText('10.20.0.15 UDP 514')).toBeInTheDocument()
  // The cards are in the page's polite region, so a screen reader hears the pending words.
  expect(listenerList()?.closest('[aria-live]')).toHaveAttribute('aria-live', 'polite')

  act(() => updateState(applyLiveMonitor))
  expect(titles()).toEqual([
    'Flow listener running on nyc-netagent-01',
    'Syslog listener running on nyc-netagent-01',
  ])
  expect(screen.queryByText(PENDING_START)).not.toBeInTheDocument()
})

test('once live, the extra flow listener is pending on its own, and turning flow off stops both', async () => {
  const user = userEvent.setup()
  startLive()
  render(<ListenersSection />)

  await user.click(screen.getByRole('checkbox', { name: EXTRA_LABEL }))
  expect(cardTitles()).toEqual([
    'Flow listener running on nyc-netagent-01',
    'Cisco ASA, NBAR and Palo Alto flow listener',
    'Syslog listener running on nyc-netagent-01',
  ])
  expect(pendingOf(cards()[1])).toHaveTextContent(PENDING_START)

  // Saved on, flow turned off: both flow listeners stop together, and syslog is left alone.
  act(() => updateState(applyLiveMonitor))
  expect(titles()).toHaveLength(3)
  await user.click(answer('Collect flow?', 'No'))
  expect(cardTitles()).toEqual([
    'Flow listener', 'Cisco ASA, NBAR and Palo Alto flow listener',
    'Syslog listener running on nyc-netagent-01',
  ])
  expect(pendingOf(cards()[0])).toHaveTextContent(PENDING_STOP)
  expect(pendingOf(cards()[1])).toHaveTextContent(PENDING_STOP)
  expect(pendingOf(cards()[2])).toBeNull()

  // Changing its mind about flow brings the flow listener back, but the extra one comes back unticked
  // (turning flow off cleared it), so it still stops when saved until it is ticked again.
  await user.click(answer('Collect flow?', 'Yes'))
  expect(pendingOf(cards()[0])).toBeNull()
  expect(pendingOf(cards()[1])).toHaveTextContent(PENDING_STOP)
  await user.click(screen.getByRole('checkbox', { name: EXTRA_LABEL }))
  expect(screen.queryByText(PENDING_STOP)).not.toBeInTheDocument()
  expect(titles()).toHaveLength(3)
})

test('during setup an answer is running at once, whatever a discovery has kept', async () => {
  const user = userEvent.setup()
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  render(<ListenersSection />)
  expect(getState().status).toBe('setup')

  await user.click(answer('Collect syslog?', 'No'))
  expect(titles()).toEqual(['Flow listener running on nyc-netagent-01'])
  await user.click(answer('Collect syslog?', 'Yes'))
  await user.click(screen.getByRole('checkbox', { name: EXTRA_LABEL }))

  expect(titles()).toHaveLength(3)
  expect(screen.queryByText(PENDING_START)).not.toBeInTheDocument()
  expect(screen.queryByText(PENDING_STOP)).not.toBeInTheDocument()
})
