# Revision 2 additions, phase 03: Step 2 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step 2 asks about traps (off when nothing is polled over SNMP), and an advanced setup can
group ranges into clusters, each added and edited on a screen of its own, with the setup's
credentials or its own, its own Never scan list and IP exclusions, and its flow and syslog on
machines of its own; clusters can't overlap or keep more flow or syslog than the setup expects.

**Architecture:** Reducers in `logic/monitor.ts` and a new `logic/clusterEdits.ts`; screens in
`setup/FlowSyslogSection.tsx`, `setup/CredentialsSection.tsx`, a new `setup/ClustersSection.tsx`
and a new `setup/ClusterScreen.tsx`, all inside `setup/StepMonitor.tsx`; notes in
`notes/setupNotes.ts`. Runs in its own worktree after 01.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §4 (Step 2), §5, §6.
**Index:** `2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under `src/features/network-agent/`.

**Amended 2026-12-09:** Add cluster and each cluster's edit open the cluster's own screen, "What to
monitor › Add cluster", with Cancel and Save cluster, in place of the cards; the Clusters section is
one line per cluster ("Data center · 10.10.0.0/20 + 1 more · own credentials, flow and syslog") with
edit and remove, after the flow, syslog and traps questions; a cluster has its own Never scan and
Exclude IP ranges, and its own flow and syslog questions where the setup collects that kind, a Yes
taking a volume that is part of the setup's total; clusters keeping more than the setup's volume
hold Start discovery back; step 2's check against other setups' ranges covers clusters'; the notes
follow (spec §4 What a cluster is, Step 2, Machines for a cluster; §6; §10; §13 items 25–27;
wireframes `2-what-to-monitor` and `2-1-add-cluster` in `docs/network-agent-onboarding/wireframes/`).
Phases 13 and 14 land before 01, so step 2 shows only IP exclusions, with the line pointing to step
4; nothing here touches step 4's rules. Tasks 2, 4, 5 and 6 change; Tasks 2b, 3b and 5b are new.
Order: 1, 2, 2b, 3, 3b, 4, 5, 5b, 6.

**Decisions (2026-12-09, mine):**
- The cluster screen is a view inside step 2 (`StepMonitor` swaps it in), not a route: it opens
  only from step 2, and step 2's tests render without a router until the first discovery is done.
- The screen edits a draft and writes nothing until Save cluster, which Cancel drops. Save cluster
  stays off, with the reason beside it, only for the cluster's own problems (name, ranges, lines to
  correct, its own credentials, a Yes without its volume). An overlap and clusters' volumes above
  the setup's involve other clusters or the setup's own figure, so the screen shows them as typed
  and step 2 holds Start discovery back on them, as the spec has it for overlaps.
- One column, as step 2 is, so it fits with notes on at 1280 and 1366 px; the wireframe's two
  columns are layout only.
- The Clusters line names what changes who polls or receives (own credentials, flow, syslog), as the
  spec's example does for Data center, which also has its own Never scan and IP exclusion.

---

### Task 1: The traps question, and when it's off

**Controller's note (2026-12-09):** step 2's Yes/No answers are buttons with `aria-pressed`, not radios:
the tests find Yes by its role and name and check `aria-pressed`, not `toBeChecked`.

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
- **Controller's carry (2026-12-10, from 02 Task 2's review):** 02's `logic/firewall.ts` reads the live
  `s.monitor.traps` (`trapsOn`, lines 37-39) with a `'traps' in` guard, and its tests widen a helper to
  `Partial<MonitorState> & { traps?: boolean }`. This task switches `trapsOn` to `trapsInForce`, drops
  the guard and the widened helper, and adds `logic/firewall.ts` and `logic/firewall.test.ts` to its files.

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

### Task 2: Editing clusters (amended 2026-12-09)

**Files:**
- Create: `logic/clusterEdits.ts`
- Test: `logic/clusterEdits.test.ts` (create)

**Interfaces:**
- Consumes: `clusterIdFor` (`logic/clusters.ts`), `newCredential` (`logic/credentials.ts`); the
  cluster fields, `MonitorState.nextClusterSeq` and `testCluster` (01 Task 4).
- Produces, on one cluster, for the cluster screen's draft (each gives back `c` itself when nothing
  changes): `addOwnCredential(c: Cluster, version: SnmpCredential['version']): Cluster` (id
  `` `${c.id}-cred-${c.nextCredentialSeq}` ``, the counter moving on);
  `replaceOwnCredential(c, credential: SnmpCredential)`; `moveOwnCredential(c, credentialId: string, by: -1 | 1)`;
  `removeOwnCredential(c, credentialId: string)`. The state's `…ClusterCredential` reducers below
  apply them to step 2's cluster with that id.
- Produces (each returns the state unchanged when it can't apply):
  `clusterNameProblem(s, name: string, exceptId?: string): string | null` (`'Enter a name.'`,
  `'Another cluster has this name.'`, trimmed and case-insensitive);
  `addCluster(s, name: string)` (id from the name, `seq` from `nextClusterSeq`, which moves on and
  never back, the setup's credentials, no ranges, empty lists, no flow or syslog);
  `setClusterNeverScan(s, id, text: string)`; `setClusterExclude(s, id, text: string)`;
  `setClusterFlow(s, id, on: boolean)`; `setClusterFlowRate(s, id, text: string)`;
  `setClusterSyslog(s, id, on: boolean)`; `setClusterSyslogRate(s, id, text: string)` (texts and rates
  as typed; a rate stays when its answer goes back to No, as step 2's do);
  `renameCluster(s, id: string, name: string)` (keeps the id); `setClusterTargets(s, id, text: string)`;
  `setClusterCredentials(s, id, source: 'setup' | 'own')`; `addClusterCredential(s, id, version: SnmpCredential['version'])`
  (id `` `${clusterId}-cred-${n}` ``); `replaceClusterCredential(s, id, c: SnmpCredential)`;
  `moveClusterCredential(s, id, credentialId: string, by: -1 | 1)`; `removeClusterCredential(s, id, credentialId: string)`;
  `removeCluster(s, id: string)`.

- [ ] **Step 1: Write the failing tests**

```ts
test('a cluster gets its id from its name, and keeps it when renamed', () => {
  const s = addCluster(initialState(), 'West stores')
  expect(s.monitor.clusters).toEqual([{ id: 'west-stores', name: 'West stores', seq: 1, targetsText: '',
    neverScanText: '', excludeText: '', credentials: 'setup', ownCredentials: [], nextCredentialSeq: 1,
    flow: false, flowRate: '', syslog: false, syslogRate: '' }])
  expect(s.monitor.nextClusterSeq).toBe(2)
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
test('removing a cluster frees its id for a new one, but never its number', () => {
  const s = removeCluster(addCluster(initialState(), 'West stores'), 'west-stores')
  expect(addCluster(s, 'West stores').monitor.clusters[0]).toMatchObject({ id: 'west-stores', seq: 2 })
})
test('a cluster\'s own lists, flow and syslog are kept as typed', () => {
  let s = addCluster(initialState(), 'Data center')
  s = setClusterExclude(setClusterNeverScan(s, 'data-center', '10.10.9.0/24'), 'data-center', '10.10.12.0/24')
  s = setClusterFlowRate(setClusterFlow(s, 'data-center', true), 'data-center', '4,000')
  s = setClusterSyslogRate(setClusterSyslog(s, 'data-center', true), 'data-center', '800')
  expect(s.monitor.clusters[0]).toMatchObject({ neverScanText: '10.10.9.0/24', excludeText: '10.10.12.0/24',
    flow: true, flowRate: '4,000', syslog: true, syslogRate: '800' })
  expect(setClusterFlow(s, 'data-center', false).monitor.clusters[0]).toMatchObject({ flow: false, flowRate: '4,000' })
  expect(setClusterFlow(s, 'nowhere', false)).toBe(s)
})
test('a draft\'s own list is edited on the cluster itself', () => {
  const draft = addOwnCredential(addOwnCredential(testCluster('dc', 'DC', ''), 'v2c'), 'v3')
  expect(draft.ownCredentials.map((c) => c.id)).toEqual(['dc-cred-1', 'dc-cred-2'])
  expect(moveOwnCredential(draft, 'dc-cred-1', -1)).toBe(draft)
  expect(removeOwnCredential(draft, 'dc-cred-1')).toMatchObject({ nextCredentialSeq: 3, ownCredentials: [{ id: 'dc-cred-2' }] })
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/clusterEdits.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement** the reducers, with the state's credential reducers built on the
  cluster-level ones.
- [ ] **Step 4: Run them** — PASS. **Step 5: Commit** — `git commit -m "feat(network-agent): editing clusters"`

### Task 2b: The cluster screen's draft and Save cluster (added 2026-12-09)

**Files:**
- Modify: `logic/clusterEdits.ts`; `logic/monitor.ts` (export `NEED_TARGET`, `FIX_LINES`,
  `NEED_CREDENTIAL`, `NEED_FLOW_VOLUME`, `NEED_SYSLOG_VOLUME`, so the screen says what step 2 says)
- Test: `logic/clusterEdits.test.ts`

**Interfaces:**
- Consumes: Task 2; `clusterIdFor`, `clusterOverlaps`, `ClusterOverlap`, `overlapMessage`,
  `keptVolumeProblem` (01 Task 8); `parseTargets`, `parseVolume`, `inTargets`, `ipToNumber`;
  `credentialProblem`; `foundDevices` (`logic/discovery.ts`); `ruleMatches` (`logic/exclusions.ts`).
- Produces: `newClusterDraft(): Cluster` (id `''`, `seq` 0, everything else empty, the setup's
  credentials); `clusterIdShown(s, draft: Cluster): string` (`draft.id` for one of the setup's
  clusters, else `clusterIdFor(draft.name, the setup's ids)`); `clusterProblem(s, draft): string | null`,
  the first of: `clusterNameProblem` (the draft's own id excepted); `NEED_TARGET` with no readable
  range; `FIX_LINES` for a line that can't be read in its ranges, Never scan or Exclude IP ranges;
  `NEED_CREDENTIAL` for its own list with no complete credential; `NEED_FLOW_VOLUME` or
  `NEED_SYSLOG_VOLUME` for a Yes whose volume doesn't read, asked only of a kind step 2 collects
  (`s.monitor.flow`, `s.monitor.syslog`); else null. `saveCluster(s, draft): NetworkAgentState`:
  unchanged while `clusterProblem` says something; for one of the setup's clusters, the draft in its
  place with the name trimmed and its id and `seq` kept (unchanged when nothing differs); else a new
  cluster at the end, its id from the trimmed name, its `seq` the counter's (which moves on), and
  each own credential's id made again from the new id, keeping its number (`-cred-2` becomes
  `data-center-cred-2`). `withClusterDraft(s, draft)`: the state with the draft in its place, or at
  the end, unchecked, for the screen's preview of clusters' volumes (`keptVolumeProblem`).
  `draftOverlap(s, draft): ClusterOverlap | null`: `clusterOverlaps` of the setup's other clusters
  with the draft last, the entry for the draft.
  `draftExcludeCounts(s, draft): Array<{ entry: string; removes: number }> | null` (phase 13's
  request, so the cluster's box counts as step 2's IP exclusions do): null until the first discovery
  is done; then one per readable line of the draft's Exclude IP ranges, in order, with the devices
  found (`foundDevices`) inside the draft's ranges that the line is the first of its lines to hold,
  less the exceptions (`review.included`), the devices the customer excluded and those a rule of
  `review.rules` matches (`ruleMatches`), which come first as they do in step 4. A line outside the
  draft's ranges takes none: it covers only this cluster.

- [ ] **Step 1: Write the failing tests**

```ts
const filled = () => fillSampleMonitor(startSetup(initialState()))
const dc = (more: Partial<Cluster> = {}): Cluster =>
  ({ ...newClusterDraft(), name: 'Data center', targetsText: '10.10.0.0/20\n10.10.16.0/21', ...more })
test('Save cluster adds a new cluster with its id, its number and its own credentials renamed', () => {
  let draft = addOwnCredential(dc({ credentials: 'own' }), 'v2c')
  draft = replaceOwnCredential(draft, { id: draft.ownCredentials[0].id, version: 'v2c', community: 'dc-ro' })
  expect(clusterIdShown(filled(), draft)).toBe('data-center')
  const s = saveCluster(filled(), draft)
  expect(s.monitor.clusters[0]).toMatchObject({ id: 'data-center', seq: 1, ownCredentials: [{ id: 'data-center-cred-1', community: 'dc-ro' }] })
  expect(s.monitor.nextClusterSeq).toBe(2)
})
test('Save cluster on an edit keeps the id and the number', () => {
  const s = saveCluster(filled(), dc())
  const edited = saveCluster(s, { ...s.monitor.clusters[0], name: 'Data centres ', neverScanText: '10.10.9.0/24' })
  expect(edited.monitor.clusters).toHaveLength(1)
  expect(edited.monitor.clusters[0]).toMatchObject({ id: 'data-center', seq: 1, name: 'Data centres', neverScanText: '10.10.9.0/24' })
  expect(clusterIdShown(edited, { ...edited.monitor.clusters[0], name: 'Other' })).toBe('data-center')
})
test.each([
  [{ name: ' ' }, 'Enter a name.'],
  [{ targetsText: '' }, 'Add at least one IP range or address.'],
  [{ excludeText: '10.10.12' }, 'Fix the lines marked in red.'],
  [{ credentials: 'own' as const }, 'Add at least one complete SNMP credential.'],
  [{ flow: true, flowRate: '' }, 'Enter the flow records you expect each second.'],
  [{ syslog: true, syslogRate: 'lots' }, 'Enter the syslog messages you expect each second.'],
])('Save cluster stays off for %j', (more, problem) => {
  const s = filled()
  expect(clusterProblem(s, dc(more))).toBe(problem)
  expect(saveCluster(s, dc(more))).toBe(s)
})
test('a kind the setup doesn\'t collect asks for no volume', () => {
  expect(clusterProblem(setFlow(filled(), false), dc({ flow: true, flowRate: '' }))).toBeNull()
})
test('the screen previews an overlap and clusters\' volumes, which don\'t stop Save cluster', () => {
  const s = saveCluster(filled(), dc({ flow: true, flowRate: '4,000' }))
  const north = { ...newClusterDraft(), name: 'North', targetsText: '10.10.4.0/22', flow: true, flowRate: '9,000' }
  expect(overlapMessage(draftOverlap(s, north)!)).toBe("Overlaps Data center (10.10.0.0/20). Clusters can't overlap.")
  expect(keptVolumeProblem(withClusterDraft(s, north)))
    .toBe('Clusters keep 13,000 flow records a second, more than the 12,000 expected in all.')
  expect(clusterProblem(s, north)).toBeNull()
  expect(saveCluster(s, north).monitor.clusters).toHaveLength(2)
})
test('once discovery is done, each of the draft\'s IP exclusions counts the devices it takes', () => {
  const draft = dc({ excludeText: '10.10.19.0/27\n10.10.30.0/24' })
  expect(draftExcludeCounts(filled(), draft)).toBeNull()
  expect(draftExcludeCounts(skipDiscovery(startDiscovery(filled())), draft))
    .toEqual([{ entry: '10.10.19.0/27', removes: 32 }, { entry: '10.10.30.0/24', removes: 0 }])
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/clusterEdits.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement**, commented in the file's style: why an overlap and clusters' volumes
  don't stop Save cluster (they're step 2's to hold back, as the setup's own figure can cause them).
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the cluster screen's draft and Save cluster"`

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

### Task 3b: The cluster screen (added 2026-12-09)

**Files:**
- Create: `setup/ClusterScreen.tsx`
- Modify: `setup/FlowSyslogSection.tsx` (export `Answer`, `YesNo` and `VolumeField` as they are),
  `setup/TargetsSection.tsx` (export `EntryList` and `ProblemList` as they are)
- Test: `setup/ClusterScreen.test.tsx` (create)

**Interfaces:**
- Consumes: Task 2b; Task 2's cluster-level credential edits; `CredentialList`, `CredentialEdits`
  (Task 3); `overlapMessage`, `keptVolumeProblem` (01 Task 8); `StepFooter`, `BackLabelContext`.
- Produces: `ClusterScreen({ clusterId, onClose }: { clusterId: string | null; onClose: () => void })`
  (`null` for a new cluster). It keeps a draft in React state, seeded once from step 2's cluster with
  that id or `newClusterDraft()`, and writes nothing until Save cluster. One column, `maxWidth: 640`,
  each part a panel styled like `TargetsSection`'s, top to bottom:
  - h2 "What to monitor › Add cluster", or "What to monitor › Edit cluster" for one of the setup's,
    with `tabIndex={-1}` and the focus on it when the screen opens;
  - "Cluster name": TextField "Cluster name", with `id: <clusterIdShown>` beside it, all in one `code`
    element, once a name is typed, and "Another cluster has this name." as its error;
  - "IP ranges and single IPs": a TextArea of that label (hidden under the heading, monospace) with
    step 2's hint, then `EntryList`, `ProblemList` and, in red, the `overlapMessage` of `draftOverlap`;
  - "Never scan (optional)" (TextArea "Never scan", hint "Same formats. These addresses are never
    touched.") and "Exclude IP ranges (optional)" (TextArea "Exclude IP ranges", hint "Same formats.
    Devices in these ranges are discovered but not monitored, such as a lab."), each with its
    `ProblemList`; once discovery is done, under the second box, each line of `draftExcludeCounts` as
    `` `${entry} · removes ${countOf(removes, 'device')}` ``, the words of step 2's IP exclusions (13);
  - "SNMP credentials": a group "SNMP credentials for this cluster" of two `Answer`s, "The setup's" and
    "Its own". Under the first, "Tried with the setup's list, in its order."; under the second,
    `CredentialList` over the draft's list, then `CLUSTER_LIST_LINE = 'Tried in this order, and never tried outside this cluster.'`;
  - "Flow and syslog", only when step 2 collects flow or syslog: for each kind it collects, `YesNo`
    "Keep this cluster's flow on its own machines?" (or "…syslog…"), a Yes showing `VolumeField`
    "Expected flow records per second" ("Expected syslog messages per second"); then
    `CLUSTER_VOLUME_LINE = "Part of the setup's expected volume, not added to it: the setup's machines take the rest."`
    and, in red, `keptVolumeProblem(withClusterDraft(s, draft))` when it says something;
  - `StepFooter` inside `<BackLabelContext.Provider value="Cancel">`, `continueLabel="Save cluster"`,
    `reason={clusterProblem(s, draft)}`: Cancel calls `onClose`; Save cluster runs `saveCluster`, then `onClose`.

- [ ] **Step 1: Write the failing tests**

```tsx
const advanced = () => updateState((s) => ({ ...fillSampleMonitor(startSetup(s)), mode: 'advanced' as const }))
const open = (clusterId: string | null = null, onClose = vi.fn()) => {
  render(<ClusterScreen clusterId={clusterId} onClose={onClose} />)
  return onClose
}
test('a new cluster shows its id from its name, and Save cluster adds it once it has a range', async () => {
  advanced(); const onClose = open()
  expect(screen.getByRole('heading', { name: 'What to monitor › Add cluster' })).toHaveFocus()
  await userEvent.type(screen.getByLabelText('Cluster name'), 'Data center')
  expect(screen.getByText('id: data-center')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save cluster' })).toBeDisabled()
  expect(screen.getByText('Add at least one IP range or address.')).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('IP ranges and single IPs'), '10.10.0.0/20')
  await userEvent.click(screen.getByRole('button', { name: 'Save cluster' }))
  expect([getState().monitor.clusters.map((c) => c.id), onClose.mock.calls.length]).toEqual([['data-center'], 1])
})
test('Cancel keeps nothing that was typed', async () => {
  advanced(); const onClose = open()
  await userEvent.type(screen.getByLabelText('Cluster name'), 'Lab')
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect([getState().monitor.clusters, onClose.mock.calls.length]).toEqual([[], 1])
})
test('its own credentials open the list editor, never tried outside the cluster', async () => {
  advanced(); open()
  const group = screen.getByRole('group', { name: 'SNMP credentials for this cluster' })
  await userEvent.click(within(group).getByRole('button', { name: 'Its own' }))
  expect(screen.getByRole('button', { name: '+ Add SNMPv3 user' })).toBeInTheDocument()
  expect(screen.getByText(CLUSTER_LIST_LINE)).toBeInTheDocument()
})
test('flow and syslog are asked only for what the setup collects, and a Yes asks its volume', async () => {
  advanced(); updateState((s) => setSyslog(s, false)); open()
  expect(screen.queryByRole('group', { name: "Keep this cluster's syslog on its own machines?" })).not.toBeInTheDocument()
  const flow = screen.getByRole('group', { name: "Keep this cluster's flow on its own machines?" })
  await userEvent.click(within(flow).getByRole('button', { name: 'Yes' }))
  expect(screen.getByLabelText('Expected flow records per second')).toBeInTheDocument()
})
test('an edit starts from the cluster as saved, and shows an overlap and clusters\' volumes as typed', async () => {
  advanced()
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.0.0/20', { flow: true, flowRate: '4,000' })))
  updateState((s) => withCluster(s, testCluster('north', 'North', '10.20.0.0/22', { flow: true, flowRate: '1,000' })))
  open('north')
  expect(screen.getByRole('heading', { name: 'What to monitor › Edit cluster' })).toBeInTheDocument()
  const ranges = screen.getByLabelText('IP ranges and single IPs')
  await userEvent.clear(ranges); await userEvent.type(ranges, '10.10.4.0/22')
  expect(screen.getByText("Overlaps Data center (10.10.0.0/20). Clusters can't overlap.")).toBeInTheDocument()
  const rate = screen.getByLabelText('Expected flow records per second')
  await userEvent.clear(rate); await userEvent.type(rate, '9,000')
  expect(screen.getByText('Clusters keep 13,000 flow records a second, more than the 12,000 expected in all.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save cluster' })).toBeEnabled()
})
test('once discovery is done, each IP exclusion says how many devices it takes', async () => {
  updateState((s) => ({ ...skipDiscovery(startDiscovery(fillSampleMonitor(startSetup(s)))), mode: 'advanced' as const }))
  open()
  await userEvent.type(screen.getByLabelText('IP ranges and single IPs'), '10.10.16.0/21')
  await userEvent.type(screen.getByLabelText('Exclude IP ranges'), '10.10.19.0/27')
  expect(screen.getByText('10.10.19.0/27 · removes 32 devices')).toBeInTheDocument()
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/setup/ClusterScreen.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement**, with a comment over the component in the style of `StepMonitor`'s (what
  it shows, that it writes only on Save cluster, where the focus goes).
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the cluster screen"`

### Task 4: The Clusters section (advanced) (amended 2026-12-09)

**Files:**
- Create: `setup/ClustersSection.tsx`
- Modify: `logic/clusterEdits.ts` (`clusterLine`), `setup/StepMonitor.tsx` (the section after
  `FlowSyslogSection`, only when `mode === 'advanced'`; the cluster screen in place of step 2 while
  it's open)
- Test: `logic/clusterEdits.test.ts`, `setup/ClustersSection.test.tsx` (create)

**Interfaces:**
- Consumes: Task 2's `removeCluster`; `ClusterScreen` (Task 3b); `clusterOverlaps`, `overlapMessage`
  (`logic/clusters.ts`); `parseTargets`; `testCluster`, `withCluster` (01 Task 4) in the tests.
- Produces: `clusterLine(s, c: Cluster): string`, step 2's line for a cluster,
  `` `${name} · ${ranges} · ${own}` ``. `ranges` is its first readable range as typed, with
  `` ` + ${n} more` `` for the rest, or "no ranges". `own` names what it has of its own, of the kinds
  step 2 collects: with its own credentials, "own credentials", then "and flow", ", flow and syslog"
  or "and syslog" for what it keeps; with the setup's, "own flow", "own syslog" or "own flow and
  syslog"; with nothing of its own, "the setup's credentials". Its Never scan and IP exclusions
  aren't named, as in the spec's example for Data center, which has both.
- Produces: `ClustersSection({ onOpen }: { onOpen: (clusterId: string | null) => void })`: the
  heading "Clusters (optional)", the lead "Group the ranges of a site or a team. Each cluster is
  polled by the machines you set up for it.", then a list, one item per cluster: its `clusterLine`,
  "Edit" (named "Edit <name>") and "Remove" (named "Remove <name>"), and under the later of two
  overlapping clusters its `overlapMessage` in red; then "+ Add cluster". Each button that opens the
  screen carries `data-cluster-open` (the cluster's id, or `new`). Remove takes the cluster out at
  once, as step 2's other lists do, and moves the focus to "+ Add cluster".
- Produces: `StepMonitor` holds which cluster is open (`{ id: string | null } | null`) in React
  state. While one is, it shows `ClusterScreen` in place of its heading, lead, sections and footer;
  when the screen closes, the focus goes back to the button whose `data-cluster-open` opened it
  (Edit for an edited cluster, "+ Add cluster" for a new one). Opening or closing the screen changes
  none of step 2's other answers: an edit waiting for the live footer's save stays waiting.

- [ ] **Step 1: Write the failing tests**

```ts
// logic/clusterEdits.test.ts
const filled = () => fillSampleMonitor(startSetup(initialState()))
test.each([
  [{ credentials: 'own' as const, flow: true, syslog: true }, 'Data center · 10.10.0.0/20 + 1 more · own credentials, flow and syslog'],
  [{ credentials: 'own' as const, flow: true }, 'Data center · 10.10.0.0/20 + 1 more · own credentials and flow'],
  [{ flow: true, syslog: true }, 'Data center · 10.10.0.0/20 + 1 more · own flow and syslog'],
  [{}, "Data center · 10.10.0.0/20 + 1 more · the setup's credentials"],
  [{ targetsText: '' }, "Data center · no ranges · the setup's credentials"],
])('the line for %j', (more, line) => {
  expect(clusterLine(filled(), testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21', more))).toBe(line)
})
test('a kind the setup doesn\'t collect isn\'t named', () => {
  const west = testCluster('west', 'West', '10.20.0.0/16', { flow: true })
  expect(clusterLine(setFlow(filled(), false), west)).toBe("West · 10.20.0.0/16 · the setup's credentials")
})
// setup/ClustersSection.test.tsx
const advanced = () => updateState((s) => ({ ...fillSampleMonitor(startSetup(s)), mode: 'advanced' as const }))
const step2 = () => render(<StepMonitor onBack={() => {}} onContinue={() => {}} />)
test('a simple setup has no clusters section', () => {
  updateState((s) => fillSampleMonitor(startSetup(s))); step2()
  expect(screen.queryByText('Clusters (optional)')).not.toBeInTheDocument()
})
test('the section follows the flow, syslog and traps questions, a line per cluster', async () => {
  advanced()
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.0.0/20\n10.10.16.0/21',
    { credentials: 'own', flow: true, flowRate: '4,000', syslog: true, syslogRate: '800' })))
  step2()
  const traps = screen.getByRole('group', { name: 'Receive SNMP traps from your devices?' })
  const heading = screen.getByRole('heading', { name: 'Clusters (optional)' })
  expect(traps.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getByText('Data center · 10.10.0.0/20 + 1 more · own credentials, flow and syslog')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Remove Data center' }))
  expect(getState().monitor.clusters).toEqual([])
  expect(screen.getByRole('button', { name: '+ Add cluster' })).toHaveFocus()
})
test('Add cluster opens the cluster screen in place of step 2, and Cancel brings step 2 back', async () => {
  advanced(); step2()
  await userEvent.click(screen.getByRole('button', { name: '+ Add cluster' }))
  expect(screen.getByRole('heading', { name: 'What to monitor › Add cluster' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Tell us what to monitor' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('button', { name: '+ Add cluster' })).toHaveFocus()
})
test('the later of two overlapping clusters is marked, and Edit opens it', async () => {
  advanced()
  updateState((s) => withCluster(withCluster(s, testCluster('west', 'West stores', '10.20.0.0/16')),
    testCluster('north', 'North', '10.20.4.0/22')))
  step2()
  const north = screen.getByText(/^North · /).closest('li')!
  expect(within(north).getByText("Overlaps West stores (10.20.0.0/16). Clusters can't overlap.")).toBeInTheDocument()
  await userEvent.click(within(north).getByRole('button', { name: 'Edit North' }))
  expect(screen.getByDisplayValue('North')).toBeInTheDocument()
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/clusterEdits.test.ts src/features/network-agent/setup/ClustersSection.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement**: the section is a panel styled like `TargetsSection`'s, the line's text
  on the left and its two buttons on the right, wrapping under it on a narrow window; a long line
  wraps rather than widening the column. Comment `StepMonitor`'s new state in the style of its other
  comments (why a view inside the step, and where the focus goes).
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 2's clusters, a line each, opening the cluster screen"`

### Task 5: Clusters in what's scanned, and in Start discovery's reasons (amended 2026-12-09)

**Files:**
- Modify: `logic/monitor.ts` (`monitorTargets`, `startDiscoveryProblem`)
- Test: `logic/monitor.test.ts`

**Interfaces:**
- Consumes: `clusterOverlaps`, `keptVolumeProblem` (01 Task 8); `testCluster`, `withCluster` (01 Task 4).
- Produces: `monitorTargets(s)` counts every cluster's entries with the main list's, once each; the
  setup's never-scan list takes off from both, and each cluster's own Never scan only from its own
  ranges (an entry of it outside them changes nothing), so `ipCount`, `skipped` and the estimate
  count what discovery will scan. `startDiscoveryProblem(s)` adds, in this order after revision 2's
  "lines to correct": `clusterNoRanges(name: string)`, "Give <name> its ranges, or remove it.";
  `CLUSTERS_OVERLAP = "Clusters can't overlap. Fix the cluster marked in Clusters."`;
  `clusterNoCredential(name: string)`, "Give <name> a complete credential, or use the setup's.". A
  line that can't be read in a cluster's ranges, Never scan or Exclude IP ranges counts as a line to
  correct. The setup's list still needs one complete credential. Last, after the setup's own flow and
  syslog volumes, `keptVolumeProblem(s)`. The cluster screen's Save cluster refuses a cluster without
  ranges, lines to correct or a complete own credential (Task 2b), so the cluster reasons here guard a
  save loaded from elsewhere; the overlap and the clusters' volumes are step 2's to hold back.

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
test('a cluster\'s Never scan takes off only inside its own ranges, and the setup\'s everywhere', () => {
  let s = withCluster(setTargetsText(initialState(), '10.20.0.0/23'),
    testCluster('west', 'West', '10.30.0.0/24', { neverScanText: '10.30.0.0/25\n10.20.0.0/24' }))
  expect(monitorTargets(s).ipCount).toBe(512 + 256 - 128)
  s = setNeverScanText(s, '10.30.0.128/26')
  expect([monitorTargets(s).ipCount, monitorTargets(s).skipped]).toEqual([512 + 128 - 64, 128 + 64])
})
test('a line that can\'t be read in a cluster\'s lists is a line to correct', () => {
  const s = withCluster(fillSampleMonitor(startSetup(initialState())), testCluster('west', 'West', '10.30.0.0/24', { excludeText: '10.30.0' }))
  expect(startDiscoveryProblem(s)).toBe('Fix the lines marked in red.')
})
test('clusters keeping more than the setup expects hold Start discovery back, after its own volumes', () => {
  const s = withCluster(fillSampleMonitor(startSetup(initialState())),
    testCluster('dc', 'Data center', '10.10.0.0/20', { flow: true, flowRate: '13,000' }))
  expect(startDiscoveryProblem(s)).toBe('Clusters keep 13,000 flow records a second, more than the 12,000 expected in all.')
  expect(startDiscoveryProblem(setFlowRate(s, ''))).toBe('Enter the flow records you expect each second.')
  expect(startDiscoveryProblem(setFlowRate(s, '13,000'))).toBeNull()
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/monitor.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** A cluster's Never scan entries count only where they meet its own
  ranges: clip each to each of the cluster's entries before taking them off with the setup's list
  (`countTargetIps` takes the targets and what to leave out). Step 2's line "Never scan skips N IPs"
  then counts both kinds of list, as it should: it's what the scan leaves out.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): clusters' ranges are scanned and checked before discovery"`

### Task 5b: Clusters' ranges in the check against other setups (added 2026-12-09; parallel with Task 6)

**Files:**
- Modify: `logic/ownership.ts` (`rangeOverlaps` only)
- Test: `logic/ownership.test.ts`

**Interfaces:**
- Consumes: `rangeOverlaps(a, setupId): string[]` as phase 15 left it (lines
  `` `${mine.text} overlaps ${name}` ``, which `OverlapList` in `TargetsSection` shows with its
  sentence, amber and never blocking); `clustersInForce`, `possessive` (01 Tasks 8 and 8c);
  `liveOver`, `sampleReady`, `withCluster`, `testCluster`, `accountOf` (`logic/testStates.ts`).
- Produces: `rangeOverlaps` checks clusters' ranges too (spec §4, What a cluster is): this setup's
  are its main box's and then each of its clusters' in step 2 as typed, a cluster's written
  `` `${possessive(cluster.name)} ${entry.text}` `` ("West stores' 10.110.0.0/16 overlaps Acme Retail –
  Lab"); the other setups' are their main ranges and their clusters' in force (`clustersInForce`),
  named by the setup alone. Order and once each, as before. No new wording on the screen.

- [ ] **Step 1: Write the failing test**

```ts
test('clusters\' ranges count on both sides of the check', () => {
  const production = withCluster(liveOver('10.10.0.0/16'), testCluster('west', 'West stores', '10.110.0.0/16'))
  const lab = { ...liveOver('10.110.4.0/22'), id: 'setup-2', name: 'Acme Retail – Lab' }
  expect(rangeOverlaps(accountOf(production, lab), production.id)).toEqual(["West stores' 10.110.0.0/16 overlaps Acme Retail – Lab"])
  const other = withCluster({ ...sampleReady(), id: 'setup-3', name: 'Setup 3' }, testCluster('dc', 'DC', '10.10.8.0/24'))
  const withOther = { ...other, monitor: { ...other.monitor, targetsText: '10.200.0.0/16' } }
  expect(rangeOverlaps(accountOf(production, withOther), production.id)).toEqual(['10.10.0.0/16 overlaps Setup 3'])
})
```

- [ ] **Step 2: Run it:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/ownership.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement**; the comment over `rangeOverlaps` says clusters' ranges count, why this
  setup's are read as typed and the others' in force.
- [ ] **Step 4: Run it and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): clusters' ranges in the check against other setups"`

### Task 6: Step 2's notes (amended 2026-12-09)

**Files:**
- Modify: `notes/setupNotes.ts` (new keys `monitorClusters`, `monitorClusterCredentials`,
  `monitorClusterLists`, `monitorClusterData`, `monitorTraps`; `monitorCredentials` reworded),
  `setup/ClustersSection.tsx`, `setup/ClusterScreen.tsx`, `setup/FlowSyslogSection.tsx` (pins)
- Test: `setup/StepMonitor.test.tsx`, `setup/ClusterScreen.test.tsx`

**Interfaces:**
- Produces, as behaviour notes (the text to use):
  - `monitorCredentials`, the setup's list. Keep its title. *What happens:* "Each device keeps the
    credential it answered to and is polled with only that one, so no credential is tried across the
    whole network." *Backend:* "Today New Relic's discovery accepts the first credential that passes
    and writes the device with it into the agent's device list, which polling reads."
  - `monitorClusters`, title "Clusters", pinned on the Clusters section. *What happens:* "A cluster
    groups the ranges of a site or a team, with its own credentials, Never scan list and IP
    exclusions if it needs them, and its flow and syslog on machines of its own. Its devices are
    polled only by the machines set up for it in step 6, named in their command. Clusters can't
    overlap." *Backend:* "The control plane gives a cluster's devices only to machines named for it.
    Machines without a cluster take the devices in no cluster, the flow and syslog no cluster keeps,
    and failover. Every device carries a `cluster` tag with its cluster's name, so dashboards and
    alerts can filter by site or team."
  - `monitorClusterCredentials`, title "A cluster's credentials", pinned on the cluster screen's SNMP
    credentials part. *What happens:* "Its own list replaces the setup's for this cluster: its
    devices are tried with only these, in order, never with the setup's." *Backend:* "Discovery
    records which credential each device answered to, and polling uses only that one."
  - `monitorClusterLists`, title "A cluster's Never scan and IP exclusions", pinned round the cluster
    screen's Never scan and Exclude IP ranges parts. *What happens:* "They cover only this cluster's
    ranges and add to the setup's, which cover every range, this cluster's included. Never scan sends
    no packets at all; an excluded range's devices are found, then left unmonitored." *Backend:*
    "Discovery skips the setup's Never scan list and the cluster's own. The IP exclusions are saved
    with the setup and applied to the cluster's devices, in this discovery and later ones. Step 4's
    rules by MAC vendor or hostname apply to every device, clusters' included."
  - `monitorClusterData`, title "A cluster's flow and syslog", pinned on the cluster screen's Flow and
    syslog part. *What happens:* "With Yes, this cluster's devices send that data to machines set up
    for the cluster, each at its own address shown in step 6, and the cluster gets a trap address of
    its own. Its volume is part of the setup's total, so the setup's machines are sized for the rest."
    *Backend:* "No ranges are asked: the cluster's machines take the flow and syslog of the devices in
    its ranges. The control plane gives them their roles in the order SNMP polling, flow, syslog,
    each sized by the cluster's own load, and never failover. A machine named for several clusters
    only polls them, so a cluster's flow and syslog run on machines named for it alone."
  - `monitorTraps`, title "SNMP traps". *What happens:* "Devices send their traps to a trap address
    shown in step 6, and each trap is tied to its device." (Not "one address for the whole setup",
    since a cluster that keeps flow or syslog has its own, which `monitorClusterData` says; and not
    naming clusters, since a simple setup shows this note too.) *Backend:* "The SNMP polling machines
    receive traps, as today's agent does, so no machines are added for them."
    *Open question:* "How is each trap tied to its device's entity, including a trap sent from
    another of the device's addresses?"

- [ ] **Step 1: Write the failing tests** — with notes on, inside `NotesLayout` as the file's other
  note tests render it, an advanced setup that collects flow, with one cluster: step 2 shows "SNMP
  credentials", "SNMP traps" and "Clusters"; the cluster screen (`ClusterScreen` with that cluster's
  id) shows "A cluster's credentials", "A cluster's Never scan and IP exclusions" and "A cluster's
  flow and syslog", and the last isn't there when the setup collects neither flow nor syslog.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/setup/StepMonitor.test.tsx src/features/network-agent/setup/ClusterScreen.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Add the texts and pins.** A pin wraps the block, never a word in a sentence.
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40`, and look at
  step 2 and the cluster screen (Add cluster, and an edit) at 1280 and 1366 pixels with notes on and
  off** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 2's notes for clusters and traps"`

## Requests (added 2026-12-09)

- **08:** the setup summary's What to monitor can name each cluster with `clusterLine` (Task 4), its
  Never scan and IP exclusions on its own line, apart from 13's "IP exclusions: …" for the setup's.
- **10:** the cluster screen opens only from the Clusters section, which a simple setup doesn't show,
  so nothing more is hidden for it; switching back to simple is refused while a cluster exists, as
  10 has it.
- **11:** the fill gives the clusters `seq` 1 to 4 in order (or builds them with `saveCluster`), and
  Data center flow 4,000 and syslog 800, its Never scan `10.10.8.61-10.10.8.110` and IP exclusion
  `10.10.19.0/27`, so `keptVolumeProblem` says nothing. On the click path, Data center's flow raised
  to 13,000 shows "Clusters keep 13,000 flow records a second, more than the 12,000 expected in all."
  on its screen and beside Start discovery, and 4,000 again clears it.
