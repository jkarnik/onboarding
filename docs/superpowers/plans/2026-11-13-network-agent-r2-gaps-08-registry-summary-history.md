# Revision 2 additions, phase 08: Registry upgrades, summary and history — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** With a company registry, an upgrade waits for its images and a machine that can't pull an
image raises an alert; the setup summary shows the new settings; the history records their changes.

**Architecture:** `logic/upgrade.ts` and revision 2's `overview/UpgradeBanner.tsx`; `logic/setupSummary.ts`
and `overview/SetupSummaryPage.tsx` (revision 2's 08c sections); `logic/history.ts` (its `JOURNEY`
steps list items, and a new or changed item is a version); the Demo. Runs in a worktree beside 06
and 07, after 02 and 03.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §4 (Editing later),
§6, §7 (Company image registry), §10. **Index:** `2026-11-13-network-agent-r2-gaps-00-index.md`.
Paths are under `src/features/network-agent/`. Fixtures: `liveCompany()` is a live setup with
`install.registry = { source: 'company', address: 'artifactory.acme.com/netops-mirror' }`.

**Amended 2026-12-09:** a cluster now has its own Never scan list, IP exclusions, flow and syslog
(additions spec §4: What a cluster is, Step 2 and Editing later, from that spec's "Updated
2026-12-09" note). Task 3's summary says them in each cluster's line; Task 4's history records
their changes after go live, and the line under step 2's button names them before a save. Task 4's
cluster versions are now told from the clusters in force before and after each change (phase 01
Task 8c's `clustersInForce`), as revision 2 tells its expected volumes from the two states of a
change, because a cluster added after go live (the usual way in, §4 Editing later) has no
baseline to differ from; and its two credential versions now start with a verb ("Switched West
stores to its own credentials"), because that line lowercases every change after the first and
would lowercase a cluster's name. The examples use Data center as phase 11 fills it: Never scan
`10.10.8.61-10.10.8.110`, IP exclusion `10.10.19.0/27`, flow 4,000 and syslog 800 a second.
Tasks 1 and 2 are unchanged. The summary's Machines lines by cluster are phase 06's (Requests).

---

### Task 1: An upgrade waits for the registry's images

**Files:**
- Modify: `logic/upgrade.ts`, `overview/UpgradeBanner.tsx`, `NetworkAgentDemoControls.tsx`, the ticker
  that advances the upgrade (`advanceUpgrade`)
- Test: `logic/upgrade.test.ts`, `overview/UpgradeBanner.test.tsx`

**Interfaces:**
- Consumes: `UpgradeState.imagesFound` (phase 01), `imageList` (phase 02).
- Produces: `releaseMissingVersion(s)` (the Demo "Release a version that isn't in the company's
  registry yet": offers the upgrade with `imagesFound: 0`); while monitoring runs, an image
  "arrives" every `IMAGE_ARRIVES_TICKS = 10` ticks until both are in (my call);
  `waitingForImages(s): boolean`; with the company's registry the banner reads
  "Version 2.4.1 is available. Copy its 2 images into artifactory.acme.com/netops-mirror, then start
  the upgrade." with Copy the list, and Start the upgrade stays off with
  "Waiting for the images in your registry (1 of 2 found)" until both are found. With New Relic's
  registry, the banner is revision 2's. The behaviour note `liveUpgradeImages` (`notes/liveNotes.ts`),
  title "Waiting for the images": *What happens:* "The upgrade starts once the new version's images
  are in the company's registry." *Open question:* "How does the setup know a version's images are
  in the registry before an upgrade starts?"

- [ ] **Step 1: Write the failing tests**

```ts
test('the upgrade waits for both images, which arrive one at a time', () => {
  let s = releaseMissingVersion(liveCompany())
  expect([s.upgrade.offered, s.upgrade.imagesFound, waitingForImages(s)]).toEqual([true, 0, true])
  for (let i = 0; i < IMAGE_ARRIVES_TICKS; i++) s = advanceUpgrade(s)
  expect(s.upgrade.imagesFound).toBe(1)
  for (let i = 0; i < IMAGE_ARRIVES_TICKS; i++) s = advanceUpgrade(s)
  expect(waitingForImages(s)).toBe(false)
  expect(upgradeAll(releaseMissingVersion(liveCompany()))).toEqual(releaseMissingVersion(liveCompany()))
})
test('the banner names the images to copy and says how many are found', () => {
  updateState(() => releaseMissingVersion(liveCompany()))
  render(<UpgradeBanner focusGoesTo={{ current: null }} />)
  expect(screen.getByText(/Copy its 2 images into artifactory\.acme\.com\/netops-mirror/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Start the upgrade' })).toBeDisabled()
  expect(screen.getByText('Waiting for the images in your registry (0 of 2 found)')).toBeInTheDocument()
})
```

  (Use revision 2's real names for the banner's start action and props if they differ.)
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): an upgrade waits for the company registry's images"`

### Task 2: A machine that can't get an image

**Files:**
- Modify: `logic/upgrade.ts`, `overview/UpgradeBanner.tsx` (or the alerts stack), `NetworkAgentDemoControls.tsx`
- Test: `logic/upgrade.test.ts`, `overview/UpgradeBanner.test.tsx`

**Interfaces:**
- Produces: `failImagePull(s)` (the Demo "Make a machine fail to get an image": the next machine the
  upgrade would take, into `upgrade.pullFailed`); that machine stays on its version and the roll
  waits for it; the alert `${name} can't get kTranslate ${UPGRADE_VERSION} from your registry. Check that the image is there and that this machine can sign in to the registry.`
  with **Try again**, which clears `pullFailed` so the roll goes on (`retryImagePull(s)`).

- [ ] **Step 1: Write the failing tests** — after an upgrade starts in `liveCompany()` and
  `failImagePull`, the alert's text names that machine and the roll doesn't pass it; Try again lets it
  upgrade.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): an alert when a machine can't get an image"`

### Task 3: The setup summary shows the new settings (amended 2026-12-09)

**Files:**
- Modify: `logic/setupSummary.ts` (`SummarySection`, `setupSummary`, a `clusterLine`),
  `overview/SetupSummaryPage.tsx`,
  `logic/install.ts` (`setRegistryAddress` usable after go live)
- Test: `logic/setupSummary.test.ts`, `overview/SetupSummaryPage.test.tsx`

**Interfaces:**
- Consumes (added 2026-12-09): `Cluster.neverScanText`, `excludeText`, `flow`, `flowRate`,
  `syslog`, `syslogRate` (phase 01, amended); `keptVolume` (`logic/clusters.ts`); `volumeText`,
  `VOLUME_NOUN`, `NO_VOLUME` (as `dataLine` uses them). The cluster lines read
  `clustersInForce(s)` (phase 01 Task 8c: the clusters as saved once the first discovery is done,
  step 2's before), as the other lines read the answers in force.
- Produces: `SummarySection['id']` gains `'install'`; after "Name", an "Install" section with the
  lines `Setup type: Simple` or `Setup type: Advanced`, `Data region: EU` (and, once a machine has
  connected, the note "Locked: machines send their data there"), `Proxy: none` or
  `Proxy: http://proxy.acme.com:3128`, and, in an advanced setup, `Images: New Relic's registry` or
  `Images: artifactory.acme.com/netops-mirror (version 2.4.0)` with **Edit address**, an inline
  field whose saved address machines use from their next image pull; "What to monitor" adds one line
  per cluster, `Cluster West stores: 10.20.0.0/16 · its own credentials` (or "· the setup's
  credentials"), and `Traps: on` or `Traps: off` beside the flow and syslog lines; "Machines" offers
  each cluster's command where it offers revision 2's command to add a machine; "Devices, profiles
  and flow" adds, after its line, `Polling: Ping every 1 min · offline after 3 missed pings in a row · SNMP every 1 min`
  (intervals as `intervalWords` gives them, the count as `missedPingsWords`, and `SNMP off` when
  the SNMP default is off), in simple and advanced alike.
- Produces (added 2026-12-09): `clusterLine(c, answers): string`, each cluster's line in "What to
  monitor", in list order, its parts joined with ` · ` and each part left out when the cluster has
  none of it, in this order: `Cluster <name>: <its ranges as typed, joined with ", ">`;
  `its own credentials` or `the setup's credentials`; `Never scan: <its Never scan lines>`;
  `IP exclusions: <its IP exclusion lines>` (lines as `parseTargets` reads them, joined with
  ", " as `textsOf` joins the setup's); `Flow on its own machines: 4,000 records a second` while
  it keeps flow and the setup's answers have flow on (with no readable volume,
  `Flow on its own machines: ${NO_VOLUME}`); the same for syslog, `Syslog on its own machines:
  800 messages a second`. Data center as phase 11 fills it reads
  `Cluster Data center: 10.10.0.0/20, 10.10.16.0/21 · its own credentials · Never scan: 10.10.8.61-10.10.8.110 · IP exclusions: 10.10.19.0/27 · Flow on its own machines: 4,000 records a second · Syslog on its own machines: 800 messages a second`;
  West stores with only its own credentials still reads `Cluster West stores: 10.20.0.0/16 · its
  own credentials`. The setup's own Flow and Syslog lines are unchanged: their volumes stay the
  setup's totals (§4, Step 2), clusters' shares included. A simple setup has no clusters, so no
  such line (phase 10 checks it).

- [ ] **Step 1: Write the failing tests** — `setupSummary` lines for an advanced live setup with
  region EU, a proxy, the company registry, a West stores cluster with its own credentials and traps
  on; the region's locked note; Edit address saves a new address that the next command uses; the
  polling line for the sample, and again with the offline count at 5 and SNMP every 5 min.
  Added 2026-12-09: the same setup with Data center beside West stores (its fields set on the
  cluster object as phase 11 fills them, or with phase 03's setters for them) has both lines above,
  in list order, and still `Flow: on · 12,000 records a second expected`; with Data center's flow
  rate cleared its flow part reads `Flow on its own machines: volume not entered`; with the setup's
  syslog off its syslog part goes, whatever the cluster has saved.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/setupSummary.test.ts src/features/network-agent/overview/SetupSummaryPage.test.tsx 2>&1 | tail -n 40` — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the setup summary shows the install settings, clusters and traps"`

### Task 4: The history records the new changes (amended 2026-12-09)

**Files:**
- Modify: `logic/history.ts` (the `JOURNEY` steps' items; a `clusterEdits` and the step that
  tells it; `liveSaveLine` and `PRESENT_TENSE`)
- Test: `logic/history.test.ts` (or `logic/historyLive.test.ts`, where revision 2's live versions are tested)

**Interfaces:**
- Consumes: `recordVersions(prev, next)`. Added 2026-12-09: `clustersInForce(s)` (phase 01 Task
  8c, `logic/clusters.ts`): step 2's clusters until the first discovery is done, then the saved
  ones, each with step 2's name and the snapshot's `targetsText`, credentials, `neverScanText`,
  `excludeText`, `flow`, `flowRate`, `syslog` and `syslogRate` (`SnapshotCluster`, 01 Task 8b). A
  cluster added in step 2 is in force from the save that takes it; a rename (Save cluster) and a
  removal are in force at once. `parseVolume` (`logic/targets.ts`, moved there by 01).
- Produces: after go live, one version for each of these (the `what` text to use):
  "Switched to an advanced setup" / "Switched to a simple setup"; "Set the proxy" / "Changed the
  proxy" / "Removed the proxy"; "Changed the registry address"; "Added the cluster West stores";
  "Renamed the cluster West stores to Pacific stores"; "Changed West stores' ranges"; "Switched
  West stores to its own credentials" / "Switched West stores to the setup's credentials" (reworded
  2026-12-09, see the header); "Removed the cluster
  West stores"; "Turned traps on" / "Turned traps off"; "Moved 58 devices to ping only" / "Moved 1
  device back to SNMP" (one version for the devices moved together); "Offline after: 3 → 5 missed
  pings in a row", undone by "Offline after: 5 → 3 missed pings in a row" (the second number worded
  by `missedPingsWords`, as revision 2 words a changed volume).
- Produces (added 2026-12-09), for a cluster in force before and after a change, in this order:
  - each line put into its Never scan list, "Stopped scanning 10.10.8.61-10.10.8.110 in the
    cluster Data center", and each taken off, "Started scanning 10.10.8.61-10.10.8.110 in the
    cluster Data center" (revision 2's `listEdits`, with a `ListWording` per cluster);
  - each line of its IP exclusions, "Excluded 10.10.19.0/27 in the cluster Data center" /
    "Stopped excluding 10.10.19.0/27 in the cluster Data center";
  - "Moved Data center's flow onto its own machines" / "Moved Data center's flow back to the
    setup's machines", then "Expected flow in the cluster Data center: 4,000 → 5,000 records a
    second" while it keeps flow before and after (as revision 2's `volumeEdit` compares);
  - the same two for syslog: "Moved Data center's syslog onto its own machines" / "… back to the
    setup's machines", "Expected syslog in the cluster Data center: 800 → 1,200 messages a second".
  A name ending in "s" takes only an apostrophe ("West stores'"), as "Changed West stores' ranges"
  has it. A cluster in force on one side only is "Added the cluster …" or "Removed the cluster …"
  and nothing more.
- How they're told (2026-12-09): `clusterEdits(before: readonly Cluster[], after: readonly
  Cluster[]): Item[]` compares two lists by id and gives every cluster version of this task, the
  older ones included (added, renamed, ranges, credentials, removed): the clusters of `after` in
  its order, each with its versions in the order of Task 3's line, then the removed ones. A journey
  step with no items (a draft tells its clusters in "Chose what to monitor", and a save from
  before the log has none) and a `between` comparing `clustersInForce(prev)` with
  `clustersInForce(next)` tells them, so each is told when its change takes effect: a saved field
  at the save of step 2, a new cluster at the save that puts it in force, a rename or a removal at
  once. Return `[]` at once when both states have the same `discovery.snapshot` and
  `monitor.clusters` objects, as `volumesBetween` does for most ticks. `liveEdits` and
  `snapshotEdits` don't change. `liveSaveLine` appends `clusterEdits(clustersInForce(s),
  s.monitor.clusters)` to the setup's own changes, so a save that changes only a cluster still
  has a line; `PRESENT_TENSE` gains `Excluded: 'Excludes'`, `Moved: 'Moves'`, `Removed:
  'Removes'`, `Renamed: 'Renames'` and `Switched: 'Switches'`.

- [ ] **Step 1: Write the failing tests** — one per change above, each `recordVersions(live, changed)`
  adding exactly that version with that `what`. Added 2026-12-09, in `logic/historyLive.test.ts`
  with its `startedWith`, `save`, `recorded` and `afterStart`: an `addDataCenter` edit (advanced,
  one cluster `data-center` named "Data center" on `10.10.0.0/20\n10.10.16.0/21`, the setup's
  credentials, nothing of its own) and an `editCluster(patch)` edit that changes its fields, both
  with phase 03's `saveCluster` where it fits (the file's own, since phase 06's `withDataCenter`
  in `logic/testStates.ts` may not be in this worktree yet). Started with Data center: a save setting Never scan
  `10.10.8.61-10.10.8.110` and IP exclusion `10.10.19.0/27` adds the first two versions above; the
  next save turning flow (`4,000`) and syslog (`800`) on adds "Moved Data center's flow onto its own
  machines" and "Moved Data center's syslog onto its own machines"; the next, flow at `5,000` and
  the exclusion cleared, adds "Stopped excluding 10.10.19.0/27 in the cluster Data center" then
  "Expected flow in the cluster Data center: 4,000 → 5,000 records a second"; flow off adds "Moved
  Data center's flow back to the setup's machines". Started advanced with no cluster: a save adding
  Data center is "Added the cluster Data center" alone, and a later save setting its Never scan is
  "Stopped scanning 10.10.8.61-10.10.8.110 in the cluster Data center"; removing it then is
  "Removed the cluster Data center" alone, at once. `liveSaveLine` before a
  save setting the exclusion and flow is "Applies at once, with no restarts. Excludes 10.10.19.0/27
  in the cluster Data center; moves Data center's flow onto its own machines."
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/history.test.ts src/features/network-agent/logic/historyLive.test.ts 2>&1 | tail -n 40` — FAIL.
  **Step 3: Implement** by adding items to the steps that own each
  setting (install, monitor, exclude, and for the offline count the step whose items include
  `customized`), as revision 2's 08c did for its new kinds; the cluster versions as "How they're
  told" says.
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40`; look at the
  summary and the history in the running app** (added 2026-12-09: an advanced live setup with Data
  center, its line in the summary at 1280 and 1366 pixels with notes on, then a save of its Never
  scan and flow, and the line under step 2's button before it) — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): history for the install settings, clusters, traps and ping only"`
  with the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` line.

## Requests (added 2026-12-09)

- **To phase 06 (amended):** the setup summary's Machines lines (`roleLines` in
  `logic/setupSummary.ts`) group a cluster's machines apart, by role, in the order and words of
  step 6's groups ("SNMP polling · Data center · 3 machines", "SNMP polling · Devices in no
  cluster · 1 machine"); a flow or syslog line ends with its group's address span as phase 12
  asks of 08c's lines ("Flow · Data center · 3 machines · 10.30.1.31 to 10.30.1.33 UDP 9995",
  "Flow · Other devices · 5 machines · 10.20.0.31 to 10.20.0.35 UDP 9995"); a machine named for
  several clusters counts once under their names joined as 06's cards join them ("SNMP polling ·
  Stores north + Stores south · 1 machine"). Phase 08 runs beside 06 and can't see a cluster's
  machines' roles.
- **To phase 09 (amended):** a cluster's flow or syslog moved onto or off its machines after go
  live is told by Task 4's "Moved …" versions; 09 adds no second version for it.
