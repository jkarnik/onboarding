import { beforeEach, expect, test } from 'vitest'
import { SAMPLE_SECRET } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import {
  addCluster, removeCluster, setClusterFlow, setClusterFlowRate, setClusterSyslog, setClusterSyslogRate,
  setClusterTargets,
} from './clusterEdits'
import { clusterPlans, clusterWaiting } from './clusterPlan'
import { CONTAINER_START_TICKS, advanceContainers, startRoles } from './containers'
import { NO_PING_HOSTNAMES, devicesPolledBy } from './deviceStatus'
import { applyLiveMonitor, pingRespondersFound, skipDiscovery, startDiscovery } from './discovery'
import { includeDevice, moveToPingOnly, snmpAgain } from './exclusions'
import { failMachine } from './failover'
import { AGAIN_OR_OTHER_LEAD, NEW_MACHINE_LEAD, problems, refuseFailoverSample } from './fleetAlerts'
import { buildInventory } from './inventory'
import { addEveryMachine, joinMachine } from './joining'
import { loadsInCluster, loadsOutsideClusters, monitoredLoads } from './load'
import { replaceCredential, setFlow, setFlowRate, setTargetsText, setTraps } from './monitor'
import { clusterMachines, placeClusters } from './places'
import { setOfflineAfter } from './polling'
import { roleOf } from './roles'
import { cutSecretAccess } from './secretAccess'
import { advance } from './simulation'
import { roleLoads } from './sizing'
import {
  changeCluster, dcLive, discovered, lastMachine, live, named, nameOf, running, sampleReady, settle,
  startedFleet, startedWithoutFailover, upgrading, withClusters, withClustersLive, withDataCenter,
  withDataCenterLive, withPingOnly,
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

// A cluster whose flow or syslog moves onto machines of its own after go live (spec §4, "Editing
// later", 09 Task 1b): its devices keep sending to the setup's machines until the customer points them
// at the cluster's machines' addresses, as those connect, and the Overview says so. Data center
// (10.10.0.0/20 and 10.10.16.0/21, the setup's credentials, number 1) is added to the live fleet keeping
// `flowRate` flow records a second and saved, as Save changes saves it, so it kept neither flow nor
// syslog when monitoring started and is carried (carriedClusters). Its plan: 3 SNMP polling machines
// and 3 for its 4,000 flow, taking the machines that join in that order.
const addDcLive = (s: NetworkAgentState, flowRate: string): NetworkAgentState => {
  let added = addCluster(s, 'Data center')
  added = setClusterTargets(added, 'data-center', '10.10.0.0/20\n10.10.16.0/21')
  added = setClusterFlow(added, 'data-center', true)
  added = setClusterFlowRate(added, 'data-center', flowRate)
  return applyLiveMonitor(added)
}

// The state with `count` more machines joined for Data center.
const withDcMachines = (s: NetworkAgentState, count: number): NetworkAgentState => {
  let joined = s
  for (let i = 0; i < count; i++) joined = joinMachine(joined, { clusters: ['data-center'] })
  return joined
}

// The problem that says where Data center's flow goes meanwhile, as the Overview lists it.
const carriedFlow = (s: NetworkAgentState) =>
  problems(s).find(({ text }) => text.startsWith("Data center's flow"))

test('the Overview says where its devices send meanwhile', () => {
  expect(problems(addDcLive(live(), '4000')).map((p) => p.text)).toContain(
    "Data center's flow is waiting for its machines (0 of 3 in). Until they're in, its devices keep sending flow to your setup's machines: point them at Data center's machines' addresses as each connects.")
})

test("its traps keep going to the setup's trap address until they are pointed at its own", () => {
  let s = addDcLive(live({ traps: true }), '4000')
  for (let i = 0; i < clusterPlans(s)[0].machines; i++) s = joinMachine(s, { clusters: ['data-center'] })
  expect(problems(s).find((p) => p.text.startsWith("Data center's flow"))?.text)
    .toMatch(/ Its devices' SNMP traps keep going to 10\.20\.0\.23 until you point them at 10\.30\.1\.23\.$/)
})

test('the problem is an agent issue that names the cluster, so the Overview shows its command', () => {
  expect(carriedFlow(addDcLive(live(), '4000'))).toMatchObject({
    kind: 'agent', label: 'Agent or machine issue', clusters: ['data-center'],
  })
})

test('the count of its machines in follows them, and the problem goes once every place is held', () => {
  const s = addDcLive(live(), '4000')
  const snmp = clusterPlans(s)[0].machines
  expect(carriedFlow(withDcMachines(s, snmp + 1))?.text).toContain('flow is waiting for its machines (1 of 3 in).')
  expect(carriedFlow(withDcMachines(s, snmp + 2))?.text).toContain('(2 of 3 in)')
  expect(carriedFlow(withDcMachines(s, snmp + 3))).toBeUndefined()
  expect(clusterProblems(withDcMachines(s, snmp + 3))).toEqual([])
})

test('a carried cluster has this problem and no wait for its machine, which would say the same twice', () => {
  const s = addDcLive(live(), '4000')
  // Data center has devices and none of its machines is in, so 07's wait would have named it.
  expect(clusterPlans(s)[0].devices).toBeGreaterThan(0)
  expect(problems(s).map(({ text }) => text)).not.toContain('Data center is waiting for its machine')
  expect(clusterProblems(s).map(({ text }) => text.split(' is waiting')[0])).toEqual(["Data center's flow"])
})

// West (10.64.0.0/22, 868 devices) added after go live keeping 4,000 flow records a second, saved, and a
// camera of its range that nobody monitored before included: the setup's machines poll the 868 devices
// that were monitored, and nobody polls the camera until West's machine connects (clusterWaiting).
const westWithNewCamera = (): NetworkAgentState => {
  const camera = buildInventory().find((d) => d.ip.startsWith('10.64.1.') && d.category === 'camera')!
  let s = addCluster(up(), 'West')
  s = setClusterTargets(s, 'west', '10.64.0.0/22')
  s = applyLiveMonitor(setClusterFlowRate(setClusterFlow(s, 'west', true), 'west', '4000'))
  return includeDevice(s, camera.id)
}

test("a carried cluster's newly included device that nobody polls still shows the wait for its machine", () => {
  const s = westWithNewCamera()
  expect(clusterWaiting(s, 'west')).toHaveLength(1)
  expect(clusterProblems(s).map(({ text }) => text)).toEqual([
    'West is waiting for its machine',
    expect.stringMatching(/^West's flow is waiting for its machines \(0 of 3 in\)\./),
  ])
  expect(clusterProblems(s).map(({ clusters }) => clusters)).toEqual([['west'], ['west']])
  // Its machine connects and polls the camera: the wait ends, and the flow line stays.
  const polled = joinMachine(s, { clusters: ['west'] })
  expect(clusterWaiting(polled, 'west')).toEqual([])
  expect(clusterProblems(polled).map(({ text }) => text.split(' is waiting')[0])).toEqual(["West's flow"])
})

test('a cluster that kept its flow when monitoring started has no such problem', () => {
  const s = withDataCenterLive()
  expect(carriedFlow(s)).toBeUndefined()
  expect(clusterProblems(s)).toEqual([waiting('Data center', 'data-center')])
})

test('flow and syslog moved together are said in one line, with the machines of both counted', () => {
  let s = setClusterSyslog(addCluster(live(), 'Data center'), 'data-center', true)
  s = setClusterSyslogRate(setClusterFlowRate(setClusterFlow(s, 'data-center', true), 'data-center', '4000'), 'data-center', '800')
  s = applyLiveMonitor(setClusterTargets(s, 'data-center', '10.10.0.0/20\n10.10.16.0/21'))
  expect(carriedFlow(s)?.text).toMatch(
    /^Data center's flow and syslog are waiting for its machines \(0 of 4 in\)\. Until they're in, its devices keep sending flow and syslog to your setup's machines: /)
})

test("a name ending in s takes an apostrophe alone, in both of the line's places", () => {
  let s = addCluster(live(), 'West stores')
  s = setClusterTargets(s, 'west-stores', '10.10.0.0/20\n10.10.16.0/21')
  s = applyLiveMonitor(setClusterFlowRate(setClusterFlow(s, 'west-stores', true), 'west-stores', '4000'))
  expect(clusterProblems(s).map(({ text }) => text)).toEqual([
    "West stores' flow is waiting for its machines (0 of 3 in). Until they're in, its devices keep sending " +
    "flow to your setup's machines: point them at West stores' machines' addresses as each connects.",
  ])
})

test("the traps line waits for the cluster's own trap address to be live, and for traps to be on", () => {
  // Traps are off: the setup has no trap address, and no sentence about one.
  expect(carriedFlow(addDcLive(live(), '4000'))?.text).not.toContain('traps')
  // Traps are on, and none of Data center's machines is in, so nobody holds its trap address yet.
  const s = addDcLive(live({ traps: true }), '4000')
  expect(carriedFlow(s)?.text).not.toContain('traps')
  const polling = withDcMachines(s, 1)
  expect(carriedFlow(polling)?.text).toContain("Its devices' SNMP traps keep going to 10.20.0.23")
})

test("a cluster that kept its syslog when monitoring started has its traps at its own address already", () => {
  const s = withDcMachines(addDcLive(live({ traps: true }), '4000'), 1)
  const { baseline } = s.golive
  // Data center kept syslog when monitoring started, so its trap address was in use then.
  const syslogKept = {
    ...s,
    golive: {
      ...s.golive,
      baseline: {
        ...baseline!,
        clusters: [{
          id: 'data-center', seq: 1, targetsText: '', neverScanText: '', excludeText: '',
          credentialIds: null, flow: false, flowRate: '', syslog: true, syslogRate: '800',
        }],
      },
    },
  }
  expect(carriedFlow(syslogKept)?.text).toMatch(/\(0 of 3 in\)/)
  expect(carriedFlow(syslogKept)?.text).not.toContain('traps')
})

test("a cluster that was in the baseline and kept neither kind has its traps going to the setup's until pointed", () => {
  // West said No to flow and syslog when monitoring started, so its devices' traps went to the setup's
  // address then. It turns flow on at 4,000 after go live, and once its first machine is in, its own trap
  // address is live.
  let s = withClustersLive((t) => setTraps(t, true))
  expect(s.golive.baseline?.clusters).toMatchObject([{ id: 'west', flow: false, syslog: false }, { id: 'north' }])
  s = applyLiveMonitor(setClusterFlowRate(setClusterFlow(s, 'west', true), 'west', '4000'))
  const west = problems(joinMachine(s, { clusters: ['west'] })).find(({ text }) => text.startsWith("West's flow"))
  expect(west?.text).toMatch(/ Its devices' SNMP traps keep going to 10\.20\.0\.\d+ until you point them at 10\.30\.\d+\.\d+\.$/)
})

// A cluster whose flow or syslog moves back to the setup's machines after go live (spec §4, "Editing
// later", 09 Task 1c): the machines it had for that kind have no work, and the Overview names them. The
// fixture is Data center's setup, live (dcLive): Data center kept flow and syslog from the start, with 3
// flow machines (-05 to -07) and 1 syslog machine (-08) beside its 3 SNMP polling machines. A move is
// saved, as Save changes saves it, and the roles settle.
const dcMovedBack = (s: NetworkAgentState, kinds: ReadonlyArray<'flow' | 'syslog'>): NetworkAgentState => {
  let moved = s
  if (kinds.includes('flow')) moved = setClusterFlow(moved, 'data-center', false)
  if (kinds.includes('syslog')) moved = setClusterSyslog(moved, 'data-center', false)
  return settle(applyLiveMonitor(moved))
}

// The problems that name no cluster, whose command is the setup's own: `clusters: []`.
const noWork = (s: NetworkAgentState) => problems(s).filter(({ clusters }) => clusters?.length === 0)

const [FLOW_ONE, FLOW_TWO, FLOW_THREE, SYSLOG_ONE] = [5, 6, 7, 8].map(nameOf)
// The problems of machines with no work are `clusters: []` and carry the lead for running the command again.
const noWorkOf = (text: string) => ({ ...agent(text), clusters: [], lead: AGAIN_OR_OTHER_LEAD })
const NO_WORK_FLOW = `${FLOW_ONE}, ${FLOW_TWO} and ${FLOW_THREE} were set up for Data center and have no ` +
  "work now. If Data center's devices still send flow to them, point them at your setup's flow machines."

test("Data center's flow moved back leaves its flow machines with no work, and the Overview says so", () => {
  const s = dcMovedBack(dcLive(), ['flow'])
  expect(noWork(s)).toEqual([noWorkOf(NO_WORK_FLOW)])
  // The setup's flow machines take the moved volume back at once: 8,000 and Data center's 4,000.
  expect(roleLoads(dcLive()).flow).toBe(8000)
  expect(roleLoads(s).flow).toBe(12000)
})

test('no machine of a cluster that keeps all it kept has no work', () => {
  expect(noWork(dcLive())).toEqual([])
  expect(problems(dcLive()).map(({ text }) => text).join('\n')).not.toContain('no work now')
})

test("its syslog moved back too adds the syslog machine, and its traps go to the setup's address", () => {
  const s = dcMovedBack(dcLive(), ['flow', 'syslog'])
  expect(noWork(s)).toEqual([noWorkOf(
    `${FLOW_ONE}, ${FLOW_TWO}, ${FLOW_THREE} and ${SYSLOG_ONE} were set up for Data center and have no ` +
    "work now. If Data center's devices still send flow and syslog to them, point them at your setup's " +
    "flow and syslog machines. Point Data center's SNMP traps at your setup's trap address, " +
    '10.20.0.23 UDP 162.')])
})

test('the syslog machine alone is named, with the syslog moved and the flow kept', () => {
  const s = dcMovedBack(dcLive(), ['syslog'])
  // Data center still keeps flow on machines of its own, so its own trap address is in use.
  expect(noWork(s).map(({ text }) => text)).toEqual([
    `${SYSLOG_ONE} was set up for Data center and has no work now. If Data center's devices still send ` +
    "syslog to it, point them at your setup's syslog machines.",
  ])
})

test('a name ending in s takes an apostrophe alone, and the last sentence follows its machines', () => {
  const s = dcMovedBack(changeCluster(dcLive(), 'data-center', { name: 'Data centers' }), ['flow', 'syslog'])
  expect(noWork(s)[0].text).toContain(
    "set up for Data centers and have no work now. If Data centers' devices still send flow and syslog")
  expect(noWork(s)[0].text).toContain("Point Data centers' SNMP traps at your setup's trap address, ")
})

test('the traps sentence needs traps in force', () => {
  // Traps are turned off and saved with the move: the setup has no trap address to point them at.
  const s = dcMovedBack(setTraps(dcLive(), false), ['flow', 'syslog'])
  expect(noWork(s)[0].text).toContain("point them at your setup's flow and syslog machines.")
  expect(noWork(s)[0].text).not.toContain('traps')
})

test('nothing is said before monitoring has started, nor of a machine that has stopped responding', () => {
  const moved = dcMovedBack(dcLive(), ['flow'])
  expect(problems(notStarted(moved))).toEqual([])
  const failed = failMachine(moved, FLOW_TWO)
  expect(noWork(failed).map(({ text }) => text.split(' were')[0])).toEqual([`${FLOW_ONE} and ${FLOW_THREE}`])
})

test('a machine the cluster does not need says only where it can run its command again', () => {
  // West needs 1 SNMP polling machine, which the first one named for it fills: a second has no work, and
  // West kept no flow or syslog, so no device of West is sending to it.
  const s = joinMachine(joinMachine(withClustersLive(), { clusters: ['west'] }), { clusters: ['west'] })
  const spare = s.machines[s.machines.length - 1].name
  expect(noWork(s)).toEqual([noWorkOf(`${spare} was set up for West and has no work now.`)])
})

test("a kind the setup stopped collecting is not asked of the cluster's devices", () => {
  // Data center's flow machines have no work as the setup stops collecting flow, and nothing of the
  // setup's takes the flow: the devices have nowhere to point at.
  const s = settle(applyLiveMonitor(setFlow(dcLive(), false)))
  expect(noWork(s).map(({ text }) => text)).toEqual([
    `${FLOW_ONE}, ${FLOW_TWO} and ${FLOW_THREE} were set up for Data center and have no work now.`,
  ])
})

// A cluster that kept a kind on machines of its own only after go live (09's phase-end review, I1): the
// baseline doesn't say so, so what its machines held since is the fleet's own record (`heldKinds`, kept
// by settleRoles), and a move back is said from that. Data center is added live keeping 4,000 flow, its 3
// SNMP polling and 3 flow machines join, and its flow moves back and is saved. Traps are on.
const DC_TRAPS = "Point Data center's SNMP traps at your setup's trap address, 10.20.0.23 UDP 162. "
const dcAddedLiveMovedBack = (): NetworkAgentState => {
  const joined = settle(withDcMachines(addDcLive(live({ traps: true }), '4000'), 6))
  return settle(applyLiveMonitor(setClusterFlow(joined, 'data-center', false)))
}

test("a cluster added after go live that moves its flow back is told where to point its devices and traps", () => {
  const s = dcAddedLiveMovedBack()
  const [one, two, three] = s.machines.slice(-3).map(({ name }) => name)
  expect(s.golive.baseline?.clusters).toEqual([])
  expect(noWork(s)).toEqual([noWorkOf(
    `${one}, ${two} and ${three} were set up for Data center and have no work now. If Data center's ` +
    `devices still send flow to them, point them at your setup's flow machines. ${DC_TRAPS}`.trimEnd())])
})

test("and the sentence is kept once the cluster is removed", () => {
  const s = removed(dcAddedLiveMovedBack(), 'data-center')
  const names = s.machines.slice(-6).map(({ name }) => name)
  expect(noWork(s)).toEqual([noWorkOf(
    `${names.slice(0, 5).join(', ')} and ${names[5]} were set up for Data center, which no longer exists. ` +
    "Point the devices it had at your setup's flow machines, and their SNMP traps at your setup's trap " +
    'address, 10.20.0.23 UDP 162.')])
})

test("a cluster that was in the baseline with flow No and moved it on and back says it too", () => {
  // West said No to flow when monitoring started, turns it on at 4,000 after go live, its 1 SNMP polling and
  // 3 flow machines join, and it turns flow off again. Traps are off, so they have nothing to say.
  let s = withClustersLive()
  s = applyLiveMonitor(setClusterFlowRate(setClusterFlow(s, 'west', true), 'west', '4000'))
  for (let i = 0; i < 4; i++) s = joinMachine(s, { clusters: ['west'] })
  const [one, two, three] = settle(s).machines.slice(-3).map(({ name }) => name)
  const back = settle(applyLiveMonitor(setClusterFlow(settle(s), 'west', false)))
  expect(noWork(back).map(({ text }) => text)).toEqual([
    `${one}, ${two} and ${three} were set up for West and have no work now. If West's devices still send ` +
    "flow to them, point them at your setup's flow machines.",
  ])
})

test("a kind the cluster's machines never held is not said, though the cluster said Yes to it", () => {
  // The setup collected no flow when monitoring started, so Data center's Yes to flow gave it no flow
  // machine. A save that turns the setup's flow on and Data center's off moves nothing of Data center's.
  let s = withDataCenter({ flow: false })
  const [dc] = clusterPlans(s)
  expect(dc.flowMachines).toBe(0)
  for (let i = 0; i < dc.machines + dc.syslogMachines + 1; i++) s = joinMachine(s, { clusters: ['data-center'] })
  s = settle(startRoles(settle(s)))
  const spare = lastMachine(s).name
  expect(roleOf(s, spare)).toBeNull()
  s = setClusterFlow(setFlowRate(setFlow(s, true), '8000'), 'data-center', false)
  expect(noWork(settle(applyLiveMonitor(s))).map(({ text }) => text)).toEqual([
    `${spare} was set up for Data center and has no work now.`,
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
// list and isn't polling, so it is not the address the problem names. The words differ with the place
// the machine stands in at (C11, below): at a cluster's place it stands in, as while it waits; at a
// setup machine's place it took over.
const TOOK_OVER = "which took over a failed machine's place"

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
    // The same devices, listed the same way, whichever place it stands in at.
    expect(refusing(standing), name).toEqual([
      { ...before, text: expect.stringMatching(/^12 devices in Data center don't accept SNMP/) },
    ])
    expect(problems(standing).filter(({ accessList }) => accessList), name).toEqual(refusing(standing))
  }
})

// C11 (07's phase end, m1): "stands in" is said of a failover machine that waits or stands in at a
// cluster's place. A machine that took a failed setup machine's place took over, and the problem says so.
test("a failover machine that stands in at a cluster's place or waits keeps the problem's words", () => {
  const waiting = refuseFailoverSample(dcLive())
  const [before] = refusing(waiting)
  expect(before.text).toBe(
    `12 devices in Data center don't accept SNMP from the failover machine (10.21.0.24). ` +
    'Add it to their access lists, or they go unpolled while it stands in.')
  const standing = refuseFailoverSample(failMachine(dcLive(), clusterMachines(waiting, 'data-center')[0]))
  const [takeover] = standing.recovery.takeovers
  expect(placeClusters(standing, takeover.role, takeover.slot)).toEqual(['data-center'])
  expect(refusing(standing)).toEqual([before])
})

test("a failover machine that took over a failed setup machine's place says it took over", () => {
  const dc = dcLive()
  const failed = dc.fleet.roles.snmp[0]
  const s = refuseFailoverSample(failMachine(dc, failed))
  expect(s.recovery.takeovers).toMatchObject([{ failed, by: nameOf(24), role: 'snmp', slot: 0 }])
  expect(placeClusters(s, 'snmp', 0)).toEqual([])
  expect(refusing(s).map(({ text }) => text)).toEqual([
    `12 devices in Data center don't accept SNMP from the failover machine (10.21.0.24), ${TOOK_OVER}. ` +
    "Add it to their access lists, or it can't poll them.",
  ])
})

test('one device that refuses a machine that took over is said in the singular', () => {
  const s0 = failMachine(dcLive(), dcLive().fleet.roles.snmp[0])
  const [device0] = loadsInCluster(s0, 'data-center').filter(({ mode }) => mode === 'snmp')
  const s = withEvents(s0, { refuseFailover: [device0.device.id] })
  expect(refusing(s).map(({ text }) => text)).toEqual([
    `1 device in Data center doesn't accept SNMP from the failover machine (10.21.0.24), ${TOOK_OVER}. ` +
    "Add the machine to its access list, or the machine can't poll it.",
  ])
})

test("with no cluster in force the machine that took over is said without a place", () => {
  // The presenter's fleet: -23 is its failover machine, and -01 polls SNMP at a setup place.
  const s = refuseFailoverSample(failMachine(startedFleet(), ONE))
  expect(s.recovery.takeovers).toMatchObject([{ failed: ONE, by: FAILOVER }])
  expect(refusing(s).map(({ text }) => text)).toEqual([
    `${REFUSING} devices don't accept SNMP from the failover machine (10.21.0.23), ${TOOK_OVER}. ` +
    "Add it to their access lists, or it can't poll them.",
  ])
})

// A cluster removed after go live (spec §4, "Editing later", 09 Task 2): the machines named only for
// it hold no role, and the Overview names them with the setup's own command, as it does the machines
// that have no work (noWork, above). The fixtures are Data center's setup, live (dcLive), whose machines
// are -02 to -04 (SNMP polling), -05 to -07 (flow) and -08 (syslog), and West and North, live.
const removed = (s: NetworkAgentState, id: string) => settle(removeCluster(s, id))
const DC_MACHINES = named(2, 7)

test("Data center removed names every machine it had, and where its flow, syslog and traps go", () => {
  const s = removed(dcLive(), 'data-center')
  expect(noWork(s)).toEqual([noWorkOf(
    `${DC_MACHINES.join(', ')} and ${SYSLOG_ONE} were set up for Data center, which no longer exists. ` +
    "Point the devices it had at your setup's flow and syslog machines, and their SNMP traps at " +
    "your setup's trap address, 10.20.0.23 UDP 162.")])
  // None of them holds a role, and the flow it kept is the setup's again at once.
  expect([...DC_MACHINES, SYSLOG_ONE].map((name) => roleOf(s, name))).toEqual(Array(7).fill(null))
  expect(roleLoads(s).flow).toBe(12000)
})

test("a removed cluster is said once, and the machines it had are not also said to have no work", () => {
  const s = removed(dcLive(), 'data-center')
  expect(problems(s).filter(({ text }) => text.includes('no work now'))).toEqual([])
  expect(problems(s).filter(({ text }) => text.includes('Data center'))).toHaveLength(1)
})

test("the kinds the cluster kept are the ones said, and the traps need traps in force", () => {
  // Syslog moved back and saved before the removal: Data center keeps only flow on machines of its own
  // now, and its devices may still send syslog to the machine it had for it, so both are said.
  const moved = dcMovedBack(dcLive(), ['syslog'])
  expect(noWork(removed(moved, 'data-center'))[0].text).toContain(
    "Point the devices it had at your setup's flow and syslog machines, and their SNMP traps at your setup's trap address, ")
  // An edit step 2 hasn't saved yet changes nothing of what the cluster kept.
  const unsaved = setClusterFlow(dcLive(), 'data-center', false)
  expect(noWork(removed(unsaved, 'data-center'))[0].text).toContain("at your setup's flow and syslog machines, and ")
  const noTraps = removed(applyLiveMonitor(setTraps(dcLive(), false)), 'data-center')
  expect(noWork(noTraps)[0].text).toContain("Point the devices it had at your setup's flow and syslog machines.")
  expect(noWork(noTraps)[0].text).not.toContain('traps')
})

test("a cluster that kept neither flow nor syslog has only its machines and the command to say", () => {
  const live = joinMachine(joinMachine(withClustersLive(), { clusters: ['west'] }), { clusters: ['west'] })
  const [one, two] = live.machines.slice(-2).map(({ name }) => name)
  expect(noWork(removed(live, 'west')).map(({ text }) => text)).toEqual([
    `${one} and ${two} were set up for West, which no longer exists.`,
  ])
})

test("a machine named for several removed clusters says them all, and one still named for a cluster in force is not named", () => {
  const live = joinMachine(joinMachine(withClustersLive(), { clusters: ['west', 'north'] }), { clusters: ['west', 'north'] })
  const [shared, other] = live.machines.slice(-2).map(({ name }) => name)
  const both = removed(removed(live, 'west'), 'north')
  expect(noWork(both).map(({ text }) => text)).toEqual([
    `${shared} and ${other} were set up for West and North, which no longer exist.`,
  ])
  expect([shared, other].map((name) => roleOf(both, name))).toEqual([null, null])
  // North is still in force: its machines poll for it, and nothing is said of them.
  expect(noWork(removed(live, 'west'))).toEqual([])
  expect(roleOf(removed(live, 'west'), shared)).not.toBeNull()
  // The machines named for different clusters are said apart, each with its own sentence.
  const apart = joinMachine(joinMachine(withClustersLive(), { clusters: ['west'] }), { clusters: ['north'] })
  const [west, north] = apart.machines.slice(-2).map(({ name }) => name)
  expect(noWork(removed(removed(apart, 'west'), 'north')).map(({ text }) => text)).toEqual([
    `${west} was set up for West, which no longer exists.`,
    `${north} was set up for North, which no longer exists.`,
  ])
})

test("nothing is said before monitoring has started, nor of a machine that has stopped responding", () => {
  const live = joinMachine(joinMachine(withClustersLive(), { clusters: ['west'] }), { clusters: ['west'] })
  const [one, two] = live.machines.slice(-2).map(({ name }) => name)
  expect(problems(notStarted(removed(live, 'west')))).toEqual([])
  expect(noWork(removed(failMachine(live, two), 'west')).map(({ text }) => text.split(' were')[0].split(' was')[0]))
    .toEqual([one])
})

test("the failover machine that stood in for a removed cluster's machine stands in no more", () => {
  // West's machine fails and the failover machine takes its place; West is then removed, and no place of
  // West's is left to stand in at. West's devices are the setup's now, which need one more SNMP polling
  // machine, so the machine that was given up takes that place of the setup's.
  let s = joinMachine(withClustersLive(), { clusters: ['west'] })
  while (s.fleet.roles.failover.length === 0) s = joinMachine(s)
  const [west, standIn] = [nameOf(2), settle(s).fleet.roles.failover[0]]
  const failed = failMachine(settle(s), west)
  expect(failed.recovery.takeovers).toMatchObject([{ failed: west, by: standIn }])
  const after = removed(failed, 'west')
  expect(after.recovery.takeovers).toEqual([])
  const held = roleOf(after, standIn)
  expect(held?.role).toBe('snmp')
  expect(placeClusters(after, 'snmp', held?.slot ?? -1)).toEqual([])
  expect(roleOf(after, west)).toBeNull()
  expect(noWork(after)).toEqual([])
})

// Devices moved to ping only after go live (spec §4, "Editing later"): until a Ping only machine connects
// their SNMP machines keep pinging them (pingedMeanwhile, plan.ts), and the Overview says so, with the
// setup's own command to run on the machine that takes them. The fleet is the started one, which has no
// Ping only machine, so the PDUs are moved here, after go live.
const MOVED_TEXT = (devices: string, be: string, machines: string) =>
  `${devices} moved to ping only ${be} pinged by ${machines} until a Ping only machine connects.`
const [THEIR_MACHINES, ITS_MACHINE] = ['their SNMP machines', 'its SNMP machine']
const movedProblems = (s: NetworkAgentState) =>
  problems(s).filter(({ text }) => text.includes('moved to ping only'))
// The lead above its command: it is for a new Ping only machine, and not the again-on-each-machine lead
// the problems of machines left over from a cluster have.
const movedAgent = (text: string) => ({ ...agent(text), clusters: [], lead: NEW_MACHINE_LEAD })
// The started fleet with `count` PDUs moved to ping only after go live, and the ids of those.
function movedAfterGoLive(count: number): { moved: NetworkAgentState; ids: string[] } {
  const ids = withPingOnly(up(), count).review.pingOnly
  expect(ids).toHaveLength(count)
  const moved = moveToPingOnly(up(), ids)
  expect(moved.golive.started).toBe(true)
  expect(moved.fleet.roles.ping).toEqual([])
  return { moved, ids }
}

test('58 devices moved to ping only after go live are an agent issue until a Ping only machine connects', () => {
  const { moved } = movedAfterGoLive(58)
  // After the other agent and machine issues' place in the list, with the setup's own command.
  expect(problems(moved)).toEqual([
    STORE, NO_PING,
    movedAgent(MOVED_TEXT('58 devices', 'are', THEIR_MACHINES)),
  ])
  // None before they are moved.
  expect(movedProblems(up())).toEqual([])
})

test('one device moved is said in the singular, and is pinged by the one SNMP machine whose range holds it', () => {
  const { moved } = movedAfterGoLive(1)
  expect(movedProblems(moved)).toEqual([
    movedAgent(MOVED_TEXT('1 device', 'is', ITS_MACHINE)),
  ])
  expect(movedProblems(moved)[0].text).toBe(
    '1 device moved to ping only is pinged by its SNMP machine until a Ping only machine connects.')
})

test('once a machine joins and takes the ping role the problem is gone and the 58 are on it', () => {
  const { moved, ids } = movedAfterGoLive(58)
  const joined = joinMachine(moved)
  const machine = lastMachine(joined).name
  expect(joined.fleet.roles.ping).toEqual([machine])
  expect(movedProblems(joined)).toEqual([])
  expect([...devicesPolledBy(joined, machine)].sort()).toEqual([...ids].sort())
  expect(problems(joined)).toEqual([STORE, NO_PING])
})

test('devices put back to SNMP leave the count, and the last one leaves no problem', () => {
  const { moved, ids } = movedAfterGoLive(58)
  expect(textsOf(snmpAgain(moved, ids[0]))).toContain(MOVED_TEXT('57 devices', 'are', THEIR_MACHINES))
  expect(movedProblems(ids.slice(0, 57).reduce(snmpAgain, moved))).toEqual([
    movedAgent(MOVED_TEXT('1 device', 'is', ITS_MACHINE)),
  ])
  expect(movedProblems(ids.reduce(snmpAgain, moved))).toEqual([])
})

test('nothing is said of them before monitoring has started', () => {
  const { moved } = movedAfterGoLive(58)
  expect(problems(notStarted(moved))).toEqual([])
})

// The order of the agent and machine issues (the merge of 16 into 09 and 10's lane; the spec sets none, so the
// merged order stands): the machines upgrading, the clusters waiting for their machine, the flow or syslog the
// setup's machines carry, the devices pinged meanwhile, the machines with no work, the machines whose clusters
// were removed, and last the machines that can't read a secret. One state has them all: advanced, with cred-2
// in the secret manager, West waiting for a machine, North with a spare one, Data center's flow carried, South
// removed with its machine, 58 PDUs moved to ping only, -01 upgrading, and -01 cut off from the secret.
const AGENT_KINDS: Array<[string, RegExp]> = [
  ['upgrade', /is upgrading; its/], ['waiting', /is waiting for its machine$/],
  ['carried', /flow is waiting for its machines/], ['pinged', /moved to ping only/],
  ['no work', /has no work now/], ['removed', /which no longer exists/], ['secret', /can't read /],
]
const kindOfAgent = (text: string): string => AGENT_KINDS.find(([, pattern]) => pattern.test(text))?.[0] ?? text

function everyAgentProblem(): NetworkAgentState {
  const keepSecret = (s: NetworkAgentState) =>
    replaceCredential({ ...s, mode: 'advanced' }, { id: 'cred-2', version: 'v3', secretName: SAMPLE_SECRET.name })
  let s = withClustersLive(keepSecret)
  s = joinMachine(joinMachine(s, { clusters: ['north'] }), { clusters: ['north'] })
  s = applyLiveMonitor(setClusterTargets(addCluster(s, 'South'), 'south', '10.64.8.0/22'))
  s = removeCluster(joinMachine(s, { clusters: ['south'] }), 'south')
  s = addDcLive(s, '4000')
  s = moveToPingOnly(s, withPingOnly(s, 58).review.pingOnly)
  return cutSecretAccess(upgrading(settle(s), nameOf(1)))
}

test('the agent and machine issues come in the merged order, the secret problem last', () => {
  const s = everyAgentProblem()
  expect(s.fleet.secretUnreadable).toEqual([nameOf(1)])
  const agents = problems(s).filter(({ kind }) => kind === 'agent').map(({ text }) => text)
  expect(agents.map(kindOfAgent)).toEqual(AGENT_KINDS.map(([kind]) => kind))
})
