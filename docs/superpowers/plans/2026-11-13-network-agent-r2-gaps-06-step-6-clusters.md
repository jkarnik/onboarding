# Revision 2 additions, phase 06: Step 6 with clusters — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step 6 plans and connects machines per cluster: a row and a command per cluster, cluster
machines that poll only their clusters (shared or split as the spec says), cards by role and
cluster, the trap address on an SNMP machine's card, and the addresses devices must allow.

**Architecture:** A new `logic/clusterPlan.ts` packs each cluster's devices like revision 2's
collector plan (`logic/plan.ts`); `logic/sizing.ts`, `logic/roles.ts` and `logic/joining.ts` learn
cluster machines; new `logic/addresses.ts` and `logic/allowList.ts`; screens in `setup/StepGoLive.tsx`
and `golive/`. Runs in this checkout after 04 and 05 are merged. Model: opus for Tasks 2 and 3.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §4 (Machines for a
cluster, Sharing and splitting), §6, §8, §9 (Clusters, Step 6). **Index:**
`2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under `src/features/network-agent/`.

Fixtures: `withClusters()` in this plan means the sample after discovery with two clusters, "West"
(`10.64.0.0/22`, the setup's credentials) and "North" (`10.64.4.0/22`), built with phase 03's
reducers; add it to `logic/testStates.ts` in Task 1.

---

### Task 1: The plan per cluster

**Files:**
- Create: `logic/clusterPlan.ts`
- Modify: `logic/plan.ts` (the collector plan leaves cluster devices out), `logic/sizing.ts`
  (`pingOnlyCount` adds the chosen devices that answer only ping, `roleNeeds`, `totalNeeded`,
  `provisionRows`), `logic/testStates.ts` (`withClusters`)
- Test: `logic/clusterPlan.test.ts` (create), `logic/sizing.test.ts`

**Interfaces:**
- Consumes: `deviceCluster`, `monitoredLoads`, `buildUnits`, `packUnits`, `COLLECTOR_LIMIT`,
  `PING_LOAD`, `pingRespondersFound`.
- Produces: `export interface ClusterPlan { cluster: Cluster; devices: number; load: number; machines: number }`;
  `clusterPlans(s: NetworkAgentState): ClusterPlan[]` (in step 2's order; a cluster's ping-only
  devices load `PING_LOAD` here; `machines` is its packed collectors, 0 with no devices);
  `collectorPlan(s)` covers devices in no cluster only; `totalNeeded` adds every cluster's machines;
  `provisionRows` gives, when the setup has clusters, one SNMP polling row per cluster
  (label `SNMP polling · <name>`) and one `SNMP polling · Devices in no cluster`, each sized by
  revision 2's figures.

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
  const s = setClusterTargets(withClusters(), 'west', '10.64.0.0/20')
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
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the plan per cluster"`

### Task 2: Cluster machines join and take only their clusters

**Files:**
- Modify: `logic/joining.ts` (`joinMachine` takes clusters), `logic/roles.ts` (`roleFill`, `settleRoles`)
- Test: `logic/joining.test.ts`, `logic/roles.test.ts`

**Interfaces:**
- Produces: `joinMachine(s: NetworkAgentState, options?: { clusters?: readonly string[] }): NetworkAgentState`
  (the machine's `clusters` are the ids given that the setup has, once each; unknown ids are
  dropped); a machine with clusters always holds `snmp` and counts toward its clusters' machines,
  never toward the no-cluster SNMP slots, ping only, flow, syslog or failover; a machine without
  clusters never counts toward a cluster. The rolling upgrade takes cluster machines too, the
  failover machine standing in for each. `clusterMachines(s, clusterId: string): string[]` (names, in join order).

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
```

  (`withClustersLive()` is `withClusters()` with the first machine connected and go live started,
  added to `logic/testStates.ts`.)
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement**, reading `logic/roles.ts`'s comments on
  slots first; cluster machines sit outside the role slots revision 2 fills in order.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): machines set up for clusters poll only their clusters"`

### Task 3: Sharing, splitting and waiting

**Files:**
- Modify: `logic/clusterPlan.ts` (`clusterGroups`, `clusterShares`), `logic/sizing.ts`
  (`provisionRows`, `totalNeeded`), the go-live "what fits now" count (`logic/golive.ts` or where
  revision 2's 07b put it)
- Test: `logic/clusterPlan.test.ts`, `logic/golive.test.ts`

**Interfaces:**
- Produces: `export interface ClusterGroup { clusterIds: string[]; label: string; devices: number; load: number; machines: string[]; needs: number }`;
  `clusterGroups(s): ClusterGroup[]` (clusters that a connected machine names together form one
  group, labelled with their names joined by " + "; any other cluster is a group of its own);
  `clusterShares(s): Record<string, number>` (devices each cluster machine polls: a group's devices
  shared among its machines by capacity, a cluster split only when too big for one machine);
  `provisionRows` shows a shared group as one row, machines `"1, shared"`; the main action's "what
  fits" counts a cluster's devices only once its group has a connected machine.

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
  let s = setClusterTargets(withClustersLive(), 'west', '10.64.0.0/20')
  for (let i = 0; i < clusterPlans(s)[0].machines; i++) s = joinMachine(s, { clusters: ['west'] })
  s = settleRoles(s)
  const shares = clusterMachines(s, 'west').map((m) => clusterShares(s)[m])
  expect(shares.every((n) => n > 0)).toBe(true)
  expect(shares.reduce((a, b) => a + b, 0)).toBe(clusterPlans(s)[0].devices)
})
```

  (`fitsNow` is whatever revision 2 named the count in "Start monitoring what fits now (N devices)";
  use that name.)
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): clusters share machines, split when too big, and wait for theirs"`

### Task 4: A command per cluster

**Files:**
- Create: `golive/ClusterCommands.tsx`
- Modify: `setup/StepGoLive.tsx`
- Test: `golive/ClusterCommands.test.tsx` (create), `setup/StepGoLive.test.tsx`

**Interfaces:**
- Consumes: `installCommand`, `commandOptions(s, clusters)` (phase 02), `clusterPlans`.
- Produces: under revision 2's command, when the setup has clusters, "Machines for clusters": per
  cluster its name, "N machine(s)" and its command with `-e NR_CLUSTERS=<id>` and Copy; on a small
  cluster (its load at most half of `COLLECTOR_LIMIT`) the line "Small enough to share a machine with
  another small cluster: name them together in one command, like -e NR_CLUSTERS=<id>,<other id>."
  (the next small cluster's id); revision 2's heading line becomes "Run this on each machine for
  devices in no cluster." when there are clusters.

- [ ] **Step 1: Write the failing tests** — the West command contains `  -e NR_CLUSTERS=west \` and its
  Copy copies it with the whole token; both West and North (small) show the sharing line naming the
  other; with no clusters, step 6 is unchanged.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 6 gives each cluster its command"`

### Task 5: Cards by role and cluster, and the Demo's cluster machine

**Files:**
- Modify: `golive/RoleMachineCards.tsx`, `NetworkAgentDemoControls.tsx`
- Test: `golive/RoleMachineCards.test.tsx`, `NetworkAgentDemoControls.test.tsx`

**Interfaces:**
- Produces: SNMP polling's cards grouped as `clusterGroups` and the rest: "SNMP polling · West · 0 of
  1", "SNMP polling · West + North · 1 of 1", "SNMP polling · Devices in no cluster · 1 of 1"; a
  waiting card named "SNMP polling machine for West · Waiting · needs 1 vCPU / 1 GB"; a cluster
  machine's card lists its clusters. The Demo's **Connect a cluster's machine**, with a "Cluster"
  choice listing each cluster and, when two or more are small, one more naming the small ones
  together ("Stores north + Stores south"), joins a machine with those clusters.

- [ ] **Step 1: Write the failing tests** — the group headings above for `withClustersLive()` plus a
  machine for West; the Demo control's choices and the machine it joins (`clusters: ['west']`).
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): machine cards by cluster, and the Demo connects a cluster's machine"`

### Task 6: The trap address

**Files:**
- Create: `logic/addresses.ts`
- Modify: `data/sampleData.ts` (`TRAP_ADDRESS`), `golive/RoleMachineCards.tsx`, `setup/StepGoLive.tsx`
- Test: `logic/addresses.test.ts` (create), `setup/StepGoLive.test.tsx`

**Interfaces:**
- Consumes: `trapsInForce` (phase 03), `clusterMachines`, `s.fleet.roles.snmp`.
- Produces: `TRAP_ADDRESS = '10.20.0.23 UDP 162'`; `trapAddressHolder(s: NetworkAgentState): string | null`
  (with traps in force: the first connected SNMP polling machine in no cluster, else the first
  connected cluster machine; otherwise `null`); the holder's card says "Also holds the trap
  address"; step 6 shows, once there's a holder, "Point your devices' SNMP traps here (UDP 162)"
  with `TRAP_ADDRESS`, Copy and revision 2's DNS-name tip. The failover machine takes the address
  over with the rest of a failed holder's work (revision 2's rule; no new code if 08a's takeover
  already moves held addresses).

- [ ] **Step 1: Write the failing tests**

```ts
test('the trap address waits for an SNMP machine, and prefers one in no cluster', () => {
  const s = setTraps(withClustersLive(), true)
  expect(trapAddressHolder(s)).toBe(s.fleet.roles.snmp[0])
  const clusterOnly = { ...s, fleet: { ...s.fleet, roles: { ...s.fleet.roles, snmp: [] } } }
  expect(trapAddressHolder(settleRoles(joinMachine(clusterOnly, { clusters: ['west'] })))).toBe(clusterMachines(settleRoles(joinMachine(clusterOnly, { clusters: ['west'] })), 'west')[0])
})
test('no trap address with traps off, or with nothing polled over SNMP', () => {
  expect(trapAddressHolder(withClustersLive())).toBeNull()
  const off = setDefault(setTraps(withClustersLive(), true), 'snmp', { on: false, seconds: 60 })
  expect(trapAddressHolder(off)).toBeNull()
})
test('step 6 shows the address once its machine connects', () => {
  updateState(() => setTraps(withClustersLive(), true))
  render(<StepGoLive onBack={() => {}} onContinue={() => {}} />)
  expect(screen.getByText("Point your devices' SNMP traps here (UDP 162)")).toBeInTheDocument()
  expect(screen.getByText('10.20.0.23 UDP 162')).toBeInTheDocument()
  expect(screen.getByText('Also holds the trap address')).toBeInTheDocument()
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.** (If emptying `roles.snmp` in the second
  test breaks an invariant `settleRoles` restores, build the cluster-only fixture another way.)
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the trap address on an SNMP polling machine"`

### Task 7: The addresses devices must allow

**Files:**
- Create: `logic/allowList.ts`, `golive/AllowList.tsx`
- Modify: `logic/addresses.ts` (`machineAddress`), `setup/StepGoLive.tsx`
- Test: `logic/allowList.test.ts` (create), `golive/AllowList.test.tsx` (create)

**Interfaces:**
- Produces: `machineAddress(s: NetworkAgentState, name: string): string` (`10.20.1.<n>`, n the
  machine's place in `s.machines` from 1; my call, since machines have no address of their own);
  `export interface AllowEntry { label: string; addresses: string[] }`;
  `allowList(s: NetworkAgentState): AllowEntry[]`: one entry per cluster ("Devices in West"), its
  connected machines and the failover machine, and, last, "Devices in no cluster", the connected
  SNMP polling machines without a cluster and the failover machine; machines that haven't connected
  aren't listed. Step 6 shows them under "Addresses your devices must allow", each entry with Copy.

- [ ] **Step 1: Write the failing tests** — for `withClustersLive()` with a West machine and a
  failover machine joined: West's entry lists that machine's and the failover machine's addresses,
  North's lists only the failover machine's, "Devices in no cluster" lists the first machine's and
  the failover machine's; the step 6 block shows the three labels.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 6 lists the addresses devices must allow"`

### Task 8: Step 6's notes

**Files:**
- Modify: `notes/setupNotes.ts` (keys `goLiveClusters`, `goLiveClusterMachines`, `goLivePingOnly`,
  `goLiveTraps`, `goLiveAllowList`), `setup/StepGoLive.tsx`, `golive/` (pins)
- Test: `setup/StepGoLive.test.tsx`

**Interfaces:**
- Produces (the text to use):
  - `goLiveClusters`, behaviour, "Clusters' rows and commands". *What happens:* "Each cluster gets its
    own row and command, and its machines poll only its devices. Small clusters can share a machine
    by naming them together. Until a cluster has a machine, its devices wait." *Backend:* "The
    control plane gives a cluster's devices only to machines named for it, shared by capacity. A
    cluster is split only when it's too big for one machine."
  - `goLiveClusterMachines`, engineering, "Clusters' machines". *Today:* "kTranslate customers run a
    container per site by hand and give it that site's ranges." *Must get right:* "A cluster's
    devices are polled only by its machines, by the failover machine while it stands in, or, after a
    change, by the machines that polled them until the cluster's machine connects. A cluster is split
    only when it's too big for one machine."
  - `goLivePingOnly`, behaviour, "Ping only". *What happens:* "Ping-only devices run on machines of
    their own, about 8,750 a machine." *Backend:* "Today's ping-only container type." *Open
    question:* "Can it be merged into the SNMP poller? Then this row folds into SNMP polling."
  - `goLiveTraps`, engineering, "The trap address". *Today:* "The agent sends traps to New Relic as
    KSnmpTrap events that aren't tied to the devices' entities. Trap collection is part of the SNMP
    polling job, and v2c and v3 traps need separate containers." *Must get right:* "Every trap
    reaches its device's entity, whichever of the device's addresses sent it and whichever machine
    polls the device, through failover and changes to the plan. Traps of both versions arrive at the
    one address. Traps from devices not monitored aren't lost." *Open questions:* "How is each trap
    tied to its device's entity? How do the SNMP polling machines absorb a trap storm?"
  - `goLiveAllowList`, behaviour, "Addresses to allow". *What happens:* "The machine addresses each
    device's SNMP access list must allow: its cluster's machines, or the machines for devices in no
    cluster, and the failover machine. The list grows as machines connect." *Backend:* "A device
    answers SNMP only from the addresses its access list allows."

- [ ] **Step 1: Write the failing test** — with notes on, step 6 for `withClustersLive()` with traps
  on and a ping-only device shows the five titles.
- [ ] **Step 2: Run it** — FAIL. **Step 3: Add the texts and pins.**
- [ ] **Step 4: Run it, `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40`; look at
  step 6 with clusters at 1280 and 1366 pixels, notes on and off** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 6's notes for clusters, ping only, traps and access lists"`
