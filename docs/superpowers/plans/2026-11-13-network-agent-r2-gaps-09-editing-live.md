# Revision 2 additions, phase 09: Editing after go live — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Changes made once monitoring runs keep monitoring going and say what's waiting: a cluster
added, widened or removed; a machine whose clusters are gone; credentials edited; devices moved to
ping only before a Ping only machine exists.

**Architecture:** `logic/clusterPlan.ts` (who polls a cluster's devices meanwhile), `logic/plan.ts`,
`logic/fleetAlerts.ts` (problems), `logic/credentialAlerts.ts`, `logic/clusterEdits.ts`; state in
`types.ts` and `data/normalizeFleet.ts` for one new field. Runs in this checkout after 06, 07 and 08.
Model: opus for Task 1.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §4 (Editing later), §5
(Editing credentials after discovery), §9 (Step 4, after go live). **Index:**
`2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under `src/features/network-agent/`.
Fixtures: `live()` and `withClustersLive()` from `logic/testStates.ts`.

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

### Task 2: A cluster removed, and a machine whose clusters are gone

**Files:**
- Modify: `types.ts` (`FleetState.removedClusters: Record<string, string>`, id → name),
  `data/initialState.ts`, `data/normalizeFleet.ts`, `logic/clusterEdits.ts` (`removeCluster` records
  the name while a machine still names the cluster), `logic/roles.ts` (such a machine polls nothing),
  `logic/fleetAlerts.ts`
- Test: `logic/clusterEdits.test.ts`, `logic/fleetAlerts.test.ts`, `data/normalizeFleet.test.ts`

**Interfaces:**
- Produces: a removed cluster's devices go back to the machines for devices in no cluster; a machine
  whose clusters have all been removed polls nothing, and the agent or machine problem
  `${name} was set up for ${cluster}, which no longer exists. Run its command again without a cluster, or with another cluster's.`
  (names joined for several), with the no-cluster command; `removedClusters` is `{}` in a new setup
  and in older saves.

- [ ] **Step 1: Write the failing tests** — removing West in `withClustersLive()` with a West
  machine: West's devices in `collectorPlan`, the machine's share 0, the problem's text naming "West";
  normalizing a save without `removedClusters` gives `{}`.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): a removed cluster's devices go back, and its machine says so"`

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
