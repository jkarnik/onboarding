# Revision 2 additions, phase 01: Groundwork — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every new state field the additions need, with defaults and normalizers, plus the shared
cluster and credential helpers, so phases 02–05 can run in parallel without touching `types.ts`.

**Architecture:** Types in `src/features/network-agent/types.ts`; defaults in `data/initialState.ts`;
one normalizer per slice (`data/normalize*.ts`), called from `normalizeNetworkAgent`
(`data/normalize.ts`); pure helpers in `logic/`. Nothing on screen changes beyond keeping the build
green.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md`. **Index:**
`2026-11-13-network-agent-r2-gaps-00-index.md` (its Global Constraints, Review Focus and
Cross-phase decisions are part of every task here; the names and types below are copied from it).

**Amended 2026-12-09:** a cluster keeps its own Never scan list, IP exclusions, flow and syslog, and a
number for its addresses (spec §4, §13 items 25–27; the index's Cross-phase decisions added on
2026-12-09). Task 4 adds the cluster fields `seq`, `neverScanText`, `excludeText`, `flow`,
`flowRate`, `syslog`, `syslogRate` and `MonitorState.nextClusterSeq`, with test fixtures for
clusters; Task 8 adds `keptVolume` and `keptVolumeProblem`. New Task 8b puts each cluster into the
discovery snapshot (moved here from 04 Task 1, so 04 and 05 can both build on it at once), and new
Task 8c reads the clusters in force (`clustersInForce`, which `deviceCluster` and `savedMonitor`
use) and adds `volumeLeft`. `volumeLeft` lives in `logic/sizing.ts`, not `logic/clusters.ts`, and
`parseVolume` moves to `logic/targets.ts`: `clusters.ts` must import neither `monitor.ts` nor
`discovery.ts`, which import it, and today's code has no import cycle. Task 9's test fixture follows.

All paths below are under `src/features/network-agent/` unless they start with `src/` or `docs/`.
Tests call `normalizeNetworkAgent(saved, initialState())` from `data/normalize.ts`.

---

### Task 1: The setup mode

**Files:**
- Modify: `types.ts` (`SetupMode`, `NetworkAgentState.mode`), `data/initialState.ts`, `data/normalize.ts`
- Test: `data/normalizeSetup.test.ts` (create)

**Interfaces:**
- Produces: `export type SetupMode = 'simple' | 'advanced'` (`types.ts`);
  `export const SETUP_MODES: readonly SetupMode[] = ['simple', 'advanced']` (`data/normalize.ts`,
  beside `AGENT_STATUSES`); `NetworkAgentState.mode: SetupMode`.

- [ ] **Step 1: Write the failing tests**

```ts
test('a new setup is simple', () => {
  expect(initialState().mode).toBe('simple')
})
test('a save without a mode loads as advanced, so nothing set up before is hidden', () => {
  expect(normalizeNetworkAgent({}, initialState()).mode).toBe('advanced')
  expect(normalizeNetworkAgent({ mode: 'expert' }, initialState()).mode).toBe('advanced')
})
test('a saved mode is kept', () => {
  expect(normalizeNetworkAgent({ mode: 'simple' }, initialState()).mode).toBe('simple')
  expect(normalizeNetworkAgent({ mode: 'advanced' }, initialState()).mode).toBe('advanced')
})
```

- [ ] **Step 2: Run them:** `npx vitest run src/features/network-agent/data/normalizeSetup.test.ts` — FAIL (`mode` is undefined).
- [ ] **Step 3: Add the type, the default and the normalizer line.** In `normalizeNetworkAgent`,
  `mode: isOneOf(SETUP_MODES, saved.mode) ? saved.mode : 'advanced'` — the fallback is `'advanced'`,
  not `initial.mode`. Comment it in the file's style: why an old save is advanced.
- [ ] **Step 4: Run them, then `npm test 2>&1 | tail -n 40`** — PASS; fix any test that builds a
  whole `NetworkAgentState` literal by adding `mode`.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): setup mode, simple for new setups"`

### Task 2: The data region, none picked

**Files:**
- Modify: `types.ts` (`DataRegion`, `InstallState.region`), `data/sampleData.ts` (`DATA_REGIONS`
  replaces `REGIONS`), `data/initialState.ts`, `data/normalizeInstall.ts`, `logic/install.ts`,
  `setup/StepInstall.tsx` (only to keep it compiling)
- Test: `data/normalizeInstall.test.ts` (create), `logic/install.test.ts`

**Interfaces:**
- Produces: `export type DataRegion = 'US' | 'US FedRAMP' | 'EU' | 'JP'`;
  `export const DATA_REGIONS: readonly DataRegion[] = ['US', 'US FedRAMP', 'EU', 'JP']`;
  `InstallState.region: DataRegion | null`; `setInstallRegion(s, region: DataRegion): NetworkAgentState`
  (refuses when `regionLocked(s)`, returning `s`); `regionLocked(s: NetworkAgentState): boolean`.

- [ ] **Step 1: Write the failing tests**

```ts
// data/normalizeInstall.test.ts
test('no region is picked in a new setup', () => {
  expect(initialState().install.region).toBeNull()
})
test.each(['US', 'US FedRAMP', 'EU', 'JP'])('a saved region %s is kept', (region) => {
  expect(normalizeNetworkAgent({ install: { region } }, initialState()).install.region).toBe(region)
})
test('any other saved region loads as none picked', () => {
  expect(normalizeNetworkAgent({ install: { region: 'Mars' } }, initialState()).install.region).toBeNull()
})
// logic/install.test.ts
test('the region is locked once a machine has connected, even if it fails later', () => {
  const s = { ...initialState(), install: { ...initialState().install, region: 'EU' as const } }
  expect(regionLocked(s)).toBe(false)
  const joined = { ...s, machines: [{ ...FIRST_MACHINE, status: 'offline' as const }] }
  expect(regionLocked(joined)).toBe(true)
  expect(setInstallRegion(joined, 'US').install.region).toBe('EU')
})
```

- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement.** Initial region `null`; the normalizer keeps one of `DATA_REGIONS`,
  else `null`. In `StepInstall.tsx`, give the existing `Select` `DATA_REGIONS` and `region ?? ''`
  with a "Choose a region" placeholder option; phase 02 builds the real control.
- [ ] **Step 4: Run them, then `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): four data regions, none picked, locked once a machine joins"`

### Task 3: Proxy and image registry

**Files:**
- Modify: `types.ts` (`ImageRegistry`, `InstallState.proxy`, `InstallState.registry`),
  `data/initialState.ts`, `data/normalizeInstall.ts`, `data/sampleData.ts`
- Test: `data/normalizeInstall.test.ts`

**Interfaces:**
- Produces: `export interface ImageRegistry { source: 'new-relic' | 'company'; address: string }`;
  `InstallState.proxy: string`; `InstallState.registry: ImageRegistry`;
  `export const PROXY_EXAMPLE = 'http://proxy.acme.com:3128'` and
  `export const REGISTRY_EXAMPLE = 'artifactory.acme.com/netops-mirror'` (`data/sampleData.ts`).

- [ ] **Step 1: Write the failing tests**

```ts
test('a new setup has no proxy and uses New Relic\'s registry', () => {
  expect(initialState().install.proxy).toBe('')
  expect(initialState().install.registry).toEqual({ source: 'new-relic', address: '' })
})
test('a saved proxy and company registry are kept as typed', () => {
  const install = { proxy: 'http://proxy.acme.com:3128 ', registry: { source: 'company', address: 'artifactory.acme.com/netops-mirror' } }
  const s = normalizeNetworkAgent({ install }, initialState())
  expect(s.install.proxy).toBe('http://proxy.acme.com:3128 ')
  expect(s.install.registry).toEqual(install.registry)
})
test('a registry with an unknown source falls back to New Relic\'s and keeps its address', () => {
  const s = normalizeNetworkAgent({ install: { registry: { source: 'quay', address: 'x' } } }, initialState())
  expect(s.install.registry).toEqual({ source: 'new-relic', address: 'x' })
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement** with `stringOr` and `isOneOf`.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): proxy and image registry state"`

### Task 4: Clusters, and machines' clusters (amended 2026-12-09)

**Files:**
- Modify: `types.ts` (`Cluster`, `MonitorState.clusters`, `MonitorState.nextClusterSeq`,
  `Machine.clusters`), `data/initialState.ts`, `data/normalizeMonitor.ts` (`normalizeClusters`),
  `data/normalizeInstall.ts` (machines), `data/sampleData.ts` (`FIRST_MACHINE.clusters = []`), every
  other `Machine` literal (`grep -rn "dockerVersion:" src/features/network-agent`, e.g.
  `logic/joining.ts`), every whole `MonitorState` literal the build flags (`fillSampleMonitor` in
  `logic/monitor.ts` keeps the setup's `clusters` and `nextClusterSeq` as they are; phase 11 fills
  them), `logic/testStates.ts` (the cluster fixtures)
- Test: `data/normalizeMonitor.test.ts` (create), `data/normalizeInstall.test.ts`

**Interfaces:**
- Produces: `export interface Cluster { id: string; name: string; seq: number; targetsText: string; neverScanText: string; excludeText: string; credentials: 'setup' | 'own'; ownCredentials: SnmpCredential[]; nextCredentialSeq: number; flow: boolean; flowRate: string; syslog: boolean; syslogRate: string }`;
  `MonitorState.clusters: Cluster[]`; `MonitorState.nextClusterSeq: number` (default `1`);
  `Machine.clusters: string[]`. `seq` is 1, 2, 3… in the order the setup's clusters were added,
  never reused, and only builds a cluster's addresses (06). `neverScanText` and `excludeText` are
  the cluster's own Never scan and Exclude IP ranges, one CIDR, dash range or IP per line, as typed.
  `flow`, `flowRate`, `syslog`, `syslogRate`: whether the cluster keeps that kind on machines of its
  own and its expected volume as typed, as `MonitorState` has them.
- Produces, in `logic/testStates.ts` for every later phase's tests:
  `testCluster(id: string, name: string, targetsText: string, more: Partial<Cluster> = {}): Cluster`
  (every other field at its default: `seq: 0`, `''` texts, the setup's credentials, none of its own,
  `nextCredentialSeq: 1`, no flow or syslog); `withCluster(s, c: Cluster): NetworkAgentState` (adds `c`
  at the end of step 2's clusters, giving it `s.monitor.nextClusterSeq` when its `seq` is 0, and moves
  the counter past it); `changeCluster(s, id: string, change: Partial<Cluster>): NetworkAgentState`
  (step 2's cluster with that id, with `change` laid over it). Phases 03 and 04 run side by side, so
  04's and 05's tests build clusters with these and not with 03's reducers.

- [ ] **Step 1: Write the failing tests**

```ts
const WEST = { id: 'west-stores', name: 'West stores', seq: 1, targetsText: '10.20.0.0/16',
  neverScanText: '10.20.99.0/24', excludeText: '10.20.250.0/24', credentials: 'own',
  ownCredentials: [{ id: 'west-stores-cred-1', version: 'v2c', community: 'w-ro' }], nextCredentialSeq: 2,
  flow: true, flowRate: '4,000', syslog: false, syslogRate: '' }
test('a new setup has no clusters, and its first one will be number 1', () => {
  expect([initialState().monitor.clusters, initialState().monitor.nextClusterSeq]).toEqual([[], 1])
})
test('a saved cluster is kept', () => {
  const { monitor } = normalizeNetworkAgent({ monitor: { clusters: [WEST], nextClusterSeq: 2 } }, initialState())
  expect([monitor.clusters, monitor.nextClusterSeq]).toEqual([[WEST], 2])
})
test('a cluster saved before its own lists, flow and syslog loads with none of them', () => {
  const older = { id: WEST.id, name: WEST.name, targetsText: WEST.targetsText, credentials: WEST.credentials,
    ownCredentials: WEST.ownCredentials, nextCredentialSeq: WEST.nextCredentialSeq }
  const [c] = normalizeNetworkAgent({ monitor: { clusters: [older] } }, initialState()).monitor.clusters
  expect(c).toMatchObject({ seq: 1, neverScanText: '', excludeText: '', flow: false, flowRate: '', syslog: false, syslogRate: '' })
})
test('a cluster without a valid number gets the counter\'s next, and the counter passes them all', () => {
  const clusters = [{ ...WEST, seq: 2 }, { ...WEST, id: 'b', name: 'B', seq: undefined },
    { ...WEST, id: 'c', name: 'C', seq: 2 }, { ...WEST, id: 'd', name: 'D', seq: 1.5 }]
  const { monitor } = normalizeNetworkAgent({ monitor: { clusters, nextClusterSeq: 1 } }, initialState())
  expect(monitor.clusters.map((c) => c.seq)).toEqual([2, 3, 4, 5])
  expect(monitor.nextClusterSeq).toBe(6)
  expect(normalizeNetworkAgent({ monitor: { clusters: [WEST], nextClusterSeq: 7 } }, initialState()).monitor.nextClusterSeq).toBe(7)
})
test('a cluster keeps its flow answer as saved, even in a setup without flow', () => {
  const [c] = normalizeNetworkAgent({ monitor: { flow: false, clusters: [WEST] } }, initialState()).monitor.clusters
  expect([c.flow, c.flowRate]).toEqual([true, '4,000'])
})
test('a cluster without an id or name, or repeating an earlier one\'s, is dropped', () => {
  const clusters = [WEST, { ...WEST, name: 'Other' }, { ...WEST, id: 'other', name: ' west STORES ' }, { ...WEST, id: '' }]
  expect(normalizeNetworkAgent({ monitor: { clusters } }, initialState()).monitor.clusters).toEqual([WEST])
})
test('a cluster\'s credentials source falls back to the setup\'s, and its counter passes its ids', () => {
  const saved = { ...WEST, credentials: 'mine', nextCredentialSeq: 1,
    ownCredentials: [...WEST.ownCredentials, { id: 'west-stores-cred-7', version: 'v2c', community: 'b' }, { id: 'x', version: 'v9' }] }
  const [c] = normalizeNetworkAgent({ monitor: { clusters: [saved] } }, initialState()).monitor.clusters
  expect(c.credentials).toBe('setup')
  expect(c.ownCredentials.map((o) => o.id)).toEqual(['west-stores-cred-1', 'west-stores-cred-7'])
  expect(c.nextCredentialSeq).toBe(8)
})
// data/normalizeInstall.test.ts
test('a saved machine without clusters loads with none, and only strings are kept', () => {
  const machines = [{ ...FIRST_MACHINE, clusters: undefined }, { ...FIRST_MACHINE, name: 'b', clusters: ['dc', 3] }]
  expect(normalizeNetworkAgent({ machines }, initialState()).machines.map((m) => m.clusters)).toEqual([[], ['dc']])
})
// logic/testStates.ts's fixtures, in data/normalizeMonitor.test.ts
test('test clusters are numbered as they are added', () => {
  const s = withCluster(withCluster(initialState(), testCluster('a', 'A', '10.1.0.0/24')), testCluster('b', 'B', '10.2.0.0/24'))
  expect([s.monitor.clusters.map((c) => c.seq), s.monitor.nextClusterSeq]).toEqual([[1, 2], 3])
  expect(changeCluster(s, 'b', { flow: true }).monitor.clusters[1].flow).toBe(true)
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/data/normalizeMonitor.test.ts src/features/network-agent/data/normalizeInstall.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** Reuse `normalizeCredential` for own credentials; names compare trimmed
  and case-insensitively. The texts and rates are kept as typed (`stringOr`, `''`), and `flow` and
  `syslog` with `booleanOr` (`false`). A cluster keeps its flow or syslog answer even when the setup
  doesn't collect that kind: the readers leave it out (Tasks 8 and 8c, the index's "never kept by a
  cluster, whatever is saved"), so turning the setup's answer back on brings the cluster's back, as
  revision 2 keeps a volume typed under a No. Clusters are dropped first, then numbered: a `seq` is
  valid when it's a whole number from 1 up that no earlier kept cluster has; each cluster without a
  valid one, in list order, gets the counter's next number, the counter starting at the larger of
  the saved `nextClusterSeq` (when it's a whole number from 1 up) and one past every valid `seq`.
  `nextClusterSeq` ends past every cluster's number and never below the saved one. Comment both
  rules in the file's style: why a number is never reused (a removed cluster's machines may still
  hold its addresses). Then the fixtures in `logic/testStates.ts`, commented like the file's others.
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): clusters with their own lists, flow and syslog, and machines' clusters, in the state"`

### Task 5: Traps, ping only and the devices' Demo events

**Files:**
- Modify: `types.ts` (`MonitorState.traps`, `ReviewState.pingOnly`, `DeviceEventsState`,
  `NetworkAgentState.devices`), `data/initialState.ts`, `data/normalizeMonitor.ts`,
  `data/normalizeReview.ts`, `data/normalize.ts`
- Create: `data/normalizeDevices.ts`
- Test: `data/normalizeDevices.test.ts` (create), `data/normalizeReview.test.ts`, `data/normalizeMonitor.test.ts`

**Interfaces:**
- Produces: `MonitorState.traps: boolean`; `ReviewState.pingOnly: string[]`;
  `export interface DeviceEventsState { offline: string[]; snmpStopped: string[]; pingBlocked: string[]; credentialChanged: Record<string, 'switched' | 'none'>; refuseFailover: string[]; traps: { today: number; unknownSenders: string[] } }`;
  `NetworkAgentState.devices: DeviceEventsState`;
  `normalizeDevices(saved: unknown, initial: DeviceEventsState): DeviceEventsState`.

- [ ] **Step 1: Write the failing tests**

```ts
const NONE = { offline: [], snmpStopped: [], pingBlocked: [], credentialChanged: {}, refuseFailover: [], traps: { today: 0, unknownSenders: [] } }
test('a new setup has no traps answer, no ping-only devices and no device events', () => {
  const s = initialState()
  expect([s.monitor.traps, s.review.pingOnly, s.devices]).toEqual([false, [], NONE])
})
test('saved device events are kept, and what can\'t be read is dropped', () => {
  const devices = { offline: ['dev-1', 'dev-1', 7], snmpStopped: ['dev-2'], pingBlocked: [], refuseFailover: ['dev-3'],
    credentialChanged: { 'dev-4': 'switched', 'dev-5': 'none', 'dev-6': 'maybe' },
    traps: { today: 1204, unknownSenders: ['10.64.3.77', 'not-an-ip'] } }
  expect(normalizeNetworkAgent({ devices }, initialState()).devices).toEqual({
    offline: ['dev-1'], snmpStopped: ['dev-2'], pingBlocked: [], refuseFailover: ['dev-3'],
    credentialChanged: { 'dev-4': 'switched', 'dev-5': 'none' },
    traps: { today: 1204, unknownSenders: ['10.64.3.77'] } })
})
test('a trap count that isn\'t a whole number from 0 up loads as 0', () => {
  expect(normalizeNetworkAgent({ devices: { traps: { today: -3 } } }, initialState()).devices.traps.today).toBe(0)
})
// data/normalizeReview.test.ts
test('ping-only device ids are kept once each', () => {
  expect(normalizeNetworkAgent({ review: { pingOnly: ['dev-9', 'dev-9', 'dev-10229'] } }, initialState()).review.pingOnly)
    .toEqual(['dev-9', 'dev-10229'])
})
// data/normalizeMonitor.test.ts
test('a saved traps answer is kept', () => {
  expect(normalizeNetworkAgent({ monitor: { traps: true } }, initialState()).monitor.traps).toBe(true)
})
```

- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement.** Id lists repaired like `normalizeDeviceIds` (strings, once each, in
  order); `today` with `tickCountOr`; an unknown sender kept when `ipToNumber` reads it.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): traps answer, ping-only devices and device events in the state"`

### Task 6: The ping only role, and grown clusters

**Files:**
- Modify: `types.ts` (`MachineRole`, `FleetState.grownClusters`), `logic/roles.ts`
  (`MACHINE_ROLE_MEMBERS`, `MACHINE_ROLES`), `logic/sizing.ts` (`ROLE_LABELS`, `roleNeeds`),
  `data/initialState.ts`, `data/normalizeFleet.ts`, and any `switch` or record over roles the
  build then flags (from revision 2's 08a: `logic/failover.ts`, `logic/roleCapacity.ts`,
  `logic/machineRows.ts`), where `ping` behaves as `snmp` does for a container's work
- Test: `logic/roles.test.ts`, `logic/sizing.test.ts`, `data/normalizeFleet.test.ts`

**Interfaces:**
- Produces: `MachineRole = 'snmp' | 'ping' | 'flow' | 'syslog' | 'failover'`;
  `MACHINE_ROLES = ['snmp', 'ping', 'flow', 'syslog', 'failover']`; `ROLE_LABELS.ping = 'Ping only'`;
  `roleNeeds(s).ping` is `0` until phase 05; `FleetState.roles.ping: string[]`;
  `FleetState.grownClusters: string[]`.

- [ ] **Step 1: Write the failing tests**

```ts
// logic/roles.test.ts
test('roles are given in the order SNMP polling, ping only, flow, syslog, failover', () => {
  expect(MACHINE_ROLES).toEqual(['snmp', 'ping', 'flow', 'syslog', 'failover'])
})
// logic/sizing.test.ts
test('the ping only role is labelled and needs no machine yet', () => {
  expect(ROLE_LABELS.ping).toBe('Ping only')
  expect(roleNeeds(initialState()).ping).toBe(0)
})
// data/normalizeFleet.test.ts — through normalizeNetworkAgent
test('a save without the ping role or grown clusters loads with none', () => {
  const fleet = { roles: { snmp: ['nyc-netagent-01'], flow: [], syslog: [], failover: [] }, joining: 0, flowRaised: false, containers: {} }
  const s = normalizeNetworkAgent({ machines: [FIRST_MACHINE], fleet }, initialState())
  expect([s.fleet.roles.ping, s.fleet.grownClusters]).toEqual([[], []])
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement**; keep `NO_FLEET`-style fixtures in other
  tests compiling by adding `ping: []` and `grownClusters: []`.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`; `npm run build 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the ping only role, given after SNMP polling"`

### Task 7: The registry's upgrade fields

**Files:**
- Modify: `types.ts` (`UpgradeState.imagesFound`, `UpgradeState.pullFailed`), `data/initialState.ts`,
  `data/normalizeUpgrade.ts`
- Test: `data/normalizeUpgrade.test.ts` (create)

**Interfaces:**
- Produces: `UpgradeState.imagesFound: number` (0–2, default 2); `UpgradeState.pullFailed: string | null`
  (default `null`; a machine's name).

- [ ] **Step 1: Write the failing tests**

```ts
test('a new setup finds both images and has no failed pull', () => {
  expect([initialState().upgrade.imagesFound, initialState().upgrade.pullFailed]).toEqual([2, null])
})
test.each([[0, 0], [1, 1], [2, 2], [3, 2], [-1, 2], [1.5, 2]])('saved images found %s loads as %s', (saved, loaded) => {
  expect(normalizeNetworkAgent({ upgrade: { imagesFound: saved } }, initialState()).upgrade.imagesFound).toBe(loaded)
})
test('a failed pull is kept only for a saved machine', () => {
  const machines = [FIRST_MACHINE]
  expect(normalizeNetworkAgent({ machines, upgrade: { pullFailed: 'nyc-netagent-01' } }, initialState()).upgrade.pullFailed).toBe('nyc-netagent-01')
  expect(normalizeNetworkAgent({ machines, upgrade: { pullFailed: 'gone' } }, initialState()).upgrade.pullFailed).toBeNull()
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement** (the machine check needs the repaired
  machines; do it where `normalizeNetworkAgent` already checks names against machines).
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): registry upgrade fields in the state"`

### Task 8: Cluster helpers (amended 2026-12-09)

**Files:**
- Create: `logic/clusters.ts`
- Modify: `logic/targets.ts` (`parseVolume` and its pattern move here from `logic/monitor.ts`),
  `logic/monitor.ts` (`export { parseVolume } from './targets'`, so no other import changes)
- Test: `logic/clusters.test.ts` (create); `logic/monitor.test.ts` passes unchanged

**Interfaces:**
- Consumes: `parseTargets`, `TargetEntry` (`start`, `end`, `text`), `formatCount` and now
  `parseVolume` from `logic/targets.ts`; `testCluster` (Task 4); `import type { DataKind } from './sizing'`.
  `clusters.ts` imports nothing else at run time: `monitor.ts` (03 Task 5), `discovery.ts` (04 Task 1)
  and `exclusions.ts` (04) import it, and the feature has no import cycle today.
- Produces: `keptVolume(c: Cluster, kind: DataKind): number`: the cluster's volume of that kind when
  it keeps it (`c.flow` or `c.syslog`) and its rate reads as a volume (`parseVolume`), else 0.
  `keptVolumeProblem(s: NetworkAgentState): string | null`: step 2's check, on step 2's own answers
  (`s.monitor` and `s.monitor.clusters`): for flow, then syslog, when the setup collects that kind with
  a volume that reads, and its clusters' `keptVolume`s add up to more than it,
  `` `Clusters keep ${formatCount(kept)} flow records a second, more than the ${formatCount(total)} expected in all.` ``
  (`syslog messages` for syslog); else null. Equal is fine. A kind the setup doesn't collect, or
  whose own volume doesn't read yet (step 2 says so first), isn't checked.
  `possessive(name: string): string`: "Data center's", "West stores'" (an apostrophe alone after a
  final s, as the spec writes "West stores' machine"); 03, 04 and 07 name a cluster's ranges,
  exclusions and machines with it.
- Produces (as before): `clusterIdFor(name: string, taken: readonly string[]): string`;
  `export interface ClusterOverlap { clusterId: string; otherName: string; otherEntry: string }`;
  `clusterOverlaps(clusters: readonly Cluster[]): ClusterOverlap[]`;
  `overlapMessage(o: ClusterOverlap): string`;
  `clusterOfAddress(address: number, clusters: readonly Cluster[]): Cluster | null`;
  `deviceCluster(device: Device, s: NetworkAgentState): Cluster | null` (by `device.ip`).

- [ ] **Step 1: Write the failing tests**

```ts
const c = testCluster
test.each([
  ['West stores', [], 'west-stores'], ['West stores', ['west-stores'], 'west-stores-2'],
  ['West stores', ['west-stores', 'west-stores-2'], 'west-stores-3'],
  ['  Data Center #1 ', [], 'data-center-1'], ['###', [], 'cluster'], ['###', ['cluster'], 'cluster-2'],
])('the id for %j with %j taken is %s', (name, taken, id) => expect(clusterIdFor(name, taken)).toBe(id))
test('a later cluster overlapping an earlier one is reported once, naming the earlier entry as typed', () => {
  const west = c('west', 'West stores', '10.99.0.0/16\n10.20.0.0/16')
  const later = c('north', 'North', '10.20.4.0/22')
  expect(clusterOverlaps([west, later])).toEqual([{ clusterId: 'north', otherName: 'West stores', otherEntry: '10.20.0.0/16' }])
})
test('single IPs and dash ranges overlap as their addresses do', () => {
  const a = c('a', 'A', '10.30.0.1-10.30.0.10')
  expect(clusterOverlaps([a, c('b', 'B', '10.30.0.10-10.30.0.20')])).toHaveLength(1)
  expect(clusterOverlaps([a, c('b', 'B', '10.30.0.11-10.30.0.20')])).toEqual([])
  expect(clusterOverlaps([c('w', 'W', '10.20.0.0/16'), c('x', 'X', '10.20.0.5')])).toHaveLength(1)
})
test('lines that aren\'t targets are left to step 2', () => {
  expect(clusterOverlaps([c('a', 'A', 'not a range'), c('b', 'B', 'not a range')])).toEqual([])
})
test('the overlap message', () => {
  expect(overlapMessage({ clusterId: 'n', otherName: 'West stores', otherEntry: '10.20.0.0/16' }))
    .toBe('Overlaps West stores (10.20.0.0/16). Clusters can\'t overlap.')
})
test('the cluster of an address', () => {
  const north = c('n', 'Stores north', '10.64.60.0/25'), south = c('s', 'Stores south', '10.64.60.128/25')
  expect(clusterOfAddress(ipToNumber('10.64.60.200')!, [north, south])).toBe(south)
  expect(clusterOfAddress(ipToNumber('10.64.61.1')!, [north, south])).toBeNull()
})
const dc = c('dc', 'Data center', '10.10.0.0/20', { flow: true, flowRate: '8,000', syslog: true, syslogRate: '800' })
const stores = c('stores', 'Stores', '10.64.0.0/19', { flow: true, flowRate: '4,000' })
const setup = (clusters: Cluster[], monitor: Partial<MonitorState> = {}): NetworkAgentState => {
  const s = initialState()
  return { ...s, monitor: { ...s.monitor, flow: true, flowRate: '12,000', syslog: true, syslogRate: '3,000', clusters, ...monitor } }
}
test('a cluster keeps a volume only with Yes and a whole number above 0', () => {
  expect([keptVolume(dc, 'flow'), keptVolume(dc, 'syslog'), keptVolume(stores, 'syslog')]).toEqual([8000, 800, 0])
  expect(keptVolume({ ...dc, flowRate: '4.5' }, 'flow')).toBe(0)
  expect(keptVolume({ ...dc, flow: false }, 'flow')).toBe(0)
})
test('clusters may keep all of the setup\'s volume, and no more, flow first', () => {
  expect(keptVolumeProblem(setup([dc, stores]))).toBeNull()
  expect(keptVolumeProblem(setup([dc, { ...stores, flowRate: '4,001' }, { ...dc, id: 'b', syslogRate: '2,500' }])))
    .toBe('Clusters keep 20,001 flow records a second, more than the 12,000 expected in all.')
  expect(keptVolumeProblem(setup([{ ...dc, syslogRate: '3,200' }])))
    .toBe('Clusters keep 3,200 syslog messages a second, more than the 3,000 expected in all.')
})
test('a kind the setup doesn\'t collect, or has no volume for yet, isn\'t checked', () => {
  const big = { ...dc, flowRate: '20,000' }
  expect(keptVolumeProblem(setup([big], { flow: false }))).toBeNull()
  expect(keptVolumeProblem(setup([big], { flowRate: '' }))).toBeNull()
})
test('a cluster\'s name owns its ranges', () => {
  expect([possessive('Data center'), possessive('West stores')]).toEqual(["Data center's", "West stores'"])
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/clusters.test.ts src/features/network-agent/logic/monitor.test.ts 2>&1 | tail -n 40` — FAIL (no module).
- [ ] **Step 3: Implement** the nine functions; a cluster overlaps an earlier one when any of its
  entries' `[start, end]` meets any of the earlier one's. Move `parseVolume` (with `VOLUME_TEXT` and
  their comments) to `logic/targets.ts` as it is, re-exported from `monitor.ts`.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS. **Step 5: Commit** — `git commit -m "feat(network-agent): cluster ids, overlaps, lookups and kept volumes"`

### Task 8b: The snapshot's clusters (added 2026-12-09)

**Files:**
- Modify: `types.ts` (`SnapshotCluster`, `DiscoverySnapshot.clusters`), `data/normalizeDiscovery.ts`
  (`normalizeSnapshot`), `logic/discovery.ts` (`snapshotOfStep2` only)
- Test: `data/normalizeDiscovery.test.ts` (create), `logic/discovery.test.ts`

**Interfaces:**
- Consumes: Task 4's cluster fields; `credentialProblem` (`logic/credentials.ts`).
- Produces: `export interface SnapshotCluster { id: string; seq: number; targetsText: string; neverScanText: string; excludeText: string; credentialIds: string[] | null; flow: boolean; flowRate: string; syslog: boolean; syslogRate: string }`
  (`credentialIds` is `null` for the setup's credentials, else the ids of the cluster's complete own
  credentials in the order they're tried; no secret is kept, as for the setup's list);
  `DiscoverySnapshot.clusters?: SnapshotCluster[]`, which `snapshotOfStep2` always sets (`[]` with
  none) and a save made before it lacks. `golive.baseline` gets it too, being a snapshot. Nothing
  compares it yet: 04 Task 1 adds it to the scope and to the live editing of step 2, and Task 8c
  reads it.

- [ ] **Step 1: Write the failing tests**

```ts
// logic/discovery.test.ts
test('the snapshot keeps each cluster\'s answers, and only the ids of its complete own credentials', () => {
  const own = [{ id: 'data-center-cred-1', version: 'v2c' as const, community: '' },
    { id: 'data-center-cred-2', version: 'v2c' as const, community: 'dc-ro' }]
  const dc = testCluster('data-center', 'Data center', '10.10.0.0/20', { neverScanText: '10.10.9.0/24',
    excludeText: '10.10.12.0/24', credentials: 'own', ownCredentials: own, nextCredentialSeq: 3, flow: true, flowRate: '4,000' })
  const s = withCluster(withCluster(fillSampleMonitor(startSetup(initialState())), dc), testCluster('lab', 'Lab', '10.10.30.0/24'))
  expect(snapshotOfStep2(s).clusters).toEqual([
    { id: 'data-center', targetsText: '10.10.0.0/20', neverScanText: '10.10.9.0/24', excludeText: '10.10.12.0/24',
      credentialIds: ['data-center-cred-2'], flow: true, flowRate: '4,000', syslog: false, syslogRate: '' },
    { id: 'lab', targetsText: '10.10.30.0/24', neverScanText: '', excludeText: '', credentialIds: null,
      flow: false, flowRate: '', syslog: false, syslogRate: '' },
  ])
  expect(snapshotOfStep2(fillSampleMonitor(startSetup(initialState()))).clusters).toEqual([])
})
// data/normalizeDiscovery.test.ts
const CLUSTER = { id: 'dc', targetsText: '10.10.0.0/20', neverScanText: '', excludeText: '', credentialIds: null,
  flow: true, flowRate: '4,000', syslog: false, syslogRate: '' }
const SNAPSHOT = { targetsText: '10.10.0.0/16', neverScanText: '', credentialIds: ['cred-1'], flow: true, syslog: false }
test('a snapshot\'s clusters are kept, and what can\'t be read is dropped', () => {
  const clusters = [CLUSTER, { id: 3 }, { ...CLUSTER }, { ...CLUSTER, id: 'b', credentialIds: ['x', 4], flowRate: 7 }]
  expect(normalizeSnapshot({ ...SNAPSHOT, clusters })?.clusters)
    .toEqual([CLUSTER, { ...CLUSTER, id: 'b', credentialIds: ['x'], flowRate: '' }])
})
test('a snapshot saved before clusters has none to compare', () => {
  expect(normalizeSnapshot(SNAPSHOT)?.clusters).toBeUndefined()
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/data/normalizeDiscovery.test.ts src/features/network-agent/logic/discovery.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** `normalizeSnapshot` keeps `clusters` when it's a list, as it keeps the
  snapshot's other later fields: an entry needs a string `id` no earlier entry has; its texts and
  rates are strings or `''`, its answers booleans or `false`, and `credentialIds` is `null`, or the
  strings of a list (anything else reads as `null`). Not a list: left out. Comment the new field in
  `types.ts` in the style of the snapshot's comment (what each part keeps, and that a snapshot without
  it compares as unchanged).
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): each cluster in the discovery snapshot"`

### Task 8c: The clusters in force, and the setup's share of flow and syslog (added 2026-12-09)

**Controller's ruling (2026-12-09):** this task also adds `credentialsInForce(s)` beside
`clustersInForce` (the setup's credentials as last saved once the first discovery is done, else step
2's), and `allowedCredentials` reads it, so a credential edit after discovery moves nothing before Save.
A removal is the exception: it acts at once, since the snapshot keeps no secrets to hold a removed
credential in force or bring it back with Discard, as revision 2's `savedMonitor` does (phase end
ruling, 2026-12-10).
If `snapshotDevices(snapshot)` (04 T1) can't tell which credential a device accepts from ids alone,
it takes the state too.

**Files:**
- Modify: `logic/clusters.ts` (`clustersInForce`; `deviceCluster` reads it), `logic/discovery.ts`
  (`savedMonitor` lays `clusters` over), `logic/sizing.ts` (`volumeLeft`)
- Test: `logic/clusters.test.ts`, `logic/sizing.test.ts`

**Interfaces:**
- Consumes: Task 8b's `DiscoverySnapshot.clusters`; `keptVolume` (Task 8); `oncePerState`
  (`logic/memo.ts`); `expectedVolumes`, `listenersInForce` (`logic/discovery.ts`, in `sizing.ts` only).
- Produces: `clustersInForce(s: NetworkAgentState): readonly Cluster[]`, memoized per state: step 2's
  clusters (`s.monitor.clusters` itself) until the first discovery is done, and also with a snapshot
  saved before clusters; after it, the snapshot's clusters in its order, each step 2's cluster with
  the same id (its name, `seq`, `nextCredentialSeq` and credential values) with the snapshot's
  `targetsText`, `neverScanText`, `excludeText`, `flow`, `flowRate`, `syslog` and `syslogRate` laid
  over, `credentials: 'setup'` when its `credentialIds` is null, else `'own'` with `ownCredentials`
  those of step 2's list the snapshot names, in its order. A cluster added since isn't in force; one
  removed since isn't brought back, as `savedMonitor` treats credentials. It reads `s.discovery` with
  `savedMonitor`'s rule (status `done` with a snapshot), so `clusters.ts` needn't import
  `discovery.ts`. `savedMonitor(s).clusters` holds `clustersInForce(s)` (a copy of the list, since
  `MonitorState.clusters` isn't read-only), so Discard changes in step 2 puts the clusters back too, except one removed: a removal acts at once
(phase end ruling, 2026-12-10).
  `deviceCluster(device, s)` looks the device up in `clustersInForce(s)`, each cluster's ranges read
  once per state, since it's asked for every device: step 4, step 6 and the Overview see the
  clusters as saved, and step 2's own screens read `s.monitor.clusters`.
- Produces: `volumeLeft(s: NetworkAgentState, kind: DataKind): number` in `logic/sizing.ts`: 0 when
  the setup doesn't collect that kind in force (`listenersInForce`); else its volume in force
  (`expectedVolumes(s)[kind]`, 0 when it doesn't read) less the `keptVolume`s of `clustersInForce(s)`,
  never below 0. 05 sizes the setup's flow and syslog machines by it; 06 sizes each cluster's.

- [ ] **Step 1: Write the failing tests**

```ts
const firstIn = (cidr: string) => buildInventory().find((d) => inTargets(parseTargets(cidr).entries, ipToNumber(d.ip)!))!
const filled = () => fillSampleMonitor(startSetup(initialState()))
const discoveredWith = (...clusters: Cluster[]) =>
  skipDiscovery(startDiscovery(clusters.reduce((s, c) => withCluster(s, c), filled())))
const dc = testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21',
  { flow: true, flowRate: '4,000', syslog: true, syslogRate: '800' })
// logic/clusters.test.ts
test('until the first discovery is done, step 2\'s clusters are in force', () => {
  const s = withCluster(filled(), dc)
  expect(clustersInForce(s)).toBe(s.monitor.clusters)
})
test('after it, the clusters as last saved: an edit and an added cluster wait for step 2\'s save', () => {
  const s = discoveredWith(dc)
  const edited = withCluster(changeCluster(s, 'data-center', { name: 'DC', flowRate: '6,000' }), testCluster('lab', 'Lab', '10.10.30.0/24'))
  expect(clustersInForce(edited).map((c) => [c.id, c.name, c.flowRate])).toEqual([['data-center', 'DC', '4,000']])
  expect(savedMonitor(edited)?.clusters).toEqual(clustersInForce(edited))
})
test('a device\'s cluster is the one in force', () => {
  const device = firstIn('10.10.0.0/20')
  expect(deviceCluster(device, withCluster(discoveredWith(), dc))).toBeNull()
  expect(deviceCluster(device, discoveredWith(dc))?.id).toBe('data-center')
})
// logic/sizing.test.ts
test('the setup keeps what its clusters don\'t, never below 0, and none of a kind it doesn\'t collect', () => {
  expect([volumeLeft(discoveredWith(dc), 'flow'), volumeLeft(discoveredWith(dc), 'syslog')]).toEqual([8000, 2200])
  expect(volumeLeft(withCluster(filled(), { ...dc, flowRate: '20,000' }), 'flow')).toBe(0)
  const noFlow = skipDiscovery(startDiscovery(withCluster(setFlow(filled(), false), dc)))
  expect(volumeLeft(noFlow, 'flow')).toBe(0)
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/clusters.test.ts src/features/network-agent/logic/sizing.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement**, with comments in each file's style: in `discovery.ts`, that the clusters
  in force follow the same rule as the rest of `savedMonitor`; in `clusters.ts`, why it reads the
  state and not `savedMonitor` (no import cycle).
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the clusters in force, and the flow and syslog clusters leave the setup"`

### Task 9: Each device's credential (amended 2026-12-09)

**Controller's ruling (2026-12-10, from Task 8c):** `allowedCredentials` reads the credentials in
force, `credentialsInForce(s)` (Task 8c, `logic/clusters.ts`), not `s.monitor.credentials`, so an
edit after the first discovery moves nothing before Save, except a removal, which acts at once
(phase end ruling, 2026-12-10).

**Files:**
- Create: `logic/deviceCredentials.ts`
- Test: `logic/deviceCredentials.test.ts` (create)

**Interfaces:**
- Consumes: `deviceCluster` (Task 8, reading the clusters in force since Task 8c, so a cluster's own
  list is the one last saved); `credentialProblem` (`logic/credentials.ts`); `Device`
  (`logic/inventory.ts`); `s.devices.credentialChanged` (Task 5); `testCluster` (Task 4).
- Produces: `allowedCredentials(device: Device, s: NetworkAgentState): { list: SnmpCredential[]; cluster: Cluster | null }`
  (complete credentials only, in order: the cluster's own when `credentials === 'own'`, else the
  setup's); `acceptsCredential(device: Device, c: SnmpCredential): boolean` (the index's sample
  rule, by address: DC `10.10.0.0/20` and `10.10.16.0/21`, HQ `10.10.24.0/22` with its routers,
  firewalls and switches apart, lab `10.10.30.0/24`, stores `10.64.0.0/16`, anything else as the
  lab); `export interface AnsweredTo { credentialId: string; position: number; cluster: Cluster | null }`
  (`position` is the 1-based place in the list as step 2 shows it, every credential counted);
  `answeredTo(device: Device, s: NetworkAgentState): AnsweredTo | null`;
  `answeredToLabel(a: AnsweredTo, c: SnmpCredential): string`.

- [ ] **Step 1: Write the failing tests** (`SAMPLE_CREDENTIALS` is cred-1 v2c `acme-ro-7Rq2`, cred-2 v3 `nr-poller`)

```ts
const host = (h: string) => buildInventory().find((d) => d.hostname === h)!
const setupWith = (clusters: Cluster[] = []) => {
  const s = initialState()
  return { ...s, monitor: { ...s.monitor, credentials: SAMPLE_CREDENTIALS, clusters } }
}
test('a head office router answers to the SNMPv3 user, a phone to the community', () => {
  const s = setupWith()
  expect(answeredTo(host('NY-NYC-HQ01-RTR1'), s)).toEqual({ credentialId: 'cred-2', position: 2, cluster: null })
  expect(answeredToLabel(answeredTo(host('NY-NYC-HQ01-RTR1'), s)!, SAMPLE_CREDENTIALS[1])).toBe('SNMPv3 user nr-poller')
  const phone = buildInventory().find((d) => d.siteId === host('NY-NYC-HQ01-RTR1').siteId && d.category === 'phone')!
  expect(answeredToLabel(answeredTo(phone, s)!, SAMPLE_CREDENTIALS[0])).toBe('SNMPv2c community 1')
})
test('a cluster with its own list is tried with only that, and its label names it', () => {
  const own: SnmpCredential = { id: 'stores-cred-1', version: 'v2c', community: 'stores-ro-4Lp9' }
  const stores = testCluster('stores', 'Stores', '10.64.0.0/19', { credentials: 'own', ownCredentials: [own], nextCredentialSeq: 2 })
  const store = buildInventory().find((d) => d.ip.startsWith('10.64.1.'))!
  const s = setupWith([stores])
  expect(allowedCredentials(store, s)).toEqual({ list: [own], cluster: stores })
  expect(answeredToLabel(answeredTo(store, s)!, own)).toBe('Stores · SNMPv2c community 1')
})
test('a data center device accepts both v3 users and no community', () => {
  const sw = host('TX-DAL-DC01-SW1')
  expect(acceptsCredential(sw, SAMPLE_CREDENTIALS[1])).toBe(true)
  expect(acceptsCredential(sw, { id: 'x', ...SAMPLE_CREDENTIALS[1], user: 'dc-poller' })).toBe(true)
  expect(acceptsCredential(sw, SAMPLE_CREDENTIALS[0])).toBe(false)
})
test('after the Demo\'s change one device switches and one answers none', () => {
  const s = setupWith()
  const sw = host('NY-NYC-HQ01-SW1'), ups = host('NY-NYC-HQ01-UPS1')
  const changed = { ...s, devices: { ...s.devices, credentialChanged: { [sw.id]: 'switched' as const, [ups.id]: 'none' as const } } }
  expect(answeredTo(sw, changed)?.credentialId).toBe('cred-1')
  expect(answeredTo(ups, changed)).toBeNull()
})
test('an incomplete credential is skipped', () => {
  const s = setupWith()
  const blank = { ...s, monitor: { ...s.monitor, credentials: [{ id: 'cred-1', version: 'v2c' as const, community: '' }, SAMPLE_CREDENTIALS[1]] } }
  expect(allowedCredentials(host('NY-NYC-HQ01-RTR1'), blank).list.map((c) => c.id)).toEqual(['cred-2'])
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.** With `'switched'`, the device answers the
  first allowed credential other than the one it would answer normally; with `'none'`, nothing.
  If a hostname above differs in the inventory, use the first device of that site and kind, and
  note it in the report.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`; `npm run build 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the credential each device answers to"`

### Task 10: The offline count

**Files:**
- Modify: `types.ts` (`MissedPings`, `PollingState.offlineAfter`), `data/initialState.ts`,
  `logic/polling.ts`, `data/normalizePolling.ts`
- Test: `data/normalizePolling.test.ts`, `logic/polling.test.ts`

**Interfaces:**
- Produces: `type MissedPings = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10`; `PollingState.offlineAfter:
  MissedPings` (how many missed pings in a row make a device offline, default `3`); in
  `logic/polling.ts`, `MISSED_PINGS_CHOICES: readonly MissedPings[]` (built from a
  `Record<MissedPings, true>`, as `PING_CHOICES` is), `isMissedPings(v: unknown): v is MissedPings`
  and `missedPingsWords(n: MissedPings): string`. Phases 05, 07, 08 and 10 use them.

- [ ] **Step 1: Write the failing tests**

```ts
// data/normalizePolling.test.ts
test('a new setup marks a device offline after 3 missed pings', () => {
  expect(initialState().polling.offlineAfter).toBe(3)
})
test.each([[1, 1], [5, 5], [10, 10], [0, 3], [11, 3], [2.5, 3], ['4', 3], [undefined, 3]])(
  'a saved offline count of %s loads as %s', (saved, loaded) => {
    const polling = { ...initialState().polling, offlineAfter: saved }
    expect(normalizeNetworkAgent({ polling }, initialState()).polling.offlineAfter).toBe(loaded)
  })
// logic/polling.test.ts
test('the offline count runs from 1 to 10, worded for one or more', () => {
  expect(MISSED_PINGS_CHOICES).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  expect([missedPingsWords(1), missedPingsWords(3)]).toEqual(['1 missed ping', '3 missed pings'])
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement:** `normalizePolling` keeps `offlineAfter`
  when `isMissedPings` reads it, else the initial value.
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the offline count in the state"`

## Requests (added 2026-12-09)

- **04 Task 1:** the snapshot's clusters come from Task 8b, so it no longer changes `types.ts` or
  `data/normalizeDiscovery.ts`; its tests build clusters with `testCluster`, `withCluster` and
  `changeCluster` (Task 4), since 03's reducers are built beside it (04's amendment does both).
- **06, 07, 09:** `volumeLeft` is in `logic/sizing.ts` and `clustersInForce` in `logic/clusters.ts`;
  outside step 2, clusters are read through `clustersInForce` or `deviceCluster`, never
  `s.monitor.clusters`.
- **The index:** its 2026-12-09 decisions put `volumeLeft` in `logic/clusters.ts`; it is in
  `logic/sizing.ts` (Task 8c). They gain `SnapshotCluster` and `DiscoverySnapshot.clusters`
  (Task 8b) and `clustersInForce` (Task 8c), and the Phases table's 04 row adds no state field.
