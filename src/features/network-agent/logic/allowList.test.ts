import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { allowList, machineAddress } from './allowList'
import { clusterPlans } from './clusterPlan'
import { failMachine } from './failover'
import { joinMachine } from './joining'
import { addressIp } from './routing'
import { dcJoined, discovered, nameOf, withClustersLive, withFailoverMachine, withStatus } from './testStates'

beforeEach(() => localStorage.clear())

// The addresses devices must allow: where each machine polls from. The tests run on West and North
// (`withClustersLive`, the first machine polling for the setup) and on Data center with its machines
// joined (`dcJoined`). A machine's number is its place in the order they joined, counted from 1.

// West and North, live, with a machine named for West (-02) and one of no cluster (-03) that then
// becomes the failover machine, as a machine of no cluster joined last does once the others have
// their work.
function withFailover(): NetworkAgentState {
  let s = withClustersLive()
  s = joinMachine(s, { clusters: ['west'] })
  s = joinMachine(s)
  return withFailoverMachine(s)
}

// The addresses of the entry with this label.
function entry(s: NetworkAgentState, label: string): string[] {
  const found = allowList(s).find((e) => e.label === label)
  if (found === undefined) throw new Error(`no entry "${label}"`)
  return found.addresses
}

test("a machine's address is 10.21.<setup's number - 1>.<its place from 1>", () => {
  const s = withFailover()
  expect(['nyc-netagent-01', 'nyc-netagent-02', 'nyc-netagent-03'].map((n) => machineAddress(s, n)))
    .toEqual(['10.21.0.1', '10.21.0.2', '10.21.0.3'])
  // The second setup's range is the next, as the receiving addresses' are.
  const second = { ...s, id: 'setup-2' }
  expect(machineAddress(second, nameOf(2))).toBe('10.21.1.2')
  // An id that doesn't read as `setup-N` is taken as the first, as addressIp does.
  expect(machineAddress({ ...s, id: 'lab' }, nameOf(2))).toBe('10.21.0.2')
})

test('a name that is no machine has no address', () => {
  expect(machineAddress(withFailover(), 'nobody')).toBe('')
})

test('a machine never polls from an address that a slot receives at', () => {
  const s = withFailover()
  for (const r of [1, 2, 3]) {
    const setup = { ...s, id: `setup-${r}` }
    const receiving = new Set<string>()
    for (const kind of ['flow', 'syslog', 'traps'] as const) {
      for (let slot = 0; slot < 40; slot++) {
        receiving.add(addressIp(setup, kind, slot))
        for (const seq of [1, 2, 3]) receiving.add(addressIp(setup, kind, slot, { seq }))
      }
    }
    for (const { name } of setup.machines) expect(receiving.has(machineAddress(setup, name))).toBe(false)
  }
})

test("each cluster lists its machines and the failover machine, and devices in no cluster the machines of none", () => {
  const s = withFailover()
  // -01 polls for the setup, -02 is named for West, and -03, of no cluster, is the failover machine.
  expect(s.fleet.roles.failover).toEqual([nameOf(3)])
  expect(allowList(s)).toEqual([
    { label: 'Devices in West', addresses: ['10.21.0.2', '10.21.0.3'] },
    { label: 'Devices in North', addresses: ['10.21.0.3'] },
    { label: 'Devices in no cluster', addresses: ['10.21.0.1', '10.21.0.3'] },
  ])
})

test("a cluster's entry lists every machine named for it, whatever its role", () => {
  const s = dcJoined()
  const [dc] = clusterPlans(s)
  expect(dc.flowMachines).toBe(3)
  expect(dc.syslogMachines).toBe(1)
  // The flow and syslog machines poll nothing now, but roles change as the plan does.
  expect(s.fleet.roles.flow).toHaveLength(3)
  expect(s.fleet.roles.syslog).toHaveLength(1)
  const addresses = entry(s, 'Devices in Data center')
  expect(addresses).toHaveLength(dc.machines + 4)
  // -01 is the setup's, and Data center's machines are the k + 4 that joined after it.
  expect(addresses).toEqual(Array.from({ length: dc.machines + 4 }, (_, i) => `10.21.0.${i + 2}`))
  expect(entry(s, 'Devices in no cluster')).toEqual(['10.21.0.1'])
})

test("devices in no cluster come last, and every address is in the setup's machine range", () => {
  for (const s of [withFailover(), dcJoined()]) {
    const entries = allowList(s)
    expect(entries[entries.length - 1].label).toBe('Devices in no cluster')
    for (const { addresses } of entries) {
      for (const address of addresses) expect(address).toMatch(/^10\.21\.0\.\d+$/)
    }
  }
})

test("a machine that has joined stays listed while it is down, and the entry grows as machines join", () => {
  const joined = withFailover()
  // Down, a machine is still on every list that names it: it comes back, or its replacement takes its address.
  const down = withStatus(joined, 2, 'offline')
  expect(entry(down, 'Devices in West')).toEqual(['10.21.0.2', '10.21.0.3'])
  expect(entry(withStatus(down, 2, 'connected'), 'Devices in West')).toEqual(['10.21.0.2', '10.21.0.3'])
  // The failover machine, down, is in every entry all the same.
  const noFailover = withStatus(joined, 3, 'offline')
  expect(entry(noFailover, 'Devices in West')).toEqual(['10.21.0.2', '10.21.0.3'])
  expect(entry(noFailover, 'Devices in North')).toEqual(['10.21.0.3'])
  expect(entry(noFailover, 'Devices in no cluster')).toEqual(['10.21.0.1', '10.21.0.3'])
  // A machine that has not joined is not listed, and the entry grows as it joins.
  const before = withClustersLive()
  expect(entry(before, 'Devices in West')).toEqual([])
  expect(entry(joinMachine(before, { clusters: ['west'] }), 'Devices in West')).toEqual(['10.21.0.2'])
})

test('a cluster no machine has joined for has an entry with no address', () => {
  const s = withClustersLive()
  expect(allowList(s)).toEqual([
    { label: 'Devices in West', addresses: [] },
    { label: 'Devices in North', addresses: [] },
    { label: 'Devices in no cluster', addresses: ['10.21.0.1'] },
  ])
})

test('a setup with no cluster has one entry, "All devices", with the failover machine in it', () => {
  const s = withFailoverMachine(joinMachine(joinMachine(discovered())))
  expect(allowList(s)).toEqual([
    { label: 'All devices', addresses: ['10.21.0.1', '10.21.0.2', '10.21.0.3'] },
  ])
})

test('the entry of devices in no cluster is named so only while a cluster is in force', () => {
  expect(allowList(discovered()).map(({ label }) => label)).toEqual(['All devices'])
  expect(allowList(withClustersLive()).map(({ label }) => label)).toEqual([
    'Devices in West', 'Devices in North', 'Devices in no cluster',
  ])
})

test('a failover machine named for a cluster is in every entry, and entries keep the order of joining', () => {
  // -02 joins first, as the failover machine, and -03 is named for West after it.
  const s = joinMachine(withFailoverMachine(joinMachine(withClustersLive())), { clusters: ['west'] })
  expect(s.fleet.roles.failover).toEqual([nameOf(2)])
  expect(entry(s, 'Devices in West')).toEqual(['10.21.0.2', '10.21.0.3'])
  expect(entry(s, 'Devices in North')).toEqual(['10.21.0.2'])
  expect(entry(s, 'Devices in no cluster')).toEqual(['10.21.0.1', '10.21.0.2'])

  // Named for West, the failover machine is in the entry of devices in no cluster all the same.
  const named = joinMachine(withClustersLive(), { clusters: ['west'] })
  const failover = withFailoverMachine(named)
  expect(entry(failover, 'Devices in West')).toEqual(['10.21.0.2'])
  expect(entry(failover, 'Devices in North')).toEqual(['10.21.0.2'])
  expect(entry(failover, 'Devices in no cluster')).toEqual(['10.21.0.1', '10.21.0.2'])
  expect(entry(named, 'Devices in no cluster')).toEqual(['10.21.0.1'])
})

// A machine that fails stays on the lists it was on: it comes back, or its replacement takes its name
// and so its address, and the failover machine that stands in leaves the failover list for the failed
// machine's place (takeOver, failover.ts), so the lists name it from the takeovers as well. A failed
// machine of a cluster waits in no role while the failover machine stands in, so it stays on its own
// cluster's list and is never a failover machine: it is not on the lists of other clusters.
test("the failover machine standing in, and the machine it stands in for, stay on their lists", () => {
  const s = failMachine(withFailover(), nameOf(2))
  // -03 took over -02's work, and -02, West's, waits offline in no role.
  expect(s.recovery.takeovers.map(({ failed, by }) => [failed, by])).toEqual([[nameOf(2), nameOf(3)]])
  expect(s.fleet.roles.failover).toEqual([])
  expect(s.machines.find(({ name }) => name === nameOf(2))?.status).toBe('offline')
  expect(allowList(s)).toEqual([
    { label: 'Devices in West', addresses: ['10.21.0.2', '10.21.0.3'] },
    { label: 'Devices in North', addresses: ['10.21.0.3'] },
    { label: 'Devices in no cluster', addresses: ['10.21.0.1', '10.21.0.3'] },
  ])
})

test("a setup machine that fails stays on the list of devices in no cluster, and the failover machine is in it", () => {
  const s = failMachine(withFailover(), nameOf(1))
  expect(s.recovery.takeovers.map(({ failed, by }) => [failed, by])).toEqual([[nameOf(1), nameOf(3)]])
  expect(entry(s, 'Devices in no cluster')).toEqual(['10.21.0.1', '10.21.0.3'])
  expect(entry(s, 'Devices in West')).toEqual(['10.21.0.1', '10.21.0.2', '10.21.0.3'])
  expect(entry(s, 'Devices in North')).toEqual(['10.21.0.1', '10.21.0.3'])
})

test("a machine that fails with no failover machine free keeps its place on its cluster's list", () => {
  const joined = joinMachine(withClustersLive(), { clusters: ['west'] })
  const s = failMachine(joined, nameOf(2))
  expect(s.recovery.failed).toEqual([nameOf(2)])
  expect(s.recovery.takeovers).toEqual([])
  expect(entry(s, 'Devices in West')).toEqual(['10.21.0.2'])
  expect(entry(s, 'Devices in North')).toEqual([])
  expect(entry(s, 'Devices in no cluster')).toEqual(['10.21.0.1'])
})
