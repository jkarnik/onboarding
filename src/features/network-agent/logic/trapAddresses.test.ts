import { beforeEach, expect, test } from 'vitest'
import { startRoles } from './containers'
import { failMachine, failureBanners, putInOtherNetwork } from './failover'
import { joinMachine } from './joining'
import { setTargetsText, setTraps } from './monitor'
import { clusterMachines, placesOf } from './places'
import { setDefault } from './polling'
import { joinReplacement, startReplacement } from './recovery'
import { addressIp } from './routing'
import {
  changeCluster, dcJoined, dcLive, lastMachine, settle, withClustersLive, withDataCenter,
} from './testStates'
import { clusterTrapAddress, trapAddress, trapAddressesHeld } from './trapAddresses'

beforeEach(() => localStorage.clear())

// The trap addresses: the setup's, and one for each cluster that keeps flow or syslog on machines of its
// own. Each is held by an SNMP polling machine and lives only while traps are in force.

test("the setup's trap address waits for an SNMP machine, and prefers one in no cluster", () => {
  const s = withClustersLive((t) => setTraps(t, true))
  expect(trapAddress(s)).toMatchObject({
    kind: 'traps', slot: 0, ip: '10.20.0.23', port: 162, address: '10.20.0.23 UDP 162',
    holder: s.fleet.roles.snmp[placesOf(s, 'snmp', null)[0]], live: true,
  })
  // With every range in a cluster the setup polls nothing of its own, so a cluster's machine holds it.
  const allInClusters = withClustersLive((t) => setTraps(setTargetsText(t, '10.64.0.0/21'), true))
  expect(trapAddress(allInClusters)).toMatchObject({ holder: null, live: false })
  const west = joinMachine(allInClusters, { clusters: ['west'] })
  expect(trapAddress(west)?.holder).toBe(clusterMachines(west, 'west')[0])
})

test('no trap address with traps off, or with nothing polled over SNMP', () => {
  expect(trapAddress(withClustersLive())).toBeNull()
  const on = withClustersLive((t) => setTraps(t, true))
  const off = setDefault(on, 'snmp', { ...on.polling.defaults.snmp, on: false })
  expect(trapAddress(off)).toBeNull()
  // The answer was kept, so turning SNMP back on has the address again, live, on the same machine.
  const back = setDefault(off, 'snmp', on.polling.defaults.snmp)
  expect(trapAddress(back)).toMatchObject({ address: '10.20.0.23 UDP 162', live: true })
  expect(trapAddress(back)?.holder).toBe(trapAddress(on)?.holder)
})

test('a cluster that keeps flow or syslog has its own trap address, on its first SNMP machine', () => {
  const s = dcJoined()
  expect(clusterTrapAddress(s, 'data-center')).toMatchObject({
    kind: 'traps', slot: 0, ip: addressIp(s, 'traps', 0, { seq: 1 }), address: '10.30.1.23 UDP 162',
    holder: clusterMachines(s, 'data-center')[0], live: true,
  })
  expect(trapAddress(s)?.ip).toBe('10.20.0.23')
  // West keeps neither, so the setup's address takes its devices' traps, and an id that is no cluster has none.
  expect(clusterTrapAddress(withClustersLive((t) => setTraps(t, true)), 'west')).toBeNull()
  expect(clusterTrapAddress(s, 'nowhere')).toBeNull()
})

test('a trap address has no holder until a machine holds it, and is not live while the holder is down', () => {
  // Data center's machines have not joined: nothing holds its address yet.
  const waiting = withDataCenter()
  expect(clusterTrapAddress(waiting, 'data-center')).toMatchObject({ holder: null, live: false })
  const s = dcJoined()
  const holder = clusterTrapAddress(s, 'data-center')!.holder!
  const down = { ...s, machines: s.machines.map((m) => (m.name === holder ? { ...m, status: 'offline' as const } : m)) }
  expect(clusterTrapAddress(down, 'data-center')).toMatchObject({ holder, live: false })
})

test("traps off, or no SNMP device, takes a cluster's trap address too", () => {
  expect(clusterTrapAddress(withDataCenter({ traps: false }), 'data-center')).toBeNull()
  const joined = dcJoined()
  const off = setDefault(joined, 'snmp', { ...joined.polling.defaults.snmp, on: false })
  expect(clusterTrapAddress(off, 'data-center')).toBeNull()
  expect(trapAddress(off)).toBeNull()
  expect(clusterTrapAddress(setDefault(off, 'snmp', joined.polling.defaults.snmp), 'data-center'))
    .toMatchObject({ address: '10.30.1.23 UDP 162', live: true })
})

test('a machine holds the trap addresses of its places, the setup\'s first', () => {
  const s = dcJoined()
  const [setupHolder, dcHolder] = [trapAddress(s)!.holder!, clusterTrapAddress(s, 'data-center')!.holder!]
  expect(trapAddressesHeld(s, setupHolder).map(({ ip }) => ip)).toEqual(['10.20.0.23'])
  expect(trapAddressesHeld(s, dcHolder).map(({ ip }) => ip)).toEqual(['10.30.1.23'])
  expect(trapAddressesHeld(s, 'no-such-machine')).toEqual([])
  expect(trapAddressesHeld(withDataCenter({ traps: false }), setupHolder)).toEqual([])
})

test("one machine holds both addresses when every range is in a cluster that keeps flow", () => {
  // The setup polls nothing of its own, so West's machine holds the setup's address and West's.
  const west = (t: Parameters<typeof setTraps>[0]) => changeCluster(
    setTraps(setTargetsText(t, '10.64.0.0/21'), true), 'west', { flow: true, flowRate: '1000' },
  )
  const s = joinMachine(withClustersLive(west), { clusters: ['west'] })
  const holder = clusterMachines(s, 'west')[0]
  expect(trapAddressesHeld(s, holder).map(({ ip }) => ip)).toEqual(['10.20.0.23', '10.30.1.23'])
})

test("a failover machine that takes a holder's place takes its trap address", () => {
  // Monitoring has started on all 23 machines of the setup and Data center's. The setup's first SNMP
  // machine fails, and the failover machine stands in at its place.
  let s = dcJoined()
  for (let i = 0; i < 22; i++) s = joinMachine(s)
  s = settle(startRoles(s))
  const failed = trapAddress(s)!.holder!
  const after = failMachine(s, failed)
  const [takeover] = after.recovery.takeovers
  expect(takeover).toMatchObject({ failed, role: 'snmp' })
  expect(trapAddress(after)).toMatchObject({ holder: takeover.by, live: true })
  expect(trapAddressesHeld(after, takeover.by).map(({ ip }) => ip)).toEqual(['10.20.0.23'])
  expect(trapAddressesHeld(after, failed)).toEqual([])
})

// With a cluster in another network than the failover machine's (putInOtherNetwork, failover.ts), the
// failover machine that stands in at the cluster's first SNMP polling place polls for it, but can't
// take its trap address: the machine that failed there keeps it, not live, until the place is handed
// back, to its replacement or to another machine set up for the cluster.
test('its trap address stays with the failed machine while the failover machine polls for it', () => {
  const s = putInOtherNetwork(dcLive(), 'data-center'), first = clusterMachines(s, 'data-center')[0]
  const failed = failMachine(s, first)
  expect(clusterTrapAddress(failed, 'data-center')).toMatchObject({ ip: '10.30.1.23', holder: first, live: false })
  expect(failureBanners(failed)[0]).toContain("but can't take over its trap address 10.30.1.23, which is in another network. Traps sent to 10.30.1.23 aren't received until")
})

test('the trap address is live again once the place is handed back', () => {
  const s = putInOtherNetwork(dcLive(), 'data-center'), [first] = clusterMachines(s, 'data-center')
  const failed = failMachine(s, first)
  const [{ by }] = failed.recovery.takeovers
  expect(trapAddressesHeld(failed, by)).toEqual([])
  expect(trapAddressesHeld(failed, first).map(({ ip }) => ip)).toEqual(['10.30.1.23'])

  const back = joinReplacement(startReplacement(failed, first))
  expect(clusterTrapAddress(back, 'data-center')).toMatchObject({ holder: first, live: true })
  const other = joinMachine(failed, { clusters: ['data-center'] })
  expect(clusterTrapAddress(other, 'data-center')).toMatchObject({ holder: lastMachine(other).name, live: true })
})
