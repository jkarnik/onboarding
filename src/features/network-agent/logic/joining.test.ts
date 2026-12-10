import { beforeEach, expect, test } from 'vitest'
import { initialAccount } from '../data/initialState'
import { initialState } from '../data/networkAgentStore'
import { FIRST_MACHINE } from '../data/sampleData'
import type { Machine, NetworkAgentState } from '../types'
import { startDiscovery } from './discovery'
import { addEveryMachine, advanceJoining, joinMachine } from './joining'
import { clusterMachines } from './places'
import { MACHINE_ROLES, clusterRoleFill, roleFill, roleOf, settleRoles } from './roles'
import { startSetup } from './setup'
import { pickedSetup, startNewSetup } from './setups'
import { MACHINE_SIZE, roleNeeds, totalNeeded } from './sizing'
import {
  ACME_ROLES, MONITORING_STARTED, connectInRegion, discovered, nameOf, named, pollEvery, raised, sampleReady,
  lastMachine, withClusters, withClustersLive, withFailoverMachine,
} from './testStates'
import {
  AGENT_VERSION, UPGRADE_VERSION, advanceUpgrade, machineUpgradeStatus, machineVersion, offerUpgrade,
  standsInFor, upgradeAll,
} from './upgrade'

beforeEach(() => localStorage.clear())

// Step 6's machines joining: every machine after the first runs the same command and joins as a
// plain 1 vCPU / 1 GB host, named by its place in the order they joined, and the control plane
// gives it its role in the same update. "Add every machine the plan needs" queues the rest, and the
// ticker joins one a tick. The tests run on the presenter's sample with discovery done, whose plan
// asks for 23 machines: 12 SNMP polling, 8 flow, 2 syslog and 1 failover. It has the first machine
// (nyc-netagent-01) and no role given yet.

const namesOf = (s: NetworkAgentState): string[] => s.machines.map(({ name }) => name)

// The sample with only the first machine joined.
const first = (): NetworkAgentState => discovered()

// The state with `count` more machines joined by hand, one after another.
function grown(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = joinMachine(now)
  return now
}

// The state with a queue of this many machines still to join, as a save can hold it.
const queued = (s: NetworkAgentState, joining: number): NetworkAgentState => ({
  ...s, fleet: { ...s.fleet, joining },
})

test('the next machine is named by join order', () => {
  // The first machine is nyc-netagent-01, so the machines that join are -02, then -03.
  expect(namesOf(grown(first(), 2))).toEqual(named(1, 3))

  // A machine is named after its setup: the production one is "nyc", the lab "lab", and the rest
  // take their number. The machines that join a setup are numbered in that setup's own order.
  const lab = {
    ...first(), id: 'setup-2', machines: [{ ...FIRST_MACHINE, name: 'lab-netagent-01' }],
  }
  expect(namesOf(joinMachine(lab))).toEqual(['lab-netagent-01', 'lab-netagent-02'])
  const third = {
    ...first(), id: 'setup-3', machines: [{ ...FIRST_MACHINE, name: 's3-netagent-01' }],
  }
  expect(namesOf(grown(third, 2))).toEqual(['s3-netagent-01', 's3-netagent-02', 's3-netagent-03'])
})

// The Lab is the second setup the account starts, from Add a setup or the catalog's tile: at step 1,
// with no machine yet. Its first machine is the one the install step connects (install.ts), and the
// machines that join after it carry on from there, so the whole run reads lab-netagent-01, -02, -03.
test("the Lab's first machine is lab-netagent-01, and the machines that join after it follow", () => {
  const lab = pickedSetup(startNewSetup(startNewSetup(initialAccount())))
  const connected = connectInRegion(lab) // the Lab's own step 1 picks its region first

  expect(connected.id).toBe('setup-2')
  expect(namesOf(connected)).toEqual(['lab-netagent-01'])
  expect(namesOf(grown(connected, 2))).toEqual(['lab-netagent-01', 'lab-netagent-02', 'lab-netagent-03'])
})

test('a machine never takes a name that a machine has already', () => {
  // A save that was edited by hand can have a machine named ahead of its place. The next machine
  // skips that name, so a role and a container, which go by name, never belong to two machines.
  const odd = {
    ...first(), machines: [{ ...FIRST_MACHINE }, { ...FIRST_MACHINE, name: nameOf(3) }],
  }

  expect(namesOf(joinMachine(odd))).toEqual([nameOf(1), nameOf(3), nameOf(4)])
})

test('a joining machine is 1 vCPU / 1 GB and gets its role at once', () => {
  const joined = joinMachine(first())
  const machine = joined.machines[1]

  expect(machine).toEqual({
    name: nameOf(2), vcpu: 1, memoryGb: 1, dockerVersion: FIRST_MACHINE.dockerVersion,
    status: 'connected', clusters: [],
  })
  expect({ vcpu: machine.vcpu, memoryGb: machine.memoryGb }).toEqual(MACHINE_SIZE)
  // The machine and its role come in one update, so a role is never saved without its machine. The
  // first machine had none yet, so it takes SNMP slot 0 and the one that joined takes slot 1.
  expect(roleOf(joined, nameOf(1))).toEqual({ role: 'snmp', slot: 0 })
  expect(roleOf(joined, nameOf(2))).toEqual({ role: 'snmp', slot: 1 })
})

test('nothing joins before the first machine has connected', () => {
  // A demo whose agent has not connected has no machine for another to join beside, and no queue
  // runs: its count waits for the agent.
  const waiting = startSetup(initialState())
  const waitingQueue = queued(waiting, 3)

  expect(waiting.machines).toEqual([])
  expect(joinMachine(waiting)).toBe(waiting)
  expect(addEveryMachine(waiting)).toBe(waiting)
  expect(advanceJoining(waitingQueue)).toBe(waitingQueue)
  expect(advanceJoining(waitingQueue).fleet.joining).toBe(3)

  // Discovery done does not change that: with no machine in, "Add every machine" queues nothing.
  const bare = { ...first(), machines: [] }
  expect(addEveryMachine(bare)).toBe(bare)
})

test('a machine that joins before discovery is done joins without a role', () => {
  // What each role needs is not known until the devices are all found, so the machine joins and
  // waits for its role (settleRoles), and "Add every machine" has no number to queue.
  const idle = sampleReady()
  const joined = joinMachine(idle)
  const scanning = startDiscovery(joined)

  expect(namesOf(joined)).toEqual(named(1, 2))
  expect(MACHINE_ROLES.flatMap((role) => joined.fleet.roles[role])).toEqual([])
  expect(addEveryMachine(joined)).toBe(joined)
  expect(addEveryMachine(scanning)).toBe(scanning)
})

test('Add every machine queues what the plan still needs', () => {
  // 12 + 8 + 2 + 1 machines, and the first is in: 22 are still to join. Queueing joins none.
  const start = first()
  const asked = addEveryMachine(start)

  expect(totalNeeded(start)).toBe(23)
  expect(asked.fleet.joining).toBe(22)
  expect(asked.machines).toBe(start.machines)

  // It sets the count, and does not add to it. Pressed again it gives the state back, and after
  // two machines joined by hand it counts the 20 that are left. With every machine in, none.
  expect(addEveryMachine(asked)).toBe(asked)
  expect(addEveryMachine(grown(asked, 2)).fleet.joining).toBe(20)
  const full = grown(start, 22)
  expect(addEveryMachine(full)).toBe(full)
  expect(addEveryMachine(queued(full, 4)).fleet.joining).toBe(0)
})

test('Add every machine counts a machine more than the plan needs as none', () => {
  // A 24th machine is more than the plan asks for, and the count does not go below 0.
  const surplus = grown(first(), 23)

  expect(surplus.machines).toHaveLength(24)
  expect(addEveryMachine(surplus)).toBe(surplus)
})

test('the queue joins one machine per tick', () => {
  let s = addEveryMachine(first())
  for (let tick = 1; tick <= 22; tick++) {
    s = advanceJoining(s)
    expect(s.machines).toHaveLength(tick + 1)
    expect(s.fleet.joining).toBe(22 - tick)
    // Every machine holds a role and every role is a machine, after each tick.
    const holding = MACHINE_ROLES.flatMap((role) => s.fleet.roles[role])
    expect(holding.sort()).toEqual(namesOf(s).sort())
  }

  expect(namesOf(s)).toEqual(named(1, 23))
  expect(s.fleet.roles).toEqual(ACME_ROLES)
  expect(roleNeeds(s)).toEqual({ snmp: 12, ping: 0, flow: 8, syslog: 2, failover: 1 })
  // There is no cap: the fleet is as big as the plan says, 23 machines.
  expect(s.machines).toHaveLength(23)
  // The queue is empty, so the next tick changes nothing.
  expect(advanceJoining(s)).toBe(s)
})

test('the queue joins nothing when it is empty', () => {
  const start = first()

  expect(start.fleet.joining).toBe(0)
  expect(advanceJoining(start)).toBe(start)
})

test('the next machine to join after flow is raised is the ninth flow machine', () => {
  // Flow at 15,000 records a second needs 9 flow machines and not 8. Nobody moves for it: the
  // failover machine stands in for any machine. The machine that joins takes the ninth slot.
  const full = raised(grown(first(), 22))
  const asked = addEveryMachine(full)
  const joined = advanceJoining(asked)

  expect(roleNeeds(full).flow).toBe(9)
  expect(full.fleet.roles).toEqual(ACME_ROLES)
  expect(asked.fleet.joining).toBe(1)
  expect(roleOf(joined, nameOf(24))).toEqual({ role: 'flow', slot: 8 })
  expect(joined.fleet.roles).toEqual({
    ...ACME_ROLES, flow: [...named(13, 20), nameOf(24)],
  })
  expect(joined.fleet.joining).toBe(0)
})

test('a machine that joins during an offered upgrade joins on the new version', () => {
  // The install command pulls the latest Network Agent, so once the new version is on offer a
  // machine joins on it: it is done, and has no turn in the roll. Before the offer it runs the
  // version every machine has, and the upgrade part is as it was.
  const live = { ...grown(first(), 2), ...MONITORING_STARTED }
  const before = joinMachine(live)

  expect(machineVersion(before, nameOf(4))).toBe(AGENT_VERSION)
  expect(before.upgrade).toBe(live.upgrade)

  const offered = offerUpgrade(live)
  const after = joinMachine(offered)
  expect(after.upgrade).toEqual({ ...offered.upgrade, done: [nameOf(4)] })
  expect(machineVersion(after, nameOf(4))).toBe(UPGRADE_VERSION)
  expect(machineUpgradeStatus(after, nameOf(4))).toBe('current')
  expect(machineUpgradeStatus(after, nameOf(1))).toBe('available')

  // In the middle of the roll: -01 is upgrading and -02 and -03 wait. A fourth machine joins done,
  // and the roll goes on without changing its place.
  const rolling = upgradeAll(offered)
  const mid = joinMachine(rolling)
  expect(mid.upgrade).toEqual({ ...rolling.upgrade, done: [...rolling.upgrade.done, nameOf(4)] })
  expect(machineUpgradeStatus(mid, nameOf(1))).toBe('upgrading')
  expect(machineUpgradeStatus(mid, nameOf(3))).toBe('queued')
  expect(machineUpgradeStatus(mid, nameOf(4))).toBe('current')
})

test('a machine joined by hand during the queue does not overshoot the plan', () => {
  // The queue is a target: 22 machines are to join and the plan needs 23. After five ticks three
  // more are joined by hand, so 14 are still needed, and the queue stops there and not at 17.
  let s = addEveryMachine(first())
  for (let tick = 0; tick < 5; tick++) s = advanceJoining(s)
  s = grown(s, 3)
  expect(s.machines).toHaveLength(9)
  expect(s.fleet.joining).toBe(17)

  for (let tick = 0; tick < 14; tick++) s = advanceJoining(s)
  expect(s.machines).toHaveLength(23)
  expect(s.fleet.joining).toBe(3)
  // Nothing is needed now, so the next tick joins no one and empties the queue.
  const done = advanceJoining(s)
  expect(done.machines).toBe(s.machines)
  expect(done.fleet.joining).toBe(0)
  // The fleet is exactly what the plan asks for: no extra failover machine.
  expect(done.fleet.roles).toEqual(ACME_ROLES)
  expect(advanceJoining(done)).toBe(done)
})

test('the queue is emptied once the plan needs no more machines', () => {
  const full = grown(first(), 22)
  const stale = queued(full, 4)
  const done = advanceJoining(stale)

  expect(done.fleet.joining).toBe(0)
  expect(done.machines).toBe(full.machines)
  expect(done.fleet.roles).toBe(full.fleet.roles)
})

test('a plan that shrinks during the queue shortens it', () => {
  // Polling every device every 120 s needs 6 SNMP machines and not 12: 17 machines in all. The
  // queue was 22 long, and stops at the 17.
  let s = addEveryMachine(first())
  for (let tick = 0; tick < 3; tick++) s = advanceJoining(s)
  expect(s.machines).toHaveLength(4)
  let slow = pollEvery(s, 120)
  expect(totalNeeded(slow)).toBe(17)

  for (let tick = 0; tick < 30; tick++) slow = advanceJoining(slow)
  expect(slow.machines).toHaveLength(17)
  expect(slow.fleet.joining).toBe(0)
})

test('the queue waits while discovery is not done', () => {
  // The plan is not known until the devices are all found, so what it needs can't be counted.
  const asked = addEveryMachine(first())
  const scanning = { ...asked, discovery: { ...asked.discovery, status: 'running' as const } }

  expect(scanning.fleet.joining).toBe(22)
  expect(advanceJoining(scanning)).toBe(scanning)
})

test('a machine that is offline has joined, so the queue does not call for another', () => {
  // An offline machine keeps its place and its replacement takes its name, so the plan needs no
  // 24th machine for it. With all 23 in and one down, the queue is over.
  const full = grown(first(), 22)
  const offline = (m: Machine): Machine => ({ ...m, status: 'offline' })
  const down = {
    ...full, machines: full.machines.map((m) => (m.name === nameOf(5) ? offline(m) : m)),
  }
  const done = advanceJoining(queued(down, 4))

  expect(done.machines).toBe(down.machines)
  expect(done.fleet.joining).toBe(0)
  expect(addEveryMachine(queued(down, 4)).fleet.joining).toBe(0)
})

// Machines set up for a cluster: the command with `-e NR_CLUSTERS=<id>` joins a machine named for the
// cluster, which does only its work. These run on the sample with two clusters, West and North, each
// of whose devices one SNMP polling machine of its own takes, and neither keeping flow or syslog.

test('unknown cluster ids are dropped', () => {
  const s = joinMachine(withClustersLive(), { clusters: ['west', 'mars', 'west'] })
  expect(lastMachine(s).clusters).toEqual(['west'])
  // The ids keep the order they were given in.
  const both = joinMachine(withClustersLive(), { clusters: ['north', 'west'] })
  expect(lastMachine(both).clusters).toEqual(['north', 'west'])
})

test('a machine without a cluster never takes a cluster', () => {
  const s = settleRoles(joinMachine(withClustersLive()))
  expect(lastMachine(s).clusters).toEqual([])
  expect(clusterMachines(s, 'west')).toEqual([])
})

test('the rolling upgrade takes cluster machines too, the failover machine standing in for each', () => {
  const s = upgradeAll(offerUpgrade(settleRoles(joinMachine(withClustersLive(), { clusters: ['west'] }))))
  expect(lastMachine(s).clusters).toEqual(['west'])
  expect(s.upgrade.queue).toContain(lastMachine(s).name)

  // With a failover machine, the roll starts with it, and it stands in for West's machine in turn.
  const west = joinMachine(withClustersLive(), { clusters: ['west'] })
  const name = lastMachine(west).name
  let rolling = upgradeAll(offerUpgrade(withFailoverMachine(joinMachine(west))))
  const [failover] = rolling.fleet.roles.failover
  expect(rolling.upgrade.current).toBe(failover)
  for (let tick = 0; tick < 50 && rolling.upgrade.current !== name; tick++) rolling = advanceUpgrade(rolling)
  expect(standsInFor(rolling)).toEqual({ by: failover, for: name })
})

test("Add every machine joins the setup's missing machines first, then each cluster's in order", () => {
  // The setup's own plan, failover included, less the first machine, then one for West and one for
  // North: each joins named for its cluster, so it takes that cluster's place and none of the setup's.
  const start = withClusters()
  const setup = Object.values(roleNeeds(start)).reduce((sum, n) => sum + n, 0)
  let s = addEveryMachine(start)
  expect(s.fleet.joining).toBe(setup - 1 + 2)
  expect(totalNeeded(start)).toBe(setup + 2)
  for (let tick = 0; tick < 60 && s.fleet.joining > 0; tick++) s = advanceJoining(s)

  expect(s.machines.map(({ clusters }) => clusters)).toEqual([
    ...Array.from({ length: setup }, () => []), ['west'], ['north'],
  ])
  const fill = roleFill(s)
  expect(MACHINE_ROLES.every((role) => fill[role].connected === fill[role].need)).toBe(true)
  expect(clusterRoleFill(s, 'west').snmp).toMatchObject({ need: 1, connected: 1, missing: 0 })
  expect(clusterRoleFill(s, 'north').snmp).toMatchObject({ need: 1, connected: 1, missing: 0 })
  expect(addEveryMachine(s)).toBe(s)
  expect(advanceJoining(s)).toBe(s)
})

test("a cluster's machine never counts for the setup, nor the setup's for a cluster", () => {
  // Every machine the setup needs is in, and one more machine with no cluster joins: the clusters
  // still need theirs. A machine named for West, and one more, leave North's still to join.
  let s = withClusters()
  const setup = Object.values(roleNeeds(s)).reduce((sum, n) => sum + n, 0)
  for (let i = 1; i <= setup; i++) s = joinMachine(s)
  expect(addEveryMachine(s).fleet.joining).toBe(2)
  s = joinMachine(joinMachine(s, { clusters: ['west'] }), { clusters: ['west'] })
  expect(addEveryMachine(s).fleet.joining).toBe(1)
  const last = advanceJoining(addEveryMachine(s))
  expect(lastMachine(last).clusters).toEqual(['north'])
  expect(last.fleet.joining).toBe(0)
})
