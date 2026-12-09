# Revision 2 additions, phase 09: Editing after go live — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Changes made once monitoring runs keep monitoring going and say what's waiting: a cluster
added, widened or removed; a cluster's flow or syslog moved onto or off its own machines; a machine
whose clusters are gone or that has no work; credentials edited; devices moved to ping only before a
Ping only machine exists.

**Architecture:** `logic/clusterPlan.ts` (who polls a cluster's devices, and takes its flow and
syslog, meanwhile), `logic/plan.ts`, `logic/sizing.ts`, `logic/fleetAlerts.ts` (problems),
`logic/credentialAlerts.ts`, `logic/clusterEdits.ts`; state in `types.ts` and
`data/normalizeFleet.ts` for one new field. Runs in this checkout after 06, 07 and 08. Model: opus
for Tasks 1 and 1b.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §4 (Editing later), §5
(Editing credentials after discovery), §6, §9 (Step 4, after go live); revision 2's spec §5 rule 3
and §7. **Index:** `2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under
`src/features/network-agent/`.
Fixtures: `live()` and `withClustersLive()` from `logic/testStates.ts`; 06's `withDataCenter()` and
07's `dcLive()` (Data center keeping flow 4,000 and syslog 800 from before go live, every machine in).

**Amended 2026-12-09:** a cluster's flow or syslog moved onto its own machines after go live keeps
going to the setup's machines until the cluster's machines take it, as they connect, and the
Overview says where its devices send meanwhile (Task 1b). Moved back, or the cluster removed, the
Overview names the cluster's machines that no longer have work and says where to point its devices,
and a cluster's trap address goes the same way (Tasks 1c, 2). Spec §4 Editing later (the
2026-12-09 my calls), §6 (a cluster's own trap address); revision 2 §5 rule 3 (an address per flow
and syslog machine, which devices are pointed at). The move itself is one version in the history,
08 Task 4's "Moved Data center's flow onto its own machines"; this phase adds none. Builds on 01
Tasks 8b–8c (`SnapshotCluster` with `flow` and `syslog`, kept in `golive.baseline`;
`clustersInForce`), 05's `volumeLeft`, 06 (`clusterPlans`, `keepsKind`, `clusterRoleFill`,
`clusterMachines`, `clusterAddresses`, `trapAddress`, `clusterTrapAddress`, a cluster's machine
left over holding no role) and 07 (`Problem.clusters`, `dcLive`). Task 2 amended; Tasks 1b and 1c
added; Tasks 1, 3 and 4 unchanged. In every text of this plan, `${name}'s` and `${cluster}'s` are
`possessive(name)` (01 Task 8, `logic/clusters.ts`): "Data center's", but "Stores'" for a name
ending in s.

---

### Task 1: A cluster added or widened after go live

**Files:**
- Modify: `logic/clusterPlan.ts` (`carriedOver`), `logic/plan.ts` (the no-cluster plan keeps
  carried-over devices), `logic/clusterPlan.ts` (`clusterShares`)
- Test: `logic/clusterPlan.test.ts`

**Interfaces:**
- Produces: `carriedOver(s: NetworkAgentState): string[]`: devices monitored before the change
  that now fall in a cluster with no connected machine; they stay on the machines that polled them,
  counted there, until the cluster's machine connects, then move to it.
  `clusterWaiting(s: NetworkAgentState, clusterId: string): string[]`: the cluster's devices that
  weren't monitored before, which wait for its machine. A device's credential is the cluster's
  list's at once (`answeredTo` reads step 2 as saved), so one that answers none raises phase 07's
  alert.

- [ ] **Step 1: Write the failing tests**

```ts
test('devices a new cluster takes stay where they are until its machine connects', () => {
  const s = live()
  const added = applyLiveMonitor(setClusterTargets(addCluster(s, 'West'), 'west', '10.64.0.0/22'))
  expect(carriedOver(added)).toHaveLength(868)
  expect(collectorPlan(added).devices).toBe(collectorPlan(s).devices)
  const joined = settleRoles(joinMachine(added, { clusters: ['west'] }))
  expect(carriedOver(joined)).toEqual([])
  expect(clusterShares(joined)[joined.machines.at(-1)!.name]).toBe(868)
})
test('a device monitored for the first time in a cluster waits for its machine', () => {
  const s = live()
  const camera = buildInventory().find((d) => d.ip.startsWith('10.64.1.') && d.category === 'camera')!
  const added = includeDevice(applyLiveMonitor(setClusterTargets(addCluster(s, 'West'), 'west', '10.64.0.0/22')), camera.id)
  expect(carriedOver(added)).not.toContain(camera.id)
  expect(clusterWaiting(added, 'west')).toContain(camera.id)
})
```

  (Use revision 2's name for saving a live step 2 edit if it isn't `applyLiveMonitor`.)
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): a new cluster's devices keep being polled until its machine connects"`

### Task 1b: A cluster's flow or syslog moved onto its own machines after go live (added 2026-12-09)

**Files:**
- Modify: `logic/clusterPlan.ts` (`carriedClusters`, `carriedVolume`), `logic/sizing.ts` (`roleLoads`),
  `logic/fleetAlerts.ts` (the problem), `logic/testStates.ts` (`live` takes a change made before
  discovery, as 06's `withClusters` does; `withDataCenterLive`)
- Test: `logic/clusterPlan.test.ts`, `logic/sizing.test.ts`, `logic/fleetAlerts.test.ts`

**Interfaces:**
- Consumes: `golive.baseline.clusters` (01 T8b's `SnapshotCluster`, with `flow` and `syslog`) and
  the baseline's own `flow` and `syslog`; `clustersInForce`, `keptVolume`; 06's `keepsKind`,
  `clusterPlans` (`flowMachines`, `syslogMachines`), `placesOf` (the leaf `logic/places.ts`; not
  `clusterRoleFill`, whose `roles.ts` imports `sizing.ts`, which imports this), `trapAddress`,
  `clusterTrapAddress` (in `fleetAlerts.ts`, for the problem); 07's `Problem.clusters`.
- Produces (spec §4 Editing later: "its devices keep sending to the setup's machines until the
  customer points them at the cluster's machines' addresses, as those connect"; my calls on how the
  mock shows it): `export interface CarriedCluster { cluster: Cluster; kinds: DataKind[]; held: number; need: number; volume: Record<DataKind, number> }`;
  `carriedClusters(s): CarriedCluster[]`: once monitoring has started, each cluster in force that
  keeps a kind which, when monitoring started (`golive.baseline`), the setup collected and the
  cluster didn't keep (not in the baseline's clusters, or its `flow` or `syslog` false), while fewer
  of its places of that kind are held than it needs (`held`: its places of the kind, `placesOf`,
  capped at its need). `volume[kind]` is the part its machines don't
  take yet, `Math.round(keptVolume(c, kind) * (need - held) / need)`, 0 for a kind not carried;
  `held` and `need` add up over the carried kinds. `carriedVolume(s, kind): number` sums them, and
  `roleLoads(s)` adds it to the setup's flow and syslog, so the setup's machines keep that share
  and none is given up while it lasts. A cluster that kept the kind when monitoring started carries
  nothing: its devices were pointed at its own machines.
- The agent or machine problem, one per carried cluster, `clusters: [id]` (its command shows):
  `${name}'s ${kinds} ${is|are} waiting for its machines (${held} of ${need} in). Until they're in, its devices keep sending ${kinds} to your setup's machines: point them at ${name}'s machines' addresses as each connects.`
  (`kinds` "flow", "syslog" or "flow and syslog"), and, while the cluster's own trap address is live
  but it had none when monitoring started (it kept neither kind then, or didn't exist):
  ` Its devices' SNMP traps keep going to ${setup trap ip} until you point them at ${cluster trap ip}.`
  It goes once every place is held. No history version: 08 Task 4's "Moved Data center's flow onto
  its own machines" is the move's one version.

- [ ] **Step 1: Write the failing tests** (`addDcLive(s, flowRate)` in the test file: Data center,
  `10.10.0.0/20` and `10.10.16.0/21`, the setup's credentials, flow Yes at `flowRate`, added with 03's
  `addCluster`, `setClusterTargets`, `setClusterFlow` and `setClusterFlowRate` and saved live with
  `applyLiveMonitor`, as Task 1's tests save):

```ts
test("a cluster's flow moved onto its own machines stays on the setup's machines until its own take it", () => {
  const s = addDcLive(live(), '4000')
  expect(carriedVolume(s, 'flow')).toBe(4000)
  expect(roleLoads(s).flow).toBe(12000)
  let t = s
  for (let i = 0; i < clusterPlans(s)[0].machines + 1; i++) t = joinMachine(t, { clusters: ['data-center'] })
  expect(carriedVolume(t, 'flow')).toBe(2667)
  for (let i = 0; i < 2; i++) t = joinMachine(t, { clusters: ['data-center'] })
  expect([carriedVolume(t, 'flow'), roleLoads(t).flow]).toEqual([0, 8000])
})
test('the Overview says where its devices send meanwhile', () => {
  expect(problems(addDcLive(live(), '4000')).map((p) => p.text)).toContain(
    "Data center's flow is waiting for its machines (0 of 3 in). Until they're in, its devices keep sending flow to your setup's machines: point them at Data center's machines' addresses as each connects.")
})
test('its traps keep going to the setup\'s trap address until they are pointed at its own', () => {
  let s = addDcLive(live((t) => setTraps(t, true)), '4000')
  for (let i = 0; i < clusterPlans(s)[0].machines; i++) s = joinMachine(s, { clusters: ['data-center'] })
  expect(problems(s).find((p) => p.text.startsWith("Data center's flow"))?.text)
    .toMatch(/ Its devices' SNMP traps keep going to 10\.20\.0\.23 until you point them at 10\.30\.1\.23\.$/)
})
test('a cluster that kept its flow when monitoring started carries nothing', () => {
  expect(carriedVolume(withDataCenterLive(), 'flow')).toBe(0)
})
```

  (`withDataCenterLive()` is 06's `withDataCenter()` with the first machine connected and
  monitoring started, so Data center kept its flow from the start and none of its machines is in.)
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/clusterPlan.test.ts src/features/network-agent/logic/sizing.test.ts src/features/network-agent/logic/fleetAlerts.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** `clusterPlan.ts` stays free of `sizing.ts` and of the modules that
  import it (06 Task 1), so `roleLoads` can import `carriedVolume` without a cycle; the problem's
  trap sentence lives in `fleetAlerts.ts`, which may import anything. Data center's seq here is 1 (it's the first cluster
  `live()` has), so its addresses are `10.30.1.x`.
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): a cluster's flow moved onto its machines stays on the setup's until they connect"`
  (ending with the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` line).

### Task 1c: A cluster's machines with no work, after its flow or syslog moves back (added 2026-12-09)

**Files:**
- Modify: `logic/fleetAlerts.ts`
- Test: `logic/fleetAlerts.test.ts`

**Interfaces:**
- Consumes: 06's settling (a machine named for one cluster that the cluster doesn't need holds no
  role), `clusterMachines`, `keepsKind`, `trapAddress`, `clusterTrapAddress`; `clustersInForce`.
- Produces (spec §4 Editing later: "Moved back, or the cluster removed, the customer points the
  devices at the setup's machines, and the Overview names the cluster's machines that no longer
  have work"; my wording): once monitoring has started, for each cluster in force with connected
  machines named for it alone that hold no role, one agent or machine problem with `clusters: []`,
  which 07 Task 2's problem list shows with the setup's own command, the one without a cluster (if
  07 left an empty list showing no command, make it show that one here; Task 2's problem uses it
  too):
  `${names} ${was|were} set up for ${cluster} and ${has|have} no work now.` then, with K the kinds
  the setup collects that the cluster doesn't keep now (in the order flow, syslog; none, no
  sentence), ` If ${cluster}'s devices still send ${K} to ${it|them}, point them at your setup's ${K} machines.`
  then, with K not empty, traps in force and no trap address of the cluster's own,
  ` Point ${cluster}'s SNMP traps at your setup's trap address, ${trapAddress(s).address}.` then
  ` Run ${its|their} command again without a cluster, or with another cluster's.` (names joined as
  revision 2 joins lists). The setup's machines take the moved volume back at once (`volumeLeft`),
  and its capacity alert asks for machines where they're short (07). No history version: 08 Task
  4's "Moved Data center's flow back to the setup's machines" is the move's one version.

- [ ] **Step 1: Write the failing tests** — in `dcLive()`, Data center's flow moved back
  (`setClusterFlow(…, false)` saved live with `applyLiveMonitor`): one problem, `${names} were set up
  for Data center and have no work now. If Data center's devices still send flow to them, point them
  at your setup's flow machines. Run their command again without a cluster, or with another
  cluster's.`, `names` its three flow machines joined, and `roleLoads(s).flow` back at 12,000; its
  syslog moved back too: the names add its syslog machine, the sentence reads "flow and syslog", and
  " Point Data center's SNMP traps at your setup's trap address, 10.20.0.23 UDP 162." comes before
  the last sentence; no problem in `dcLive()` itself.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/fleetAlerts.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the Overview names a cluster's machines that have no work"`
  (ending with the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` line).

### Task 2: A cluster removed, and a machine whose clusters are gone (amended 2026-12-09)

**Files:**
- Modify: `types.ts` (`FleetState.removedClusters: Record<string, RemovedCluster>`, id → what it
  was), `data/initialState.ts`, `data/normalizeFleet.ts`, `logic/clusterEdits.ts` (`removeCluster`
  records it while a machine still names the cluster), `logic/roles.ts` (such a machine holds no
  role), `logic/fleetAlerts.ts`
- Test: `logic/clusterEdits.test.ts`, `logic/fleetAlerts.test.ts`, `data/normalizeFleet.test.ts`

**Interfaces:**
- Produces: a removed cluster's devices go back to the machines for devices in no cluster; a machine
  whose clusters have all been removed polls nothing, and the agent or machine problem
  `${name} was set up for ${cluster}, which no longer exists. Run its command again without a cluster, or with another cluster's.`
  (names joined for several), with the no-cluster command; `removedClusters` is `{}` in a new setup
  and in older saves.
- From 2026-12-09 (spec §4 Editing later, the cluster removed): `export interface RemovedCluster { name: string; kept: DataKind[] }`,
  `kept` the kinds it kept on its own machines when it was removed (06's `keepsKind`, in the order
  flow, syslog). Such a machine holds no role at all, flow or syslog included, and the flow and
  syslog the cluster kept go back to the setup's machines at once (`volumeLeft`). With `kept` not
  empty, the problem adds, before its last sentence, ` Point the devices it had at your setup's ${K} machines${traps}.`
  (K "flow", "syslog" or "flow and syslog"; `traps`, with traps in force,
  `, and their SNMP traps at your setup's trap address, ${trapAddress(s).address}`): "nyc-netagent-02,
  … and nyc-netagent-08 were set up for Data center, which no longer exists. Point the devices it
  had at your setup's flow and syslog machines, and their SNMP traps at your setup's trap address,
  10.20.0.23 UDP 162. Run their command again without a cluster, or with another cluster's." The
  normalizer keeps an entry whose `name` is a string, with `kept` cut to `flow` and `syslog` once
  each (`[]` when it isn't a list), and drops anything else. The removal's history version is 08
  Task 4's "Removed the cluster …"; none is added here.

- [ ] **Step 1: Write the failing tests** — removing West in `withClustersLive()` with a West
  machine: West's devices in `collectorPlan`, the machine's share 0, the problem's text naming "West";
  normalizing a save without `removedClusters` gives `{}`, and `{ dc: { name: 'Data center', kept:
  ['syslog', 'x', 'syslog'] }, bad: 3 }` gives `{ dc: { name: 'Data center', kept: ['syslog'] } }`;
  removing Data center in `dcLive()`: every one of its machines named, flow and syslog ones
  included, the sentence above, none of them holding a role, and `roleLoads(s).flow` back at 12,000.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/clusterEdits.test.ts src/features/network-agent/logic/fleetAlerts.test.ts src/features/network-agent/data/normalizeFleet.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): a removed cluster's devices go back, and its machine says so"`
  (ending with the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` line).

### Task 3: Credentials edited after discovery

**Files:**
- Modify: `logic/credentialAlerts.ts`, `logic/fleetAlerts.ts`
- Test: `logic/credentialAlerts.test.ts`

**Interfaces:**
- Produces: a device found in discovery whose credential is removed or edited, or whose cluster
  switches lists, is tried with its allowed list as it now stands (`answeredTo` does this already);
  if another works, polling uses it and phase 07's switch alert says so (every automatic switch
  raises an alert, the user's rule), one alert with the count for several devices; if none works,
  phase 07's "no longer answers to any of …" alert and problem appear. Devices discovery
  didn't find are tried with new credentials only by revision 2's live editing.

- [ ] **Step 1: Write the failing tests** — in `live()`, removing `cred-1` leaves HQ phones with no
  answer and raises the alert for them (as one alert with the count, `${n} devices no longer answer to any of the setup's credentials.`,
  when more than one, my call); replacing `cred-1` with another v2c community they don't accept does
  the same; replacing `cred-2` with the SNMPv3 user `dc-poller` moves the data center devices to it
  with a switch alert, and leaves the head office's routers, firewalls and switches answering none;
  moving `cred-2` above `cred-1` changes no device's answer and raises nothing.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): edited credentials send devices back through their list"`

### Task 4: Devices moved to ping only after go live

**Files:**
- Modify: `logic/plan.ts` and `logic/sizing.ts` (who pings them meanwhile), `logic/fleetAlerts.ts`
- Test: `logic/sizing.test.ts`, `logic/fleetAlerts.test.ts`

**Interfaces:**
- Produces: devices moved to ping only after go live, while no Ping only machine is connected, are
  pinged by the SNMP machines that polled them, at `PING_LOAD`; the agent or machine problem
  `${n} devices moved to ping only are pinged by their SNMP machines until a Ping only machine connects.`
  with the command; once a Ping only machine connects they move to it; SNMP again puts a device back
  as revision 2 polls it.

- [ ] **Step 1: Write the failing tests** — `live()` (no Ping only machine) with 58 devices moved:
  the problem's text, the SNMP machines' load lower by the difference, `roleNeeds(s).ping` 1; after a
  machine joins and takes the ping role, no problem and the 58 on it.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40`; try each
  change in the running app with notes on** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): devices moved to ping only wait on their SNMP machines"`

## Phase end (added 2026-12-09)

The full suite (`npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`) and `npm run build
2>&1 | tail -n 20` clean; in the running app with notes on and off at 1280 and 1366 px, an advanced
setup live with Data center added after go live keeping flow (the waiting problem, its traps line,
the problem gone once its machines are in), its flow moved back (its machines named), and Data
center removed (every one of its machines named, with where to point its devices).

## Requests (2026-12-09)

- 01 (amendA1, as agreed): `SnapshotCluster` carries `flow` and `syslog`, so `golive.baseline` says
  what each cluster kept when monitoring started (Task 1b reads it).
- 08 (as it asked): no version here for a move or a removal; 08 Task 4's "Moved …" and "Removed the
  cluster …" are the history's.
- 07: Task 1c's and Task 2's problems carry `clusters: []` for the setup's own command; if 07
  Task 2's problem list shows nothing for an empty list, Task 1c makes it show that command.

**Self-check against the spec (2026-12-09):** §4 Editing later, a cluster's flow or syslog moved
onto its machines (devices keep sending to the setup's machines until pointed at the cluster's, as
those connect: Task 1b), moved back or the cluster removed (the Overview names the machines with no
work and where to point the devices: Tasks 1c, 2), a cluster's trap address the same way (1b's traps
line, 1c's and 2's trap sentences); §6 a cluster's own trap address only while it keeps flow or
syslog (06's `clusterTrapAddress`, read by 1b and 1c).
