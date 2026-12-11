import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { setClusterTargets } from './clusterEdits'
import { clusterPlans } from './clusterPlan'
import { CONTAINER_START_TICKS, advanceContainers, startRoles } from './containers'
import { NO_PING_HOSTNAMES, devicesPolledBy } from './deviceStatus'
import { pingRespondersFound, skipDiscovery, startDiscovery } from './discovery'
import { failMachine } from './failover'
import { problems, refuseFailoverSample } from './fleetAlerts'
import { addEveryMachine, joinMachine } from './joining'
import { loadsInCluster, loadsOutsideClusters, monitoredLoads } from './load'
import { setTargetsText } from './monitor'
import { clusterMachines } from './places'
import { setOfflineAfter } from './polling'
import { advance } from './simulation'
import {
  dcLive, discovered, live, named, nameOf, running, sampleReady, settle, startedFleet,
  startedWithoutFailover, upgrading, withClusters, withClustersLive, withDataCenter,
} from './testStates'
import { UPGRADE_TICKS, advanceUpgrade, offerUpgrade, upgradeAll } from './upgrade'

beforeEach(() => localStorage.clear())

// The tests of what the Overview warns about (step 7): the problems. They are tested on the
// presenter's whole fleet, started (startedFleet): 23 machines, -01 to -12 polling SNMP (9,870
// devices), -13 to -20 taking flow, -21 and -22 syslog and -23 the failover machine, and on the same
// fleet without -23. -10 polls the store 10.64.21.0/26, where 6 devices don't answer.
const [ONE, TWO, THREE, TEN, THIRTEEN, TWENTY_ONE, FAILOVER] = [1, 2, 3, 10, 13, 21, 23].map(nameOf)

// A problem as the Overview lists it, by the kind of issue it is labeled with.
const device = (text: string) => ({ kind: 'device', label: 'Device or network issue', text })
const agent = (text: string) => ({ kind: 'agent', label: 'Agent or machine issue', text })

// The store that does not answer, while the machine that polls it is running.
const STORE_TEXT = "6 devices in 10.64.21.0/26 aren't answering polls."
const STORE = device(STORE_TEXT)

// The two data center firewalls never answer ping, so once monitoring has started every fleet of the
// sample has this problem too, after the store's.
const FIREWALLS = "TX-DAL-DC01-FW1 and TX-DAL-DC01-FW2 don't answer ping, so their status comes " +
  'from their SNMP data until you allow ping from your machines.'
const NO_PING = { ...device(FIREWALLS), devices: ['TX-DAL-DC01-FW1', 'TX-DAL-DC01-FW2'] }

// The line about a machine whose `work` pauses for its own upgrade, with no machine to stand in.
const pausesText = (machine: string, work: string) =>
  `${machine} is upgrading; its ${work} pauses until it's back.`

// The same demo before Start monitoring was pressed.
const notStarted = (s: NetworkAgentState): NetworkAgentState => ({
  ...s, status: 'setup', golive: { started: false, baseline: null },
})

// The whole fleet, started, built on first use and shared: building it ticks through discovery and
// 22 joins, and no test changes a state in place.
let built: NetworkAgentState | undefined
function up(): NetworkAgentState {
  if (built === undefined) built = startedFleet()
  return built
}

// `count` ticks of the upgrade alone (advanceUpgrade), so the containers stay as they are.
function tickUpgrade(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = advanceUpgrade(now)
  return now
}

// The sentences of the problems of a state, in the order they are listed.
const textsOf = (s: NetworkAgentState): string[] => problems(s).map(({ text }) => text)

// "Upgrade all", pressed with the new version on offer, and ticked as the ticker does until every
// machine is done. For each machine, in the order they are upgraded, the lists of sentences shown
// while it was upgrading, each different list once. One list means the lines held for the machine's
// whole turn.
function shownWhileUpgradingAll(s: NetworkAgentState): Map<string, string[][]> {
  const shown = new Map<string, string[][]>()
  let now = upgradeAll(offerUpgrade(s))
  for (let i = 0; now.upgrade.current !== null; i++) {
    if (i === 500) throw new Error('the upgrade never ended')
    const lists = shown.get(now.upgrade.current) ?? []
    const texts = textsOf(now)
    if (!lists.some((list) => list.join('\n') === texts.join('\n'))) lists.push(texts)
    shown.set(now.upgrade.current, lists)
    now = advance(now)
  }
  return shown
}

// -10 polls the store, where 6 devices don't answer. That is a device or network issue, said once
// -10's container is running: until it has polled, nothing is known about the store.
test("the store's devices are a device issue once its machine polls", () => {
  expect(problems(up())).toEqual([STORE, NO_PING])

  // Monitoring has just started, and the containers are starting for CONTAINER_START_TICKS ticks.
  let now = startRoles(settle(addEveryMachine(discovered())))
  expect(problems(now)).toEqual([NO_PING])
  for (let i = 1; i < CONTAINER_START_TICKS; i++) now = advanceContainers(now)
  expect(problems(now)).toEqual([NO_PING])
  expect(problems(advanceContainers(now))).toEqual([STORE, NO_PING])
})

// The number of devices is what the machine shows timing out. A scan of 4 addresses in that store
// finds 4 devices and all 4 time out, and a scan of 1 address finds 1.
test('the store has as many devices as its machine shows timing out', () => {
  const startedOver = (targets: string): NetworkAgentState => {
    const found = settle(skipDiscovery(startDiscovery(setTargetsText(sampleReady(), targets))))
    return settle(startRoles(settle(addEveryMachine(found))))
  }
  expect(problems(startedOver('10.64.21.1-10.64.21.4'))).toEqual([
    device("4 devices in 10.64.21.0/26 aren't answering polls."),
  ])
  expect(problems(startedOver('10.64.21.1'))).toEqual([
    device("1 device in 10.64.21.0/26 isn't answering polls."),
  ])
})

// Without a failover machine nobody stands in for a machine while it upgrades, so its work pauses
// until it is back: one agent or machine issue for that machine, in the words of its work.
test('an upgrade without a failover machine is an agent issue per paused machine', () => {
  // -01 is the first to upgrade. -10 goes on polling the store, so the store is still listed.
  const all = upgradeAll(offerUpgrade(startedWithoutFailover()))
  expect(problems(all)).toEqual([STORE, NO_PING, agent(pausesText(ONE, 'SNMP polling'))])

  // The words are those of the machine's work: -13 takes flow and -21 syslog. A machine upgrades
  // after the machines that joined before it, which are done, at UPGRADE_TICKS ticks each.
  const turn = (done: number) => problems(tickUpgrade(all, done * UPGRADE_TICKS))
  expect(turn(12)).toEqual([STORE, NO_PING, agent(pausesText(THIRTEEN, 'flow processing'))])
  expect(turn(20)).toEqual([STORE, NO_PING, agent(pausesText(TWENTY_ONE, 'syslog processing'))])

  // -10 polls the store, and while its polling is paused nobody does: the store is not reported.
  expect(turn(9)).toEqual([NO_PING, agent(pausesText(TEN, 'SNMP polling'))])

  // When the roll is over every machine is back, and the store and the firewalls are all that is left.
  expect(turn(22)).toEqual([STORE, NO_PING])
})

// Through the whole roll each machine has its one line for the whole of its turn, and the
// machines that wait for theirs have none: they upgrade one at a time.
test('each paused machine has its own line through the roll', () => {
  const shown = shownWhileUpgradingAll(startedWithoutFailover())
  expect([...shown.keys()]).toEqual(named(1, 22))
  const work = (n: number) =>
    n <= 12 ? 'SNMP polling' : n <= 20 ? 'flow processing' : 'syslog processing'
  named(1, 22).forEach((name, i) => {
    const store = name === TEN ? [] : [STORE_TEXT]
    expect(shown.get(name), name).toEqual([[...store, FIREWALLS, pausesText(name, work(i + 1))]])
  })
})

// The failover machine takes its own turn first, and then stands in for each machine while it
// upgrades, so every machine's work goes on and none pauses. The store and the firewalls are all that
// is wrong, at every tick of the roll: while -10 upgrades, -23 polls the store for it.
test('with a failover machine standing in, an upgrade is no problem', () => {
  const shown = shownWhileUpgradingAll(up())
  expect([...shown.keys()]).toEqual([FAILOVER, ...named(1, 22)])
  for (const [name, lists] of shown) expect(lists, name).toEqual([[STORE_TEXT, FIREWALLS]])
})

// The failover machine stands in only while it is free. Once it has taken a failed machine's work
// over the work is its own, and when it is down itself it can do nothing, so in both the work of the
// machine that upgrades pauses again, and its line is back.
test('with the failover machine busy or down, an upgrade pauses the work again', () => {
  const upgradeFirst = (s: NetworkAgentState) => upgrading(s, ONE)
  const line = agent(pausesText(ONE, 'SNMP polling'))
  const tookOver = settle(failMachine(up(), TWO))
  const down = failMachine(up(), FAILOVER)
  expect(problems(upgradeFirst(up()))).toEqual([STORE, NO_PING])
  expect(problems(upgradeFirst(tookOver))).toEqual([STORE, NO_PING, line])
  expect(problems(upgradeFirst(down))).toEqual([STORE, NO_PING, line])
})

// Round 1 told of the collectors that wait for a machine, of the collectors of a machine that
// upgrades or is offline, and of the listeners that pause or stop with the first machine. A machine
// runs one container now, and flow and syslog are machines of their own, so none of that is said:
// not for a fleet short of machines, one that upgrades, or one that fails. These are the states of
// round 1's sample, three machines or one, and of the whole fleet.
test('no collector wording', () => {
  const pairs: Array<[string, NetworkAgentState, string[]]> = [
    ['one machine of the sample', running(1), [FIREWALLS]],
    ['the second of three offline', failMachine(running(), TWO), [FIREWALLS]],
    ['the third of three upgrading', upgrading(running(), THREE),
      [FIREWALLS, pausesText(THREE, 'SNMP polling')]],
    ['the first upgrading', upgrading(startedWithoutFailover(), ONE),
      [STORE_TEXT, FIREWALLS, pausesText(ONE, 'SNMP polling')]],
    ['the first offline', failMachine(startedWithoutFailover(), ONE), [STORE_TEXT]],
    ['the first offline, with a failover machine', failMachine(up(), ONE), [STORE_TEXT, FIREWALLS]],
  ]
  const wording = /collector|listener|flow and syslog/i
  // -01 polls the firewalls. While it is down and nobody stands in, their status is unknown and
  // the problem about them waits, as the one about the store does.
  for (const [what, s, texts] of pairs) {
    expect(textsOf(s), what).toEqual(texts)
    for (const text of textsOf(s)) expect(text, what).not.toMatch(wording)
  }
})

// A machine that has stopped responding is told by the recovery banner (failureBanners), which says
// where its work went or that it waits for a replacement, so it is no problem line: not when a
// failover machine took over, and not when the work waits.
test("a failed machine is the recovery banner's, not a problem line", () => {
  // -02 fails and -23 takes over its SNMP polling. -10 goes on polling the store.
  expect(problems(failMachine(up(), nameOf(2)))).toEqual([STORE, NO_PING])
  // -05 fails with no failover machine, so its work waits for a replacement.
  expect(problems(failMachine(startedWithoutFailover(), nameOf(5)))).toEqual([STORE, NO_PING])

  // -10, which polls the store, fails. -23 takes over its slot and polls once its container runs,
  // which is when the store is known again.
  const taken = failMachine(up(), TEN)
  expect(problems(taken)).toEqual([NO_PING])
  expect(problems(settle(taken))).toEqual([STORE, NO_PING])
  // With no failover machine nobody polls the store, and its work waits. The firewalls are -01's.
  expect(problems(settle(failMachine(startedWithoutFailover(), TEN)))).toEqual([NO_PING])
})

// A machine that fails while it upgrades is offline and not paused: the banner tells of it, and the
// roll goes by it.
test('a machine that fails while it upgrades has no line', () => {
  const failed = failMachine(upgradeAll(offerUpgrade(startedWithoutFailover())), ONE)
  // -01 polls the firewalls, so with it down their status is unknown and nothing is said of them.
  expect(problems(failed)).toEqual([STORE])
  expect(problems(settle(failed))).toEqual([STORE])
})

test('there are no problems before monitoring has started, whatever the save says', () => {
  const s = notStarted(up())
  expect(problems({ ...s, recovery: { ...s.recovery, failed: [TWO] } })).toEqual([])
  expect(problems(upgrading(notStarted(startedWithoutFailover()), ONE))).toEqual([])
})

// The problems of a state are worked out once and kept, as the rows of the machines are, so a screen
// that asks on every render does not work them out again. A copy of a state is another state, and
// gives equal lines. Of three machines the second is upgrading, and its SNMP polling pauses: that and
// the firewalls that block ping are the two problems there are.
test('the problems of a state are worked out once and kept', () => {
  const s = upgrading(running(), TWO)
  expect(problems(s)).toHaveLength(2)
  expect(problems(s)).toBe(problems(s))

  const copy = { ...s }
  expect(problems(copy)).not.toBe(problems(s))
  expect(problems(copy)).toEqual(problems(s))
})

// The devices' problems: the devices that stopped answering ping, those that answer ping and stopped
// answering SNMP, and those that never answer ping. They are tested on live(), 10,412 devices in
// which the two data center firewalls never answer ping, built on first use and shared: no test
// changes a state in place.
let builtLive: NetworkAgentState | undefined
function lived(): NetworkAgentState {
  if (builtLive === undefined) builtLive = live()
  return builtLive
}

// The devices of a state that SNMP polls and that answer ping, in the order the setup lists them.
const pollable = (s: NetworkAgentState) =>
  monitoredLoads(s)
    .filter(({ device, mode }) => mode === 'snmp' && !NO_PING_HOSTNAMES.includes(device.hostname))
    .map(({ device }) => device)

// The state with the Demo's events on devices laid over its own.
const withEvents = (
  s: NetworkAgentState, events: Partial<NetworkAgentState['devices']>,
): NetworkAgentState => ({ ...s, devices: { ...s.devices, ...events } })

const hostnamesOf = (devices: ReadonlyArray<{ hostname: string }>) => devices.map((d) => d.hostname)
const idsOf = (devices: ReadonlyArray<{ id: string }>) => devices.map((d) => d.id)

// The problem of a state that begins with `start`, and fails the test when there is none.
function problemStarting(s: NetworkAgentState, start: string) {
  const found = problems(s).find(({ text }) => text.startsWith(start))
  if (found === undefined) throw new Error(`no problem begins "${start}"`)
  return found
}

test('devices that stopped answering ping are one device issue, with their hostnames', () => {
  const down = pollable(lived()).slice(0, 32)
  const s = withEvents(lived(), { offline: idsOf(down) })
  const problem = problemStarting(s, '32 devices are offline')
  expect(problem.kind).toBe('device')
  expect(problem.label).toBe('Device or network issue')
  expect(problem.text).toBe('32 devices are offline: they missed 3 pings in a row.')
  expect(problem.devices).toEqual(hostnamesOf(down))
})

test('one device offline is said in the singular', () => {
  const [one] = pollable(lived())
  const problem = problemStarting(withEvents(lived(), { offline: [one.id] }), '1 device')
  expect(problem.text).toBe('1 device is offline: it missed 3 pings in a row.')
  expect(problem.devices).toEqual([one.hostname])
})

test("the offline problem says the setup's count of missed pings", () => {
  const down = withEvents(lived(), { offline: idsOf(pollable(lived()).slice(0, 32)) })
  expect(problemStarting(setOfflineAfter(down, 5), '32 devices').text)
    .toBe('32 devices are offline: they missed 5 pings in a row.')
  expect(problemStarting(setOfflineAfter(down, 1), '32 devices').text)
    .toBe('32 devices are offline: they missed a ping.')
})

test('devices online but stopped answering SNMP are a device issue, with their hostnames', () => {
  const stopped = pollable(lived()).slice(0, 3)
  const problem = problemStarting(withEvents(lived(), { snmpStopped: idsOf(stopped) }), '3 devices')
  expect(problem.kind).toBe('device')
  expect(problem.text)
    .toBe('3 devices are online but stopped answering SNMP, so their metrics stopped.')
  expect(problem.devices).toEqual(hostnamesOf(stopped))

  // One device takes the singular.
  const [one] = stopped
  const single = problemStarting(withEvents(lived(), { snmpStopped: [one.id] }), '1 device')
  expect(single.text).toBe('1 device is online but stopped answering SNMP, so its metrics stopped.')
  expect(single.devices).toEqual([one.hostname])
})

// A device that also stopped answering ping is offline, and the offline problem has it alone; and a
// device that is only pinged never answered SNMP, so it has not stopped.
test('SNMP stopping is no problem of a device that is offline or that is only pinged', () => {
  const [both, alone] = pollable(lived())
  const [pinged] = pingRespondersFound(lived())
  const s = withEvents(lived(), {
    offline: [both.id], snmpStopped: [both.id, pinged.id, alone.id],
  })
  expect(problemStarting(s, '1 device is offline').devices).toEqual([both.hostname])
  expect(problemStarting(s, '1 device is online').devices).toEqual([alone.hostname])
})

test("the two firewalls that block ping are one issue that says their status comes from SNMP", () => {
  const s = lived()
  expect(problems(s).map(({ text }) => text)).toContain(FIREWALLS)
  const problem = problemStarting(s, 'TX-DAL-DC01-FW1')
  expect(problem.kind).toBe('device')
  expect(problem.devices).toEqual(['TX-DAL-DC01-FW1', 'TX-DAL-DC01-FW2'])
  // Nothing is offline or stopped, so these are all the devices' problems the fleet has but the
  // store that doesn't answer polls.
  expect(problems(s).filter(({ devices }) => devices !== undefined)).toEqual([problem])
})

// The devices are named in the order the setup lists them, wherever the third falls among them.
test('a device that answers SNMP and no longer answers ping joins them, by name', () => {
  const [blocked] = pollable(lived())
  const s = withEvents(lived(), { pingBlocked: [blocked.id] })
  const wanted = new Set([...NO_PING_HOSTNAMES, blocked.hostname])
  const names = hostnamesOf(monitoredLoads(s).map(({ device }) => device)).filter((h) => wanted.has(h))
  expect(names).toHaveLength(3)
  const problem = problemStarting(s, names[0])
  expect(problem.text).toBe(
    `${names[0]}, ${names[1]} and ${names[2]} don't answer ping, so their status comes from ` +
    'their SNMP data until you allow ping from your machines.',
  )
  expect(problem.devices).toEqual(names)
})

test("one device that doesn't answer ping is said in the singular", () => {
  const fw2 = monitoredLoads(lived()).find(({ device }) => device.hostname === 'TX-DAL-DC01-FW2')!
  // FW2 goes down, and answers neither ping nor SNMP: it is offline, and FW1 is left alone.
  const s = withEvents(lived(), { offline: [fw2.device.id] })
  const problem = problemStarting(s, 'TX-DAL-DC01-FW1')
  expect(problem.text).toBe(
    "TX-DAL-DC01-FW1 doesn't answer ping, so its status comes from its SNMP data until you allow " +
    'ping from your machines.',
  )
  expect(problem.devices).toEqual(['TX-DAL-DC01-FW1'])
  expect(problemStarting(s, '1 device is offline').devices).toEqual(['TX-DAL-DC01-FW2'])
})

test('the devices of a failed machine are in no problem while their status is unknown', () => {
  const s = live({ failover: false })
  const name = s.fleet.roles.snmp[0]
  const failed = failMachine(s, name)
  const unknown = devicesPolledBy(s, name)
  expect(unknown.length).toBeGreaterThan(0)
  const down = withEvents(failed, { offline: unknown.slice(0, 2), snmpStopped: unknown.slice(2, 4) })
  const listed = problems(down).flatMap(({ devices }) => devices ?? [])
  const byId = new Map(monitoredLoads(s).map(({ device }) => [device.id, device.hostname]))
  for (const id of unknown) expect(listed).not.toContain(byId.get(id))
})

test('there are no device problems before monitoring has started', () => {
  const s = notStarted(withEvents(lived(), { offline: idsOf(pollable(lived()).slice(0, 2)) }))
  expect(problems(s)).toEqual([])
})

// The problems that name clusters: the ones whose command sets up a machine for them (07, Task 5).
const clusterProblems = (s: NetworkAgentState) =>
  problems(s).filter(({ clusters }) => clusters !== undefined)

// A cluster's devices wait for its machine: an agent or machine issue that names the cluster, so the
// Overview shows the command that sets one up.
const waiting = (name: string, id: string) =>
  ({ ...agent(`${name} is waiting for its machine`), clusters: [id] })

test('a cluster with devices and no machine is waiting for one, as an agent issue naming it', () => {
  // West (868 devices) and North (852) are in force and monitoring has started on the first machine,
  // which polls for the setup. Neither has a machine named for it.
  const s = withClustersLive()
  expect(clusterProblems(s)).toEqual([waiting('West', 'west'), waiting('North', 'north')])
})

test('a cluster stops waiting once a machine is named for it', () => {
  const s = joinMachine(withClustersLive(), { clusters: ['north'] })
  expect(clusterProblems(s)).toEqual([waiting('West', 'west')])
  expect(clusterProblems(joinMachine(s, { clusters: ['west'] }))).toEqual([])
})

test("a machine named for several clusters ends the wait of each", () => {
  expect(clusterProblems(joinMachine(withClustersLive(), { clusters: ['west', 'north'] }))).toEqual([])
})

test('a cluster is not waiting before monitoring has started, whatever it has', () => {
  const s = notStarted(withClustersLive())
  expect(problems(s)).toEqual([])
  expect(problems(withClusters())).toEqual([])
})

test("a cluster with no device has nothing to wait for", () => {
  // West's range holds no device of the sample.
  const s = settle(startRoles(withClusters((t) => setClusterTargets(t, 'west', '192.0.2.0/24'))))
  expect(clusterPlans(s)[0].devices).toBe(0)
  expect(clusterProblems(s)).toEqual([waiting('North', 'north')])
})

test("a cluster's machine that stopped responding is the recovery banner's, and no wait", () => {
  const s = joinMachine(withClustersLive(), { clusters: ['north'] })
  const failed = failMachine(s, nameOf(2))
  expect(failed.machines.find(({ name }) => name === nameOf(2))?.status).toBe('offline')
  expect(clusterProblems(failed)).toEqual([waiting('West', 'west')])
})

test("a cluster that keeps flow and syslog waits for its machine as the others do", () => {
  const s = settle(startRoles(withDataCenter()))
  expect(clusterProblems(s)).toEqual([waiting('Data center', 'data-center')])
  expect(clusterProblems(joinMachine(s, { clusters: ['data-center'] }))).toEqual([])
})

test("the clusters' waits come after the machines' upgrade lines", () => {
  const s = upgrading(withClustersLive(), nameOf(1))
  const agents = problems(s).filter(({ kind }) => kind === 'agent')
  expect(agents).toEqual([
    agent(pausesText(ONE, 'SNMP polling')), waiting('West', 'west'), waiting('North', 'north'),
  ])
})

// Devices that refuse the failover machine (07, Task 6): a device answers SNMP only from the addresses
// on its access list, so the ones whose list leaves the failover machine out go unpolled when it stands
// in. The fixture is West and North live with the setup's machines joined up to the failover machine,
// -21, which polls from 10.21.0.21 (its place among the machines).
const REFUSING = 12
const FAILOVER_ADDRESS = '10.21.0.21'
let failoverBuilt: NetworkAgentState | undefined
function withFailover(): NetworkAgentState {
  if (failoverBuilt === undefined) {
    let s = withClustersLive()
    while (s.fleet.roles.failover.length === 0) s = joinMachine(s)
    failoverBuilt = settle(s)
  }
  return failoverBuilt
}

// The Demo's refusing devices, as the Overview names them: those of the first cluster.
const refusing = (s: NetworkAgentState) =>
  problems(s).filter(({ text }) => text.includes("accept SNMP from the failover machine"))

const refuseText = (where: string) =>
  `${REFUSING} devices ${where}don't accept SNMP from the failover machine (${FAILOVER_ADDRESS}). ` +
  'Add it to their access lists, or they go unpolled while it stands in.'

test("the devices of a cluster that refuse the failover machine are a device issue naming the cluster", () => {
  const s = refuseFailoverSample(withFailover())
  const west = loadsInCluster(s, 'west')
    .filter(({ mode }) => mode === 'snmp').slice(0, REFUSING).map(({ device }) => device.hostname)
  expect(refusing(s)).toEqual([
    { ...device(refuseText('in West ')), devices: west, accessList: true },
  ])
  // Only these problems are marked as the access lists' (the Overview pins the note to the first), and
  // the others the fleet has are not.
  expect(problems(s).filter(({ accessList }) => accessList)).toEqual(refusing(s))
})

// The state with the first `count` devices in no cluster refusing the failover machine, as the Demo
// leaves them for the first cluster.
function refusingOutside(s: NetworkAgentState, count: number): NetworkAgentState {
  const ids = loadsOutsideClusters(s).slice(0, count).map(({ device }) => device.id)
  return withEvents(s, { refuseFailover: ids })
}

test("the devices in no cluster that refuse it say so, while clusters are in force", () => {
  const s = refusingOutside(withFailover(), REFUSING)
  const hostnames = loadsOutsideClusters(s).slice(0, REFUSING).map(({ device }) => device.hostname)
  expect(refusing(s)).toEqual([
    { ...device(refuseText('in no cluster ')), devices: hostnames, accessList: true },
  ])
})

test("with no cluster in force the devices that refuse it are said without a place", () => {
  // The presenter's fleet has no cluster, and -23 is its failover machine.
  const s = refuseFailoverSample(startedFleet())
  const hostnames = monitoredLoads(s).slice(0, REFUSING).map(({ device }) => device.hostname)
  expect(refusing(s)).toEqual([{
    ...device(
      `${REFUSING} devices don't accept SNMP from the failover machine (10.21.0.23). ` +
      'Add it to their access lists, or they go unpolled while it stands in.',
    ),
    devices: hostnames,
    accessList: true,
  }])
})

test('one device that refuses it is said in the singular', () => {
  const s = refusingOutside(withFailover(), 1)
  expect(refusing(s).map(({ text }) => text)).toEqual([
    `1 device in no cluster doesn't accept SNMP from the failover machine (${FAILOVER_ADDRESS}). ` +
    'Add the machine to its access list, or it goes unpolled while the machine stands in.',
  ])
})

test("each cluster that has devices refusing it has its line, and the devices in no cluster come last", () => {
  const s0 = withFailover()
  const first = (id: string | null) =>
    (id === null ? loadsOutsideClusters(s0) : loadsInCluster(s0, id))[0].device.id
  const s = withEvents(s0, { refuseFailover: [first(null), first('north'), first('west')] })
  expect(refusing(s).map(({ text }) => text.split(' accept')[0])).toEqual([
    "1 device in West doesn't", "1 device in North doesn't", "1 device in no cluster doesn't",
  ])
})

test('there is no such problem without a failover machine, or before monitoring has started', () => {
  // The same fleet without -23 has nobody to refuse, and the devices that refuse it are no problem yet.
  const bare = refuseFailoverSample(startedWithoutFailover())
  expect(bare.devices.refuseFailover).toHaveLength(REFUSING)
  expect(refusing(bare)).toEqual([])

  const live = withFailover()
  const before = notStarted(refuseFailoverSample(live))
  expect(before.devices.refuseFailover).toHaveLength(REFUSING)
  expect(problems(before)).toEqual([])
})

test("the Demo's devices are the first 12 monitored ones of the first cluster", () => {
  const s = withFailover()
  const sampled = refuseFailoverSample(s)
  const first = loadsInCluster(s, 'west').filter(({ mode }) => mode === 'snmp').slice(0, REFUSING)
  expect(sampled.devices.refuseFailover).toEqual(first.map(({ device }) => device.id))
  expect(first).toHaveLength(REFUSING)
  // Nothing else of the state changes, and pressing again adds nothing.
  expect({ ...sampled, devices: { ...sampled.devices, refuseFailover: [] } }).toEqual(s)
  expect(refuseFailoverSample(sampled)).toBe(sampled)
})

test('with no cluster the Demo takes the first 12 devices of the setup', () => {
  const s = startedFleet()
  const first = monitoredLoads(s).filter(({ mode }) => mode === 'snmp').slice(0, REFUSING)
  expect(refuseFailoverSample(s).devices.refuseFailover).toEqual(first.map(({ device }) => device.id))
})

test("the Demo's devices wait for monitoring to start and for a cluster that has some", () => {
  const live = withFailover()
  expect(refuseFailoverSample(notStarted(live)).devices.refuseFailover).toEqual([])
  // West's range holds no device of the sample, so the first cluster has none to take.
  const empty = settle(startRoles(withClusters((t) => setClusterTargets(t, 'west', '192.0.2.0/24'))))
  expect(refuseFailoverSample(empty)).toBe(empty)
})

// While the failover machine stands in for a failed machine, no machine that is up waits in the
// failover list (a takeover names it, failMachine), and the machine standing in polls, so the devices
// that refuse it are still a problem: the same one, in the same words, as while it waits (07, Task
// 9-iii). Data center's setup, live, has the failover machine, -24; its first cluster machine and the
// setup's first SNMP polling machine each fail. A failed setup machine waits offline in the failover
// list and isn't polling, so it is not the address the problem names.
test('the devices that refuse the failover machine stay a problem while it stands in for a failed machine', () => {
  const waiting = refuseFailoverSample(dcLive())
  const [before] = refusing(waiting)
  expect(refusing(waiting)).toHaveLength(1)
  expect(before).toMatchObject({ accessList: true })
  expect(before.text).toMatch(/^12 devices in Data center don't accept SNMP from the failover machine \(10\.21\.0\.24\)\./)
  const failedNames = [clusterMachines(waiting, 'data-center')[0], waiting.fleet.roles.snmp[0]]
  for (const name of failedNames) {
    const standing = refuseFailoverSample(failMachine(dcLive(), name))
    const up = (machine: string) => standing.machines.find((m) => m.name === machine)?.status === 'connected'
    expect(standing.recovery.takeovers.map(({ by }) => by), name).toEqual([nameOf(24)])
    expect(standing.fleet.roles.failover.filter(up), name).toEqual([])
    expect(refusing(standing), name).toEqual([before])
    expect(problems(standing).filter(({ accessList }) => accessList), name).toEqual([before])
  }
})
