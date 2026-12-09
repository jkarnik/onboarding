# Revision 2 additions, phase 10: Simple and advanced — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A simple setup shows none of advanced's parts on any screen; a setup switches to advanced
at any time, and back to simple only while nothing advanced is in use.

**Architecture:** `logic/setup.ts` (`setSetupMode`, the rule), screens that phases 02–08 built with
`mode` checks (step 1's registry, step 2's clusters) plus step 5's profiles table and the setup
summary. Runs in this checkout after 02–09.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §10. **Index:**
`2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under `src/features/network-agent/`.

**Amended 2026-12-09:** what a simple setup hides now covers a cluster's new parts: the Add cluster
screen, its Never scan list, IP exclusions, flow and syslog, its flow and syslog machines and
rows, and its addresses, trap address included (additions spec §10, "Only advanced has", from that
spec's "Updated 2026-12-09" note). It also covers the drafted profile screen's Edit in profile
builder (revision 2 spec §6 step 3, "in advanced setups only, as customizing is"), which phase 14
builds and shows always: new Task 2b hides it in simple. Exclusion rules stay in both, now split
(phase 13): IP exclusions in step 2, rules by MAC vendor or hostname in step 4. Tasks 1, 2 and 3
are amended; Task 4 is unchanged. Phase 16 runs after this phase and adds its part to Task 1's
rule itself ("the secret manager", after "the company registry"), and its own hiding in simple.

What only advanced has: clusters (and everything that comes with them: their machines,
credentials, install commands, Never scan lists, IP exclusions, flow, syslog and addresses), the
company image registry, customizing a profile (the drafted profile screen's Edit in profile builder
included), and polling overrides per profile; from phase 16, SNMPv3 credentials in a secret
manager. Everything else is in both, exclusion rules included (step 2's IP exclusions and step 4's
rules by MAC vendor or hostname), and the drafted profile screen itself.

---

### Task 1: The rule for going back to simple (amended 2026-12-09)

Added 2026-12-09: a cluster counts as one part whatever it has of its own (Never scan, IP
exclusions, flow, syslog), so the list's words don't change. Build `advancedInUse` as an ordered
list of checks, one per part, so that phase 16 can put `'the secret manager'` after `'the company
registry'` ("Remove the company registry and the secret manager first.", phase 16's Values) with
one entry and one test.

**Files:**
- Modify: `logic/setup.ts` (`setSetupMode`, `advancedInUse`, `simpleRefusal`)
- Test: `logic/setup.test.ts`

**Interfaces:**
- Produces: `advancedInUse(s: NetworkAgentState): string[]` (in this order: `'the 4 clusters'` or
  `'the cluster'` for one, `'the company registry'`, `'the polling overrides'`); `simpleRefusal(s): string | null`
  (`null` when nothing advanced is in use, else `Remove ${list} first.` with the parts joined as
  revision 2 joins lists, e.g. "Remove the 4 clusters and the company registry first."); `setSetupMode(s, 'simple')`
  returns `s` when refused; switching to advanced always works. A Local profile in the account
  (made in any setup) doesn't count.

- [ ] **Step 1: Write the failing tests**

```ts
const advanced = (): NetworkAgentState => ({ ...initialState(), mode: 'advanced' })
test('nothing advanced in use, back to simple', () => {
  expect(simpleRefusal(advanced())).toBeNull()
  expect(setSetupMode(advanced(), 'simple').mode).toBe('simple')
})
test('clusters and the company registry stop the switch, and say so', () => {
  let s = advanced()
  for (const name of ['A', 'B', 'C', 'D']) s = addCluster(s, name)
  s = setRegistrySource(s, 'company')
  expect(simpleRefusal(s)).toBe('Remove the 4 clusters and the company registry first.')
  expect(setSetupMode(s, 'simple')).toBe(s)
})
test('polling overrides stop it too, a Local profile doesn\'t', () => {
  const withOverride = setOverride(advanced(), 'ruckus-icx', 'snmp', 30)
  expect(simpleRefusal(withOverride)).toBe('Remove the polling overrides first.')
  const withLocal = { ...advanced(), profiles: { customized: { 'juniper-mx': CUSTOMIZED_JUNIPER } } }
  expect(simpleRefusal(withLocal)).toBeNull()
})
test('a simple setup can always switch to advanced', () => {
  expect(setSetupMode(initialState(), 'advanced').mode).toBe('advanced')
})
```

  (`CUSTOMIZED_JUNIPER` is any valid `CustomizedProfile` from revision 2's tests; use the one they have.)
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): going back to simple only while nothing advanced is in use"`

### Task 2: Step 5 in a simple setup (amended 2026-12-09)

**Files:**
- Modify: `review/ProfilesTable.tsx`, `review/StepReview.tsx` or the Profiles page that hosts it
- Test: `review/ProfilesTable.test.tsx`

**Interfaces:**
- Consumes (added 2026-12-09): the way phase 14 gives a draft's row to the drafted profile screen.
- Produces: in a simple setup the profiles table shows which profile each device got, with no
  Customize, Edit or Reset to standard, and no Ping or SNMP lists per profile (the cells say
  "Default"); a Local profile made in another setup shows read-only, its row as revision 2 draws it
  without its actions; the polling defaults stay, the offline count included. Added 2026-12-09: a
  draft's row keeps its way to the drafted profile screen in simple (phase 14's, which the
  click path's simple pass takes from step 5), since the screen is in both; only its Edit goes.

- [ ] **Step 1: Write the failing tests** — after the sample's discovery in a simple setup: no
  button named Customize, Edit or Reset to standard in the table; no Ping or SNMP list; the same
  table in an advanced setup has them. Added 2026-12-09: in the simple setup, the row of the draft
  with pull request #482 still opens the drafted profile screen.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 5 in a simple setup has no customizing or overrides"`

### Task 2b: The drafted profile screen in a simple setup (added 2026-12-09)

Parallel with Task 2 (different files).

**Files:**
- Modify: `review/DraftedProfilePage.tsx` (phase 14's drafted profile screen; if the merged code
  names it otherwise, `grep -rln "Edit in profile builder" src/features/network-agent` finds it)
- Test: `review/DraftedProfilePage.test.tsx`

**Interfaces:**
- Consumes: phase 14's drafted profile screen at `draftedProfilePath(profileId, backTo)`
  (`logic/draftedProfile.ts`), its **Edit in profile builder** and **View pull request** (both
  shown once the draft is in use, so the tests render it after the sample's discovery), and the
  way its tests render it; `NetworkAgentState.mode`.
- Produces: in a simple setup the screen has no Edit in profile builder at all, neither shown off
  nor folded away (additions spec §10, "Not available means not shown"), and no gap where it was;
  everything else stays as phase 14 builds it, in simple and advanced alike: what the draft was
  drafted from, what the walk found, where it's used, the pull request with its stages, View pull
  request and Back. In an advanced setup the screen is unchanged. If phase 14 pinned a note to Edit
  in profile builder, that note goes with it in simple; a note pinned to the screen stays.

- [ ] **Step 1: Write the failing tests** — after the sample's discovery, the screen for the draft
  with pull request #482 in a simple setup has no button named "Edit in profile builder" and has
  "View pull request"; the same screen in an advanced setup has both.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/review/DraftedProfilePage.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement:** render the button only when `mode` is `'advanced'`.
- [ ] **Step 4: Run them, then `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the drafted profile screen has no profile builder in a simple setup"`
  with the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` line.

### Task 3: A simple setup shows nothing advanced, anywhere (amended 2026-12-09)

After Tasks 2 and 2b.

**Files:**
- Create: `simpleSetup.test.tsx` (beside `NetworkAgentDemoControls.tsx`)
- Modify: any screen the test finds showing an advanced part (one file per fix; a fix in more than
  two files is reported, not made, per the index's rules)
- Test: `simpleSetup.test.tsx`

**Interfaces:**
- Produces: one test that renders, for the sample in a simple setup, steps 1 to 6, the Overview and
  the setup summary, and checks that none shows "Where machines get the agent's images", "Clusters
  (optional)", "Machines for clusters", a Cluster column, Customize, Edit, Reset to standard, a
  per-profile Ping or SNMP list, or an "Images:" line; and that the same screens in an advanced
  setup with a cluster and the company registry show them. Step 5 in the simple setup still has
  the "Missed pings before offline" list, since the offline count is in both.
- Produces (added 2026-12-09): the test also renders the drafted profile screen
  (`review/DraftedProfilePage.tsx` at phase 14's `draftedProfilePath`, for the draft with pull
  request #482) and the Add cluster screen's path (phase 03), and checks, since a
  simple setup hides clusters, that none of a cluster's parts leaks out anywhere: no Add cluster
  or Save cluster (the Add cluster path opens step 2 in a simple setup, not the screen); no line
  "Tried on devices in no cluster, and in clusters that use the setup's credentials"; no row, card
  or line that names a cluster, and none of 06's labels for the rest ("SNMP polling · Devices in
  no cluster", "Flow · Other devices", "Syslog · Other devices": a simple setup's rows are revision
  2's "SNMP polling", "Flow" and "Syslog"), nor "Point … devices here" for a cluster; no `NR_CLUSTERS=` in any
  command; no cluster address (no text matching `/(?<![\d.])10\.3\d\.\d{1,3}\.\d{1,3}/`; the
  test's setup is the account's first, so its flow, syslog and trap addresses are all
  `10.20.0.x`); no "Cluster …:" line in the
  summary; no "Edit in profile builder" on the drafted profile screen, which is itself shown. And
  that the simple setup still shows the exclusions, which are in both: step 2's Never scan and
  Exclude IP ranges with the line "Rules by MAC vendor or hostname come in step 4, once devices are
  found.", and step 4's exclusion rules with Add rule (phase 13).
  The advanced half has Data center beside the company registry, built on phase 06's
  `withDataCenter()` and `dcJoined()` (`logic/testStates.ts`) with what phase 11 will fill on top
  (phase 11 runs later), through phase 03's `saveCluster`: `10.10.0.0/20` and `10.10.16.0/21`, its
  own SNMPv3 user `dc-poller`, Never scan `10.10.8.61-10.10.8.110`, IP exclusion `10.10.19.0/27`,
  flow `4,000` and syslog `800`. It shows the Clusters section with Add cluster and Data center's line,
  the Add cluster screen at its path with Data center's Never scan and Exclude IP ranges, step 6's
  "Flow · Data center" and "Syslog · Data center" rows beside "Flow · Other devices" and "Syslog ·
  Other devices", `-e NR_CLUSTERS=data-center` in Data center's command and, with Data center's
  machines joined (`dcJoined()`), `10.30.1.31` with "Point Data center's devices here" and the trap
  address `10.30.1.23`;
  the summary's "Cluster Data center: …" line; and Edit in profile builder on the drafted profile
  screen. Where an amended phase 03 or 06 words a heading or label otherwise, use its words.

- [ ] **Step 1: Write the test.** **Step 2: Run it** — note each failure.
- [ ] **Step 3: Fix each failure** in the screen it names.
- [ ] **Step 4: Run it and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "test(network-agent): a simple setup shows none of advanced's parts"`

### Task 4: Switching in the setup summary and in step 1

**Files:**
- Modify: `overview/SetupSummaryPage.tsx` (the Install section's setup type line),
  `setup/SetupModeChoice.tsx`
- Test: `overview/SetupSummaryPage.test.tsx`, `setup/SetupModeChoice.test.tsx`

**Interfaces:**
- Consumes: `setSetupMode`, `simpleRefusal` (Task 1); the `installMode` note (phase 02).
- Produces: in the summary, "Setup type: Simple" with **Switch to advanced**, or "Setup type:
  Advanced" with **Switch to simple**, which is off with `simpleRefusal` beside it when refused;
  in step 1, picking Simple when refused leaves Advanced picked and shows the refusal under the
  cards; each switch is a version (phase 08's "Switched to …").

- [ ] **Step 1: Write the failing tests** — Switch to advanced in a simple live setup sets the mode
  and adds the version; Switch to simple is off with "Remove the cluster first." in an advanced setup
  with one cluster; the step 1 cards show the same refusal.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40`; switch both
  ways in the running app** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): switching between simple and advanced"`

## Requests (added 2026-12-09)

- **To phase 14:** the drafted profile screen's Edit in profile builder stays one button that
  Task 2b can leave out by `mode` with no gap left around it (14's Decision 10 already defers its
  hiding to this phase).
- **To phase 16:** besides putting "the secret manager" into `advancedInUse` (Task 1), add the
  secret manager to `simpleSetup.test.tsx` (Task 3), which 16 already lists among what it consumes:
  the simple half shows no "In your secret manager" and no placeholder for a cloud's settings in
  any command; the advanced half shows both.
