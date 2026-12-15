import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { failMachine, failureBanners } from '../logic/failover'
import { joinMachine } from '../logic/joining'
import { clusterMachines } from '../logic/places'
import {
  REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN, joinReplacement, restoredText, startReplacement,
} from '../logic/recovery'
import { advance } from '../logic/simulation'
import {
  dcFlow, dcLive, nameOf, running, startedFleet, withClustersLive, withFailoverMachine,
} from '../logic/testStates'
import { NetworkAgentDemoControls } from '../NetworkAgentDemoControls'
import type { NetworkAgentState } from '../types'
import { RecoveryPanel } from './RecoveryPanel'

beforeEach(() => localStorage.clear())

const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `nyc-netagent-0${n}`)
const [THIRTEEN, FAILOVER] = [13, 23].map(nameOf)

// The whole Acme fleet, started (startedFleet): -01 to -12 poll SNMP, -13 to -20 take flow, -21 and -22
// syslog and -23 is the failover machine. Built on first use and shared: building it ticks through
// discovery and 22 joins, and no test changes a state in place.
let built: NetworkAgentState | undefined
function up(): NetworkAgentState {
  if (built === undefined) built = startedFleet()
  return built
}

// `count` ticks of the demo, with the panel on the page.
function tick(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(advance))
}

// The presenter's sample on `machines` machines with `name` stopped responding, one tick later: the
// tick drops the collectors that were saved under its name, as it does in the app.
const failed = (machines: number, name: string) => advance(failMachine(running(machines), name))

// The same with "Replace machine" pressed for it.
const replacing = (machines: number, name: string) =>
  startReplacement(failed(machines, name), name)

// True when `later` comes after `earlier` on the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

const BANNER =
  'nyc-netagent-02 stopped responding. Its SNMP polling (710 devices) waits for a replacement. ' +
  'Their online or offline status is unknown until a replacement joins.'
const WAITING = 'Waiting for the new machine…'
const CREDENTIALS =
  'Credentials come from your New Relic account, stored encrypted, so the new machine gets them ' +
  'automatically. Nothing needs re-entering.'
const RESTORED =
  'Restored from your saved setup (version 7, saved 2 days ago). No re-discovery needed.'
const NEW_TOKEN = 'The command has a new token; the old one no longer works.'
const LEAD_IN = /^Replacing nyc-netagent-02\./

test('a fleet whose machines all respond shows nothing at all', () => {
  updateState(() => running())
  const { container } = render(<RecoveryPanel />)

  expect(container).toBeEmptyDOMElement()
})

test('four machines and the second stops: with no failover machine, its work waits', () => {
  updateState(() => failed(4, TWO))
  render(<RecoveryPanel />)

  // The banner is a status, so a screen reader says it when it comes.
  expect(screen.getByRole('status')).toHaveTextContent(BANNER)
  expect(failureBanners(getState())).toEqual([BANNER])
  // Nothing else to say: the machine has not been asked to be replaced.
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
  expect(screen.queryByText(CREDENTIALS)).not.toBeInTheDocument()
  expect(screen.queryByText(/Restored from/)).not.toBeInTheDocument()
})

test('the banner stays while the machine is down, through the ticks', () => {
  updateState(() => failed(4, TWO))
  render(<RecoveryPanel />)

  tick(12)

  expect(screen.getByRole('status')).toHaveTextContent(BANNER)
})

// -02 stops and -23 takes over its SNMP polling; then -13 stops with no failover machine left, so its
// flow processing and its flow address wait for a replacement.
const twoDown = (): NetworkAgentState => failMachine(failMachine(up(), TWO), THIRTEEN)

test('the takeover banner names the address', () => {
  updateState(() => failMachine(up(), THIRTEEN))
  render(<RecoveryPanel />)

  // The version and the age are the history's, so they are matched and not written out.
  const saved = String.raw`restored from your saved setup \(version \d+, saved [^)]+\)\. No re-discovery needed\.`
  expect(screen.getByRole('status').textContent).toMatch(new RegExp(
    String.raw`^nyc-netagent-13 stopped responding\. nyc-netagent-23 took over its flow processing ` +
      String.raw`\(1,500 records a second\) and its flow address 10\.20\.0\.31, ${saved}$`,
  ))
  expect(screen.getByRole('status')).toHaveTextContent(failureBanners(getState())[0])
})

test('the machines in a banner stay whole, so a name is never broken at its hyphen', () => {
  updateState(() => failMachine(up(), THIRTEEN))
  render(<RecoveryPanel />)

  const names = screen.getByRole('status').querySelectorAll('span')
  expect([...names].map((name) => name.textContent)).toEqual([THIRTEEN, FAILOVER])
  names.forEach((name) => expect(name).toHaveStyle({ whiteSpace: 'nowrap' }))
})

test('one banner per failed machine, the oldest first', () => {
  updateState(twoDown)
  render(<RecoveryPanel />)

  const banners = screen.getAllByRole('status')
  expect(banners).toHaveLength(2)
  expect(failureBanners(getState())).toHaveLength(2)
  expect(banners[0].textContent).toMatch(new RegExp(
    String.raw`^nyc-netagent-02 stopped responding\. nyc-netagent-23 took over its SNMP polling ` +
      String.raw`\(710 devices\), restored from `,
  ))
  expect(banners[1].textContent).toMatch(/^nyc-netagent-13 stopped responding\./)
  expect(follows(banners[0], banners[1])).toBe(true)
})

test('without a failover machine the work waits, and so does its address', () => {
  updateState(twoDown)
  render(<RecoveryPanel />)

  expect(screen.getAllByRole('status')[1].textContent).toBe(
    'nyc-netagent-13 stopped responding. Its flow processing (1,500 records a second) and its flow ' +
      'address 10.20.0.31 wait for a replacement.',
  )
})

test('no note about one listener address: the first machine failing says only its own work', () => {
  updateState(() => failed(3, ONE))
  render(<RecoveryPanel />)

  // Round 1 held the flow and syslog listeners on the first machine and told the customer to give the
  // new machine its IP. Each flow and syslog machine has an address of its own now, so no note says it.
  expect(screen.getByRole('status')).toHaveTextContent(/^nyc-netagent-01 stopped responding\./)
  expect(screen.queryByText(/Your devices send/)).not.toBeInTheDocument()
  expect(screen.queryByText(/DNS name/)).not.toBeInTheDocument()
})

test('offline: a replacement that is asked for shows its command, the wait and where the credentials come from', () => {
  updateState(() => replacing(3, TWO))
  render(<RecoveryPanel />)

  expect(screen.getByText(/^Replacing nyc-netagent-02\./)).toBeInTheDocument()
  expect(screen.getByText(WAITING)).toBeInTheDocument()
  expect(screen.getByText(CREDENTIALS)).toBeInTheDocument()
  // Nothing has joined yet, so there is nothing restored to tell.
  expect(screen.queryByText(/Restored from/)).not.toBeInTheDocument()
})

// The box's lead-in says what the new machine takes (replacementTakes, failover.ts): the work that
// waits for it, with the address that waits too, or that it is the new failover machine when a
// failover machine has taken the work over already.
test('the replacement box says what the new machine takes: the waiting work and its address', () => {
  updateState(() => replacing(3, TWO))
  render(<RecoveryPanel />)

  expect(
    screen.getByText(
      'Replacing nyc-netagent-02. Run this command on the new machine: ' +
        'it takes over the SNMP polling (710 devices) waiting for it.',
    ),
  ).toBeInTheDocument()
  expect(screen.queryByText(/collectors/)).not.toBeInTheDocument()
})

// The row of a banner, with the button beside its text: the status is the text, in the row's message.
const rowOf = (banner: HTMLElement) => banner.parentElement?.parentElement as HTMLElement

// The banner of a failed machine offers Replace machine, which asks for the new machine.
test('each banner offers Replace machine, which asks for a new machine', async () => {
  const user = userEvent.setup()
  updateState(twoDown)
  render(<RecoveryPanel />)
  expect(screen.getAllByRole('button', { name: 'Replace machine' })).toHaveLength(2)

  await user.click(within(rowOf(screen.getAllByRole('status')[0])).getByRole('button'))

  expect(getState().recovery.replacing).toMatchObject({ name: TWO })
  expect(screen.getByText(WAITING)).toBeInTheDocument()
})

test('while a replacement is on its way, the other machine that is down has to wait for it', async () => {
  const user = userEvent.setup()
  updateState(() => startReplacement(twoDown(), TWO))
  render(<RecoveryPanel />)

  // The machine being replaced has the box; the other one has its button, off, with the reason.
  const [first, second] = screen.getAllByRole('status')
  expect(within(rowOf(first)).queryByRole('button')).not.toBeInTheDocument()
  const button = within(rowOf(second)).getByRole('button', { name: 'Replace machine' })
  expect(button).toBeDisabled()
  expect(button).toHaveAttribute('title', 'One machine is replaced at a time.')
  await user.click(button)
  expect(getState().recovery.replacing).toMatchObject({ name: TWO })
})

test('the replacement box says what the new machine takes: it joins as the failover machine', async () => {
  const user = userEvent.setup()
  updateState(() => failMachine(up(), TWO))
  render(<RecoveryPanel />)

  await user.click(screen.getByRole('button', { name: 'Replace machine' }))

  // -23 took over -02's polling, so there is no work waiting for the new machine.
  expect(
    screen.getByText(
      'Replacing nyc-netagent-02. Run this command on the new machine: ' +
        'it joins as the new failover machine.',
    ),
  ).toBeInTheDocument()
})

test('the replacement box for a waiting flow machine says the work and the address', async () => {
  const user = userEvent.setup()
  updateState(twoDown)
  render(<RecoveryPanel />)

  await user.click(within(rowOf(screen.getAllByRole('status')[1])).getByRole('button'))

  expect(
    screen.getByText(
      'Replacing nyc-netagent-13. Run this command on the new machine: it takes over the flow ' +
        'processing (1,500 records a second) waiting for it, with the flow address 10.20.0.31.',
    ),
  ).toBeInTheDocument()
})

test('the replacement joins as the failover machine, restored from the saved setup', () => {
  updateState(() => startReplacement(failMachine(up(), TWO), TWO))
  render(<RecoveryPanel />)

  tick(REPLACE_WAIT_TICKS)

  expect(screen.getByText(/^Restored from your saved setup/).textContent).toMatch(
    /\(version \d+, saved [^)]+\)\. No re-discovery needed\.$/,
  )
  expect(getState().fleet.roles.failover).toEqual([TWO])
  expect(getState().fleet.roles.snmp[1]).toBe(FAILOVER)
  expect(screen.queryByText(/stopped responding/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Replace machine' })).not.toBeInTheDocument()
})

test('the command is masked as step 1 masks its own, and Copy puts the real one on the clipboard', async () => {
  const user = userEvent.setup()
  updateState(() => replacing(3, TWO))
  const { container } = render(<RecoveryPanel />)

  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))
  expect(container).not.toHaveTextContent(REPLACEMENT_TOKEN)

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  // The command is the first install's with the new token: not the one the first machine joined with.
  const copied = await navigator.clipboard.readText()
  expect(copied).toBe(installCommand(REPLACEMENT_TOKEN))
  expect(copied).toContain('nrjt-acme-2b6d90e4c1f7')
  expect(copied).not.toContain(JOIN_TOKEN)
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  expect(container).not.toHaveTextContent(REPLACEMENT_TOKEN)
})

test('what the box shows is the command Copy puts on the clipboard, with the new token masked', async () => {
  const user = userEvent.setup()
  updateState(() => replacing(3, TWO))
  const { container } = render(<RecoveryPanel />)

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  const copied = await navigator.clipboard.readText()
  const shown = container.querySelector('pre')?.textContent
  expect(shown).not.toBe(copied)
  expect(shown?.replace(MASKED_JOIN_TOKEN, REPLACEMENT_TOKEN)).toBe(copied)
})

test('the box says the command has a new token, under the command and above the wait', () => {
  updateState(() => replacing(3, TWO))
  render(<RecoveryPanel />)

  const sentence = screen.getByText(NEW_TOKEN)
  expect(follows(screen.getByRole('button', { name: 'Copy' }), sentence)).toBe(true)
  expect(follows(sentence, screen.getByText(WAITING))).toBe(true)
})

test('nothing says the token is new before a replacement is asked for, or once the machine has joined', () => {
  updateState(() => failed(3, TWO))
  const { unmount } = render(<RecoveryPanel />)
  expect(screen.queryByText(NEW_TOKEN)).not.toBeInTheDocument()
  unmount()

  updateState(() => joinReplacement(replacing(3, TWO)))
  render(<RecoveryPanel />)
  expect(screen.getByText(RESTORED)).toBeInTheDocument()
  expect(screen.queryByText(NEW_TOKEN)).not.toBeInTheDocument()
})

test('the wait is a status, so a screen reader says it', () => {
  updateState(() => replacing(3, TWO))
  render(<RecoveryPanel />)

  // Two statuses: the banner, then the wait inside the box.
  expect(screen.getAllByRole('status')[1]).toHaveTextContent(WAITING)
  expect(screen.getByText(WAITING)).toBe(screen.getAllByRole('status')[1])
})

test('the box keeps waiting until the last tick of the wait, and says nothing else meanwhile', () => {
  updateState(() => replacing(3, TWO))
  render(<RecoveryPanel />)

  tick(REPLACE_WAIT_TICKS - 1)

  expect(screen.getByText(WAITING)).toBeInTheDocument()
  expect(getState().recovery.replacing).toMatchObject({ name: TWO })
  expect(screen.queryByText(/Restored from/)).not.toBeInTheDocument()
})

test('restored: once the new machine joins, the box goes and the screen says what it restored from', () => {
  updateState(() => replacing(3, TWO))
  render(<RecoveryPanel />)

  tick(REPLACE_WAIT_TICKS)

  expect(screen.getByText(RESTORED)).toBeInTheDocument()
  expect(restoredText(getState())).toBe(RESTORED)
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
  expect(screen.queryByText(CREDENTIALS)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument()
  // The machine is back, so it has not stopped responding any more: no banner either.
  expect(screen.queryByText(/stopped responding/)).not.toBeInTheDocument()
})

test('restored: the message stays through the ticks, until the next failure takes it away', () => {
  updateState(() => replacing(4, TWO))
  render(<RecoveryPanel />)
  tick(REPLACE_WAIT_TICKS + 8)
  expect(screen.getByText(/^Restored from your saved setup \(version \d+, saved 2 days ago\)/))
    .toBeInTheDocument()

  act(() => updateState((s) => failMachine(s, THREE)))

  expect(screen.queryByText(/Restored from/)).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent(`${THREE} stopped responding.`)
})

test('the banner, then the box, in that order', () => {
  updateState(() => replacing(4, ONE))
  render(<RecoveryPanel />)

  // Two statuses now: the banner, then the wait that is inside the box.
  const banner = screen.getAllByRole('status')[0]
  const box = screen.getByText(WAITING)
  expect(banner).toHaveTextContent(
    'nyc-netagent-01 stopped responding. Its SNMP polling (710 devices) and its trap address 10.20.0.23 wait for a replacement.',
  )
  expect(follows(banner, box)).toBe(true)
})

// The focus. "Replace machine" is a button in the banner that goes when it is pressed, and the box it
// opens is under the banners, so the panel moves the focus itself: to the lead-in of the box when it
// opens, and to the restored line when the new machine has joined and the box goes. A panel that opens
// with the box or the line already there, as a reloaded page does, leaves the focus alone.

test('asking for a replacement moves the focus to the lead-in of the box that opens', () => {
  updateState(() => failed(3, TWO))
  render(<RecoveryPanel />)
  expect(document.body).toHaveFocus()

  act(() => updateState((s) => startReplacement(s, TWO)))

  const lead = screen.getByText(LEAD_IN)
  expect(lead).toHaveFocus()
  // A stop for the script, not one for the Tab key.
  expect(lead).toHaveAttribute('tabindex', '-1')
})

test('pressing Replace machine in the banner moves the focus to the lead-in, as the button goes', async () => {
  const user = userEvent.setup()
  updateState(() => failed(3, TWO))
  render(<RecoveryPanel />)

  await user.click(screen.getByRole('button', { name: 'Replace machine' }))

  expect(screen.queryByRole('button', { name: 'Replace machine' })).not.toBeInTheDocument()
  expect(screen.getByText(LEAD_IN)).toHaveFocus()
})

test('a panel that opens with a replacement on its way leaves the focus where it is', () => {
  updateState(() => replacing(3, TWO))
  render(<RecoveryPanel />)

  expect(screen.getByText(LEAD_IN)).toBeInTheDocument()
  expect(document.body).toHaveFocus()
})

test('the focus is moved once: the ticks of the wait do not take it back', async () => {
  const user = userEvent.setup()
  updateState(() => failed(3, TWO))
  render(<RecoveryPanel />)
  act(() => updateState((s) => startReplacement(s, TWO)))
  await user.click(screen.getByRole('button', { name: 'Copy' }))

  tick(REPLACE_WAIT_TICKS - 1)

  expect(screen.getByRole('button')).toHaveFocus()
})

test('once the new machine joins, the focus moves to the restored line, where the box was', () => {
  updateState(() => replacing(3, TWO))
  render(<RecoveryPanel />)

  tick(REPLACE_WAIT_TICKS)

  const line = screen.getByText(RESTORED)
  expect(line).toHaveFocus()
  expect(line).toHaveAttribute('tabindex', '-1')
})

test("the Demo's Connect the agent now brings the replacement in, and the focus goes to the restored line", async () => {
  const user = userEvent.setup()
  updateState(() => replacing(3, TWO))
  render(
    <>
      <RecoveryPanel />
      <NetworkAgentDemoControls />
    </>,
  )

  await user.click(screen.getByRole('button', { name: 'Connect the agent now' }))

  expect(screen.getByText(/^Restored from your saved setup/)).toHaveFocus()
})

test('a panel that opens with the restored line there leaves the focus where it is', () => {
  updateState(() => joinReplacement(replacing(3, TWO)))
  render(<RecoveryPanel />)

  expect(screen.getByText(RESTORED)).toBeInTheDocument()
  expect(document.body).toHaveFocus()
})

test('a second failure and replacement move the focus the same way, to the box and then the line', () => {
  updateState(() => replacing(4, TWO))
  render(<RecoveryPanel />)
  tick(REPLACE_WAIT_TICKS)
  expect(screen.getByText(/^Restored from/)).toHaveFocus()

  act(() => updateState((s) => failMachine(s, THREE)))
  tick(1)
  act(() => updateState((s) => startReplacement(s, THREE)))
  expect(screen.getByText(/^Replacing nyc-netagent-03\./)).toHaveFocus()

  tick(REPLACE_WAIT_TICKS)
  expect(screen.getByText(/^Restored from/)).toHaveFocus()
})

// A cluster's machine that fails: its banner is in spec §4's words (failover.ts), with the cluster's
// command and Copy under it, so the customer can set up another machine for the cluster. The fixtures
// join West's machine (-02), then one of no cluster, which becomes the failover machine (a cluster's
// machine never is), and Data center's whole setup (dcLive).

let westBuilt: NetworkAgentState | undefined
function westUp(): NetworkAgentState {
  if (westBuilt === undefined) {
    westBuilt = withFailoverMachine(joinMachine(joinMachine(withClustersLive(), { clusters: ['west'] })))
  }
  return westBuilt
}

let dcBuilt: NetworkAgentState | undefined
function dc(): NetworkAgentState {
  if (dcBuilt === undefined) dcBuilt = dcLive()
  return dcBuilt
}

test("a failed West machine: its banner, and West's command and Copy under it", async () => {
  const user = userEvent.setup()
  const [west] = clusterMachines(westUp(), 'west')
  updateState(() => failMachine(westUp(), west))
  const { container } = render(<RecoveryPanel />)

  const banner = screen.getByRole('status')
  expect(banner.textContent).toBe(
    `West's machine ${west} is down. The failover machine is standing in. ` +
      `Bring ${west} back, or set up another machine for West.`,
  )
  // The command is the first install's with West named, masked on the screen and whole on the
  // clipboard, under the banner and in its row.
  const command = container.querySelector('pre') as HTMLElement
  expect(command.textContent).toBe(installCommand(MASKED_JOIN_TOKEN, { clusters: ['west'] }))
  expect(command).toHaveTextContent('-e NR_CLUSTERS=west')
  expect(follows(banner, command)).toBe(true)
  expect(rowOf(banner)).toContainElement(command)
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN, { clusters: ['west'] }))
})

test("a failed Data center flow machine: its own name in the banner, and Data center's command under it", () => {
  const [flow] = dcFlow(dc())
  updateState(() => failMachine(dc(), flow))
  const { container } = render(<RecoveryPanel />)

  expect(screen.getByRole('status').textContent).toBe(
    `Data center's machine ${flow} is down. The failover machine is standing in and took over its ` +
      `flow address 10.30.1.31. Bring ${flow} back, or set up another machine for Data center.`,
  )
  expect(container.querySelector('pre')).toHaveTextContent('-e NR_CLUSTERS=data-center')
})

test('a failed machine of no cluster has no command under its banner', () => {
  updateState(() => failMachine(up(), TWO))
  const { container } = render(<RecoveryPanel />)

  expect(container.querySelector('pre')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument()
})

test("Replace machine on West's machine gives a command that names West, and the box is the only command", async () => {
  const user = userEvent.setup()
  const [west] = clusterMachines(westUp(), 'west')
  updateState(() => failMachine(westUp(), west))
  const { container } = render(<RecoveryPanel />)
  expect(container.querySelectorAll('pre')).toHaveLength(1)

  await user.click(screen.getByRole('button', { name: 'Replace machine' }))

  // The banner's command goes with the box that has its own, so one command is shown, with the new
  // token, and a machine set up from it joins named for West.
  const commands = container.querySelectorAll('pre')
  expect(commands).toHaveLength(1)
  expect(commands[0].textContent).toBe(installCommand(MASKED_JOIN_TOKEN, { clusters: ['west'] }))
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  expect(await navigator.clipboard.readText()).toBe(
    installCommand(REPLACEMENT_TOKEN, { clusters: ['west'] }),
  )
})

test("Replace machine on a machine of no cluster gives no cluster in its command", async () => {
  const user = userEvent.setup()
  updateState(() => failMachine(westUp(), westUp().fleet.roles.snmp[0]))
  const { container } = render(<RecoveryPanel />)

  await user.click(screen.getByRole('button', { name: 'Replace machine' }))

  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))
})

test('the Demo\'s "Fail a machine" lists the cluster machines, and failing one raises its banner', async () => {
  const user = userEvent.setup()
  updateState(() => dc())
  render(
    <>
      <RecoveryPanel />
      <NetworkAgentDemoControls />
    </>,
  )
  const [flow] = dcFlow(dc())
  const list = screen.getByRole('combobox', { name: 'Machine to fail' }) as HTMLSelectElement
  expect([...list.options].map((option) => option.value)).toContain(flow)

  await user.selectOptions(list, flow)
  await user.click(screen.getByRole('button', { name: 'Fail' }))

  expect(screen.getByRole('status').textContent).toMatch(new RegExp(`^Data center's machine ${flow} is down\\.`))
})
