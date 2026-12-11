import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateState } from '../data/networkAgentStore'
import { JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { startRoles } from '../logic/containers'
import { failMachine } from '../logic/failover'
import { setInstallProxy, setRegistryAddress, setRegistrySource } from '../logic/install'
import { joinMachine } from '../logic/joining'
import { setDefault, setOverride } from '../logic/polling'
import { REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN, startReplacement } from '../logic/recovery'
import {
  clusterCapacityAlerts, growSmallClusters, raiseFlowVolume, roleCapacityAlerts,
} from '../logic/roleCapacity'
import { advance } from '../logic/simulation'
import {
  HQ_ONLY, dcLive, dcPartlyLive, discovered, nameOf, settle, smallClusters, startedFleet,
} from '../logic/testStates'
import { REGISTRY_NEEDED } from '../setup/InstallCommand'
import type { NetworkAgentState } from '../types'
import { CapacityAlerts } from './CapacityAlerts'

// The notes add a pin and a card to a row, and these tests are about the rows.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})
// A test that watches the console puts it back.
afterEach(() => vi.restoreAllMocks())

// The Overview's capacity alerts, per role (step 7), on the presenter's whole fleet, started: 23
// machines, -01 to -12 polling SNMP, -13 to -20 taking flow, -21 and -22 syslog and -23 the failover
// machine (startedFleet). The sample has no alert; the Demo's "Raise flow volume" fills flow.

// The started fleet, built on first use and shared: building it ticks through discovery and 22
// joins, and no test changes a state in place.
let built: NetworkAgentState | undefined
function up(): NetworkAgentState {
  if (built === undefined) built = startedFleet()
  return built
}

// Monitoring started on `count` machines, all given the roles the plan has for them as they joined:
// the plan asks for 23, so the first 12 poll SNMP, and with fewer than that the roles run short.
function startedWith(count: number): NetworkAgentState {
  let joined = discovered()
  for (let n = 1; n < count; n++) joined = joinMachine(joined)
  return settle(startRoles(joined))
}

// The Demo's "Raise flow volume" on the whole fleet: flow's 15,000 records a second over its 8 machines.
const raised = (): NetworkAgentState => raiseFlowVolume(up())

const FLOW_ALERT = 'Flow is at 94% of what its 8 machines take'
const FLOW_NEAR =
  'nyc-netagent-13, nyc-netagent-14, nyc-netagent-15, nyc-netagent-16, nyc-netagent-17, ' +
  'nyc-netagent-18, nyc-netagent-19 and nyc-netagent-20 are each at 94% of what one machine takes. ' +
  'Point some of their devices at the machine you add, once it connects.'

// The router's opt-in to its next version's behavior, so its warnings stay out of the test output.
const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true }

// The alerts at the Overview's address, with a stand-in for the Profiles page, which has tests of
// its own: here it only shows that the link opened it.
function renderAlerts() {
  return render(
    <MemoryRouter initialEntries={['/network-agent']} future={ROUTER_FUTURE}>
      <Routes>
        <Route path="/network-agent" element={<CapacityAlerts />} />
        <Route path="/network-agent/profiles" element={<p>The Profiles page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

// The row of the alert that says `text`: the box that holds the message and, beside it, the options.
// The text is the first line of the message, and the message is the first part of the row.
const rowOf = (text: string) => screen.getByText(text).parentElement?.parentElement as HTMLElement

// The near-machines line, by its whole text: each machine name sits in a span of its own, which
// does not wrap, so the line has no text node to find the sentence by.
const nearLine = (text: string) =>
  screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === text)

// True when `later` comes after `earlier` on the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

test('the sample has no alert, and no room is taken', () => {
  updateState(() => up())
  const { container } = renderAlerts()

  expect(roleCapacityAlerts(getState())).toEqual([])
  expect(container).toBeEmptyDOMElement()
})

test('there is no alert before monitoring has started', () => {
  updateState(() => ({ ...raised(), golive: { started: false, baseline: null } }))
  const { container } = renderAlerts()

  expect(roleCapacityAlerts(getState())).toEqual([])
  expect(container).toBeEmptyDOMElement()
})

test('raised flow alerts flow, names its machines, and Add a machine opens the command', async () => {
  const user = userEvent.setup()
  updateState(() => raised())
  const { container } = renderAlerts()

  // The alert says how full flow is, and under it, in the same message, the machines that are near
  // what one takes and what to do about them: the logic words both.
  const [alert] = roleCapacityAlerts(getState())
  expect(alert.text).toBe(FLOW_ALERT)
  expect(alert.nearText).toBe(FLOW_NEAR)
  const text = screen.getByText(FLOW_ALERT)
  const near = nearLine(FLOW_NEAR)
  expect(near.parentElement).toBe(text.parentElement)
  expect(follows(text, near)).toBe(true)

  // The command is not shown until the button opens it, with the token masked.
  expect(container.querySelector('pre')).toBeNull()
  const add = within(rowOf(FLOW_ALERT)).getByRole('button', { name: 'Add a machine for flow' })
  expect(add).toHaveAttribute('aria-expanded', 'false')
  await user.click(add)

  expect(add).toHaveAttribute('aria-expanded', 'true')
  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
  expect(screen.getByText(
    'Run this command on the new machine: it joins and takes on part of the flow processing.',
  )).toBeInTheDocument()
  // Flow has no poll option: only SNMP polling can poll less often.
  expect(screen.queryByRole('link', { name: 'Poll every 2 min' })).not.toBeInTheDocument()
})

test("the opened command is a part of the row under it, not in the message column beside the button", async () => {
  const user = userEvent.setup()
  updateState(() => raised())
  const { container } = renderAlerts()

  await user.click(within(rowOf(FLOW_ALERT)).getByRole('button', { name: 'Add a machine for flow' }))

  // The column the message is in takes only the room the button leaves, so a command in it is cut
  // off with the notes open; under the row it has the row's whole width.
  const message = screen.getByText(FLOW_ALERT).parentElement as HTMLElement
  const row = message.parentElement as HTMLElement
  const box = container.querySelector('pre') as HTMLElement
  expect(message.contains(box)).toBe(false)
  expect(message.contains(screen.getByText(
    'Run this command on the new machine: it joins and takes on part of the flow processing.',
  ))).toBe(false)
  const part = [...row.children].find((child) => child.contains(box)) as HTMLElement
  expect(part).toHaveStyle({ flexBasis: '100%' })
  expect(part.previousElementSibling).toContainElement(
    within(row).getByRole('button', { name: 'Add a machine for flow' }),
  )
})

test('Add a machine again closes the command', async () => {
  const user = userEvent.setup()
  updateState(() => raised())
  const { container } = renderAlerts()

  await user.click(screen.getByRole('button', { name: 'Add a machine for flow' }))
  await user.click(screen.getByRole('button', { name: 'Add a machine for flow' }))

  expect(container.querySelector('pre')).toBeNull()
  expect(screen.getByRole('button', { name: 'Add a machine for flow' })).toHaveAttribute('aria-expanded', 'false')
})

test("Copy puts step 1's command on the clipboard, and the token stays off the screen", async () => {
  const user = userEvent.setup()
  updateState(() => raised())
  const { container } = renderAlerts()
  await user.click(screen.getByRole('button', { name: 'Add a machine for flow' }))

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

// The command is the one step 1 shows, so it carries the setup's proxy and, with the company's
// registry, the address and the pinned version; with that registry and no address there is no command
// to copy, and REGISTRY_NEEDED stands where it would be.
test("Copy carries the setup's proxy, as step 1's command does", async () => {
  const user = userEvent.setup()
  const proxy = 'http://proxy.acme.com:3128'
  updateState(() => setInstallProxy(raised(), proxy))
  renderAlerts()
  await user.click(screen.getByRole('button', { name: 'Add a machine for flow' }))

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN, { proxy }))
  expect(await navigator.clipboard.readText()).toContain(`-e HTTPS_PROXY=${proxy}`)
})

test("with the company's registry, the command carries its address and the pinned version", async () => {
  const user = userEvent.setup()
  const registry = { source: 'company' as const, address: 'artifactory.acme.com/netops-mirror' }
  updateState(() => setRegistryAddress(setRegistrySource(raised(), 'company'), registry.address))
  renderAlerts()
  await user.click(screen.getByRole('button', { name: 'Add a machine for flow' }))

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText())
    .toBe(installCommand(JOIN_TOKEN, { registry, version: '2.4.0' }))
  expect(await navigator.clipboard.readText())
    .toContain('artifactory.acme.com/netops-mirror/network-agent:2.4.0')
})

test("with the company's registry and no address there is no command to copy, as in step 1", async () => {
  const user = userEvent.setup()
  updateState(() => setRegistrySource(raised(), 'company'))
  const { container } = renderAlerts()

  await user.click(screen.getByRole('button', { name: 'Add a machine for flow' }))

  expect(screen.getByText(REGISTRY_NEEDED)).toBeInTheDocument()
  expect(container.querySelector('pre')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument()
})

test('the ninth flow machine clears the alert', () => {
  updateState(() => raised())
  const { container } = renderAlerts()
  expect(screen.getByText(FLOW_ALERT)).toBeInTheDocument()

  // The machine that joins takes the flow slot the plan is short of (-24), so flow is at 83%.
  act(() => updateState((s) => settle(joinMachine(s))))

  expect(roleCapacityAlerts(getState())).toEqual([])
  expect(screen.queryByText(FLOW_ALERT)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Add a machine/ })).not.toBeInTheDocument()
  expect(container).toBeEmptyDOMElement()
})

const SNMP_ALERT = 'SNMP polling is at 96% of what its 10 machines take'

test('SNMP near capacity offers Poll every 2 min with its effect', async () => {
  const user = userEvent.setup()
  // Monitoring started on 10 machines, all polling SNMP where the plan asks for 12: 96% of what they take.
  updateState(() => startedWith(10))
  renderAlerts()

  const row = within(rowOf(SNMP_ALERT))
  // The effect is a line under the alert, as the logic words it with the interval put in front.
  const [snmp] = roleCapacityAlerts(getState())
  expect(snmp.pollLessText).toBe('would need 6 machines')
  const text = screen.getByText(SNMP_ALERT)
  const effect = screen.getByText('Polling every 2 min would need 6 machines')
  expect(effect.parentElement).toBe(text.parentElement)
  expect(follows(text, effect)).toBe(true)
  // SNMP polling names no machine: its devices follow the plan's ranges.
  expect(snmp).not.toHaveProperty('nearText')
  expect(row.getByRole('button', { name: 'Add a machine for SNMP polling' })).toBeInTheDocument()

  const link = row.getByRole('link', { name: 'Poll every 2 min' })
  expect(link).toHaveAttribute('href', '/network-agent/profiles')
  await user.click(link)
  expect(screen.getByText('The Profiles page')).toBeInTheDocument()
})

test('when polling less often would save nothing, the effect says it in its own words', () => {
  // SNMP polling needs one machine for the HQ's own profiles and none holds the role: polling every
  // 2 min would still need 1, as many as it needs now. (Devices that are only pinged are on no SNMP
  // machine, so a role with one machine is never full with one collector: it takes the empty role.)
  updateState(() => {
    const hq = HQ_ONLY.reduce(
      (now, id) => setOverride(now, id, 'snmp', 60),
      setDefault(startedWith(1), 'snmp', { on: false, seconds: 60 }),
    )
    return { ...hq, fleet: { ...hq.fleet, roles: { ...hq.fleet.roles, snmp: [] } } }
  })
  renderAlerts()

  expect(screen.getByText('Polling every 2 min would still need 1 machine')).toBeInTheDocument()
  expect(screen.queryByText(/^Polling every 2 min Polling/)).not.toBeInTheDocument()
})

test('every role that is full has an alert of its own, in the order the roles are given out', () => {
  // 10 machines, all SNMP polling: SNMP is at 96%, and flow and syslog have no machine yet.
  updateState(() => startedWith(10))
  renderAlerts()

  const [snmp, flow, syslog] = [
    'SNMP polling is at 96% of what its 10 machines take',
    'Flow has no machines yet',
    'Syslog has no machines yet',
  ].map((text) => screen.getByText(text))
  expect(follows(snmp, flow)).toBe(true)
  expect(follows(flow, syslog)).toBe(true)
  // The three buttons have a name of their own, which says the role, for a screen reader.
  expect(screen.getAllByRole('button', { name: /^Add a machine/ }).map((b) => b.getAttribute('aria-label'))).toEqual([
    'Add a machine for SNMP polling', 'Add a machine for flow', 'Add a machine for syslog',
  ])
  // Only SNMP polling can poll less often.
  expect(screen.getAllByRole('link', { name: 'Poll every 2 min' })).toHaveLength(1)
})

// -02 stopped responding and its replacement was asked for (-23 had taken its work), and the same once the
// new machine has joined. The first install's token no longer works from the moment a replacement is asked
// for, so the command that adds a machine has the replacement's.
const replacing = (): NetworkAgentState =>
  startReplacement(advance(failMachine(raised(), nameOf(2))), nameOf(2))
function replaced(): NetworkAgentState {
  let s = replacing()
  for (let i = 0; i < REPLACE_WAIT_TICKS; i++) s = advance(s)
  return s
}

test.each([
  ['is on its way', replacing],
  ['has joined', replaced],
])("Copy has the replacement's token once the replacement %s", async (_when, build) => {
  const user = userEvent.setup()
  updateState(build)
  const { container } = renderAlerts()
  expect(roleCapacityAlerts(getState())).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: 'Add a machine for flow' }))

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  const copied = await navigator.clipboard.readText()
  expect(copied).toBe(installCommand(REPLACEMENT_TOKEN))
  expect(copied).not.toContain(JOIN_TOKEN)
  expect(container).not.toHaveTextContent(REPLACEMENT_TOKEN)
})

test('a lone flow machine far past what one takes is named as the only one, with no figure again', () => {
  // 13 machines: the 12 SNMP machines and the first flow machine, which takes 2,000 a second against
  // the 12,000 expected. Its line under the alert's own "600%" says which machine it is.
  updateState(() => startedWith(13))
  renderAlerts()

  const text = screen.getByText('Flow is at 600% of what its 1 machine takes')
  const near = nearLine(
    'nyc-netagent-13 is the only flow machine. ' +
      'Point some of its devices at the machine you add, once it connects.',
  )
  expect(near.parentElement).toBe(text.parentElement)
  expect(follows(text, near)).toBe(true)
})

// When more than one role alerts, one line says the order the machines that join fill the roles in, and
// only the first role short says the machine takes its work (takesNextMachine, roleCapacity.ts).
const FILL_ORDER = 'Machines that join fill SNMP polling first, then flow, then syslog.'
const TAKES_FLOW = 'Run this command on the new machine: it joins and takes on part of the flow processing.'
const TAKES_SNMP = 'Run this command on the new machine: it joins and takes on part of the SNMP polling.'
const TAKES_SYSLOG =
  'Run this command on the new machine: it joins and takes on part of the syslog processing.'
const NO_CLAIM = 'Run this command on the new machine.'

test('SNMP polling and flow both short: one order line, and flow does not claim the next', async () => {
  const user = userEvent.setup()
  updateState(() => startedWith(10))
  renderAlerts()

  expect(screen.getAllByText(FILL_ORDER)).toHaveLength(1)
  // It stands under the alerts, after the last of them.
  expect(follows(screen.getByText('Syslog has no machines yet'), screen.getByText(FILL_ORDER))).toBe(true)

  await user.click(within(rowOf('Flow has no machines yet')).getByRole('button', { name: 'Add a machine for flow' }))
  expect(screen.getByText(NO_CLAIM)).toBeInTheDocument()
  expect(screen.queryByText(TAKES_FLOW)).not.toBeInTheDocument()

  await user.click(within(rowOf(SNMP_ALERT)).getByRole('button', { name: 'Add a machine for SNMP polling' }))
  expect(screen.getByText(TAKES_SNMP)).toBeInTheDocument()
})

test('flow alone short: no order line, and the command says the next machine takes flow', async () => {
  const user = userEvent.setup()
  updateState(() => raised())
  renderAlerts()

  expect(screen.queryByText(FILL_ORDER)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Add a machine for flow' }))
  expect(screen.getByText(TAKES_FLOW)).toBeInTheDocument()
})

test('a name in the near line stays whole, so it is never broken at its hyphen', () => {
  updateState(() => raised())
  renderAlerts()

  const names = nearLine(FLOW_NEAR).querySelectorAll('span')
  expect([...names].map((name) => name.textContent)).toEqual(
    ['13', '14', '15', '16', '17', '18', '19', '20'].map((n) => `nyc-netagent-${n}`),
  )
  names.forEach((name) => expect(name).toHaveStyle({ whiteSpace: 'nowrap' }))
})

test('a role with no machine at all says the new machine takes the work, not part of it', async () => {
  const user = userEvent.setup()
  // The 12 SNMP machines and no flow machine yet: flow "has no machines yet", and the next machine
  // to join is its first. Syslog has none either, so it has an alert of its own, and the first role
  // short is flow.
  updateState(() => startedWith(12))
  renderAlerts()

  const flow = rowOf('Flow has no machines yet')
  await user.click(within(flow).getByRole('button', { name: 'Add a machine for flow' }))
  expect(screen.getByText(
    'Run this command on the new machine: it joins and takes on the flow processing.',
  )).toBeInTheDocument()
  expect(screen.queryByText(TAKES_FLOW)).not.toBeInTheDocument()
})

test('flow and syslog short: the order line shows, and flow claims the next machine, syslog not', async () => {
  const user = userEvent.setup()
  updateState(() => startedWith(13))
  renderAlerts()

  expect(screen.getAllByText(FILL_ORDER)).toHaveLength(1)
  await user.click(within(rowOf('Syslog has no machines yet')).getByRole('button', { name: 'Add a machine for syslog' }))
  expect(screen.queryByText(TAKES_SYSLOG)).not.toBeInTheDocument()
  expect(screen.getByText(NO_CLAIM)).toBeInTheDocument()

  const flowRow = rowOf('Flow is at 600% of what its 1 machine takes')
  await user.click(within(flowRow).getByRole('button', { name: 'Add a machine for flow' }))
  expect(screen.getByText(TAKES_FLOW)).toBeInTheDocument()
})

test('the order line stays while two roles are short, and is gone with the whole plan joined', () => {
  updateState(() => startedWith(13))
  renderAlerts()
  expect(screen.getByText(FILL_ORDER)).toBeInTheDocument()

  // The next machine joins flow, which still needs seven more, and syslog has none: two roles still alert.
  act(() => updateState((s) => settle(joinMachine(s))))
  expect(roleCapacityAlerts(getState()).length).toBeGreaterThan(1)
  expect(screen.getByText(FILL_ORDER)).toBeInTheDocument()

  // With the whole plan joined, no role is short and there is nothing to say.
  act(() => updateState(() => up()))
  expect(screen.queryByText(FILL_ORDER)).not.toBeInTheDocument()
})

// A cluster's own alerts (clusterCapacityAlerts, roleCapacity.ts) join the setup's, each with the command
// of its cluster. Data center keeps flow and syslog on machines of its own: dcPartlyLive has two of its
// three flow machines and none for its syslog, with the setup's own machines all in.
const DC_FLOW = "Data center's flow is at 100% of what its 2 machines take"
const DC_SYSLOG = "Data center's syslog has no machines yet"
const DC_COMMAND = '  -e NR_CLUSTERS=data-center \\\n'

// The command box of a row: its text, or null while it is closed.
const commandOf = (row: HTMLElement): string | null => row.querySelector('pre')?.textContent ?? null

test('a cluster that keeps flow and syslog has an alert for each, with its own command', async () => {
  const user = userEvent.setup()
  updateState(() => dcPartlyLive())
  const { container } = renderAlerts()

  // The setup's own alerts are none, and Data center's two come after them in the order of its kinds.
  expect(roleCapacityAlerts(getState())).toEqual([])
  expect(clusterCapacityAlerts(getState()).map(({ text }) => text)).toEqual([DC_FLOW, DC_SYSLOG])
  const flow = rowOf(DC_FLOW), syslog = rowOf(DC_SYSLOG)
  expect(follows(flow, syslog)).toBe(true)
  expect(container.querySelector('pre')).toBeNull()

  // Each button names its cluster and its kind, as more than one flow alert can be up at once, and
  // opens the command with the cluster's id in NR_CLUSTERS.
  await user.click(within(flow).getByRole('button', { name: 'Add a machine for Data center flow' }))
  expect(commandOf(flow)).toContain(DC_COMMAND)
  expect(commandOf(syslog)).toBeNull()
  await user.click(within(syslog).getByRole('button', { name: 'Add a machine for Data center syslog' }))
  expect(commandOf(syslog)).toContain(DC_COMMAND)
  expect(screen.getAllByText('Run this command on the new machine.')).toHaveLength(2)
  // A cluster alert has no poll option and says nothing of an order the roles fill in.
  expect(screen.queryByRole('link', { name: 'Poll every 2 min' })).not.toBeInTheDocument()
})

test('Data center with all its machines has no alert, and no room is taken', () => {
  updateState(() => dcLive())
  const { container } = renderAlerts()

  expect(clusterCapacityAlerts(getState())).toEqual([])
  expect(container).toBeEmptyDOMElement()
})

test("Data center's own flow does not count in the setup's alert, and the setup's command names no cluster", async () => {
  const user = userEvent.setup()
  // 15,000 records a second over the setup's own 5 flow machines, not the 8 it has with Data center's 3.
  updateState(() => raiseFlowVolume(dcLive()))
  renderAlerts()

  expect(screen.getByText('Flow is at 150% of what its 5 machines take')).toBeInTheDocument()
  expect(screen.queryByText(/Data center's/)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Add a machine for flow' }))
  expect(commandOf(rowOf('Flow is at 150% of what its 5 machines take'))).toBe(installCommand(MASKED_JOIN_TOKEN))
})

test("the setup's flow alert and a cluster's stand together, each with its own command and no key clash", async () => {
  const user = userEvent.setup()
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  // Flow raised to 15,000 a second is 150% of the setup's 5 machines (Data center's own are not
  // counted), and Data center's flow is still short of a machine: both are flow alerts.
  updateState(() => raiseFlowVolume(dcPartlyLive()))
  renderAlerts()

  const setup = rowOf('Flow is at 150% of what its 5 machines take')
  const cluster = rowOf(DC_FLOW)
  await user.click(within(setup).getByRole('button', { name: 'Add a machine for flow' }))
  await user.click(within(cluster).getByRole('button', { name: 'Add a machine for Data center flow' }))
  expect(commandOf(setup)).toBe(installCommand(MASKED_JOIN_TOKEN))
  expect(commandOf(cluster)).toContain(DC_COMMAND)
  // The setup's own role order is the only thing the lead-in about the next machine speaks of.
  expect(within(setup).getByText(/it joins and takes on part of the flow processing/)).toBeInTheDocument()
  expect(within(cluster).getByText('Run this command on the new machine.')).toBeInTheDocument()
  expect(errors).not.toHaveBeenCalled()
})

test("a cluster's alerts don't make the order line: it is about the setup's own roles", () => {
  // Data center's two alerts are two, and the setup has none: nothing fills in an order.
  updateState(() => dcPartlyLive())
  renderAlerts()

  expect(clusterCapacityAlerts(getState())).toHaveLength(2)
  expect(screen.queryByText(/Machines that join fill/)).not.toBeInTheDocument()
})

test("a cluster's alert goes when the machine for it joins, and so does its row", async () => {
  const user = userEvent.setup()
  updateState(() => dcPartlyLive())
  renderAlerts()
  await user.click(screen.getByRole('button', { name: 'Add a machine for Data center flow' }))
  expect(commandOf(rowOf(DC_FLOW))).toContain(DC_COMMAND)

  // Its third flow machine joins, named for it (its machines take SNMP polling, then flow, then
  // syslog): the flow alert is gone with its open command, and the syslog alert stays until its own.
  act(() => updateState((s) => settle(joinMachine(s, { clusters: ['data-center'] }))))
  expect(screen.queryByText(DC_FLOW)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add a machine for Data center flow' })).toBeNull()
  expect(screen.getByText(DC_SYSLOG)).toBeInTheDocument()
  act(() => updateState((s) => settle(joinMachine(s, { clusters: ['data-center'] }))))
  expect(screen.queryByText(DC_SYSLOG)).not.toBeInTheDocument()
})

// Stores north and Stores south, the two small clusters, on one machine named for both, grown: the
// Demo's "Grow the small store clusters" loads their 232 devices four times as much, and the machine
// they share is at 90%.
const PAIR = ['stores-north', 'stores-south']
const SHARED_PAIR =
  'Stores north and Stores south need more than this machine takes. Set up another machine for one of them.'
const sharedPair = (): NetworkAgentState =>
  growSmallClusters(joinMachine(settle(startRoles(smallClusters())), { clusters: PAIR }))

test('clusters that share a machine say so, and Add a machine gives the command of each, to pick one', async () => {
  const user = userEvent.setup()
  updateState(() => sharedPair())
  renderAlerts()

  const row = rowOf(SHARED_PAIR)
  expect(clusterCapacityAlerts(getState())[0].clusters).toEqual(PAIR)
  await user.click(within(row).getByRole('button', {
    name: 'Add a machine for Stores north and Stores south SNMP polling',
  }))

  // One command for each of the two, under its cluster's name: a machine for both would share again.
  expect(screen.getByText('Run one of these commands on the new machine.')).toBeInTheDocument()
  const commands = [...row.querySelectorAll('pre')].map((box) => box.textContent ?? '')
  expect(commands).toHaveLength(2)
  expect(commands[0]).toContain('  -e NR_CLUSTERS=stores-north \\\n')
  expect(commands[1]).toContain('  -e NR_CLUSTERS=stores-south \\\n')
  // Neither names both: a machine for both is not what the alert asks for.
  for (const command of commands) expect(command).not.toMatch(/NR_CLUSTERS=[^\s\\]*,/)
  expect(within(row).getByText('Stores north')).toBeInTheDocument()
  expect(within(row).getByText('Stores south')).toBeInTheDocument()
})
