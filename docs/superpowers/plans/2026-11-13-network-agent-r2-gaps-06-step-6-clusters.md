# Revision 2 additions, phase 06: Step 6 with clusters — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step 6 plans and connects machines per cluster: SNMP polling, flow and syslog rows and a
command per cluster, cluster machines that do only their clusters' work (shared for SNMP polling,
or split, as the spec says), cards by role and cluster, each cluster's diagrams, the trap addresses
on SNMP machines' cards, and the addresses devices must allow.

**Architecture:** A new `logic/clusterPlan.ts` packs each cluster's devices like revision 2's
collector plan (`logic/plan.ts`) and sizes the flow and syslog it keeps; a new leaf `logic/places.ts`
says whose each place in a role's list is; `logic/sizing.ts`, `logic/roles.ts`, `logic/joining.ts`,
`logic/containers.ts` and phase 12's `logic/routing.ts` learn cluster machines; new
`logic/machineGroups.ts` (which 08c's setup summary reads), `logic/trapAddresses.ts` and
`logic/allowList.ts`; screens in `setup/StepGoLive.tsx` and `golive/`.
Runs in this checkout after 04 and 05 are merged. Model: opus for Tasks 2, 2b and 3.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §4 (Machines for a
cluster, Sharing and splitting), §6, §8, §9 (Clusters, Step 6), §11, §12, §13 items 25–27; revision
2's spec §5 rule 3 and §6 step 6. **Index:** `2026-11-13-network-agent-r2-gaps-00-index.md`. Paths
are under `src/features/network-agent/`.

**Amended 2026-12-09:** a cluster can keep its flow and syslog on machines of its own, and one that
keeps either has a trap address of its own (spec header note; §4 Machines for a cluster, Sharing and
splitting; §6; §8; §11; §12; §13 items 25–27 and the 2026-12-09 my calls; revision 2 §5 rule 3, §6
step 6). A cluster's machines take its SNMP polling, flow and syslog in that order and never
failover; sharing is for SNMP polling only (Tasks 2, 3). The plan gets a Flow and a Syslog row per
cluster that keeps them and one for the rest (Task 1). Every flow, syslog and trap address comes from
phase 12's `addressIp`, with the setup's places and each cluster's counted apart (Tasks 2b, 6). Step 6
shows each cluster's diagrams, its cards with "Point Data center's devices here" and its own trap
address (Tasks 5, 5b, 6). The machines' own addresses move to `10.21.<r>.<n>`, so none matches a
receiving address, and a cluster's list to allow covers all its machines (Task 7). The notes follow
(Task 8). The setup summary's Machines lines go by the same groups, with each group's address span,
from `machineGroups` (Task 4b, plan 08's request). Builds on phase 12 (`addressIp`, `AddressInfo`,
`addresses`, `addressOfMachine`, `addressSpan`, its wording) and the amended 01, 03 and 05
(`Cluster.seq`, `flow`, `flowRate`, `syslog`, `syslogRate`, `clustersInForce`, `keptVolume`,
`volumeLeft` in `logic/sizing.ts`, `saveCluster` and the cluster setters in `logic/clusterEdits.ts`).
Tasks 1–8 amended; Tasks 2b, 4b and 5b added. In every text of this plan, a cluster's name with
"'s" is `possessive(name)` (01 Task 8, `logic/clusters.ts`): "Data center's", but "Stores'" for a
name ending in s, as the spec writes "West stores' machine".
**Ruled 2026-12-09 after phase 12's reviews:** past a kind's tenth slot a cluster's addresses go on in a
block per kind — flow slot i ≥ 10 at `10.<30 + r>.<100 + seq>.<i − 9>`, syslog at
`10.<30 + r>.<200 + seq>.<i − 9>` — so no two ever match; Task 2b extends `addressIp` (logic/routing.ts)
this way, with tests at slots 9, 10 and 60, as phase 12 Task 4 did for the setup's.

Fixtures: `withClusters(before?: Change)` in this plan means the sample after discovery with two
clusters, "West" (`10.64.0.0/22`, the setup's credentials) and "North" (`10.64.4.0/22`), built with
phase 03's reducers, and `before` (testStates' `Change`) applied before discovery, so what it sets is
in force; `withClustersLive(before?)` is the same with the first machine connected and monitoring
started. `withDataCenter(monitor: Partial<MonitorState> = {})` is the sample, with traps on and
`monitor` applied to step 2, and one cluster saved with `saveCluster` before discovery: "Data center"
(`10.10.0.0/20` and `10.10.16.0/21`, seq 1, the setup's credentials, flow Yes `4000`, syslog Yes
`800`), then discovered; `dcJoined()` is `withDataCenter()` with Data center's machines joined, as
many as its plan needs, with `{ clusters: ['data-center'] }`. Task 1 adds `withClusters` and
`withDataCenter` to `logic/testStates.ts`; Task 2 adds `withClustersLive` and `dcJoined`, once
`joinMachine` takes clusters.

**Places and slots** (from 2026-12-09): a role's list in `s.fleet.roles` holds the setup's machines
and the clusters' together. An index in that list is a *place*; a *slot* is counted per owner (the
setup's own machines, or one cluster's), in the order of the places, and builds the addresses (the
index's Roles and addresses). With no clusters the two are the same, which is all revision 2 and
phase 12 knew. `roleOf`'s `slot`, `containerKey`'s and a takeover's `slot` stay the place.

---

### Task 1: The plan per cluster (amended 2026-12-09)

**Files:**
- Create: `logic/clusterPlan.ts`
- Modify: `logic/plan.ts` (the collector plan leaves cluster devices out), `logic/sizing.ts`
  (`pingOnlyCount` adds the chosen devices that answer only ping, `roleNeeds`, `totalNeeded`,
  `provisionRows`, `ProvisionRow`), `logic/load.ts` (`PER_CORE`, `FLOW_PER_MACHINE` and
  `SYSLOG_PER_MACHINE` move here), `logic/testStates.ts` (`withClusters`, `withDataCenter`)
- Test: `logic/clusterPlan.test.ts` (create), `logic/sizing.test.ts`

**Interfaces:**
- Consumes: `deviceCluster`, `clustersInForce`, `keptVolume` (01 T8, T8c), `listenersInForce`,
  `monitoredLoads`, `buildUnits`, `packUnits`, `COLLECTOR_LIMIT`, `PING_LOAD`, `pingRespondersFound`,
  and 04 Task 4b's `monitoredPingResponders(s)` (`logic/exclusions.ts`: the devices that answer only
  ping that are chosen and not excluded), which is what `pingOnlyCount` adds;
  05's `roleLoads` (flow and syslog are the setup's share, `volumeLeft`); phase 12's Machines cell
  (the count alone).
- Produces: `export interface ClusterPlan { cluster: Cluster; devices: number; load: number; machines: number; flowMachines: number; syslogMachines: number }`;
  `clusterPlans(s: NetworkAgentState): ClusterPlan[]` (over `clustersInForce(s)`, in its order; a
  cluster's ping-only devices load `PING_LOAD` here; `machines` is its packed SNMP collectors, 0 with
  no devices; `flowMachines` is 0 unless it keeps flow, else `Math.ceil(keptVolume(c, 'flow') / FLOW_PER_MACHINE)`,
  or 1 for a Yes whose volume can't be read yet, as revision 2's `dataMachines` has it; syslog alike);
  `keepsKind(s, c: Cluster, kind: DataKind): boolean` (`c[kind]` and the setup collects the kind in
  force, `listenersInForce(s)[kind]`; use 01's or 05's name if they already give this test one);
  `collectorPlan(s)` covers devices in no cluster only; `totalNeeded` adds every cluster's
  `machines + flowMachines + syslogMachines`; `roleNeeds(s).failover` is 1 when the setup's roles or
  any cluster need a machine; `ProvisionRow` gains `clusters: readonly string[]` (the ids a row is
  for, `[]` for the setup's own rows); `provisionRows` gives, when the setup has clusters, one SNMP
  polling row per cluster (label `SNMP polling · <name>`) and one `SNMP polling · Devices in no cluster`,
  each sized by revision 2's figures; when a cluster keeps flow, one `Flow · <name>` row per such
  cluster (Load its kept volume, e.g. "4,000 records a second", or `NO_VOLUME`; takes "~1,700";
  Machines its `flowMachines`, the count alone) and then `Flow · Other devices` for the rest (the
  setup's load and `roleNeeds(s).flow`); with no cluster keeping flow, revision 2's `Flow` row as
  it is; syslog alike, after flow.
- `logic/clusterPlan.ts` imports nothing from `logic/sizing.ts`, which imports it (here the totals
  and rows, in 09 the carried volume), nor from the modules that import `sizing.ts` (`roles.ts`,
  `containers.ts`, `routing.ts`), so the code keeps no import cycle; it reads places through the leaf
  `logic/places.ts` (Task 2). `PER_CORE`, `FLOW_PER_MACHINE` and `SYSLOG_PER_MACHINE` move to
  `logic/load.ts` beside `FILL`, re-exported from `logic/sizing.ts`, so no importer changes.

- [ ] **Step 1: Write the failing tests**

```ts
test('each cluster is planned on its own, and the rest as revision 2 did', () => {
  const s = withClusters()
  const [west, north] = clusterPlans(s)
  expect([west.cluster.id, west.devices, north.devices]).toEqual(['west', 868, 852])
  expect(west.machines).toBeGreaterThanOrEqual(Math.ceil(west.load / COLLECTOR_LIMIT))
  expect(collectorPlan(s).devices).toBe(9870 - 868 - 852)
})
test('a cluster too big for one machine gets as many as it needs', () => {
  const s = withClusters((t) => setClusterTargets(removeCluster(t, 'north'), 'west', '10.64.0.0/20'))
  expect(clusterPlans(s)[0].machines).toBe(Math.ceil(clusterPlans(s)[0].load / COLLECTOR_LIMIT))
})
test('the plan has a row per cluster and one for the rest', () => {
  expect(provisionRows(withClusters()).filter((r) => r.role === 'snmp').map((r) => r.label))
    .toEqual(['SNMP polling · West', 'SNMP polling · North', 'SNMP polling · Devices in no cluster'])
})
test('chosen devices that answer only ping count as ping only', () => {
  const s = skipDiscovery(startDiscovery(fillSampleMonitor(startSetup(initialState()))))
  expect(pingOnlyCount(moveToPingOnly(s, PING_RESPONDERS.map((r) => r.id)))).toBe(542)
})
test('a cluster that keeps flow and syslog gets rows of its own, and the rest a row each', () => {
  const rows = provisionRows(withDataCenter()).filter((r) => r.role === 'flow' || r.role === 'syslog')
  expect(rows.map((r) => [r.label, r.load, r.machines, r.clusters])).toEqual([
    ['Flow · Data center', '4,000 records a second', '3', ['data-center']],
    ['Flow · Other devices', '8,000 records a second', '5', []],
    ['Syslog · Data center', '800 messages a second', '1', ['data-center']],
    ['Syslog · Other devices', '2,200 messages a second', '2', []],
  ])
})
test("a cluster's flow and syslog machines count in the plan's total", () => {
  const s = withDataCenter(), [dc] = clusterPlans(s), n = roleNeeds(s)
  expect([dc.devices, dc.flowMachines, dc.syslogMachines]).toEqual([2280, 3, 1])
  expect(totalNeeded(s)).toBe(n.snmp + n.ping + n.flow + n.syslog + n.failover + dc.machines + 3 + 1)
})
test("a kind the setup doesn't collect is never kept by a cluster", () => {
  const s = withDataCenter({ syslog: false })
  expect(clusterPlans(s)[0].syslogMachines).toBe(0)
  expect(provisionRows(s).some((r) => r.role === 'syslog')).toBe(false)
})
test('with no cluster keeping flow, the flow row is revision 2\'s', () => {
  expect(provisionRows(withClusters()).filter((r) => r.role === 'flow').map((r) => r.label)).toEqual(['Flow'])
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/clusterPlan.test.ts src/features/network-agent/logic/sizing.test.ts 2>&1 | tail -n 40` — FAIL (no `clusterPlans`, no cluster rows).
- [ ] **Step 3: Implement.** The fixtures first (`withClusters`, `withDataCenter`, as the header
  says); then `clusterPlan.ts`; then the rows. Data center's devices are 2,280 (the index's sample
  facts); if the count differs, stop and report it rather than change the fixture.
- [ ] **Step 4: Run them, then the full suite:** `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40` — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the plan per cluster, with its own flow and syslog rows"`
  (ending with the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` line).

### Task 2: Cluster machines join and take only their cluster's work (amended 2026-12-09)

**Files:**
- Create: `logic/places.ts` (a leaf: it imports only `../types`)
- Modify: `logic/joining.ts` (`joinMachine` takes clusters), `logic/roles.ts` (`roleFill`,
  `clusterRoleFill`, `settleRoles`), `logic/testStates.ts` (`withClustersLive`, `dcJoined`)
- Test: `logic/places.test.ts` (create), `logic/joining.test.ts`, `logic/roles.test.ts`

**Interfaces:**
- Consumes: Task 1's `clusterPlans` (`machines`, `flowMachines`, `syslogMachines`); `clustersInForce`.
- Produces: `joinMachine(s: NetworkAgentState, options?: { clusters?: readonly string[] }): NetworkAgentState`
  (the machine's `clusters` are the ids given that `clustersInForce(s)` has, once each; unknown ids
  are dropped); a machine without clusters never counts toward a cluster. The rolling upgrade takes
  cluster machines too, the failover machine standing in for each.
  `clusterMachines(s, clusterId: string): string[]` (names, in join order).
- `logic/places.ts`: `placeClusters(s, role: MachineRole, place: number): readonly string[]`, the
  clusters a place of `s.fleet.roles[role]` works for: its machine's `clusters`; while a failover
  machine stands in there (a `recovery.takeovers` entry with that `by`, `role` and `slot`), the
  failed machine's; `[]` for the setup's own machines and for a name that is no machine.
  `placesOf(s, role, clusterId: string | null): number[]`, the places working for that cluster (its
  id among their clusters) or, with `null`, for the setup's own (no clusters), in list order: the
  owner's slot i is the i-th.
- `roleFill(s)` counts the setup's places only (the first `need` of `placesOf(s, role, null)`), so a
  cluster's machine never fills or holds a setup slot. `clusterRoleFill(s, clusterId): Record<'snmp' | 'flow' | 'syslog', RoleFill>`:
  its needs from Task 1 (`machines`, `flowMachines`, `syslogMachines`), held and connected over
  `placesOf(s, role, clusterId)`; a machine named for several clusters counts toward each one's SNMP.
- `settleRoles` (the index's "A cluster's machines do only its work"): the setup's machines settle as
  revision 2's do, over the setup's places and `roleNeeds(s)` only. A machine named for one cluster
  takes its cluster's roles in the order SNMP polling, flow, syslog: each keeps the first places it
  needs of the cluster's and gives up the rest, then fills its gaps, the lowest first, from the
  cluster's given-up machines, then its connected machines with no role, in join order. A machine
  left over holds no role until its cluster needs it (never failover, never a setup slot; 09 names
  it on the Overview). A machine named for several clusters only ever holds SNMP polling for them.
  A place a failover machine holds while it stands in for a cluster's machine stays the cluster's
  (07 Task 3b hands it back). A machine keeps its place while nothing moves it, and when no machine
  moves the same state comes back.

- [ ] **Step 1: Write the failing tests**

```ts
test('a machine named for a cluster polls it and does nothing else', () => {
  let s = joinMachine(withClustersLive(), { clusters: ['west'] })
  s = settleRoles(s)
  const name = s.machines.at(-1)!.name
  expect(clusterMachines(s, 'west')).toEqual([name])
  expect([...s.fleet.roles.ping, ...s.fleet.roles.flow, ...s.fleet.roles.syslog, ...s.fleet.roles.failover]).not.toContain(name)
})
test('a machine without a cluster never takes a cluster', () => {
  const s = settleRoles(joinMachine(withClustersLive()))
  expect(clusterMachines(s, 'west')).toEqual([])
})
test('the rolling upgrade takes cluster machines too', () => {
  const s = upgradeAll(offerUpgrade(settleRoles(joinMachine(withClustersLive(), { clusters: ['west'] }))))
  expect(s.upgrade.queue).toContain(s.machines.at(-1)!.name)
})
test('unknown cluster ids are dropped', () => {
  expect(joinMachine(withClustersLive(), { clusters: ['west', 'mars', 'west'] }).machines.at(-1)!.clusters).toEqual(['west'])
})
test("a cluster's machines take its SNMP polling, then its flow, then its syslog, and never failover", () => {
  const s = dcJoined(), k = clusterPlans(s)[0].machines
  const fill = clusterRoleFill(s, 'data-center')
  expect([fill.snmp.connected, fill.flow.connected, fill.syslog.connected]).toEqual([k, 3, 1])
  const dc = clusterMachines(s, 'data-center')
  expect(dc).toHaveLength(k + 4)
  expect(s.fleet.roles.flow).toEqual(dc.slice(k, k + 3))
  expect(s.fleet.roles.syslog).toEqual([dc[k + 3]])
  expect(s.fleet.roles.failover.some((name) => dc.includes(name))).toBe(false)
})
test("a cluster's flow machines never hold the setup's flow slots", () => {
  const s = dcJoined()
  expect(placesOf(s, 'flow', null)).toEqual([])
  expect(placesOf(s, 'flow', 'data-center')).toEqual([0, 1, 2])
  expect(roleFill(s).flow).toMatchObject({ need: 5, held: 0, missing: 5 })
})
test('one machine more than the cluster needs holds no role', () => {
  const s = joinMachine(dcJoined(), { clusters: ['data-center'] })
  expect(roleOf(s, s.machines.at(-1)!.name)).toBeNull()
  expect(settleRoles(s)).toBe(s)
})
test("a failover machine standing in keeps the place its cluster's", () => {
  const s = dcJoined(), [first] = s.fleet.roles.flow
  const stoodIn = { ...s, fleet: { ...s.fleet, roles: { ...s.fleet.roles, flow: ['stand-in', ...s.fleet.roles.flow.slice(1)] } },
    recovery: { ...s.recovery, takeovers: [{ failed: first, by: 'stand-in', role: 'flow' as const, slot: 0, version: null, when: null }] } }
  expect(placeClusters(stoodIn, 'flow', 0)).toEqual(['data-center'])
})
```

  (In the last test, `stand-in` needs no machine: `placeClusters` reads the takeover. Fit the
  takeover's fields to `RecoveryState['takeovers']` as 08a left it.)
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/places.test.ts src/features/network-agent/logic/joining.test.ts src/features/network-agent/logic/roles.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement**, reading `logic/roles.ts`'s comments on slots first. `places.ts` stays a
  leaf, so `clusterPlan.ts` (Task 1) can read places without importing `roles.ts`, which imports
  `sizing.ts`. Revision 2's settling of the setup's machines must keep passing its own tests
  unchanged: settle the setup's places as before and each cluster's apart, keeping every machine's
  place in the lists while nothing moves it.
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): machines set up for a cluster do only its work"`
  (ending with the `Co-Authored-By` line).

### Task 2b: Each place's slot, share and address (added 2026-12-09)

**Files:**
- Modify: `logic/containers.ts` (`blockAt`/`snmpShare`, `fitsNow`, `liveShare`, `machineShare`, the
  start's checks), `logic/routing.ts` (phase 12's `addresses`, `addressOfMachine`, `routing`; new
  `clusterAddresses`)
- Test: `logic/containers.test.ts`, `logic/routing.test.ts`

**Interfaces:**
- Consumes: phase 12's `addressIp(s, kind, slot, cluster)`, `AddressInfo`, `ADDRESS_PORTS`,
  `addresses`, `addressOfMachine`, `routing`; Tasks 1–2 (`clusterPlans`, `keepsKind`, `placesOf`,
  `clusterRoleFill`); `clustersInForce`, `keptVolume`.
- Produces: revision 2's slot readers count the setup's slots over the setup's places: SNMP slot k
  (the k-th of `placesOf(s, 'snmp', null)`) takes collector k (`snmpShare`, `fitsNow`), and
  `liveShare(s, kind)` is the setup's load over its held places.
  `liveShare(s, kind, clusterId: string | null = null)`: with an id, the cluster's kept volume over
  its held places of the kind (`Math.round`, as revision 2 rounds).
  `machineShare(s, name)`: a cluster's flow or syslog machine takes its cluster's live share (a
  cluster's SNMP machine's share is Task 3's).
  `addresses(s)`: phase 12's lists over the setup's places only, slot i the i-th of them.
  `clusterAddresses(s, clusterId): { flow: AddressInfo[]; syslog: AddressInfo[] }`: one per place of
  the cluster's that a machine holds within its need (`clusterRoleFill`), in slot order, built with
  `addressIp(s, kind, i, cluster)` and `ADDRESS_PORTS` as phase 12 builds the setup's; empty lists for
  a kind it doesn't keep and for an id `clustersInForce(s)` doesn't have.
  `addressOfMachine(s, name)` finds a cluster's flow or syslog address too.
  `routing(s, kind, clusterId: string | null = null)`: with an id, the cluster's diagram (its kept
  volume as the total, its machines with their addresses and live share, its missing machines, and
  `next` from its need), or null when it doesn't keep the kind.
  Whatever phase 12 made the start (`canStartRoles`) accept as a flow or syslog machine that's in,
  a cluster's counts too, and "every machine is in" (`everyMachineIn`) needs every place the
  clusters need too (SNMP polling, flow and syslog).

- [ ] **Step 1: Write the failing tests**

```ts
test("Data center's flow and syslog machines receive at its own addresses, slot by slot", () => {
  const s = dcJoined(), k = clusterPlans(s)[0].machines, dc = clusterMachines(s, 'data-center')
  const { flow, syslog } = clusterAddresses(s, 'data-center')
  expect(flow.map((a) => [a.address, a.holder])).toEqual([
    ['10.30.1.31 UDP 9995', dc[k]], ['10.30.1.32 UDP 9995', dc[k + 1]], ['10.30.1.33 UDP 9995', dc[k + 2]],
  ])
  expect(syslog.map((a) => a.address)).toEqual(['10.30.1.41 UDP 514'])
  expect(addressOfMachine(s, dc[k])?.ip).toBe('10.30.1.31')
})
test("the setup's addresses count the setup's machines only", () => {
  let s = dcJoined()
  for (let i = 0; i < 20; i++) s = joinMachine(s)
  const ips = addresses(s).flow.map((a) => a.ip)
  expect(ips[0]).toBe('10.20.0.31')
  expect(addresses(s).flow.some((a) => clusterMachines(s, 'data-center').includes(a.holder!))).toBe(false)
})
test("a cluster's flow machine takes its cluster's share", () => {
  const s = dcJoined(), k = clusterPlans(s)[0].machines
  expect(machineShare(s, clusterMachines(s, 'data-center')[k])?.text).toBe('1,333 records a second')
  expect(routing(s, 'flow', 'data-center')?.total).toBe('4,000 records a second')
  expect(routing(withClustersLive(), 'flow', 'west')).toBeNull()
})
```

  (Twenty setup machines in the second test take the setup's SNMP slots first, then its 5 flow
  slots; if the setup's SNMP polling needs more than 15, join more so its flow slots fill.)
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/containers.test.ts src/features/network-agent/logic/routing.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** Read phase 12's comments in `routing.ts` first, and build each cluster's
  addresses with its builder, never a second address rule (the index).
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): a cluster's flow and syslog machines at its own addresses"`
  (ending with the `Co-Authored-By` line).

### Task 3: Sharing, splitting and waiting (amended 2026-12-09)

**Files:**
- Modify: `logic/clusterPlan.ts` (`clusterGroups`, `clusterShares`), `logic/sizing.ts`
  (`provisionRows`, `totalNeeded`), `logic/containers.ts` (07b's `fitsNow`, `startRolesLabel`, and
  `machineShare` of a cluster's SNMP machine)
- Test: `logic/clusterPlan.test.ts`, `logic/containers.test.ts`

**Interfaces:**
- Produces: `export interface ClusterGroup { clusterIds: string[]; label: string; devices: number; load: number; machines: string[]; needs: number }`;
  `clusterGroups(s): ClusterGroup[]` (clusters that a connected machine names together form one
  group, labelled with their names joined by " + "; any other cluster is a group of its own);
  `clusterShares(s): Record<string, number>` (devices each cluster machine polls: a group's devices
  shared among its machines by capacity, a cluster split only when too big for one machine);
  `provisionRows` shows a shared group as one row, machines `"1, shared"`; the main action's "what
  fits" counts a cluster's devices only once its group has a connected machine.
- Sharing is for SNMP polling only (spec §4, my call of 2026-12-09): groups and shares are SNMP
  polling's; a machine named for several clusters only polls them, so its clusters' flow and syslog
  wait for machines named for one of them alone, and their rows and cards count those only.
  `machineShare(s, name)` of a cluster's SNMP machine is its `clusterShares` entry ("868 devices").
  `startRolesLabel`'s whole count adds the clusters' devices: "Start monitoring (9,870 devices)"
  once every machine the plan needs is in, the clusters' included (Task 2b's `everyMachineIn`).

- [ ] **Step 1: Write the failing tests**

```ts
test('two clusters named together share one machine and one row', () => {
  const s = settleRoles(joinMachine(withClustersLive(), { clusters: ['west', 'north'] }))
  expect(clusterGroups(s).map((g) => [g.label, g.machines.length])).toEqual([['West + North', 1]])
  expect(provisionRows(s).find((r) => r.label === 'SNMP polling · West + North')?.machines).toBe('1, shared')
})
test('a cluster\'s devices wait for its machine', () => {
  const s = withClustersLive()
  expect(fitsNow(s)).toBeLessThanOrEqual(9870 - 868 - 852)
  const joined = settleRoles(joinMachine(s, { clusters: ['west'] }))
  expect(fitsNow(joined) - fitsNow(s)).toBe(868)
})
test('a split cluster\'s devices are shared among its machines, none over capacity', () => {
  let s = withClustersLive((t) => setClusterTargets(removeCluster(t, 'north'), 'west', '10.64.0.0/20'))
  for (let i = 0; i < clusterPlans(s)[0].machines; i++) s = joinMachine(s, { clusters: ['west'] })
  s = settleRoles(s)
  const shares = clusterMachines(s, 'west').map((m) => clusterShares(s)[m])
  expect(shares.every((n) => n > 0)).toBe(true)
  expect(shares.reduce((a, b) => a + b, 0)).toBe(clusterPlans(s)[0].devices)
})
test('clusters named together share SNMP polling only; their flow waits for a machine of its own', () => {
  const keepFlow: Change = (t) => setClusterFlowRate(setClusterFlow(t, 'west', true), 'west', '500')
  const shared = joinMachine(withClustersLive(keepFlow), { clusters: ['west', 'north'] })
  expect(roleOf(shared, shared.machines.at(-1)!.name)?.role).toBe('snmp')
  expect(clusterRoleFill(shared, 'west').flow).toMatchObject({ need: 1, connected: 0 })
  const own = joinMachine(shared, { clusters: ['west'] })
  expect(own.fleet.roles.flow).toEqual([own.machines.at(-1)!.name])
})
test("the whole count adds the clusters' devices once every machine is in", () => {
  let s = dcJoined()
  for (let i = 0; i < 20; i++) s = joinMachine(s)
  expect(startRolesLabel(s)).toBe('Start monitoring (9,870 devices)')
})
```

  (`fitsNow` and `startRolesLabel` are 07b's, in `logic/containers.ts`. Twenty setup machines fill
  the setup's plan with failover machines to spare; join more if its SNMP polling needs more than 12.)
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/clusterPlan.test.ts src/features/network-agent/logic/containers.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): clusters share SNMP machines, split when too big, and wait for theirs"`
  (ending with the `Co-Authored-By` line).

### Task 4: A command per cluster (amended 2026-12-09)

**Files:**
- Create: `golive/ClusterCommands.tsx`
- Modify: `setup/StepGoLive.tsx`
- Test: `golive/ClusterCommands.test.tsx` (create), `setup/StepGoLive.test.tsx`

**Interfaces:**
- Consumes: `installCommand`, `commandOptions(s, clusters)` (phase 02), `clusterPlans`, `keepsKind`.
- Produces: under revision 2's command, when the setup has clusters, "Machines for clusters": per
  cluster its name, "N machine(s)" (`machines + flowMachines + syslogMachines`: every machine it
  needs, whatever its role) and its command with `-e NR_CLUSTERS=<id>` and Copy; on a small
  cluster (its load at most half of `COLLECTOR_LIMIT`) that keeps neither flow nor syslog, the line
  "Small enough to share a machine with another small cluster: name them together in one command,
  like -e NR_CLUSTERS=<id>,<other id>." (the next such small cluster's id; none when there's no
  other); on a cluster that keeps flow or syslog, the line "Run it on each of <name>'s machines. Each
  takes its role as it connects: SNMP polling, then flow, then syslog." (naming only the kinds it
  keeps: "SNMP polling, then flow." with flow alone); revision 2's heading line becomes "Run this on
  each machine for devices in no cluster." when there are clusters.

- [ ] **Step 1: Write the failing tests** — the West command contains `  -e NR_CLUSTERS=west \` and its
  Copy copies it with the whole token; both West and North (small) show the sharing line naming the
  other; with no clusters, step 6 is unchanged; for `withDataCenter()`, Data center's row says
  `${clusterPlans(s)[0].machines + 4} machines` and "Run it on each of Data center's machines. Each
  takes its role as it connects: SNMP polling, then flow, then syslog.", with no sharing line.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/golive/ClusterCommands.test.tsx src/features/network-agent/setup/StepGoLive.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 6 gives each cluster its command"`
  (ending with the `Co-Authored-By` line).

### Task 4b: The machines by group, and the setup summary's Machines lines (added 2026-12-09)

**Files:**
- Create: `logic/machineGroups.ts`
- Modify: `logic/setupSummary.ts` (08c's `roleLines` only; 08 edits other parts of this file in its
  worktree)
- Test: `logic/machineGroups.test.ts` (create), `logic/setupSummary.test.ts`

**Interfaces:**
- Consumes: Task 1's `provisionRows` (labels, `clusters`); Tasks 2–3's `placesOf`, `clusterGroups`;
  Task 2b's `addresses`, `clusterAddresses`; phase 12's `addressSpan`.
- Produces (plan 08's request): `export interface MachineGroup { role: MachineRole; label: string; clusters: readonly string[]; names: string[]; addresses: AddressInfo[] }`;
  `machineGroups(s: NetworkAgentState): MachineGroup[]`: one per provision row, in its order, with
  the row's label and clusters, `names` the machines holding the group's places in slot order (a
  machine named for several clusters once, in their shared group; failover's every machine in its
  list), and `addresses` the group's flow or syslog addresses (`[]` for other roles). 08c's
  `roleLines` reads it: a line per group with machines, `${label} · ${countOf(names.length, 'machine')}`,
  a flow or syslog line ending ` · ${addressSpan(addresses)}`: "Flow · Data center · 3 machines ·
  10.30.1.31 to 10.30.1.33 UDP 9995", "Flow · Other devices · 5 machines · 10.20.0.31 to 10.20.0.35
  UDP 9995", "SNMP polling · Stores north + Stores south · 1 machine"; with no clusters the lines are
  phase 12's. Task 5's cards take their groups from it, so the two can't disagree.

- [ ] **Step 1: Write the failing tests** — for `dcJoined()` with the setup's machines joined (as in
  Task 2b's second test), `machineGroups` gives "SNMP polling · Data center" with its `k` machines,
  "Flow · Data center" with 3 and the addresses `10.30.1.31`–`.33`, and "Flow · Other devices" with
  5; the summary's Machines lines are the three examples' forms for those groups; for two clusters
  sharing one machine, one line "SNMP polling · West + North · 1 machine".
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/machineGroups.test.ts src/features/network-agent/logic/setupSummary.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the machines by group, and the summary's lines by cluster"`
  (ending with the `Co-Authored-By` line).

### Task 5: Cards by role and cluster, and the Demo's cluster machine (amended 2026-12-09)

**Files:**
- Modify: `golive/RoleMachineCards.tsx`, `NetworkAgentDemoControls.tsx`
- Test: `golive/RoleMachineCards.test.tsx`, `NetworkAgentDemoControls.test.tsx`

**Interfaces:**
- Consumes: Task 4b's `machineGroups` (the groups and their machines, from Task 1's rows); Task 2's
  `placesOf`, `clusterRoleFill`; Task 2b's `addressOfMachine`; phase 12's card line ("holds
  10.20.0.31 UDP 9995").
- Produces: a group per provision row, its cards the places of the row's role that work for the
  row's clusters (the setup's own for `[]`). SNMP polling's: "SNMP polling · West · 0 of
  1", "SNMP polling · West + North · 1 of 1", "SNMP polling · Devices in no cluster · 1 of 1"; a
  waiting card named "SNMP polling machine for West · Waiting · needs 1 vCPU / 1 GB"; a cluster
  machine's card lists its clusters. A cluster's flow and syslog groups: "Flow · Data center · 0 of
  3", "Syslog · Data center · 0 of 1", each with the line "Point Data center's devices here" under
  its heading; each card shows its machine's address as it connects, in phase 12's card line
  ("holds 10.30.1.31 UDP 9995"); waiting cards "Flow machine for Data center · Waiting · needs 1 vCPU
  / 1 GB" (syslog alike). The setup's groups take their rows' labels ("Flow · Other devices · 0 of
  5" while a cluster keeps flow, revision 2's "Flow · 0 of 8" otherwise). The Demo's **Connect a
  cluster's machine**, with a "Cluster" choice listing each cluster still short of a machine (SNMP
  polling, flow or syslog, `clusterRoleFill`) and, when two or more small ones keep neither flow
  nor syslog, one more naming those together ("Stores north + Stores south"), joins a machine with
  those clusters; it's off when no cluster is short.

- [ ] **Step 1: Write the failing tests** — the group headings above for `withClustersLive()` plus a
  machine for West; the Demo control's choices and the machine it joins (`clusters: ['west']`); for
  `dcJoined()`, the headings `SNMP polling · Data center · ${k} of ${k}`, "Flow · Data center · 3 of
  3", "Syslog · Data center · 1 of 1" and "Flow · Other devices · 0 of 5", "Point Data center's
  devices here" twice, and the first flow card's "holds 10.30.1.31 UDP 9995"; for `withDataCenter()`
  the Demo's choice "Data center" joins a machine that takes its first SNMP polling place, and in
  `dcJoined()` the choice is gone.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/golive/RoleMachineCards.test.tsx src/features/network-agent/NetworkAgentDemoControls.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): machine cards by cluster, and the Demo connects a cluster's machine"`
  (ending with the `Co-Authored-By` line).

### Task 5b: Each cluster's diagrams in step 6 (added 2026-12-09)

**Files:**
- Create: `golive/ClusterDiagrams.tsx`
- Modify: `golive/RoutingDiagram.tsx` (an optional `clusterId`), `setup/StepGoLive.tsx`
- Test: `golive/ClusterDiagrams.test.tsx` (create), `golive/RoutingDiagram.test.tsx`

**Interfaces:**
- Consumes: Task 2b's `routing(s, kind, clusterId)`; `keepsKind`, `clustersInForce`; phase 12's
  diagram (each machine at its own address, a Copy named "Copy 10.20.0.31", its DNS-name tip).
- Produces: `RoutingDiagram({ kind, clusterId }: { kind: DataKind; clusterId?: string })`. With an
  id it draws the cluster's: the title "How Data center's flow reaches New Relic · 4,000 records a
  second", the first box "Data center's devices" with phase 12's line under it, the cluster's
  machines each at its own address with Copy, its missing machines dashed, and the machine that
  would join as its volume grows; nothing for a kind the cluster doesn't keep. Without an id it's
  phase 12's, except that while a cluster keeps the kind its first box reads "Your other devices".
  `ClusterDiagrams()`: for each cluster in force that keeps flow or syslog, in its order, a row of
  its flow and syslog diagrams in step 6's diagrams grid (auto-fit columns of at least 442 px, so
  they stand side by side from 900 px of content and one under the other below it); nothing when no
  cluster keeps either. Step 6 shows it right after the setup's diagrams; the Overview reuses it
  (07 Task 5b).

- [ ] **Step 1: Write the failing tests** — step 6 for `withDataCenter()` shows "How Data center's
  flow reaches New Relic · 4,000 records a second" and "How Data center's syslog reaches New Relic ·
  800 messages a second", and "Your other devices" in the setup's flow diagram; for `dcJoined()`,
  Data center's flow diagram lists "10.30.1.31 UDP 9995" with a button named "Copy 10.30.1.31"; for
  `withClusters()` there's no cluster diagram and the setup's first box is phase 12's.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/golive/ClusterDiagrams.test.tsx src/features/network-agent/golive/RoutingDiagram.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 6 draws each cluster's flow and syslog"`
  (ending with the `Co-Authored-By` line).

### Task 6: The trap addresses (amended 2026-12-09)

**Files:**
- Create: `logic/trapAddresses.ts` (in place of the first plan's `logic/addresses.ts`, a name that
  phase 12's `addresses` in `routing.ts` would make confusing)
- Modify: `golive/RoleMachineCards.tsx`, `golive/ClusterDiagrams.tsx` (`withTraps`), `setup/StepGoLive.tsx`
- Test: `logic/trapAddresses.test.ts` (create), `setup/StepGoLive.test.tsx`

**Interfaces:**
- Consumes: `trapsInForce` (phase 03), `placesOf`, `clusterMachines`, `keepsKind`; phase 12's
  `addressIp`, `AddressInfo`, `ADDRESS_PORTS`. No `TRAP_ADDRESS` constant: every address comes from
  `addressIp` (the index), `10.20.0.23` for Acme.
- Produces: `trapAddress(s: NetworkAgentState): AddressInfo | null`, the setup's, with traps in force
  (else null): kind `'traps'`, slot 0, `addressIp(s, 'traps', 0)`, port 162, `address`
  "10.20.0.23 UDP 162"; held by the machine at the setup's first SNMP polling place within its
  need, else, with none, by the machine at the first place of `s.fleet.roles.snmp` (a cluster's);
  `holder` null until a machine holds it, `live` while the holder is connected.
  `clusterTrapAddress(s, clusterId: string): AddressInfo | null`: with traps in force and the
  cluster keeping flow or syslog (`keepsKind`), its own, `addressIp(s, 'traps', 0, cluster)`, held by
  the machine at its first SNMP polling place (`placesOf(s, 'snmp', id)[0]`); else null. Its devices
  are pointed at it, and the setup's takes every other device's, those of a cluster with only its own
  credentials included (spec §6). `trapAddressesHeld(s, name): AddressInfo[]`: the trap addresses a
  machine holds, the setup's first, for the cards and 07's Overview rows. An address belongs to its
  place, so the failover machine taking a holder's place takes its trap address (08a's takeover by
  place); 07 adds what a cluster's stand-in and another network do.
- Step 6: once `trapAddress(s)?.live`, under the setup's diagrams (in their place when flow and
  syslog are both off), "Point your devices' SNMP traps here (UDP 162)" with the address in code, a
  Copy named as phase 12 names an address's ("Copy 10.20.0.23") and phase 12's DNS-name tip.
  `ClusterDiagrams({ withTraps }: { withTraps?: boolean })` (default false; step 6 passes it) adds
  under a cluster's row, once its trap address is live, "Point Data center's SNMP traps here (UDP
  162)" with "10.30.1.23 UDP 162" and its Copy the same way (spec §6, "with the cluster's other
  addresses"). The holder's card says "Also holds the trap address" for the setup's and "Also holds
  Data center's trap address" for a cluster's, one line each.

- [ ] **Step 1: Write the failing tests**

```ts
test("the setup's trap address waits for an SNMP machine, and prefers one in no cluster", () => {
  const s = withClustersLive((t) => setTraps(t, true))
  expect(trapAddress(s)).toMatchObject({ address: '10.20.0.23 UDP 162', holder: s.fleet.roles.snmp[placesOf(s, 'snmp', null)[0]], live: true })
  const allInClusters = withClustersLive((t) => setTraps(setTargetsText(t, '10.64.0.0/21'), true))
  const west = joinMachine(allInClusters, { clusters: ['west'] })
  expect(trapAddress(west)?.holder).toBe(clusterMachines(west, 'west')[0])
})
test('no trap address with traps off, or with nothing polled over SNMP', () => {
  expect(trapAddress(withClustersLive())).toBeNull()
  const off = setDefault(withClustersLive((t) => setTraps(t, true)), 'snmp', { on: false, seconds: 60 })
  expect(trapAddress(off)).toBeNull()
})
test('a cluster that keeps flow or syslog has its own trap address, on its first SNMP machine', () => {
  const s = dcJoined()
  expect(clusterTrapAddress(s, 'data-center')).toMatchObject({ address: '10.30.1.23 UDP 162', holder: clusterMachines(s, 'data-center')[0], live: true })
  expect(trapAddress(s)?.ip).toBe('10.20.0.23')
  expect(clusterTrapAddress(withClustersLive((t) => setTraps(t, true)), 'west')).toBeNull()
})
test('step 6 shows both trap addresses once their machines connect', () => {
  updateState(() => dcJoined())
  render(<StepGoLive onBack={() => {}} onContinue={() => {}} />)
  expect(screen.getByText("Point your devices' SNMP traps here (UDP 162)")).toBeInTheDocument()
  expect(screen.getByText("Point Data center's SNMP traps here (UDP 162)")).toBeInTheDocument()
  expect(screen.getByText('10.30.1.23 UDP 162')).toBeInTheDocument()
  expect(screen.getByText('Also holds the trap address')).toBeInTheDocument()
  expect(screen.getByText("Also holds Data center's trap address")).toBeInTheDocument()
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/trapAddresses.test.ts src/features/network-agent/setup/StepGoLive.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** (`10.64.0.0/21` is exactly West's and North's ranges, so the setup has no
  SNMP polling of its own there; if step 2 refuses a main list its clusters cover whole, build that
  fixture another way and say how in the report.)
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the setup's and the clusters' trap addresses"`
  (ending with the `Co-Authored-By` line).

### Task 7: The addresses devices must allow (amended 2026-12-09)

**Files:**
- Create: `logic/allowList.ts`, `golive/AllowList.tsx`
- Modify: `setup/StepGoLive.tsx`
- Test: `logic/allowList.test.ts` (create), `golive/AllowList.test.tsx` (create)

**Interfaces:**
- Produces: `machineAddress(s: NetworkAgentState, name: string): string` in `logic/allowList.ts`:
  `10.21.<r>.<n>`, r the setup's number − 1 (as the index's Addresses take it) and n the machine's
  place in `s.machines` from 1 (my call: machines have no address of their own in the mock, and
  this is where a machine polls from, so it must never match a receiving address, `10.20.<r>.<h>` or
  `10.<30 + r>.<seq>.<h>`; the first plan's `10.20.1.<n>` would have matched the second setup's);
  `export interface AllowEntry { label: string; addresses: string[] }`;
  `allowList(s: NetworkAgentState): AllowEntry[]`: one entry per cluster in force ("Devices in
  West"), every connected machine named for it, whatever its role (SNMP polling, flow, syslog, or a
  machine it shares), and the connected failover machines; and, last, "Devices in no cluster", the
  connected machines without a cluster, whatever their role, which includes the failover machines
  (spec §8: "its machines", "the machines without a cluster parameter"; roles change as the plan
  does, so a flow machine may poll later); machines that haven't connected aren't listed. Step 6
  shows them under "Addresses your devices must allow", each entry with Copy.

- [ ] **Step 1: Write the failing tests** — for `withClustersLive()` with a West machine joined and a
  failover machine made with revision 2's `withFailoverMachine`: West's entry lists that machine's
  and the failover machine's addresses, North's lists only the failover machine's, "Devices in no
  cluster" lists the first machine's and the failover machine's; for `dcJoined()`, "Devices in Data
  center" lists all its `k + 4` machines, its flow and syslog machines included; every address
  starts `10.21.0.`; the step 6 block shows the labels.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/allowList.test.ts src/features/network-agent/golive/AllowList.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 6 lists the addresses devices must allow"`
  (ending with the `Co-Authored-By` line).

### Task 8: Step 6's notes (amended 2026-12-09)

**Files:**
- Modify: `notes/setupNotes.ts` (keys `goLiveClusters`, `goLiveClusterMachines`, `goLivePingOnly`,
  `goLiveTraps`, `goLiveTrapAddresses`, `goLiveAllowList`), `setup/StepGoLive.tsx`, `golive/` (pins)
- Test: `setup/StepGoLive.test.tsx`

**Interfaces:**
- Produces (the text to use; the 2026-12-09 changes are in `goLiveClusters`, `goLiveClusterMachines`,
  `goLiveTraps`, the new `goLiveTrapAddresses` and `goLiveAllowList`, from spec §6 and §11):
  - `goLiveClusters`, behaviour, "Clusters' rows and commands". *What happens:* "Each cluster gets its
    own rows and command, and its machines do only its work: its SNMP polling and, when it keeps
    them on its own machines, its flow and syslog, each flow and syslog machine at an address of its
    own that the cluster's devices are pointed at. Small clusters can share a machine for SNMP
    polling by naming them together. Until a cluster has a machine, its devices wait." *Backend:*
    "The control plane gives a cluster's devices, flow and syslog only to machines named for it, in
    the order SNMP polling, flow, syslog, never failover, shared by capacity. A cluster is split
    only when it's too big for one machine."
  - `goLiveClusterMachines`, engineering, "Clusters' machines". *Today:* "kTranslate customers run a
    container per site by hand and give it that site's ranges." *Must get right:* "A cluster's
    devices are polled only by its machines, by the failover machine while it stands in, or, after a
    change, by the machines that polled them until the cluster's machine connects. A cluster is split
    only when it's too big for one machine. The flow, syslog and traps a cluster keeps are received
    only by its machines, or by the failover machine standing in."
  - `goLivePingOnly`, behaviour, "Ping only". *What happens:* "Ping-only devices run on machines of
    their own, about 8,750 a machine." *Backend:* "Today's ping-only container type." *Open
    question:* "Can it be merged into the SNMP poller? Then this row folds into SNMP polling."
  - `goLiveTraps`, engineering, "The trap addresses". *Today:* "The agent sends traps to New Relic
    as KSnmpTrap events that aren't tied to the devices' entities. Trap collection is part of the
    SNMP polling job, and v2c and v3 traps need separate containers." *Must get right:* "Every trap
    reaches its device's entity, whichever of the device's addresses sent it, whichever trap address
    received it, the setup's or its cluster's, and whichever machine polls the device, through
    failover and changes to the plan. Traps of both versions arrive at the same address. Traps from
    devices not monitored aren't lost." *Open questions:* "How is each trap tied to its device's
    entity? How do the SNMP polling machines absorb a trap storm?"
  - `goLiveTrapAddresses`, behaviour, "Trap addresses". *What happens:* "Traps start when the
    machine holding a trap address connects. The setup's address takes every device's traps, those
    of a cluster with only its own credentials included. A cluster that keeps its flow or syslog on
    its own machines has a trap address of its own, so its traps stay in its region or network."
    *Backend:* "One SNMP polling machine holds each address, the setup's one in no cluster where
    there is one; the failover machine takes an address over with the rest of a failed machine's
    work."
  - `goLiveAllowList`, behaviour, "Addresses to allow". *What happens:* "The machine addresses each
    device's SNMP access list must allow: every machine of its cluster, or every machine for devices
    in no cluster, whatever its role, since roles change as the plan does, and the failover machine.
    The list grows as machines connect." *Backend:* "A device answers SNMP only from the addresses
    its access list allows."
- Pins (the rules in the index): `goLiveClusters` on the "Machines for clusters" block;
  `goLiveClusterMachines` on the cluster diagrams' block while a cluster keeps flow or syslog, and
  on the "Machines for clusters" heading otherwise; `goLiveTrapAddresses` on the setup's trap
  block and `goLiveTraps` on its address row inside it; `goLiveAllowList` on its block;
  `goLivePingOnly` on the Ping only cards' heading.

- [ ] **Step 1: Write the failing test** — with notes on, step 6 for `dcJoined()` (traps on) with a
  ping-only device shows the six titles.
- [ ] **Step 2: Run it:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/setup/StepGoLive.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Add the texts and pins.**
- [ ] **Step 4: Run it, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40` and
  `npm run build 2>&1 | tail -n 20`; look at step 6 for `withClusters()` and for Data center with
  its machines in, at 1280 and 1366 pixels, notes on and off (the cluster diagrams stand one under
  the other where two don't fit; no table or card overflows)** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 6's notes for clusters, ping only, traps and access lists"`
  (ending with the `Co-Authored-By` line).

## Requests (2026-12-09)

- Index: the Global Constraints' line "A machine set up for a cluster only polls its clusters: never
  ping only, flow, syslog or failover." predates 2026-12-09; the bullet "A cluster's machines do
  only its work" below it is what Task 2 builds. The Roles and addresses decision could add that a
  failover machine standing in keeps the place its cluster's (Task 2's `placeClusters`), that a
  cluster's machine left over holds no role, and the machines' own addresses (`10.21.<r>.<n>`).
- 11 (amendA3): read the trap addresses with `trapAddress(s)` and `clusterTrapAddress(s, id)` (no
  `TRAP_ADDRESS`, no `trapAddressHolder`); Data center's are `10.30.1.23`, `10.30.1.31`–`.33` and
  `10.30.1.41` once its machines are in; the access-list addresses start `10.21.0.`.
- 08 (answering its request): Task 4b gives `machineGroups(s)` in `logic/machineGroups.ts` and makes
  08c's `roleLines` read it, so 08's summary task leaves `roleLines` alone; when 08 merges beside 06,
  the two touch different functions of `logic/setupSummary.ts`.

**Self-check against the spec (2026-12-09):** §4's step 6 rows (Task 1), command per cluster for all
its machines (4), roles in order and never failover (2), sharing for SNMP polling only (3), cards and
"Point Data center's devices here" (5), each flow and syslog machine's own address (2b, 5b; revision
2 §5 rule 3), the summary's Machines lines by group (4b; spec §4 Editing later puts clusters in the
summary); §6's cluster trap address and "Point Data center's SNMP traps here (UDP 162)" (6); §8's
lists (7); §11's notes (8); §12's Data center figures (Task 1's fixture: 4,000 and 800, 3 + 1).
