# Revision 2 additions, phase 11: Sample and wrap-up — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Acme Retail's sample shows everything in both setups: its fill gives an advanced setup
four clusters, the counts hold, the click path is written down for revision 2's final click-through,
and the project's scratch folders are cleaned up at the very end.

**Architecture:** `logic/monitor.ts` (`fillSampleMonitor`) and `data/sampleData.ts`; one test file
for the sample's numbers; the index plan and revision 2's kickoff prompt for the click path. Runs in
this checkout after 10; Task 4 runs last, after revision 2's end steps.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §12. **Index:**
`2026-11-13-network-agent-r2-gaps-00-index.md` (Fixed sample facts). Paths are under
`src/features/network-agent/` unless they start with `docs/` or `~`.

---

### Task 1: The fill gives an advanced setup Acme's four clusters

**Files:**
- Modify: `data/sampleData.ts` (`SAMPLE_CLUSTERS`), `logic/monitor.ts` (`fillSampleMonitor`)
- Test: `logic/monitor.test.ts`

**Interfaces:**
- Produces: `SAMPLE_CLUSTERS: readonly Cluster[]`, in this order:
  `{ id: 'data-center', name: 'Data center', targetsText: '10.10.0.0/20\n10.10.16.0/21', credentials: 'own', ownCredentials: [{ id: 'data-center-cred-1', version: 'v3', user: 'dc-poller', authProtocol: 'SHA-256', authPassphrase: 'Acme-dc-auth-2026', privProtocol: 'AES-256', privPassphrase: 'Acme-dc-priv-2026' }], nextCredentialSeq: 2 }`;
  `{ id: 'stores', name: 'Stores', targetsText: '10.64.0.0/19', credentials: 'own', ownCredentials: [{ id: 'stores-cred-1', version: 'v2c', community: 'stores-ro-4Lp9' }], nextCredentialSeq: 2 }`;
  `{ id: 'stores-north', name: 'Stores north', targetsText: '10.64.60.0/25', credentials: 'setup', ownCredentials: [], nextCredentialSeq: 1 }`;
  `{ id: 'stores-south', name: 'Stores south', targetsText: '10.64.60.128/25', credentials: 'setup', ownCredentials: [], nextCredentialSeq: 1 }`.
  `fillSampleMonitor` turns traps on in both setups and, in an advanced one, also fills
  `SAMPLE_CLUSTERS`; in a simple one it fills revision 2's sample as it stands, rules included.

- [ ] **Step 1: Write the failing tests**

```ts
test('the fill turns traps on, and gives an advanced setup the four clusters', () => {
  const simple = fillSampleMonitor(startSetup(initialState()))
  expect([simple.monitor.traps, simple.monitor.clusters]).toEqual([true, []])
  const advanced = fillSampleMonitor(startSetup({ ...initialState(), mode: 'advanced' }))
  expect(advanced.monitor.clusters.map((c) => c.name)).toEqual(['Data center', 'Stores', 'Stores north', 'Stores south'])
  expect(clusterOverlaps(advanced.monitor.clusters)).toEqual([])
  expect(startDiscoveryProblem(advanced)).toBeNull()
})
```

- [ ] **Step 2: Run it** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run it and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the sample's four clusters and traps"`

### Task 2: The sample's numbers in both setups

**Files:**
- Create: `logic/sampleAdditions.test.ts`
- Modify: whatever a failing case points at, when it's one file

**Interfaces:**
- Produces one test file pinning, after the sample's discovery:
  - simple: 9,870 monitored, revision 2's 23 machines; after monitoring all 542 devices that answer
    only ping and moving 58 PDUs to ping only, 10,412 monitored and a Ping only row of 600 devices
    on 1 machine (24 machines);
  - advanced: the clusters' devices 2,280 (Data center), 6,718 (Stores), 116 and 116 (Stores north and
    south; check the split, 232 between them), 640 in no cluster; each cluster's machines at least
    `ceil(load / COLLECTOR_LIMIT)`; Stores north and Stores south on one shared machine once one joins
    for both; every device answering to its cluster's own list where it has one (`answeredTo`);
  - both: `TX-DAL-DC01-FW1` and `-FW2` don't answer ping; the trap address `10.20.0.23 UDP 162` once
    its machine connects.

- [ ] **Step 1: Write the tests** with the numbers above (compute any the spec leaves open, then pin them).
- [ ] **Step 2: Run them** — fix what fails in the file it names.
- [ ] **Step 3: `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 4: Commit** — `git commit -m "test(network-agent): the sample's numbers with the additions"`

### Task 3: The click path for revision 2's final click-through

**Files:**
- Modify: `docs/superpowers/plans/2026-11-13-network-agent-r2-gaps-00-index.md` (a "Click path"
  section), `docs/superpowers/plans/2026-11-04-network-agent-r2-prompt.md` (its click-through step
  points to it)

**Interfaces:**
- Produces the click path, in two passes:
  - **Simple:** step 1 with no region picked, then EU, the firewall rules, a proxy; step 2's fill
    (traps on); discovery; step 4's Answered to, Ping only on some PDUs, the 542 that answer only
    ping, Monitor with ping only; step 5's Ping always on and the offline count, set to 5 and back
    to 3 (the hint follows it); step 6's Ping only row, the trap address, the addresses to allow;
    the Overview's devices line, then the Demo's "Take some devices offline" (the line and the
    problem name 3 missed pings; 5 after changing the count on the Profiles page), "Stop SNMP on a device that still answers ping", "Change a credential on the devices",
    "Send traps" and a machine failure; the summary and the history.
  - **Advanced:** a new setup switched to advanced; step 1's company registry; step 2's fill with
    the four clusters, an overlap shown and fixed; step 6's rows and commands per cluster, "Connect a
    cluster's machine" for each and once for Stores north and Stores south together; the Overview's
    cluster alerts, "Grow the small store clusters", "Fail a cluster's machine", "Make some devices
    refuse the failover machine", "Release a version that isn't in the company's registry yet", "Make
    a machine fail to get an image"; after go live, a cluster added and one removed; Switch to simple
    refused, then allowed once nothing advanced is in use.

- [ ] **Step 1: Write the section** in the index, and add to the prompt's click-through bullet "and
  the additions' click path in `2026-11-13-network-agent-r2-gaps-00-index.md`".
- [ ] **Step 2: Walk it once in the running app** and note anything that breaks in the progress file.
- [ ] **Step 3: Commit** — `git commit -m "docs(network-agent): the additions' click path"`

### Task 4: The project's cleanup (last, after revision 2's end steps)

**Files:**
- Modify: `docs/superpowers/plans/2026-11-13-network-agent-r2-gaps.progress.md`
- Delete: `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/` and
  `~/.superpowers/scratch/onboarding/credentials-by-range/`

- [ ] **Step 1: Stop what uses them:** the brainstorm mockup server
  (`bash ~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.0/skills/brainstorming/scripts/stop-server.sh <session dir>`
  for each session under `credentials-by-range/.superpowers/brainstorm/`), any dev server or browser
  started from a worktree there (`ps -axo pid,command | grep network-agent-r2-gaps`).
- [ ] **Step 2: Keep what's worth keeping:** the mockups are already in
  `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-mockups/`; check that no worktree under
  `network-agent-r2-gaps/worktrees/` is left (`git worktree list`) and that each phase's branch is merged.
- [ ] **Step 3: Delete the two folders, and nothing else.**
- [ ] **Step 4: Mark the project done in the progress file and commit** — `git commit -m "docs(network-agent): r2 additions done, scratch folders removed"`
