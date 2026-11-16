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

### Task 4: Clusters, and machines' clusters

**Files:**
- Modify: `types.ts` (`Cluster`, `MonitorState.clusters`, `Machine.clusters`), `data/initialState.ts`,
  `data/normalizeMonitor.ts` (`normalizeClusters`), `data/normalizeInstall.ts` (machines),
  `data/sampleData.ts` (`FIRST_MACHINE.clusters = []`), every other `Machine` literal
  (`grep -rn "dockerVersion:" src/features/network-agent`, e.g. `logic/joining.ts`)
- Test: `data/normalizeMonitor.test.ts` (create), `data/normalizeInstall.test.ts`

**Interfaces:**
- Produces: `export interface Cluster { id: string; name: string; targetsText: string; credentials: 'setup' | 'own'; ownCredentials: SnmpCredential[]; nextCredentialSeq: number }`;
  `MonitorState.clusters: Cluster[]`; `Machine.clusters: string[]`.

- [ ] **Step 1: Write the failing tests**

```ts
const WEST = { id: 'west-stores', name: 'West stores', targetsText: '10.20.0.0/16', credentials: 'own',
  ownCredentials: [{ id: 'west-stores-cred-1', version: 'v2c', community: 'w-ro' }], nextCredentialSeq: 2 }
test('a new setup has no clusters', () => expect(initialState().monitor.clusters).toEqual([]))
test('a saved cluster is kept', () => {
  expect(normalizeNetworkAgent({ monitor: { clusters: [WEST] } }, initialState()).monitor.clusters).toEqual([WEST])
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
```

- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement.** Reuse `normalizeCredential` for own credentials; names compare trimmed
  and case-insensitively.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): clusters and machines' clusters in the state"`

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

### Task 8: Cluster helpers

**Files:**
- Create: `logic/clusters.ts`
- Test: `logic/clusters.test.ts` (create)

**Interfaces:**
- Consumes: `parseTargets` and `TargetEntry` (`start`, `end`, `text`) from `logic/targets.ts`.
- Produces: `clusterIdFor(name: string, taken: readonly string[]): string`;
  `export interface ClusterOverlap { clusterId: string; otherName: string; otherEntry: string }`;
  `clusterOverlaps(clusters: readonly Cluster[]): ClusterOverlap[]`;
  `overlapMessage(o: ClusterOverlap): string`;
  `clusterOfAddress(address: number, clusters: readonly Cluster[]): Cluster | null`;
  `deviceCluster(device: Device, s: NetworkAgentState): Cluster | null` (by `device.ip`).

- [ ] **Step 1: Write the failing tests**

```ts
const c = (id: string, name: string, targetsText: string): Cluster =>
  ({ id, name, targetsText, credentials: 'setup', ownCredentials: [], nextCredentialSeq: 1 })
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
```

- [ ] **Step 2: Run them** — FAIL (no module). **Step 3: Implement** the six functions; a cluster
  overlaps an earlier one when any of its entries' `[start, end]` meets any of the earlier one's.
- [ ] **Step 4: Run them** — PASS. **Step 5: Commit** — `git commit -m "feat(network-agent): cluster ids, overlaps and lookups"`

### Task 9: Each device's credential

**Files:**
- Create: `logic/deviceCredentials.ts`
- Test: `logic/deviceCredentials.test.ts` (create)

**Interfaces:**
- Consumes: `deviceCluster` (Task 8); `credentialProblem` (`logic/credentials.ts`); `Device`
  (`logic/inventory.ts`); `s.devices.credentialChanged` (Task 5).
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
  const stores: Cluster = { id: 'stores', name: 'Stores', targetsText: '10.64.0.0/19', credentials: 'own', ownCredentials: [own], nextCredentialSeq: 2 }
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
