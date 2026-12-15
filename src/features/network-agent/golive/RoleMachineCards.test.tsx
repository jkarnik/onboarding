import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { updateState } from '../data/networkAgentStore'
import { newClusterDraft, saveCluster } from '../logic/clusterEdits'
import { clusterPlans } from '../logic/clusterPlan'
import { CONTAINER_START_TICKS, advanceContainers, startRoles } from '../logic/containers'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from '../logic/discovery'
import { failMachine, putInOtherNetwork } from '../logic/failover'
import { advanceJoining, addEveryMachine, joinMachine } from '../logic/joining'
import { setFlowRate, setSyslog } from '../logic/monitor'
import { clusterMachines } from '../logic/places'
import { settleRoles } from '../logic/roles'
import { roleNeeds, totalNeeded } from '../logic/sizing'
import {
  dcFlow, dcJoined, dcLive, discovered, sampleReady, settle, startedPingingFleet, withClustersLive,
  withDataCenter, withPingOnly, withStatus,
} from '../logic/testStates'
import type { NetworkAgentState } from '../types'
import { RoleMachineCards } from './RoleMachineCards'

beforeEach(() => localStorage.clear())

// Step 6's machine cards, grouped by role. The tests run on the presenter's sample with discovery
// done, whose plan asks for 23 machines: 12 SNMP polling (-01 takes 710 devices), 8 flow, 2 syslog
// and 1 failover. Machines join in order, as in the Demo, each given its role as it joins. With
// discovery done an answer of step 2 counts once step 2 is saved, so a test that changes one saves
// it as step 2's button does (applyLiveMonitor).

const nameOf = (n: number): string => `nyc-netagent-${String(n).padStart(2, '0')}`

// The sample with its first `count` machines joined and their roles given.
function joined(count: number): NetworkAgentState {
  let s = settleRoles(discovered())
  for (let i = 1; i < count; i++) s = joinMachine(s)
  return s
}

// The cards on their own, with the demo saved as `state` first.
function renderWith(state: NetworkAgentState) {
  updateState(() => state)
  return render(<RoleMachineCards />)
}

// A group of cards is a list named by its heading ("SNMP polling · 1 of 12") and a card is an item
// of it. The group headings are the h4s, one level under the "Machines" heading, an h3.
const group = (name: string) => screen.getByRole('list', { name })
const cards = (name: string) => within(group(name)).getAllByRole('listitem')
const groupHeadings = () =>
  screen.getAllByRole('heading', { level: 4 }).map((heading) => heading.textContent)
const textOf = (card: HTMLElement) => card.textContent

test('with only -01 the heading says 1 of 23', () => {
  renderWith(joined(1))

  // One group for each role the plan asks for, in the order roles are given out, each with the
  // count of its machines that are in.
  expect(screen.getByRole('heading', { level: 3, name: 'Machines · 1 of 23 connected' }))
    .toBeInTheDocument()
  expect(groupHeadings()).toEqual([
    'SNMP polling · 1 of 12', 'Flow · 0 of 8', 'Syslog · 0 of 2', 'Failover · 0 of 1',
  ])

  // -01 is in and polls the first block of the plan. It holds the setup's trap address, and monitoring has
  // not started, so its container has no status to show.
  const [first, ...needed] = cards('SNMP polling · 1 of 12')
  expect(first).toHaveStyle({ borderStyle: 'solid' })
  expect(within(first).getByText(nameOf(1))).toBeInTheDocument()
  expect(within(first).getByText('Connected')).toBeInTheDocument()
  expect(within(first).getByText('710 devices')).toBeInTheDocument()
  expect(within(first).getByText('Also holds the trap address')).toBeInTheDocument()
  expect(within(first).queryByText(/Starting|Running/)).not.toBeInTheDocument()

  // The other 11 are machines still to join: dashed, named by their role, with what they need.
  expect(needed).toHaveLength(11)
  for (const card of needed) {
    expect(card).toHaveStyle({ borderStyle: 'dashed' })
    expect(textOf(card)).toBe('SNMP polling machine · Waiting · needs 1 vCPU / 1 GB')
  }

  // So are all the machines of the other roles: a card for each of the 23 the plan needs.
  const waiting = (role: string) => `${role} machine · Waiting · needs 1 vCPU / 1 GB`
  expect(cards('Flow · 0 of 8').map(textOf)).toEqual(Array(8).fill(waiting('Flow')))
  expect(cards('Syslog · 0 of 2').map(textOf)).toEqual(Array(2).fill(waiting('Syslog')))
  expect(cards('Failover · 0 of 1').map(textOf)).toEqual([waiting('Failover')])
  expect(screen.getAllByRole('listitem')).toHaveLength(23)
})

test('every machine in: each group full', () => {
  renderWith(joined(23))

  expect(screen.getByRole('heading', { level: 3, name: 'Machines · 23 of 23 connected' }))
    .toBeInTheDocument()
  expect(groupHeadings()).toEqual([
    'SNMP polling · 12 of 12', 'Flow · 8 of 8', 'Syslog · 2 of 2', 'Failover · 1 of 1',
  ])
  expect(screen.getAllByText('Connected')).toHaveLength(23)
  expect(screen.queryByText(/Waiting/)).not.toBeInTheDocument()

  // -01 to -12 poll, in order, and share the 9,870 devices between them, a block each.
  const polling = cards('SNMP polling · 12 of 12')
  polling.forEach((card, i) => expect(within(card).getByText(nameOf(i + 1))).toBeInTheDocument())
  const devices = within(group('SNMP polling · 12 of 12')).getAllByText(/ devices$/)
  expect(devices).toHaveLength(12)
  expect(devices.reduce((sum, el) => sum + Number(el.textContent?.replace(/\D/g, '')), 0))
    .toBe(9870)

  // Each of the 8 flow machines takes an eighth of the 12,000 records a second, and each holds the
  // address of its slot that devices send flow to: -13 to -20 at 10.20.0.31 to 10.20.0.38.
  const flow = cards('Flow · 8 of 8')
  flow.forEach((card, i) => {
    expect(within(card).getByText(nameOf(13 + i))).toBeInTheDocument()
    expect(within(card).getByText(`holds 10.20.0.${31 + i} UDP 9995`)).toBeInTheDocument()
    expect(within(card).getByText('1,500 records a second')).toBeInTheDocument()
  })

  // Syslog is the same with its own addresses: -21 and -22 at 10.20.0.41 and 10.20.0.42, and the
  // two take 1,500 a second each.
  const syslog = cards('Syslog · 2 of 2')
  syslog.forEach((card, i) => {
    expect(within(card).getByText(nameOf(21 + i))).toBeInTheDocument()
    expect(within(card).getByText(`holds 10.20.0.${41 + i} UDP 514`)).toBeInTheDocument()
    expect(within(card).getByText('1,500 messages a second')).toBeInTheDocument()
  })

  // Ten machines hold an address, one on each card, and no SNMP or failover machine holds one.
  expect(screen.getAllByText(/^holds /)).toHaveLength(10)
  for (const card of [...polling, ...cards('Failover · 1 of 1')]) {
    expect(within(card).queryByText(/^holds /)).not.toBeInTheDocument()
  }

  // -23 is the failover machine: it takes no share, and stands in for any machine.
  const [spare] = cards('Failover · 1 of 1')
  expect(within(spare).getByText(nameOf(23))).toBeInTheDocument()
  expect(within(spare).getByText('Failover machine · stands in for any machine'))
    .toBeInTheDocument()
})

test('cards turn Connected in place as machines join', () => {
  renderWith(joined(1))
  const heading = screen.getByRole('heading', { level: 3 })
  const list = group('SNMP polling · 1 of 12')
  const next = within(list).getAllByRole('listitem')[1]
  expect(next).toHaveStyle({ borderStyle: 'dashed' })
  expect(textOf(next)).toBe('SNMP polling machine · Waiting · needs 1 vCPU / 1 GB')

  // -02 runs the command while the cards are on the page.
  act(() => updateState(joinMachine))

  // The heading and the count of the group follow, on the elements they were on. The card that was
  // waiting is the card that is connected now: nothing was mounted again.
  expect(heading.textContent).toBe('Machines · 2 of 23 connected')
  expect(screen.getByRole('list', { name: 'SNMP polling · 2 of 12' })).toBe(list)
  expect(within(list).getAllByRole('listitem')[1]).toBe(next)
  expect(next).toHaveStyle({ borderStyle: 'solid' })
  expect(within(next).getByText(nameOf(2))).toBeInTheDocument()
  expect(within(next).getByText('Connected')).toBeInTheDocument()
  expect(within(next).getByText('710 devices')).toBeInTheDocument()
  expect(within(next).queryByText(/Waiting/)).not.toBeInTheDocument()
  // The ten after it are still to come.
  expect(within(list).getAllByText(/Waiting/)).toHaveLength(10)
})

test('each flow and syslog machine shows its own address once it connects', () => {
  // -12 is the last SNMP machine, so the next to join is -13, the first flow machine, which holds
  // flow slot 0 and its address. Until it connects there is no address on any card.
  renderWith(joined(12))
  const [first, second] = cards('Flow · 0 of 8')
  expect(textOf(first)).toBe('Flow machine · Waiting · needs 1 vCPU / 1 GB')
  expect(screen.queryByText(/^holds /)).not.toBeInTheDocument()

  act(() => updateState(joinMachine))

  expect(cards('Flow · 1 of 8')[0]).toBe(first)
  expect(within(first).getByText(nameOf(13))).toBeInTheDocument()
  // -13 is the only flow machine in, so for now it takes all 12,000 records a second.
  expect(within(first).getByText('12,000 records a second')).toBeInTheDocument()
  expect(within(first).getByText('holds 10.20.0.31 UDP 9995')).toBeInTheDocument()

  // The flow machine after it takes slot 1 and the address of its own. The two share the load, so
  // -13's share falls on its card as the role fills.
  act(() => updateState(joinMachine))
  expect(cards('Flow · 2 of 8')[1]).toBe(second)
  expect(within(second).getByText(nameOf(14))).toBeInTheDocument()
  expect(within(second).getByText('holds 10.20.0.32 UDP 9995')).toBeInTheDocument()
  expect(within(first).getByText('holds 10.20.0.31 UDP 9995')).toBeInTheDocument()
  expect(screen.getAllByText(/^holds /)).toHaveLength(2)
  for (const card of [first, second]) {
    expect(within(card).getByText('6,000 records a second')).toBeInTheDocument()
  }
})

// The containers' ticks, one at a time with the cards on the page.
function tick(times: number) {
  for (let i = 0; i < times; i++) act(() => updateState(advanceContainers))
}

test("after the start each card shows its container's status", () => {
  renderWith(joined(3))

  // Before the start nothing runs, so no card says anything of a container.
  expect(screen.queryByText(/Starting|Running/)).not.toBeInTheDocument()

  // Start monitoring: the containers of the three machines that are in start.
  act(() => updateState(startRoles))
  expect(screen.getAllByText('Starting…')).toHaveLength(3)
  expect(screen.queryByText(/Running/)).not.toBeInTheDocument()

  // They run once their ticks are up, and the first data has arrived.
  tick(CONTAINER_START_TICKS)
  expect(screen.getAllByText('Running · first data received')).toHaveLength(3)
  expect(screen.queryByText('Starting…')).not.toBeInTheDocument()

  // A machine that joins later starts on its own: its card is starting while the others run on.
  // The machines still to join have no container, so their cards say nothing of one.
  act(() => updateState(joinMachine))
  expect(within(cards('SNMP polling · 4 of 12')[3]).getByText('Starting…')).toBeInTheDocument()
  expect(screen.getAllByText('Running · first data received')).toHaveLength(3)
  expect(screen.getAllByText(/Starting|Running/)).toHaveLength(4)
})

test('the failover machine runs no container, so its card has no status', () => {
  renderWith(joined(23))
  act(() => updateState(startRoles))
  tick(CONTAINER_START_TICKS)

  // The 22 machines that do work run. The failover machine stands in for any of them and starts
  // nothing until one is lost.
  expect(screen.getAllByText('Running · first data received')).toHaveLength(22)
  const [spare] = cards('Failover · 1 of 1')
  expect(within(spare).queryByText(/Starting|Running/)).not.toBeInTheDocument()
})

test('leaves out the group of a role that is off', () => {
  // Syslog answered No in step 2: no syslog machines, so the plan asks for 21.
  renderWith(settleRoles(applyLiveMonitor(setSyslog(discovered(), false))))

  expect(screen.getByRole('heading', { level: 3, name: 'Machines · 1 of 21 connected' }))
    .toBeInTheDocument()
  expect(groupHeadings()).toEqual([
    'SNMP polling · 1 of 12', 'Flow · 0 of 8', 'Failover · 0 of 1',
  ])
  expect(screen.queryByText(/Syslog/)).not.toBeInTheDocument()
  expect(screen.getAllByRole('listitem')).toHaveLength(21)
})

test('a machine that is offline reads Offline and does not count as connected', () => {
  const three = joined(3)
  const machines = three.machines.map((machine) =>
    machine.name === nameOf(2) ? { ...machine, status: 'offline' as const } : machine)
  renderWith({ ...three, machines })

  // It keeps its place in the group, but only the two that are connected are counted.
  expect(screen.getByRole('heading', { level: 3, name: 'Machines · 2 of 23 connected' }))
    .toBeInTheDocument()
  const second = cards('SNMP polling · 2 of 12')[1]
  expect(within(second).getByText(nameOf(2))).toBeInTheDocument()
  expect(within(second).getByText('Offline')).toBeInTheDocument()
  expect(within(second).queryByText('Connected')).not.toBeInTheDocument()
  expect(screen.getAllByText('Connected')).toHaveLength(2)
})

test('a group with more machines than the plan gives it reads its count alone', () => {
  // The plan gives failover one machine, so with -23 in the group reads "1 of 1". A 24th machine
  // has no work to take and waits as a second failover machine. "2 of 1" would put more machines
  // than the plan gives the role over the plan's own number, so the group says its count alone. The
  // groups that are full keep "of".
  renderWith(joined(23))
  const list = group('Failover · 1 of 1')

  act(() => updateState(joinMachine))

  expect(screen.getByRole('list', { name: 'Failover · 2 machines' })).toBe(list)
  expect(groupHeadings()).toEqual([
    'SNMP polling · 12 of 12', 'Flow · 8 of 8', 'Syslog · 2 of 2', 'Failover · 2 machines',
  ])
  const [spare, second] = within(list).getAllByRole('listitem')
  expect(within(spare).getByText(nameOf(23))).toBeInTheDocument()
  expect(within(second).getByText(nameOf(24))).toBeInTheDocument()
  expect(within(second).getByText('Connected')).toBeInTheDocument()
  expect(within(second).getByText('Failover machine · stands in for any machine'))
    .toBeInTheDocument()
})

test('the heading with more connected than the plan needs says what the plan needs', () => {
  // Up to the plan's 23 it counts "of" the plan. The 24th machine makes it 24 connected against a
  // plan of 23, and "24 of 23" would put the larger number first.
  renderWith(joined(23))
  const heading = screen.getByRole('heading', { level: 3 })
  expect(heading.textContent).toBe('Machines · 23 of 23 connected')

  act(() => updateState(joinMachine))

  expect(heading.textContent).toBe('Machines · 24 connected · the plan needs 23')
})

test('draws a few cards for a plan far bigger than any fleet, and says how many more', () => {
  // A flow volume typed with a few zeros too many: 10,200,000 records a second needs 6,000 flow
  // machines at 1,700 each, and a card for each would freeze the page.
  renderWith(settleRoles(applyLiveMonitor(setFlowRate(discovered(), '10,200,000'))))

  // The heading still tells the truth. The group draws the first 24 machines still to join and
  // says how many more there are. The other groups are drawn whole.
  expect(groupHeadings()).toEqual([
    'SNMP polling · 1 of 12', 'Flow · 0 of 6,000', 'Syslog · 0 of 2', 'Failover · 0 of 1',
  ])
  expect(cards('Flow · 0 of 6,000')).toHaveLength(24)
  expect(screen.getByText('and 5,976 more machines waiting')).toBeInTheDocument()
  expect(cards('SNMP polling · 1 of 12')).toHaveLength(12)
  expect(screen.getAllByText(/more machines? waiting/)).toHaveLength(1)
  expect(screen.getByRole('heading', { level: 3 }).textContent)
    .toBe('Machines · 1 of 6,015 connected')
})

test('waits for discovery, and shows no machine until it is done', () => {
  // While discovery runs the devices are not all found, so the machines the plan needs are not
  // known: only a line that says when they will appear.
  renderWith(startDiscovery(sampleReady()))

  expect(screen.getByRole('heading', { level: 3, name: 'Machines' })).toBeInTheDocument()
  expect(screen.getByText('Machines appear here after discovery.')).toBeInTheDocument()
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
  expect(screen.queryByText(/connected/)).not.toBeInTheDocument()
})

test('is one block, so the page can wrap it', () => {
  // A note is pinned on the block, which needs one element to pin it on, before discovery is done
  // and after.
  const waiting = renderWith(startDiscovery(sampleReady()))
  expect(waiting.container.children).toHaveLength(1)
  waiting.unmount()

  expect(renderWith(joined(1)).container.children).toHaveLength(1)
})

// The Ping only role's group. With 58 devices only pinged the plan asks for 24 machines: 12 SNMP
// polling (9,812 devices), 1 Ping only, 8 flow, 2 syslog and 1 failover, so the group comes after
// SNMP polling's and before flow's.

// The sample with 58 devices ping only and its first `count` machines joined.
function pingingJoined(count: number): NetworkAgentState {
  let s = settleRoles(withPingOnly(discovered(), 58))
  for (let i = 1; i < count; i++) s = joinMachine(s)
  return s
}

test('a Ping only group follows SNMP polling, with a card waiting for its machine', () => {
  renderWith(pingingJoined(12))

  expect(groupHeadings()).toEqual([
    'SNMP polling · 12 of 12', 'Ping only · 0 of 1', 'Flow · 0 of 8', 'Syslog · 0 of 2',
    'Failover · 0 of 1',
  ])
  expect(screen.getByRole('heading', { level: 3, name: 'Machines · 12 of 24 connected' }))
    .toBeInTheDocument()
  const [waiting] = cards('Ping only · 0 of 1')
  expect(waiting).toHaveStyle({ borderStyle: 'dashed' })
  expect(textOf(waiting)).toBe('Ping only machine · Waiting · needs 1 vCPU / 1 GB')
})

test('the machine after the SNMP ones takes the Ping only role and the devices only pinged', () => {
  renderWith(pingingJoined(13))

  expect(groupHeadings()[1]).toBe('Ping only · 1 of 1')
  const [card] = cards('Ping only · 1 of 1')
  expect(card).toHaveStyle({ borderStyle: 'solid' })
  expect(within(card).getByText(nameOf(13))).toBeInTheDocument()
  expect(within(card).getByText('Connected')).toBeInTheDocument()
  expect(within(card).getByText('58 devices')).toBeInTheDocument()
  // It holds no address, and monitoring has not started.
  expect(within(card).queryByText(/holds|Starting|Running/)).not.toBeInTheDocument()
  // The SNMP machines poll the rest between them.
  const polled = within(group('SNMP polling · 12 of 12')).getAllByText(/ devices$/)
  expect(polled.reduce((sum, el) => sum + Number(el.textContent?.replace(/\D/g, '')), 0)).toBe(9812)
})

test('once monitoring has started the Ping only card shows its container', () => {
  renderWith(pingingJoined(13))
  act(() => updateState(startRoles))
  expect(within(cards('Ping only · 1 of 1')[0]).getByText('Starting…')).toBeInTheDocument()

  act(() => {
    for (let i = 0; i < CONTAINER_START_TICKS; i++) updateState(advanceContainers)
  })
  expect(within(cards('Ping only · 1 of 1')[0]).getByText('Running · first data received'))
    .toBeInTheDocument()
})

test('the whole fleet of 24 has every group full, the Ping only machine -13 among them', () => {
  renderWith(startedPingingFleet())

  expect(groupHeadings()).toEqual([
    'SNMP polling · 12 of 12', 'Ping only · 1 of 1', 'Flow · 8 of 8', 'Syslog · 2 of 2',
    'Failover · 1 of 1',
  ])
  expect(screen.getByRole('heading', { level: 3, name: 'Machines · 24 of 24 connected' }))
    .toBeInTheDocument()
  expect(textOf(cards('Ping only · 1 of 1')[0])).toContain('58 devices')
  expect(textOf(cards('Ping only · 1 of 1')[0])).toContain('Running · first data received')
})

// With clusters in force a role has a group for each row of the provision table: SNMP polling one for
// each cluster (or clusters that share machines) and one for the devices in no cluster, flow and
// syslog one for each cluster that keeps them. Each group shows its own machines, the places of the
// role that work for its clusters. The tests run on West (868 devices) and North (852), live, whose
// plan asks for 23 machines, and on Data center, which keeps flow and syslog on machines of its own.

// West and North with a machine named for West, -02.
const westJoined = (): NetworkAgentState => joinMachine(withClustersLive(), { clusters: ['west'] })

test('each cluster has its own SNMP polling group, and the devices in no cluster the rest', () => {
  const s = westJoined()
  renderWith(s)

  // Each group counts its own machines: West's one is in, North's is not, and the setup's own is -01.
  expect(groupHeadings()).toEqual([
    'SNMP polling · West · 1 of 1',
    'SNMP polling · North · 0 of 1',
    `SNMP polling · Devices in no cluster · 1 of ${roleNeeds(s).snmp}`,
    'Flow · 0 of 8', 'Syslog · 0 of 2', 'Failover · 0 of 1',
  ])
  const west = cards('SNMP polling · West · 1 of 1')
  expect(west).toHaveLength(1)
  expect(within(west[0]).getByText(nameOf(2))).toBeInTheDocument()
  expect(within(west[0]).getByText('Connected')).toBeInTheDocument()
  expect(within(west[0]).getByText('868 devices')).toBeInTheDocument()
  // A cluster's machine lists its clusters.
  expect(within(west[0]).getByText('For West')).toBeInTheDocument()

  // North's machine is still to join, named for North.
  const north = cards('SNMP polling · North · 0 of 1')
  expect(north.map(textOf)).toEqual(['SNMP polling machine for North · Waiting · needs 1 vCPU / 1 GB'])
  expect(north[0]).toHaveStyle({ borderStyle: 'dashed' })

  // The setup's own group holds -01 and waits for its other machines as revision 2 does.
  const own = cards(`SNMP polling · Devices in no cluster · 1 of ${roleNeeds(s).snmp}`)
  expect(own).toHaveLength(roleNeeds(s).snmp)
  expect(within(own[0]).getByText(nameOf(1))).toBeInTheDocument()
  expect(within(own[0]).queryByText(/^For /)).not.toBeInTheDocument()
  expect(own.slice(1).map(textOf))
    .toEqual(Array(roleNeeds(s).snmp - 1).fill('SNMP polling machine · Waiting · needs 1 vCPU / 1 GB'))
})

test('the groups of the cards print no warning about keys', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  renderWith(westJoined())

  expect(error).not.toHaveBeenCalled()
  error.mockRestore()
})

// A machine named for West and North together, -02, with the setup's own -01.
const sharedJoined = (): NetworkAgentState =>
  joinMachine(withClustersLive(), { clusters: ['west', 'north'] })

test('clusters that share a machine have one group, whose card lists both', () => {
  const s = sharedJoined()
  renderWith(s)

  expect(groupHeadings().slice(0, 2)).toEqual([
    'SNMP polling · West + North · 1 of 1',
    `SNMP polling · Devices in no cluster · 1 of ${roleNeeds(s).snmp}`,
  ])
  const [shared] = cards('SNMP polling · West + North · 1 of 1')
  expect(within(shared).getByText(nameOf(2))).toBeInTheDocument()
  // It polls both clusters' devices: 868 and 852.
  expect(within(shared).getByText('1,720 devices')).toBeInTheDocument()
  expect(within(shared).getByText('For West and North')).toBeInTheDocument()
})

// Every machine the plan needs, with West and North sharing the one named for both: the plan counts a
// machine for each of them, so 23 are asked for and 22 can be in.
function sharedFleet(): NetworkAgentState {
  let s = addEveryMachine(sharedJoined())
  while (s.fleet.joining > 0) s = advanceJoining(s)
  return s
}

test("the heading says why a shared machine is one fewer than the plan counts", () => {
  const s = sharedFleet()
  renderWith(s)

  expect(totalNeeded(s)).toBe(23)
  expect(s.machines).toHaveLength(22)
  expect(screen.getByRole('heading', { level: 3 }).textContent)
    .toBe('Machines · 22 of 23 connected · West and North share a machine')
  // The shared group is full, and so are the others.
  expect(groupHeadings()).toContain('SNMP polling · West + North · 1 of 1')
})

test('the heading says nothing of sharing while no machine is shared', () => {
  renderWith(westJoined())

  expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Machines · 2 of 23 connected')
})

test('the clause stays while the shared machine is down, since the count is still one short for it', () => {
  // -02 is named for West and North and has dropped off: one fewer is connected, and the plan still
  // counts a machine for each cluster.
  renderWith(withStatus(sharedJoined(), 2, 'offline'))

  expect(screen.getByRole('heading', { level: 3 }).textContent)
    .toBe('Machines · 1 of 23 connected · West and North share a machine')
})

// Data center keeps flow (4,000 records a second, 3 machines) and syslog (800 messages a second, 1
// machine) on machines of its own, besides SNMP polling for its 2,280 devices.

test("a cluster's flow and syslog machines show their addresses, in a group of its own", () => {
  const s = dcJoined()
  const [dc] = clusterPlans(s)
  renderWith(s)

  // Every machine Data center needs is in; the setup's flow and syslog keep theirs, still to join.
  const k = dc.machines
  expect(groupHeadings()).toEqual([
    `SNMP polling · Data center · ${k} of ${k}`,
    `SNMP polling · Devices in no cluster · 1 of ${roleNeeds(s).snmp}`,
    'Flow · Data center · 3 of 3', 'Flow · Other devices · 0 of 5',
    'Syslog · Data center · 1 of 1', 'Syslog · Other devices · 0 of 2',
    'Failover · 0 of 1',
  ])
  // Each of the cluster's data groups says where to point its devices, and the setup's own do not.
  expect(screen.getAllByText("Point Data center's devices here")).toHaveLength(2)
  // Its flow machines hold addresses in the cluster's own range, in slot order.
  const flow = cards('Flow · Data center · 3 of 3')
  expect(within(flow[0]).getByText('holds 10.30.1.31 UDP 9995')).toBeInTheDocument()
  expect(within(flow[1]).getByText('holds 10.30.1.32 UDP 9995')).toBeInTheDocument()
  expect(within(flow[2]).getByText('holds 10.30.1.33 UDP 9995')).toBeInTheDocument()
  expect(within(flow[0]).getByText('For Data center')).toBeInTheDocument()
  expect(within(cards('Syslog · Data center · 1 of 1')[0]).getByText('holds 10.30.1.41 UDP 514'))
    .toBeInTheDocument()
})

test("a cluster's machines still to join wait named for it, and the setup's keep their own name", () => {
  renderWith(withDataCenter())

  const waiting = (role: string, owner = '') =>
    `${role} machine${owner} · Waiting · needs 1 vCPU / 1 GB`
  const k = clusterPlans(withDataCenter())[0].machines
  expect(cards(`SNMP polling · Data center · 0 of ${k}`).map(textOf))
    .toEqual(Array(k).fill(waiting('SNMP polling', ' for Data center')))
  expect(cards('Flow · Data center · 0 of 3').map(textOf))
    .toEqual(Array(3).fill(waiting('Flow', ' for Data center')))
  expect(cards('Syslog · Data center · 0 of 1').map(textOf))
    .toEqual([waiting('Syslog', ' for Data center')])
  expect(cards('Flow · Other devices · 0 of 5').map(textOf)).toEqual(Array(5).fill(waiting('Flow')))
  expect(cards('Failover · 0 of 1').map(textOf)).toEqual([waiting('Failover')])
})

// Data center and the two small clusters Stores north and Stores south, each cluster saved as step 2's
// Save cluster saves it, discovery run to the end. The plan gives them their own machines apiece.
function threeClusters(): NetworkAgentState {
  const save = (s: NetworkAgentState, name: string, targetsText: string, more = {}) => {
    const saved = saveCluster(s, { ...newClusterDraft(), name, targetsText, ...more })
    if (saved === s) throw new Error(`the demo could not save the cluster ${name}`)
    return saved
  }
  const dc = save(sampleReady(), 'Data center', '10.10.0.0/20\n10.10.16.0/21', {
    flow: true, flowRate: '4000', syslog: true, syslogRate: '800',
  })
  const north = save(dc, 'Stores north', '10.64.60.0/25')
  return settle(skipDiscovery(startDiscovery(save(north, 'Stores south', '10.64.60.128/25'))))
}

test('each cluster shows its own machines and no more, whatever the others need', () => {
  const s = threeClusters()
  const [dc, north, south] = clusterPlans(s).map(({ machines }) => machines)
  expect([dc, north, south]).toEqual([3, 1, 1])
  renderWith(s)

  // The groups of SNMP polling count and draw what their plans give them, not the setup's.
  expect(cards(`SNMP polling · Data center · 0 of ${dc}`)).toHaveLength(dc)
  expect(cards('SNMP polling · Stores north · 0 of 1')).toHaveLength(1)
  expect(cards('SNMP polling · Stores south · 0 of 1')).toHaveLength(1)
  expect(cards(`SNMP polling · Devices in no cluster · 1 of ${roleNeeds(s).snmp}`))
    .toHaveLength(roleNeeds(s).snmp)
  // Every card is a machine of the plan: the table's machines add up to the heading's.
  expect(screen.getAllByRole('listitem')).toHaveLength(totalNeeded(s))
})

test('the groups of clusters print no warning about keys', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  renderWith(threeClusters())

  expect(error).not.toHaveBeenCalled()
  error.mockRestore()
})

// The heading's clauses, after its count.
const clauses = (): string[] =>
  (screen.getByRole('heading', { level: 3 }).textContent ?? '').split(' · ').slice(2)

test('the heading joins three clusters of a shared machine with commas and "and"', () => {
  renderWith(joinMachine(threeClusters(), { clusters: ['data-center', 'stores-north', 'stores-south'] }))

  expect(clauses()).toEqual(['Data center, Stores north and Stores south share a machine'])
})

test('the heading has a clause for each shared machine', () => {
  // Data center needs 3 SNMP polling machines, so two machines can each share with another cluster.
  const withNorth = joinMachine(threeClusters(), { clusters: ['data-center', 'stores-north'] })
  const s = joinMachine(withNorth, { clusters: ['data-center', 'stores-south'] })
  renderWith(s)

  expect(screen.getByRole('heading', { level: 3 }).textContent).toMatch(/^Machines · 3 of \d+ connected/)
  expect(clauses()).toEqual([
    'Data center and Stores north share a machine',
    'Data center and Stores south share a machine',
  ])
})

test('machines named for the same clusters give one clause, whatever order the command names them in', () => {
  const first = joinMachine(threeClusters(), { clusters: ['data-center', 'stores-north'] })
  const s = joinMachine(first, { clusters: ['stores-north', 'data-center'] })
  renderWith(s)

  expect(clauses()).toEqual(['Data center and Stores north share 2 machines'])
})

test('a shared machine that is down still has its clause beside one that is up', () => {
  const withNorth = joinMachine(threeClusters(), { clusters: ['data-center', 'stores-north'] })
  const s = joinMachine(withNorth, { clusters: ['data-center', 'stores-south'] })
  renderWith(withStatus(s, 2, 'offline'))

  expect(clauses()).toEqual([
    'Data center and Stores north share a machine',
    'Data center and Stores south share a machine',
  ])
})

// While the failover machine stands in at a cluster's place it is still the setup's failover machine
// (roleFill), so the group of failover reads full, and its card there says which machine it stands
// in for. It holds the cluster's place too, and has that card as well. The machine that failed holds
// no role, but it has an Offline card in its cluster's group, next to the card of the machine standing
// in, as a failed machine of the setup has one in failover. The heading counts each machine once, and
// the group counts the machines that are connected: one is not.
test("the failover machine standing in for a cluster's machine says so, and the failover group is full", () => {
  const s = dcLive(), [f0] = dcFlow(s), standIn = s.fleet.roles.failover[0]
  renderWith(failMachine(s, f0))

  const needed = totalNeeded(s)
  expect(screen.getByRole('heading', { level: 3, name: `Machines · ${needed - 1} of ${needed} connected` }))
    .toBeInTheDocument()
  const [spare] = cards('Failover · 1 of 1')
  expect(within(spare).getByText(standIn)).toBeInTheDocument()
  expect(within(spare).getByText('Connected')).toBeInTheDocument()
  expect(within(spare).getByText(`Failover machine · stands in for ${f0}`)).toBeInTheDocument()
  expect(within(spare).queryByText(/^holds /)).not.toBeInTheDocument()
  const [place] = cards('Flow · Data center · 3 of 3')
  expect(within(place).getByText(standIn)).toBeInTheDocument()
  expect(within(place).getByText('holds 10.30.1.31 UDP 9995')).toBeInTheDocument()

  // The machine that failed is in the group too, after the one standing in, Offline and for its
  // cluster, with no address (the address went with the place) and no container status. It is in no
  // other group, and the group still counts three of three: the machines that are connected.
  const inGroup = cards('Flow · Data center · 3 of 3')
  expect(inGroup).toHaveLength(4)
  expect(inGroup.indexOf(place)).toBe(inGroup.findIndex((card) => within(card).queryByText(f0) !== null) - 1)
  const failed = inGroup[inGroup.findIndex((card) => within(card).queryByText(f0) !== null)]
  expect(within(failed).getByText('Offline')).toBeInTheDocument()
  expect(within(failed).queryByText('Connected')).not.toBeInTheDocument()
  expect(within(failed).getByText(`Flow machine for Data center · ${standIn} stands in`)).toBeInTheDocument()
  expect(within(failed).getByText('For Data center')).toBeInTheDocument()
  expect(within(failed).queryByText(/^holds /)).not.toBeInTheDocument()
  expect(within(failed).queryByText(/first data received|Starting/)).not.toBeInTheDocument()
  expect(screen.getAllByText(f0)).toHaveLength(1)
}, 20_000)

// A failed machine of a cluster that has no failover machine to stand in keeps its place, so it is
// one of the group's own cards already, Offline, and there is no second card for it.
test("a failed cluster machine with no failover machine to stand in keeps its one card", () => {
  const s = dcLive(), [f0] = dcFlow(s)
  const noSpare = { ...s, fleet: { ...s.fleet, roles: { ...s.fleet.roles, failover: [] } } }
  renderWith(failMachine(noSpare, f0))

  const inGroup = cards('Flow · Data center · 2 of 3')
  expect(inGroup).toHaveLength(3)
  expect(screen.getAllByText(f0)).toHaveLength(1)
  expect(within(inGroup[0]).getByText('Offline')).toBeInTheDocument()
}, 20_000)

// With Data center in another network than the failover machine's, the failover machine that stands in
// at its first SNMP polling place can't take the cluster's trap address, so the machine that failed
// keeps it (clusterHolder). Its Offline card says so, as the Overview's row for it does; with the
// cluster in the failover machine's network the address goes with the place and the card holds nothing.
test("a failed machine that keeps its cluster's trap address says so on its Offline card", () => {
  const s = putInOtherNetwork(dcLive(), 'data-center'), [first] = clusterMachines(s, 'data-center')
  renderWith(failMachine(s, first))

  const failed = screen.getAllByRole('listitem').find((card) => within(card).queryByText(first) !== null)!
  expect(within(failed).getByText('Offline')).toBeInTheDocument()
  expect(within(failed).getByText("Also holds Data center's trap address")).toBeInTheDocument()
  expect(screen.getAllByText("Also holds Data center's trap address")).toHaveLength(1)
}, 20_000)

test("a failed machine whose cluster's trap address went with the place has no trap line", () => {
  const s = dcLive(), [first] = clusterMachines(s, 'data-center')
  renderWith(failMachine(s, first))

  const failed = screen.getAllByRole('listitem').find((card) => within(card).queryByText(first) !== null)!
  expect(within(failed).getByText('Offline')).toBeInTheDocument()
  expect(within(failed).queryByText(/Also holds/)).not.toBeInTheDocument()
  // The machine standing in holds it, on both of its cards: its place's and the failover group's.
  expect(screen.getAllByText("Also holds Data center's trap address")).toHaveLength(2)
}, 20_000)
