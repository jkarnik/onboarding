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

### Task 3: The setup summary shows the new settings

**Files:**
- Modify: `logic/setupSummary.ts` (`SummarySection`, `setupSummary`), `overview/SetupSummaryPage.tsx`,
  `logic/install.ts` (`setRegistryAddress` usable after go live)
- Test: `logic/setupSummary.test.ts`, `overview/SetupSummaryPage.test.tsx`

**Interfaces:**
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

- [ ] **Step 1: Write the failing tests** — `setupSummary` lines for an advanced live setup with
  region EU, a proxy, the company registry, a West stores cluster with its own credentials and traps
  on; the region's locked note; Edit address saves a new address that the next command uses; the
  polling line for the sample, and again with the offline count at 5 and SNMP every 5 min.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the setup summary shows the install settings, clusters and traps"`

### Task 4: The history records the new changes

**Files:**
- Modify: `logic/history.ts` (the `JOURNEY` steps' items)
- Test: `logic/history.test.ts` (or `logic/historyLive.test.ts`, where revision 2's live versions are tested)

**Interfaces:**
- Consumes: `recordVersions(prev, next)`.
- Produces: after go live, one version for each of these (the `what` text to use):
  "Switched to an advanced setup" / "Switched to a simple setup"; "Set the proxy" / "Changed the
  proxy" / "Removed the proxy"; "Changed the registry address"; "Added the cluster West stores";
  "Renamed the cluster West stores to Pacific stores"; "Changed West stores' ranges"; "West stores
  now uses its own credentials" / "West stores now uses the setup's credentials"; "Removed the cluster
  West stores"; "Turned traps on" / "Turned traps off"; "Moved 58 devices to ping only" / "Moved 1
  device back to SNMP" (one version for the devices moved together); "Offline after: 3 → 5 missed
  pings in a row", undone by "Offline after: 5 → 3 missed pings in a row" (the second number worded
  by `missedPingsWords`, as revision 2 words a changed volume).

- [ ] **Step 1: Write the failing tests** — one per change above, each `recordVersions(live, changed)`
  adding exactly that version with that `what`.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement** by adding items to the steps that own each
  setting (install, monitor, exclude, and for the offline count the step whose items include
  `customized`), as revision 2's 08c did for its new kinds.
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40`; look at the
  summary and the history in the running app** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): history for the install settings, clusters, traps and ping only"`
