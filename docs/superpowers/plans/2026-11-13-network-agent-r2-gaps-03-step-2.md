# Revision 2 additions, phase 03: Step 2 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step 2 asks about traps (off when nothing is polled over SNMP), and an advanced setup can
group ranges into clusters, each with the setup's credentials or its own, that can't overlap.

**Architecture:** Reducers in `logic/monitor.ts` and a new `logic/clusterEdits.ts`; screens in
`setup/FlowSyslogSection.tsx`, `setup/CredentialsSection.tsx` and a new `setup/ClustersSection.tsx`,
all inside `setup/StepMonitor.tsx`; notes in `notes/setupNotes.ts`. Runs in its own worktree after 01.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §4 (Step 2), §5, §6.
**Index:** `2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under `src/features/network-agent/`.

---

### Task 1: The traps question, and when it's off

**Files:**
- Modify: `logic/monitor.ts`, `setup/FlowSyslogSection.tsx`
- Test: `logic/monitor.test.ts`, `setup/FlowSyslogSection.test.tsx`

**Interfaces:**
- Consumes: `MonitorState.traps` (phase 01); `profileRows`, `profilePolling` (`logic/profiles.ts`,
  `logic/polling.ts`).
- Produces: `setTraps(s: NetworkAgentState, on: boolean): NetworkAgentState`;
  `trapsAvailable(s: NetworkAgentState): boolean` (some device is polled over SNMP: before the first
  discovery, the SNMP default is on; after it, some profile in use has SNMP on);
  `trapsInForce(s: NetworkAgentState): boolean` (`traps && trapsAvailable`), which step 6, the
  firewall rules and the Overview read; `TRAPS_NEED_SNMP = 'Traps need at least one device polled with SNMP.'`.

- [ ] **Step 1: Write the failing tests**

```ts
// logic/monitor.test.ts
test('traps are in force only while some device is polled over SNMP', () => {
  const on = setTraps(initialState(), true)
  expect([trapsAvailable(on), trapsInForce(on)]).toEqual([true, true])
  const snmpOff = setDefault(on, 'snmp', { on: false, seconds: 60 })
  expect([snmpOff.monitor.traps, trapsAvailable(snmpOff), trapsInForce(snmpOff)]).toEqual([true, false, false])
  const back = setDefault(snmpOff, 'snmp', { on: true, seconds: 60 })
  expect(trapsInForce(back)).toBe(true)
})
// setup/FlowSyslogSection.test.tsx
test('step 2 asks about traps beside flow and syslog, with no volume', async () => {
  render(<FlowSyslogSection />)
  await userEvent.click(within(screen.getByRole('group', { name: 'Receive SNMP traps from your devices?' })).getByLabelText('Yes'))
  expect(getState().monitor.traps).toBe(true)
  expect(screen.queryByLabelText(/traps a second/i)).not.toBeInTheDocument()
})
test('with SNMP off everywhere the question is off and says why, keeping its answer', () => {
  updateState((s) => setDefault(setTraps(s, true), 'snmp', { on: false, seconds: 60 }))
  render(<FlowSyslogSection />)
  const group = screen.getByRole('group', { name: 'Receive SNMP traps from your devices?' })
  expect(within(group).getByLabelText('Yes')).toBeDisabled()
  expect(within(group).getByLabelText('Yes')).toBeChecked()
  expect(screen.getByText(TRAPS_NEED_SNMP)).toBeInTheDocument()
})
```

- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement** the third question after syslog, built like the other two without the
  volume field.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 2 asks about traps"`

### Task 2: Editing clusters

**Files:**
- Create: `logic/clusterEdits.ts`
- Test: `logic/clusterEdits.test.ts` (create)

**Interfaces:**
- Consumes: `clusterIdFor` (`logic/clusters.ts`), `newCredential` (`logic/credentials.ts`).
- Produces (each returns the state unchanged when it can't apply):
  `clusterNameProblem(s, name: string, exceptId?: string): string | null` (`'Enter a name.'`,
  `'Another cluster has this name.'`, trimmed and case-insensitive);
  `addCluster(s, name: string)` (id from the name, the setup's credentials, no ranges);
  `renameCluster(s, id: string, name: string)` (keeps the id); `setClusterTargets(s, id, text: string)`;
  `setClusterCredentials(s, id, source: 'setup' | 'own')`; `addClusterCredential(s, id, version: SnmpCredential['version'])`
  (id `` `${clusterId}-cred-${n}` ``); `replaceClusterCredential(s, id, c: SnmpCredential)`;
  `moveClusterCredential(s, id, credentialId: string, by: -1 | 1)`; `removeClusterCredential(s, id, credentialId: string)`;
  `removeCluster(s, id: string)`.

- [ ] **Step 1: Write the failing tests**

```ts
test('a cluster gets its id from its name, and keeps it when renamed', () => {
  const s = addCluster(initialState(), 'West stores')
  expect(s.monitor.clusters).toEqual([{ id: 'west-stores', name: 'West stores', targetsText: '', credentials: 'setup', ownCredentials: [], nextCredentialSeq: 1 }])
  expect(renameCluster(s, 'west-stores', 'Pacific stores').monitor.clusters[0]).toMatchObject({ id: 'west-stores', name: 'Pacific stores' })
})
test('names must be given and unique', () => {
  const s = addCluster(initialState(), 'West stores')
  expect(clusterNameProblem(s, '  ')).toBe('Enter a name.')
  expect(clusterNameProblem(s, ' west STORES')).toBe('Another cluster has this name.')
  expect(clusterNameProblem(s, 'West stores', 'west-stores')).toBeNull()
  expect(addCluster(s, 'West Stores')).toBe(s)
})
test('a cluster\'s own list is edited like the setup\'s', () => {
  let s = setClusterCredentials(addCluster(initialState(), 'Data center'), 'data-center', 'own')
  s = addClusterCredential(addClusterCredential(s, 'data-center', 'v3'), 'data-center', 'v2c')
  expect(s.monitor.clusters[0].ownCredentials.map((c) => c.id)).toEqual(['data-center-cred-1', 'data-center-cred-2'])
  s = moveClusterCredential(s, 'data-center', 'data-center-cred-2', -1)
  expect(s.monitor.clusters[0].ownCredentials.map((c) => c.id)).toEqual(['data-center-cred-2', 'data-center-cred-1'])
  s = removeClusterCredential(s, 'data-center', 'data-center-cred-2')
  expect(s.monitor.clusters[0]).toMatchObject({ nextCredentialSeq: 3, ownCredentials: [{ id: 'data-center-cred-1' }] })
})
test('removing a cluster frees its id for a new one', () => {
  const s = removeCluster(addCluster(initialState(), 'West stores'), 'west-stores')
  expect(addCluster(s, 'West stores').monitor.clusters[0].id).toBe('west-stores')
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement** the reducers.
- [ ] **Step 4: Run them** — PASS. **Step 5: Commit** — `git commit -m "feat(network-agent): editing clusters"`

### Task 3: One credentials editor for the setup's list and a cluster's

**Files:**
- Modify: `setup/CredentialsSection.tsx` (split out `CredentialList`)
- Test: `setup/CredentialsSection.test.tsx`

**Interfaces:**
- Produces: `export interface CredentialEdits { add(version: SnmpCredential['version']): void; replace(c: SnmpCredential): void; move(id: string, by: -1 | 1): void; remove(id: string): void }`;
  `CredentialList({ credentials, edits }: { credentials: readonly SnmpCredential[]; edits: CredentialEdits })`
  (the rows, the two Add buttons and `CREDENTIALS_NOTE`, as today); `CredentialsSection` uses it with
  the setup's reducers. `SETUP_LIST_USERS = "Tried on devices in no cluster, and in clusters that use the setup's credentials."`

- [ ] **Step 1: Write the failing test** — with a cluster in the setup, the setup's section shows
  `SETUP_LIST_USERS` under its heading; with none, revision 2's "Discovery uses the first one that
  works for each device." alone.
- [ ] **Step 2: Run it** — FAIL. **Step 3: Refactor** so the rows take their edits from props (no
  `updateState` inside `CredentialRow`), keeping every existing test of the file passing unchanged.
- [ ] **Step 4: Run the file and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "refactor(network-agent): one credentials list for the setup and clusters"`

### Task 4: The Clusters section (advanced)

**Files:**
- Create: `setup/ClustersSection.tsx`
- Modify: `setup/StepMonitor.tsx` (after the credentials section, only when `mode === 'advanced'`)
- Test: `setup/ClustersSection.test.tsx` (create)

**Interfaces:**
- Consumes: Task 2's reducers; `CredentialList` (Task 3); `clusterOverlaps`, `overlapMessage`
  (`logic/clusters.ts`); `parseTargets` (`logic/targets.ts`) for each cluster's line problems.
- Produces: `ClustersSection` (no props). Copy: heading "Clusters (optional)"; under it "Group the
  ranges of a site or a team. Each cluster is polled by the machines you set up for it."; per card a
  name field ("Cluster name"), the id in code type beside it, "Ranges and IPs, one per line", a
  "Credentials" choice of "The setup's" and "Its own", and Remove; at the end "Add a cluster", which
  asks for the name ("Name the new cluster") and adds it on Add or Enter.

- [ ] **Step 1: Write the failing tests**

```ts
const advanced = () => updateState((s) => ({ ...s, mode: 'advanced' as const }))
test('a simple setup has no clusters section', () => {
  render(<StepMonitor onBack={() => {}} onContinue={() => {}} />)
  expect(screen.queryByText('Clusters (optional)')).not.toBeInTheDocument()
})
test('adding a cluster shows its card with its id', async () => {
  advanced(); render(<ClustersSection />)
  await userEvent.click(screen.getByRole('button', { name: 'Add a cluster' }))
  await userEvent.type(screen.getByLabelText('Name the new cluster'), 'West stores{Enter}')
  expect(screen.getByDisplayValue('West stores')).toBeInTheDocument()
  expect(screen.getByText('west-stores')).toBeInTheDocument()
})
test('its own credentials open the list editor', async () => {
  advanced(); updateState((s) => addCluster(s, 'Data center')); render(<ClustersSection />)
  await userEvent.click(screen.getByLabelText('Its own'))
  expect(screen.getByRole('button', { name: '+ Add SNMPv3 user' })).toBeInTheDocument()
})
test('the later of two overlapping clusters is marked', () => {
  advanced()
  updateState((s) => setClusterTargets(addCluster(setClusterTargets(addCluster(s, 'West stores'), 'west-stores', '10.20.0.0/16'), 'North'), 'north', '10.20.4.0/22'))
  render(<ClustersSection />)
  const north = screen.getByDisplayValue('North').closest('li')!
  expect(within(north).getByText("Overlaps West stores (10.20.0.0/16). Clusters can't overlap.")).toBeInTheDocument()
})
test('a line that isn\'t a range is marked like the main box\'s', () => {
  advanced(); updateState((s) => setClusterTargets(addCluster(s, 'A'), 'a', '10.1.2'))
  render(<ClustersSection />)
  expect(screen.getByText(/Not an IP address, CIDR range or start–end range/)).toBeInTheDocument()
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement**, one card per cluster in a list, styled
  like `TargetsSection`'s panel; the rename field shows `clusterNameProblem` and keeps the old name
  until the typed one is good.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 2's clusters section"`

### Task 5: Clusters in what's scanned, and in Start discovery's reasons

**Files:**
- Modify: `logic/monitor.ts` (`monitorTargets`, `startDiscoveryProblem`)
- Test: `logic/monitor.test.ts`

**Interfaces:**
- Produces: `monitorTargets(s)` counts every cluster's entries with the main list's, once each, the
  never-scan list taking off from both; `startDiscoveryProblem(s)` adds, in this order after revision
  2's "lines to correct": `clusterNoRanges(name: string)`, "Give <name> its ranges, or remove it.";
  `CLUSTERS_OVERLAP = "Clusters can't overlap. Fix the cluster marked in Clusters."`;
  `clusterNoCredential(name: string)`, "Give <name> a complete credential, or use the setup's.". A
  cluster line that can't be read counts as a line to correct. The setup's list still needs one
  complete credential.

- [ ] **Step 1: Write the failing tests**

```ts
test('a cluster\'s ranges are scanned even with an empty main list', () => {
  const s = setClusterTargets(addCluster(initialState(), 'West'), 'west', '10.20.0.0/24')
  expect(monitorTargets(s).ipCount).toBe(256)
  expect(startDiscoveryProblem(s)).not.toBe(NEED_TARGET)
})
test('clusters\' problems come in order', () => {
  let s = addCredential(setTargetsText(initialState(), '10.10.0.0/16'), 'v2c')
  s = replaceCredential(s, { id: 'cred-1', version: 'v2c', community: 'c' })
  s = addCluster(s, 'West')
  expect(startDiscoveryProblem(s)).toBe('Give West its ranges, or remove it.')
  s = addCluster(setClusterTargets(s, 'west', '10.20.0.0/16'), 'North')
  s = setClusterTargets(s, 'north', '10.20.4.0/22')
  expect(startDiscoveryProblem(s)).toBe("Clusters can't overlap. Fix the cluster marked in Clusters.")
  s = setClusterCredentials(setClusterTargets(s, 'north', '10.21.0.0/16'), 'north', 'own')
  expect(startDiscoveryProblem(s)).toBe("Give North a complete credential, or use the setup's.")
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.** (`NEED_TARGET` is exported for the test if
  it isn't already.)
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): clusters' ranges are scanned and checked before discovery"`

### Task 6: Step 2's notes

**Files:**
- Modify: `notes/setupNotes.ts` (new keys `monitorClusters`, `monitorClusterCredentials`,
  `monitorTraps`; `monitorCredentials` reworded), `setup/ClustersSection.tsx`,
  `setup/FlowSyslogSection.tsx` (pins)
- Test: `setup/StepMonitor.test.tsx`

**Interfaces:**
- Produces, as behaviour notes (the text to use):
  - `monitorCredentials`, the setup's list. Keep its title. *What happens:* "Each device keeps the
    credential it answered to and is polled with only that one, so no credential is tried across the
    whole network." *Backend:* "Today New Relic's discovery accepts the first credential that passes
    and writes the device with it into the agent's device list, which polling reads."
  - `monitorClusters`, title "Clusters". *What happens:* "A cluster groups the ranges of a site or a
    team. Its devices are polled only by the machines set up for it in step 6, named in their
    command. Clusters can't overlap." *Backend:* "The control plane gives a cluster's devices only to
    machines named for it. Machines without a cluster take the devices in no cluster and the other
    roles. Every device carries a `cluster` tag with its cluster's name, so dashboards and alerts
    can filter by site or team."
  - `monitorClusterCredentials`, title "A cluster's credentials". *What happens:* "Its own list
    replaces the setup's for this cluster: its devices are tried with only these, in order, never
    with the setup's." *Backend:* "Discovery records which credential each device answered to, and
    polling uses only that one."
  - `monitorTraps`, title "SNMP traps". *What happens:* "Devices send their traps to one address
    for the whole setup, shown in step 6, and each trap is tied to its device." *Backend:* "The SNMP
    polling machines receive traps, as today's agent does, so no machines are added for them."
    *Open question:* "How is each trap tied to its device's entity, including a trap sent from
    another of the device's addresses?"

- [ ] **Step 1: Write the failing test** — with notes on, in an advanced setup with one cluster,
  step 2 shows the four titles.
- [ ] **Step 2: Run it** — FAIL. **Step 3: Add the texts and pins.**
- [ ] **Step 4: Run it, `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40`, and look at
  step 2 at 1280 and 1366 pixels with notes on and off** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 2's notes for clusters and traps"`
