import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { removeCluster, setClusterFlow, setClusterSyslog } from './clusterEdits'
import { CONTAINER_START_TICKS, containerStatus, machineShare, startRoles } from './containers'
import { applyLiveMonitor } from './discovery'
import {
  canFailMachine, canPutInOtherNetwork, failMachine, failureBanners, putInOtherNetwork, replacementTakes,
  workWaits,
} from './failover'
import { setupHistory } from './history'
import { addEveryMachine, joinMachine } from './joining'
import { clusterMachines } from './places'
import { joinReplacement, restoredText, setShareWithSupport, startReplacement } from './recovery'
import { raiseFlowVolume, roleCapacityAlerts } from './roleCapacity'
import { roleOf, settleRoles } from './roles'
import { addresses, clusterAddresses } from './routing'
import type { AddressInfo } from './routing'
import { advance } from './simulation'
import {
  dcFlow, dcJoined, dcLive, discovered, live, named, nameOf, pollEvery, recorded, settle,
  startedFleet, startedPingingFleet, startedWithoutFailover, withClustersLive, withFailoverMachine,
} from './testStates'
import { trapAddress } from './trapAddresses'
import { UPGRADE_TICKS, advanceUpgrade, offerUpgrade, standsInFor, upgradeAll } from './upgrade'

beforeEach(() => localStorage.clear())

// A machine of the started Acme fleet stops responding (step 8). While a failover machine is free it
// takes over the failed machine's role and slot at once, with any address the slot holds, and the
// failed machine waits at the end of the failover list. With none free, the work waits for a
// replacement. The replacement joins under the failed machine's name: after a takeover it is the new
// failover machine, and without one it takes its own work back. A failed machine that holds no slot
// had no work to move. The fleet is -01 to -12 SNMP polling, -13 to -20 flow, -21 and -22 syslog and
// -23 failover (startedFleet).

const [ONE, TWO, FIVE, EIGHT, THIRTEEN, FAILOVER] = [1, 2, 5, 8, 13, 23].map(nameOf)

// The started fleet, built on first use and shared: building it ticks through discovery and 22
// joins, and no test changes a state in place.
let built: NetworkAgentState | undefined
function up(): NetworkAgentState {
  if (built === undefined) built = startedFleet()
  return built
}

// The latest saved version of the setup and when it was saved, as the history gives them: what a
// takeover records, read here rather than written out, because the number moves whenever the
// history counts the journey's changes another way.
function latest(s: NetworkAgentState): { version: number; when: string } {
  const versions = setupHistory(s)
  const { version, when } = versions[versions.length - 1]
  return { version, when }
}

// What a banner says the work was restored from: the latest saved version, which is the figures of
// the line a replacement shows (restoredText).
function savedSetup(s: NetworkAgentState): string {
  const { version, when } = latest(s)
  return `your saved setup (version ${version}, saved ${when})`
}

// The status of a machine, by name.
const statusOf = (s: NetworkAgentState, name: string): string | undefined =>
  s.machines.find((machine) => machine.name === name)?.status

// The sentence a banner ends with when the failed machine polled devices: their online or offline
// status was unknown until the failover machine took over, or is unknown until a replacement joins.
const UNKNOWN_UNTIL = (by: string): string =>
  ` Their online or offline status was unknown until ${by} took over.`
const UNKNOWN_UNTIL_REPLACEMENT = ' Their online or offline status is unknown until a replacement joins.'

// "Replace machine" for a failed machine, and its replacement joins at once.
const replaced = (s: NetworkAgentState, name: string): NetworkAgentState =>
  joinReplacement(startReplacement(s, name))

test('a failure with a failover machine moves the work', () => {
  const s = failMachine(up(), TWO)

  // -23 takes -02's SNMP slot, and -02 waits in the failover list, offline.
  expect(s.fleet.roles.snmp[1]).toBe(FAILOVER)
  expect(s.fleet.roles.failover).toEqual([TWO])
  expect(statusOf(s, TWO)).toBe('offline')
  expect(s.recovery.failed).toEqual([TWO])
  // The work is restored from the latest saved version, the one the fleet's machines saved as they
  // joined, and the takeover keeps it.
  expect(s.recovery.takeovers).toEqual([
    { failed: TWO, by: FAILOVER, role: 'snmp', slot: 1, ...latest(s) },
  ])
  expect(failureBanners(s)).toEqual([
    'nyc-netagent-02 stopped responding. nyc-netagent-23 took over its SNMP polling (710 devices), ' +
      `restored from ${savedSetup(s)}. No re-discovery needed.${UNKNOWN_UNTIL(FAILOVER)}`,
  ])
})

// The slot, the IP and the holder of each address of a list, and whether it is live.
const held = (list: readonly AddressInfo[]) =>
  list.map(({ slot, ip, holder, live }) => ({ slot, ip, holder, live }))

test('the address goes with the work', () => {
  // -13 holds flow slot 0 and its address. -23 takes the slot and the address with it, and the
  // other flow machines keep theirs, so no device is pointed anywhere new.
  const s = failMachine(up(), THIRTEEN)

  expect(s.fleet.roles.flow[0]).toBe(FAILOVER)
  const flow = addresses(s).flow
  expect(flow[0]).toEqual({
    kind: 'flow', slot: 0, address: '10.20.0.31 UDP 9995', ip: '10.20.0.31', port: 9995,
    holder: FAILOVER, live: true,
  })
  // Slots 1 to 7 stay on -14 to -20, at 10.20.0.32 to 10.20.0.38.
  expect(held(flow.slice(1))).toEqual(named(14, 20).map((holder, i) => ({
    slot: 1 + i, ip: `10.20.0.${32 + i}`, holder, live: true,
  })))
  expect(failureBanners(s)).toEqual([
    'nyc-netagent-13 stopped responding. nyc-netagent-23 took over its flow processing ' +
      `(1,500 records a second) and its flow address 10.20.0.31, restored from ${savedSetup(s)}. ` +
      'No re-discovery needed.',
  ])
})

test("a failed syslog machine's address moves too", () => {
  // -22 holds syslog slot 1 and 10.20.0.42. -23 takes both, and -21 keeps 10.20.0.41.
  const s = failMachine(up(), nameOf(22))

  expect(held(addresses(s).syslog)).toEqual([
    { slot: 0, ip: '10.20.0.41', holder: nameOf(21), live: true },
    { slot: 1, ip: '10.20.0.42', holder: FAILOVER, live: true },
  ])
  expect(failureBanners(s)).toEqual([
    'nyc-netagent-22 stopped responding. nyc-netagent-23 took over its syslog processing ' +
      '(1,500 messages a second) and its syslog address 10.20.0.42, ' +
      `restored from ${savedSetup(s)}. No re-discovery needed.`,
  ])
})

test('without a failover machine the work waits', () => {
  // -23 has taken over -02's work, so when -01 stops responding no failover machine is free. -01
  // keeps its slot, offline, and its work and the setup's trap address it holds wait for a replacement.
  // The banners come oldest first.
  const first = failMachine(up(), TWO)
  const s = failMachine(first, ONE)

  expect(s.fleet.roles).toEqual(first.fleet.roles)
  expect(roleOf(s, ONE)).toEqual({ role: 'snmp', slot: 0 })
  expect(s.recovery.failed).toEqual([TWO, ONE])
  expect(s.recovery.takeovers).toEqual(first.recovery.takeovers)
  expect(containerStatus(s, ONE)).toBe('waiting')
  expect(failureBanners(s)).toEqual([
    failureBanners(first)[0],
    'nyc-netagent-01 stopped responding. Its SNMP polling (710 devices) and its trap address ' +
      '10.20.0.23 wait for a replacement.' + UNKNOWN_UNTIL_REPLACEMENT,
  ])
})

test("a waiting flow machine's banner names its address", () => {
  // -23 takes -02's work, so when -13 stops responding no failover machine is free: -13 keeps flow
  // slot 0 and 10.20.0.31, offline, and both wait for its replacement. The SNMP machine that holds the
  // setup's trap address names that one, as an address it holds.
  const s = failMachine(failMachine(up(), TWO), THIRTEEN)

  expect(addresses(s).flow[0]).toMatchObject({ slot: 0, ip: '10.20.0.31', holder: THIRTEEN, live: false })
  expect(failureBanners(s)[1]).toBe(
    'nyc-netagent-13 stopped responding. Its flow processing (1,500 records a second) and its flow ' +
      'address 10.20.0.31 wait for a replacement.',
  )
  expect(failureBanners(failMachine(failMachine(up(), TWO), ONE))[1]).toBe(
    'nyc-netagent-01 stopped responding. Its SNMP polling (710 devices) and its trap address ' +
      '10.20.0.23 wait for a replacement.' + UNKNOWN_UNTIL_REPLACEMENT,
  )
})

test("a waiting syslog machine's banner names its address", () => {
  // -23 takes -02's work, so when -21 stops responding no failover machine is free: -21 keeps
  // syslog slot 0 and 10.20.0.41, offline, and both wait for its replacement.
  const s = failMachine(failMachine(up(), TWO), nameOf(21))

  expect(addresses(s).syslog[0]).toMatchObject({
    slot: 0, ip: '10.20.0.41', holder: nameOf(21), live: false,
  })
  expect(failureBanners(s)[1]).toBe(
    'nyc-netagent-21 stopped responding. Its syslog processing (1,500 messages a second) and its ' +
      'syslog address 10.20.0.41 wait for a replacement.',
  )
})

test("the replacement's lead-in says what it takes", () => {
  // After -02's takeover its replacement joins as the new failover machine. A replacement for a
  // machine whose work waits takes that work over, with the address a flow or syslog slot holds.
  expect(replacementTakes(failMachine(up(), TWO), TWO)).toBe('it joins as the new failover machine.')

  const flowWaits = failMachine(failMachine(up(), TWO), THIRTEEN)
  expect(replacementTakes(flowWaits, THIRTEEN)).toBe(
    'it takes over the flow processing (1,500 records a second) waiting for it, with the flow ' +
      'address 10.20.0.31.',
  )
  const snmpWaits = failMachine(failMachine(up(), TWO), ONE)
  expect(replacementTakes(snmpWaits, ONE)).toBe(
    'it takes over the SNMP polling (710 devices) waiting for it.',
  )
})

test('the replacement becomes the new failover machine', () => {
  // After the takeover -02 is in the failover list, so when its replacement joins under its name it
  // is the failover machine, connected and standing by. -23 keeps the work it took over, the record
  // of the takeover goes with its banner, and the screen says where -02 was restored from.
  const s = replaced(failMachine(up(), TWO), TWO)

  expect(statusOf(s, TWO)).toBe('connected')
  expect(s.fleet.roles.failover).toEqual([TWO])
  expect(s.fleet.roles.snmp[1]).toBe(FAILOVER)
  expect(s.recovery.failed).toEqual([])
  expect(s.recovery.takeovers).toEqual([])
  expect(failureBanners(s)).toEqual([])
  expect(containerStatus(s, TWO)).toBe('standby')
  expect(restoredText(s)).toBe(`Restored from ${savedSetup(up())}. No re-discovery needed.`)
})

test('a replacement without a takeover takes its work back', () => {
  // -23 takes over -02's work, so -05's waits in its slot when it fails, and the next tick drops the
  // container of -05, which is down. Its replacement joins under its name, connected, in its own slot
  // again, and its container starts again. Nothing else moves, -02's takeover stands, and its banner
  // is the one left.
  const both = advance(failMachine(failMachine(up(), TWO), FIVE))
  const s = replaced(both, FIVE)

  expect(statusOf(s, FIVE)).toBe('connected')
  expect(roleOf(s, FIVE)).toEqual({ role: 'snmp', slot: 4 })
  expect(s.fleet.roles).toEqual(both.fleet.roles)
  expect(s.recovery.failed).toEqual([TWO])
  expect(s.recovery.takeovers).toEqual(both.recovery.takeovers)
  expect(containerStatus(s, FIVE)).toBe('starting')
  expect(restoredText(s)).toBe(`Restored from ${savedSetup(both)}. No re-discovery needed.`)
  expect(failureBanners(s)).toEqual([failureBanners(both)[0]])
})

test('a takeover keeps the version it was restored from', () => {
  // -23 takes over -02's work, restored from the latest saved version. Replacing -05 later saves a
  // newer version, and the banner about -02 still cites the one it was restored from.
  const taken = failMachine(up(), TWO)
  const later = replaced(advance(failMachine(taken, FIVE)), FIVE)

  expect(latest(later).version).toBeGreaterThan(latest(taken).version)
  expect(failureBanners(later)).toEqual([
    'nyc-netagent-02 stopped responding. nyc-netagent-23 took over its SNMP polling (710 devices), ' +
      `restored from ${savedSetup(taken)}. No re-discovery needed.${UNKNOWN_UNTIL(FAILOVER)}`,
  ])

  // A takeover that has no version, as a damaged one loads, cites the latest saved version.
  const takeovers = later.recovery.takeovers.map((t) => ({ ...t, version: null, when: null }))
  const unknown = { ...later, recovery: { ...later.recovery, takeovers } }
  expect(failureBanners(unknown)[0]).toContain(`, restored from ${savedSetup(later)}. `)
})

test('a failover machine that comes back takes the waiting work', () => {
  // -02 is taken over and -05's work waits. -02's replacement joins in the failover list, free, so
  // it takes -05's slot at once and -05 waits in the failover list. The one banner left is -05's,
  // taken over by -02, restored from the version the replacement is restored from: the newest saved
  // before it joined, and not the replacement's own.
  const both = failMachine(failMachine(up(), TWO), FIVE)
  const s = replaced(both, TWO)

  expect(statusOf(s, TWO)).toBe('connected')
  expect(roleOf(s, TWO)).toEqual({ role: 'snmp', slot: 4 })
  expect(s.fleet.roles.snmp[1]).toBe(FAILOVER)
  expect(s.fleet.roles.failover).toEqual([FIVE])
  expect(s.recovery.failed).toEqual([FIVE])
  expect(s.recovery.takeovers).toEqual([
    { failed: FIVE, by: TWO, role: 'snmp', slot: 4, ...latest(both) },
  ])
  expect(restoredText(s)).toBe(`Restored from ${savedSetup(both)}. No re-discovery needed.`)
  expect(failureBanners(s)).toEqual([
    'nyc-netagent-05 stopped responding. nyc-netagent-02 took over its SNMP polling (868 devices), ' +
      `restored from ${savedSetup(both)}. No re-discovery needed.${UNKNOWN_UNTIL(TWO)}`,
  ])
})

test("the failover machine's container starts again, then runs", () => {
  // -23 stood by. Taking -02's slot gives it a container of SNMP polling, which is starting for
  // CONTAINER_START_TICKS ticks, as any container is: the short gap before data goes on. -02, down,
  // runs nothing.
  let s = failMachine(up(), TWO)
  expect(containerStatus(up(), FAILOVER)).toBe('standby')
  expect(containerStatus(s, FAILOVER)).toBe('starting')
  expect(containerStatus(s, TWO)).toBe('waiting')

  for (let i = 0; i < CONTAINER_START_TICKS - 1; i++) s = advance(s)
  expect(containerStatus(s, FAILOVER)).toBe('starting')
  s = advance(s)
  expect(containerStatus(s, FAILOVER)).toBe('running')
  expect(containerStatus(s, TWO)).toBe('waiting')
})

test('a failure changes no credentials, history or Support access', () => {
  // The fleet started as the store starts it, so its history is a log from the press of Start, and
  // Support may read the saved setup. The failure, recorded as the store records every change, saves
  // no version, and step 2's credentials, the saved setup and the switch are as they were.
  const live = recorded(settle(addEveryMachine(discovered())), startRoles)
  const shared = setShareWithSupport(live, true)
  const s = recorded(shared, (x) => failMachine(x, TWO))

  expect(s.recovery.failed).toEqual([TWO])
  expect(shared.history.versions).toHaveLength(setupHistory(shared).length)
  expect(s.history).toBe(shared.history)
  expect(s.monitor).toBe(shared.monitor)
  expect(s.discovery).toBe(shared.discovery)
  expect(s.profiles).toBe(shared.profiles)
  expect(s.recovery.shareWithSupport).toBe(true)
})

test("settling never gives an offline machine a slot it didn't hold, and never fills a gap with one", () => {
  // A 24th machine joins as a second failover machine. When -02 fails the first connected one, -23,
  // takes over, and -02 goes to the end of the list, after -24, which is connected.
  const s = failMachine(joinMachine(up()), TWO)
  expect(s.fleet.roles.failover).toEqual([nameOf(24), TWO])

  // Flow needs a ninth machine. -24 is now the first failover machine, which stands in for any and
  // fills no gap, and -02 is down, so the gap waits for a machine that can do the work.
  const raised = { ...s, fleet: { ...s.fleet, flowRaised: true } }
  expect(settleRoles(raised)).toBe(raised)
  expect(settle(raised).fleet.roles).toEqual(s.fleet.roles)
})

test('the failover machine that stands in is the first connected one, though a failed one is ahead', () => {
  // -23 takes over -02's work, and -02 waits, offline, in the failover list. -24 joins after it with
  // no gap to fill, so it waits behind -02, the one failover machine that is connected.
  const s = joinMachine(failMachine(up(), TWO))
  expect(s.fleet.roles.failover).toEqual([TWO, nameOf(24)])

  // Raise flow volume: flow needs a ninth machine. -02 is first in the list but is down and could not
  // stand in, so -24 is the failover machine that does: it fills no gap and stands by, and the flow
  // slot waits for the next machine to join, as the flow alert asks.
  const raised = settle(raiseFlowVolume(s))
  expect(raised.fleet.roles).toEqual(s.fleet.roles)
  expect(containerStatus(raised, nameOf(24))).toBe('standby')
  expect(roleCapacityAlerts(raised).map(({ role }) => role)).toEqual(['flow'])

  // The next machine to join takes the flow slot, and -24 still stands by, so when -01 stops
  // responding it takes over at once.
  const grown = joinMachine(raised)
  expect(roleOf(grown, nameOf(25))).toEqual({ role: 'flow', slot: 8 })
  expect(failMachine(grown, ONE).fleet.roles.snmp[0]).toBe(nameOf(24))
})

test('an offline machine leaves its slot only when the plan drops that slot', () => {
  // -23 takes over -02's work, so -08's waits in SNMP slot 7 when it fails, and the ticks leave it
  // there.
  const s = failMachine(failMachine(up(), TWO), EIGHT)
  expect(roleOf(s, EIGHT)).toEqual({ role: 'snmp', slot: 7 })
  expect(settle(s).fleet.roles).toEqual(s.fleet.roles)

  // Polling every device every 120 s needs 6 SNMP machines and not 12. The plan drops slot 7, so -08
  // leaves it for the failover list with the machines no longer needed, and nothing of it waits.
  const slowed = advance(pollEvery(s, 120))
  expect(roleOf(slowed, EIGHT)?.role).toBe('failover')
  expect(failureBanners(slowed)).toHaveLength(2)
  expect(failureBanners(slowed)[1]).toBe('nyc-netagent-08 stopped responding. It had no work to move.')
})

test('a machine can fail once, while it is connected and monitoring runs', () => {
  const s = failMachine(up(), TWO)
  const notStarted = { ...up(), golive: { ...up().golive, started: false } }

  expect(canFailMachine(up(), TWO)).toBe(true)
  expect(canFailMachine(up(), FAILOVER)).toBe(true)
  // Failed already, no machine of that name, and before the start: the same state comes back.
  expect(canFailMachine(s, TWO)).toBe(false)
  expect(failMachine(s, TWO)).toBe(s)
  expect(canFailMachine(up(), nameOf(24))).toBe(false)
  expect(failMachine(up(), nameOf(24))).toBe(up())
  expect(canFailMachine(notStarted, TWO)).toBe(false)
  expect(failMachine(notStarted, TWO)).toBe(notStarted)
})

test('the failover machine itself fails: it had no work to move, and its replacement stands by', () => {
  // -23 holds no slot, so nothing moves and nothing waits, and its banner says so.
  const s = failMachine(up(), FAILOVER)

  expect(statusOf(s, FAILOVER)).toBe('offline')
  expect(s.fleet.roles).toEqual(up().fleet.roles)
  expect(s.recovery.takeovers).toEqual([])
  expect(failureBanners(s)).toEqual(['nyc-netagent-23 stopped responding. It had no work to move.'])

  // It was the only failover machine, so the work of -02 waits when -02 fails.
  expect(failureBanners(failMachine(s, TWO))[1]).toBe(
    'nyc-netagent-02 stopped responding. Its SNMP polling (710 devices) waits for a replacement.' +
      UNKNOWN_UNTIL_REPLACEMENT,
  )

  // Replace machine is offered for it as for any failed machine, and the replacement joins where it
  // was, as the failover machine, standing by.
  expect(startReplacement(s, FAILOVER).recovery.replacing?.name).toBe(FAILOVER)
  const back = replaced(s, FAILOVER)
  expect(statusOf(back, FAILOVER)).toBe('connected')
  expect(back.fleet.roles).toEqual(up().fleet.roles)
  expect(containerStatus(back, FAILOVER)).toBe('standby')
  expect(failureBanners(back)).toEqual([])
})

test('a machine that joins while work waits takes it at once', () => {
  // -23 takes over -02's work, so -05's waits. The next machine to join, -24, has no gap to fill, so
  // it is a failover machine, and a free one: in the same join it takes -05's slot, restored from the
  // newest version saved before it joined, and -05 waits at the end of the failover list.
  const both = failMachine(failMachine(up(), TWO), FIVE)
  const s = joinMachine(both)

  expect(roleOf(s, nameOf(24))).toEqual({ role: 'snmp', slot: 4 })
  expect(s.fleet.roles.failover).toEqual([TWO, FIVE])
  expect(s.recovery.takeovers[1]).toEqual({
    failed: FIVE, by: nameOf(24), role: 'snmp', slot: 4, ...latest(both),
  })
  expect(failureBanners(s)[1]).toBe(
    'nyc-netagent-05 stopped responding. nyc-netagent-24 took over its SNMP polling (868 devices), ' +
      `restored from ${savedSetup(both)}. No re-discovery needed.${UNKNOWN_UNTIL(nameOf(24))}`,
  )
})

test('a failover machine the plan lets go takes the waiting work in the same tick', () => {
  // -23 takes over -02's work, so -05's waits in SNMP slot 4. Polling every device every 120 s needs
  // 6 SNMP machines: slot 4 stays, and the six the plan no longer needs join the failover list after
  // -02. The tick that settles them hands -05's slot to the first of them, -07, and -05 waits at the
  // end of the list.
  const both = failMachine(failMachine(up(), TWO), FIVE)
  const slowed = advance(pollEvery(both, 120))

  expect(roleOf(slowed, nameOf(7))).toEqual({ role: 'snmp', slot: 4 })
  expect(slowed.fleet.roles.failover).toEqual([TWO, ...[8, 9, 10, 11, 12].map(nameOf), FIVE])
  expect(failureBanners(slowed)[1]).toMatch(
    /^nyc-netagent-05 stopped responding\. nyc-netagent-07 took over its SNMP polling \(/,
  )
})

// A rolling upgrade (upgrade.ts) puts the failover machine first, and then it stands in for each
// machine while it upgrades. A failover machine that is busy with the roll is not free to take
// over. This is the roll on -0n's turn: -23 has upgraded and now stands in for -0n.
function rolledTo(n: number): NetworkAgentState {
  let s = upgradeAll(offerUpgrade(up()))
  for (let i = 0; i < n * UPGRADE_TICKS; i++) s = advanceUpgrade(s)
  return s
}

test('a failure while the failover machine stands in for an upgrade waits', () => {
  // -23 stands in for -05, which is upgrading. -08 stops responding, and -23 is busy, so -08 keeps
  // its slot and its work waits, as it does with no failover machine.
  const rolling = rolledTo(5)
  expect(standsInFor(rolling)).toEqual({ by: FAILOVER, for: FIVE })
  const s = failMachine(rolling, EIGHT)
  expect(roleOf(s, EIGHT)).toEqual({ role: 'snmp', slot: 7 })
  expect(s.fleet.roles.failover).toEqual([FAILOVER])
  expect(s.recovery.takeovers).toEqual([])
  expect(failureBanners(s)).toHaveLength(1)
  expect(failureBanners(s)[0]).toMatch(
    /^nyc-netagent-08 stopped responding\. Its SNMP polling \(\d+ devices\) waits for a replacement\. Their online or offline status is unknown until a replacement joins\.$/,
  )

  // The work waits for the rest of -05's turn, with -23 standing in for it.
  let mid = s
  for (let i = 0; i < UPGRADE_TICKS - 1; i++) mid = advance(mid)
  expect(mid.upgrade).toMatchObject({ current: FIVE, ticks: UPGRADE_TICKS - 1 })
  expect(roleOf(mid, EIGHT)).toEqual({ role: 'snmp', slot: 7 })

  // At the tick that ends the turn -23 is free, and takes the work at once. The failure is not
  // covered before that, so the roll holds the next machine for that tick, and goes on after it.
  const free = advance(mid)
  expect(free.upgrade.current).toBeNull()
  expect(roleOf(free, FAILOVER)).toEqual({ role: 'snmp', slot: 7 })
  expect(roleOf(free, EIGHT)).toEqual({ role: 'failover', slot: 0 })
  expect(free.recovery.takeovers).toMatchObject([
    { failed: EIGHT, by: FAILOVER, role: 'snmp', slot: 7 },
  ])
  expect(advance(free).upgrade.current).toBe(nameOf(6))
})

test('a failover machine in its own turn of the roll is not free to take over either', () => {
  // The roll starts with -23's own turn, which needs no stand-in. A machine that is upgrading can't
  // take on work, so a failure in that turn waits too.
  const own = upgradeAll(offerUpgrade(up()))
  expect(own.upgrade.current).toBe(FAILOVER)
  expect(standsInFor(own)).toBeNull()
  const s = failMachine(own, EIGHT)
  expect(roleOf(s, EIGHT)).toEqual({ role: 'snmp', slot: 7 })
  expect(s.recovery.takeovers).toEqual([])
})

test('the machine that is upgrading stops responding: the failover machine takes over its work', () => {
  // -23 stands in for -05, which is upgrading. When -05 stops responding there is nothing left to
  // stand in for, so -23 is free and takes -05's work at once.
  const s = failMachine(rolledTo(5), FIVE)
  expect(standsInFor(s)).toBeNull()
  expect(roleOf(s, FAILOVER)).toEqual({ role: 'snmp', slot: 4 })
  expect(s.recovery.takeovers).toMatchObject([
    { failed: FIVE, by: FAILOVER, role: 'snmp', slot: 4 },
  ])
})

// A Ping only machine fails like any machine that does work. The fleet of 24 (startedPingingFleet)
// has -13 pinging the 58 devices that are only pinged and -24 as the failover machine.

const [PING, PING_FAILOVER] = [13, 24].map(nameOf)

test('the failover machine takes over a failed Ping only machine, its container and its slot', () => {
  const s = failMachine(startedPingingFleet(), PING)

  // -24 takes the slot of Ping only, and -13 waits in the failover list, offline.
  expect(s.fleet.roles.ping).toEqual([PING_FAILOVER])
  expect(s.fleet.roles.failover).toEqual([PING])
  expect(statusOf(s, PING)).toBe('offline')
  expect(s.recovery.takeovers).toEqual([
    { failed: PING, by: PING_FAILOVER, role: 'ping', slot: 0, ...latest(s) },
  ])
  expect(failureBanners(s)).toEqual([
    'nyc-netagent-13 stopped responding. nyc-netagent-24 took over its ping polling (58 devices), ' +
      `restored from ${savedSetup(s)}. No re-discovery needed.${UNKNOWN_UNTIL(PING_FAILOVER)}`,
  ])
  // The container is keyed by the slot: -24 starts its own as the slot's, and runs after the same
  // ticks as any, while the failed machine's key goes.
  expect(containerStatus(startedPingingFleet(), PING_FAILOVER)).toBe('standby')
  expect(containerStatus(s, PING_FAILOVER)).toBe('starting')
  expect(containerStatus(s, PING)).toBe('waiting')
  let now = s
  for (let i = 0; i < CONTAINER_START_TICKS; i++) now = advance(now)
  expect(containerStatus(now, PING_FAILOVER)).toBe('running')
  expect(Object.keys(now.fleet.containers)).toContain(`ping-0@${PING_FAILOVER}`)
  expect(Object.keys(now.fleet.containers)).not.toContain(`ping-0@${PING}`)
})

test('a failed Ping only machine with no failover machine free has its devices wait', () => {
  // -24 takes over -02's work, so when -13 stops responding no failover machine is free: -13 keeps its
  // slot, offline, and the 58 devices wait for a replacement, whose lead-in says what it takes.
  const s = failMachine(failMachine(startedPingingFleet(), nameOf(2)), PING)

  expect(roleOf(s, PING)).toEqual({ role: 'ping', slot: 0 })
  expect(failureBanners(s)[1]).toBe(
    'nyc-netagent-13 stopped responding. Its ping polling (58 devices) waits for a replacement.' +
      UNKNOWN_UNTIL_REPLACEMENT,
  )
  expect(replacementTakes(s, PING)).toBe('it takes over the ping polling (58 devices) waiting for it.')
  // The replacement joins under its name and takes its slot back, with no address, as the others'.
  const back = replaced(s, PING)
  expect(roleOf(back, PING)).toEqual({ role: 'ping', slot: 0 })
  expect(statusOf(back, PING)).toBe('connected')
})

test("a setup flow machine behind Data center's names the setup's address", () => {
  // Data center's 3 flow machines came first (dcJoined), so -17, the setup's first flow machine, is
  // fourth in the flow list: it holds the setup's flow slot 0 and 10.20.0.31. The setup's last
  // machine, -24, is the failover machine.
  let s = dcJoined()
  for (let i = 0; i < 16; i++) s = joinMachine(s)
  const live = settle(startRoles(s))
  const [seventeen, standIn] = [nameOf(17), nameOf(24)]
  expect(live.fleet.roles.flow.indexOf(seventeen)).toBe(3)
  expect(live.fleet.roles.failover).toEqual([standIn])
  // -24 takes over its place, and the address with it.
  const failed = failMachine(live, seventeen)
  expect(failureBanners(failed)).toEqual([
    `${seventeen} stopped responding. ${standIn} took over its flow processing ` +
      '(1,600 records a second) and its flow address 10.20.0.31, ' +
      `restored from ${savedSetup(failed)}. No re-discovery needed.`,
  ])
  // With -24 taken by -09's work, -17's work and its address wait for its replacement.
  const waits = failMachine(failMachine(live, nameOf(9)), seventeen)
  expect(failureBanners(waits)[1]).toBe(
    `${seventeen} stopped responding. Its flow processing (1,600 records a second) and its flow ` +
      'address 10.20.0.31 wait for a replacement.',
  )
  expect(replacementTakes(waits, seventeen)).toBe(
    'it takes over the flow processing (1,600 records a second) waiting for it, with the flow ' +
      'address 10.20.0.31.',
  )
})

// A failed machine's devices have no online or offline status while nobody polls them (deviceStatus,
// deviceStatus.ts), so its banner says so, in words that follow the takeover: "was unknown until the
// failover machine took over" and, with none free, "is unknown until a replacement joins". A machine
// with no devices to poll, flow and syslog among them, has no such sentence.

test('a failed SNMP machine with a failover machine: its devices were unknown until it took over', () => {
  const s = failMachine(up(), TWO)

  expect(failureBanners(s)).toEqual([
    'nyc-netagent-02 stopped responding. nyc-netagent-23 took over its SNMP polling (710 devices), ' +
      `restored from ${savedSetup(s)}. No re-discovery needed. ` +
      'Their online or offline status was unknown until nyc-netagent-23 took over.',
  ])
})

test('a failed SNMP machine with no failover machine: its devices are unknown until a replacement joins', () => {
  // The plan's 22 machines and no spare: -05's work waits for its replacement.
  const s = failMachine(startedWithoutFailover(), FIVE)

  expect(failureBanners(s)).toEqual([
    'nyc-netagent-05 stopped responding. Its SNMP polling (868 devices) waits for a replacement. ' +
      'Their online or offline status is unknown until a replacement joins.',
  ])
})

test('a failed Ping only machine says its devices were unknown too, and a flow machine has none to say', () => {
  const ping = failMachine(startedPingingFleet(), PING)
  expect(failureBanners(ping)[0]).toMatch(
    / No re-discovery needed\. Their online or offline status was unknown until nyc-netagent-24 took over\.$/,
  )
  const flow = failureBanners(failMachine(up(), THIRTEEN))[0]
  expect(flow).toMatch(/No re-discovery needed\.$/)
  expect(flow).not.toContain('status')
  expect(failureBanners(failMachine(failMachine(up(), TWO), nameOf(22)))[1]).not.toContain('status')
})

// The setup's trap address (step 6) is held by an SNMP polling machine and goes with its place, so the
// banner names it after the share, as it does a flow or syslog address (ruled 2026-12-11, Q5).

test("the failed holder of the setup's trap address: the failover machine takes it over", () => {
  const traps = live()
  const holder = trapAddress(traps)?.holder
  if (holder === null || holder === undefined) throw new Error('nobody holds the trap address')
  const failover = traps.fleet.roles.failover[0]
  const s = failMachine(traps, holder)

  expect(trapAddress(s)?.holder).toBe(failover)
  expect(failureBanners(s)).toEqual([
    `${holder} stopped responding. ${failover} took over its SNMP polling ` +
      `(${machineShare(s, failover)?.text}) and its trap address 10.20.0.23, ` +
      `restored from ${savedSetup(s)}. No re-discovery needed. ` +
      `Their online or offline status was unknown until ${failover} took over.`,
  ])
})

test("the failed holder of the setup's trap address, with no failover machine: it waits with its work", () => {
  const traps = live({ failover: false })
  const holder = trapAddress(traps)?.holder
  if (holder === null || holder === undefined) throw new Error('nobody holds the trap address')
  const s = failMachine(traps, holder)

  expect(failureBanners(s)).toEqual([
    `${holder} stopped responding. Its SNMP polling (${machineShare(s, holder)?.text}) and its ` +
      'trap address 10.20.0.23 wait for a replacement. ' +
      'Their online or offline status is unknown until a replacement joins.',
  ])
  // Another SNMP machine holds no address, so its banner has none.
  expect(failureBanners(failMachine(traps, traps.fleet.roles.snmp[1]))[0]).not.toContain('trap address')
})

// A cluster's machine, as spec §4 words it: "West's machine la-netagent-01 is down. The failover
// machine is standing in. Bring la-netagent-01 back, or set up another machine for West." It keeps
// those words, with no sentence about its devices' status, and names the address the failover machine
// takes over when the place holds one. With no failover machine free it is the waiting banner, with the
// same ending. The fixtures join West's machine, then one of no cluster, which becomes the failover
// machine (a cluster's machine never is), as 06's tests do.

// -02 is named for West, and -03, of no cluster, is the failover machine.
let westBuilt: NetworkAgentState | undefined
function westUp(): NetworkAgentState {
  if (westBuilt === undefined) {
    westBuilt = withFailoverMachine(joinMachine(joinMachine(withClustersLive(), { clusters: ['west'] })))
  }
  return westBuilt
}

test("a failed West machine: the failover machine stands in, and the banner says no more of the devices", () => {
  const s = westUp()
  const [west] = clusterMachines(s, 'west')
  const failover = s.fleet.roles.failover[0]
  const failed = failMachine(s, west)

  expect(roleOf(failed, failover)?.role).toBe('snmp')
  expect(failureBanners(failed)).toEqual([
    `West's machine ${west} is down. The failover machine is standing in. ` +
      `Bring ${west} back, or set up another machine for West.`,
  ])
  expect(failureBanners(failed)[0]).not.toContain('status')
})

test('clusters named together read "West and North\'s machine"', () => {
  const both = joinMachine(withClustersLive(), { clusters: ['west', 'north'] })
  const s = withFailoverMachine(joinMachine(both))
  const [shared] = clusterMachines(s, 'west')

  expect(failureBanners(failMachine(s, shared))).toEqual([
    `West and North's machine ${shared} is down. The failover machine is standing in. ` +
      `Bring ${shared} back, or set up another machine for West and North.`,
  ])
})

test("another machine for West and North takes the shared place, and the banner names both", () => {
  // The failover machine stands in for the machine West and North share. Another machine named for
  // both joins and takes the place (settleRoles), so the failed machine's banner says their own
  // machines have its work, with the clusters it is named for, as the banner above names them.
  const both = joinMachine(withClustersLive(), { clusters: ['west', 'north'] })
  const s = withFailoverMachine(joinMachine(both))
  const [shared] = clusterMachines(s, 'west')
  const taken = joinMachine(failMachine(s, shared), { clusters: ['west', 'north'] })

  expect(taken.recovery.takeovers).toEqual([])
  expect(failureBanners(taken)).toEqual([
    `West and North's machine ${shared} is down. Another of West and North's machines took over its work.`,
  ])
})

test('a failed West machine with no failover machine: its devices wait, and the banner says so', () => {
  const s = joinMachine(withClustersLive(), { clusters: ['west'] })
  const [west] = clusterMachines(s, 'west')

  expect(failureBanners(failMachine(s, west))).toEqual([
    `${west} stopped responding. Its SNMP polling (868 devices) waits for a replacement. ` +
      'Their online or offline status is unknown until a replacement joins. ' +
      `Bring ${west} back, or set up another machine for West.`,
  ])
})

test('a machine of no cluster has its own banner, though clusters are in force', () => {
  const s = westUp()
  const [setupMachine] = s.fleet.roles.snmp
  expect(clusterMachines(s, 'west')).not.toContain(setupMachine)
  expect(failureBanners(failMachine(s, setupMachine))[0]).toMatch(
    new RegExp(`^${setupMachine} stopped responding\\. ${s.fleet.roles.failover[0]} took over its SNMP polling`),
  )
})

// Data center keeps flow and syslog on machines of its own, each at an address of its own, and has a
// trap address of its own (dcLive: 10.30.1.23, 10.30.1.31 to .33 for flow and 10.30.1.41 for syslog).
// The failover machine takes the address with the place, and the banner names it. Built once and
// shared: building it ticks through discovery and 24 joins.

let dcBuilt: NetworkAgentState | undefined
function dc(): NetworkAgentState {
  if (dcBuilt === undefined) dcBuilt = dcLive()
  return dcBuilt
}

test("a failed Data center flow machine: the failover machine takes over its flow address", () => {
  const s = dc()
  const [flow] = dcFlow(s)
  const failed = failMachine(s, flow)

  expect(failureBanners(failed)).toEqual([
    `Data center's machine ${flow} is down. The failover machine is standing in and took over its ` +
      `flow address 10.30.1.31. Bring ${flow} back, or set up another machine for Data center.`,
  ])
})

test("a failed Data center syslog machine's banner names its syslog address", () => {
  const s = dc()
  const syslog = s.fleet.roles.syslog.find((name) => clusterMachines(s, 'data-center').includes(name))
  if (syslog === undefined) throw new Error('Data center has no syslog machine')

  expect(failureBanners(failMachine(s, syslog))).toEqual([
    `Data center's machine ${syslog} is down. The failover machine is standing in and took over its ` +
      `syslog address 10.30.1.41. Bring ${syslog} back, or set up another machine for Data center.`,
  ])
})

test("the holder of Data center's trap address: the failover machine takes that over", () => {
  const s = dc()
  const [first] = clusterMachines(s, 'data-center')
  expect(s.fleet.roles.snmp).toContain(first)

  expect(failureBanners(failMachine(s, first))).toEqual([
    `Data center's machine ${first} is down. The failover machine is standing in and took over its ` +
      `trap address 10.30.1.23. Bring ${first} back, or set up another machine for Data center.`,
  ])
})

// The failover machine that stands in can fail too (Demo: "Fail a machine" on it). It stands in no more,
// so the banner of the machine it stood in for stops saying so; the stand-in's own banner names the
// work that waits (probes D and C2 of 07's phase review).
test("a Data center flow machine's banner stops saying the failover machine stands in once it fails too", () => {
  const s = dc()
  const [flow] = dcFlow(s)
  const [standIn] = s.fleet.roles.failover
  const failed = failMachine(failMachine(s, flow), standIn)

  expect(failureBanners(failed)).toEqual([
    `Data center's machine ${flow} is down. The failover machine stood in until it stopped responding ` +
      `too. Bring ${flow} back, or set up another machine for Data center.`,
    `${standIn} stopped responding. Its flow processing (1,333 records a second) and its flow address ` +
      `10.30.1.31 wait for a replacement. Bring ${standIn} back, or set up another machine for Data center.`,
  ])
})

test("the Data center trap holder's banner stops saying the failover machine stands in once it fails too", () => {
  const s = dc()
  const [first] = clusterMachines(s, 'data-center')
  const [standIn] = s.fleet.roles.failover
  const failed = failMachine(failMachine(s, first), standIn)

  expect(failureBanners(failed)[0]).toBe(
    `Data center's machine ${first} is down. The failover machine stood in until it stopped responding ` +
      `too. Bring ${first} back, or set up another machine for Data center.`,
  )
  expect(failureBanners(failed)[1]).toContain(`${standIn} stopped responding. Its SNMP polling`)
})

test('with the failover machine failed first, a failed Data center flow machine waits with its address', () => {
  const s = dc()
  const [flow] = dcFlow(s)
  const [failover] = s.fleet.roles.failover
  const failed = failMachine(failMachine(s, failover), flow)

  expect(failureBanners(failed)[1]).toBe(
    `${flow} stopped responding. Its flow processing (1,333 records a second) and its flow address ` +
      `10.30.1.31 wait for a replacement. Bring ${flow} back, or set up another machine for Data center.`,
  )
})

// The lead-in of a cluster's replacement (Replace machine): the failover machine only stands in at
// its place, so the replacement takes back the work and the address the place holds. Once another
// machine of the cluster has taken the place, the replacement joins as one more of the cluster's,
// never as the failover machine.
test("a cluster's replacement takes its place back from the failover machine", () => {
  const s = dc()
  const [flow] = dcFlow(s)
  expect(replacementTakes(failMachine(s, flow), flow)).toBe(
    'it takes its flow processing (1,333 records a second) and its flow address 10.30.1.31 back from ' +
      'the failover machine.',
  )
  // Data center's first machine polls its first block, 10.10.0.0/21, and holds its trap address.
  const [first] = clusterMachines(s, 'data-center')
  expect(replacementTakes(failMachine(s, first), first)).toBe(
    'it takes its SNMP polling (710 devices) and its trap address 10.30.1.23 back from the failover machine.',
  )
  const taken = joinMachine(failMachine(s, flow), { clusters: ['data-center'] })
  expect(replacementTakes(taken, flow)).toBe('it joins as a machine for Data center.')
})

// The Demo's "Put a cluster in another network": the cluster's machines are in a network the failover
// machine can't take addresses of. Only a cluster in force that keeps flow or syslog on machines of its
// own has addresses to lose, and one that is already in the list is not added twice. Anything else
// gives the state back as it is, so the store skips the save. Data center keeps flow and syslog;
// West and North keep neither (withClustersLive).
test('Data center can be put in another network, once', () => {
  const s = dc()
  expect(canPutInOtherNetwork(s, 'data-center')).toBe(true)
  const put = putInOtherNetwork(s, 'data-center')
  expect(put.fleet.otherNetwork).toEqual(['data-center'])
  expect({ ...put, fleet: { ...put.fleet, otherNetwork: [] } }).toEqual(s)

  expect(canPutInOtherNetwork(put, 'data-center')).toBe(false)
  expect(putInOtherNetwork(put, 'data-center')).toBe(put)
})

test('a cluster that keeps neither flow nor syslog, or that is not in force, cannot be put there', () => {
  const s = withClustersLive()
  expect(canPutInOtherNetwork(s, 'west')).toBe(false)
  expect(putInOtherNetwork(s, 'west')).toBe(s)
  expect(canPutInOtherNetwork(s, 'north')).toBe(false)
  expect(canPutInOtherNetwork(dc(), 'nowhere')).toBe(false)
  expect(putInOtherNetwork(dc(), 'nowhere')).toBe(dc())
})

// With Data center in another network than the failover machine's, the failover machine can't take
// over its addresses. A flow or syslog place there is never taken over: the failed machine keeps it
// and its address, its work waits until it's back or replaced, and the failover machine stays free for
// any other machine. Its SNMP polling places are taken over as before, but its trap address stays with
// the machine that held it (clusterTrapAddress, trapAddresses.test.ts). Each banner ends with the
// cluster's command, as any cluster's does.
test("a Data center flow machine in another network keeps its place, and its flow isn't received", () => {
  const s = putInOtherNetwork(dcLive(), 'data-center'), [f0] = dcFlow(s), standIn = s.fleet.roles.failover[0]
  const failed = failMachine(s, f0)
  expect(failed.recovery.takeovers).toEqual([])
  expect(clusterAddresses(failed, 'data-center').flow[0]).toMatchObject({ ip: '10.30.1.31', holder: f0, live: false })
  expect(failureBanners(failed)).toEqual([`Data center's machine ${f0} is down, and the failover machine can't take over its flow address 10.30.1.31, which is in another network. Flow sent to 10.30.1.31 isn't received until ${f0} is back or replaced. Bring ${f0} back, or set up another machine for Data center.`])
  const other = addresses(failed).flow[0].holder!
  expect(failMachine(failed, other).recovery.takeovers.map((t) => t.by)).toEqual([standIn])
})

// The shared Data center (dc), put in another network.
const away = (): NetworkAgentState => putInOtherNetwork(dc(), 'data-center')

test("a Data center syslog machine in another network keeps its place too, and its syslog isn't received", () => {
  const s = away()
  const syslog = clusterAddresses(s, 'data-center').syslog[0].holder!
  const failed = failMachine(s, syslog)

  expect(failed.recovery.takeovers).toEqual([])
  expect(failureBanners(failed)).toEqual([
    `Data center's machine ${syslog} is down, and the failover machine can't take over its syslog address ` +
      `10.30.1.41, which is in another network. Syslog sent to 10.30.1.41 isn't received until ${syslog} ` +
      `is back or replaced. Bring ${syslog} back, or set up another machine for Data center.`,
  ])
})

test("the holder of Data center's trap address in another network: the failover machine stands in without it", () => {
  const s = away()
  const [first] = clusterMachines(s, 'data-center')
  const failed = failMachine(s, first)

  expect(failed.recovery.takeovers).toMatchObject([
    { failed: first, by: s.fleet.roles.failover[0], role: 'snmp' },
  ])
  expect(failureBanners(failed)).toEqual([
    `Data center's machine ${first} is down. The failover machine is standing in, but can't take over its ` +
      `trap address 10.30.1.23, which is in another network. Traps sent to 10.30.1.23 aren't received ` +
      `until ${first} is back or replaced. Bring ${first} back, or set up another machine for Data center.`,
  ])
  // Its replacement takes the place back, and the traps sent to the address are received again.
  expect(replacementTakes(failed, first)).toBe(
    'it takes its SNMP polling (710 devices) back from the failover machine and receives the traps ' +
      'sent to 10.30.1.23 again.',
  )
})

// The trap address stays with the machine that failed, so its banner keeps saying the traps aren't
// received after the failover machine that stood in has failed too.
test("the trap holder in another network keeps its traps line once the failover machine fails too", () => {
  const s = away()
  const [first] = clusterMachines(s, 'data-center')
  const [standIn] = s.fleet.roles.failover
  const failed = failMachine(failMachine(s, first), standIn)

  expect(failureBanners(failed)[0]).toBe(
    `Data center's machine ${first} is down, and the failover machine can't take over its trap address ` +
      `10.30.1.23, which is in another network. Traps sent to 10.30.1.23 aren't received until ${first} ` +
      `is back or replaced. Bring ${first} back, or set up another machine for Data center.`,
  )
})

test('Replace machine works as for any failed machine: the replacement takes its place back', () => {
  const s = away()
  const [f0] = dcFlow(s)
  const failed = failMachine(s, f0)
  expect(replacementTakes(failed, f0)).toBe(
    'it takes over the flow processing (1,333 records a second) waiting for it, with the flow address 10.30.1.31.',
  )

  const back = replaced(failed, f0)
  expect(roleOf(back, f0)).toEqual(roleOf(s, f0))
  expect(clusterAddresses(back, 'data-center').flow[0]).toMatchObject({ ip: '10.30.1.31', holder: f0, live: true })
  expect(failureBanners(back)).toEqual([])
})

// Nothing takes a cluster's id out of otherNetwork when the cluster is removed, or stops keeping flow
// and syslog on machines of its own. Such an id counts for nothing: a failure at a place the cluster
// had, which its machine holds until the roles settle, is taken over as any other, and no banner says
// "another network".
test('a cluster removed, or keeping neither flow nor syslog now, is in no other network', () => {
  const s = away(), [f0] = dcFlow(s), [standIn] = s.fleet.roles.failover
  const neither = applyLiveMonitor(
    setClusterSyslog(setClusterFlow(s, 'data-center', false), 'data-center', false),
  )
  const removed = removeCluster(s, 'data-center')

  for (const stale of [neither, removed]) {
    expect(stale.fleet.otherNetwork).toEqual(['data-center'])
    expect(clusterAddresses(stale, 'data-center')).toEqual({ flow: [], syslog: [] })
    expect(roleOf(stale, f0)).toEqual(roleOf(s, f0))
    const failed = failMachine(stale, f0)
    expect(failed.recovery.takeovers).toMatchObject([{ failed: f0, by: standIn, role: 'flow' }])
    expect(failureBanners(failed).join(' ')).not.toContain('another network')
  }
})

// Ruling Q26: a banner's "set up another machine for Data center" does what it says. A machine that
// joins for the cluster after a flow machine in another network fails takes its place in the same
// update; a spare that was there already takes it at the next tick (settleRoles, roles.test.ts).
test("a spare of Data center takes the waiting place at the tick, and the machine that was down is back with no role", () => {
  const spared = joinMachine(away(), { clusters: ['data-center'] })
  const spare = spared.machines[spared.machines.length - 1].name, [f0] = dcFlow(spared)
  const failed = failMachine(spared, f0)
  expect(workWaits(failed)).toBe(true)
  const ticked = settle(failed)
  expect(workWaits(ticked)).toBe(false)
  expect(clusterAddresses(ticked, 'data-center').flow[0]).toMatchObject({ ip: '10.30.1.31', holder: spare, live: true })
  expect(failureBanners(ticked)).toEqual([
    `Data center's machine ${f0} is down. Another of Data center's machines took over its work.`,
  ])
  expect(replacementTakes(ticked, f0)).toBe('it joins as a machine for Data center.')
  const back = replaced(ticked, f0)
  expect(roleOf(back, f0)).toBeNull()
  expect(failureBanners(back)).toEqual([])
})
