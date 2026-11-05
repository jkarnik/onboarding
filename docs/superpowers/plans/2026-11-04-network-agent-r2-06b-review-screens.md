# Network Agent r2 06b — Step 5, the Profiles page, the Flow page and the nav Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step 5 has no tabs: the polling defaults, then the profiles table with Type, Ping and SNMP
overrides and the actions; the Profiles page is the same screen; the old Flow tab becomes a Flow
page; the nav is Overview · Profiles · Flow (Flow once flow is live), and old Devices links
redirect.

**Architecture:** Views on 06a's logic (`logic/polling.ts`, `profileRows`): a new
`review/PollingDefaults.tsx` and `review/ProfilesTable.tsx` (replacing `ProfilesTab.tsx` and
`UnrecognizedList.tsx`), shared by `setup/StepReview.tsx` and `review/ProfilesPage.tsx`; a new
`review/FlowPage.tsx` around today's `FlowTab`; the feature manifest's routes and nav; the app nav
learns to hide a link. Notes from phase 02.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §6 step 5, §7
"Navigation", §4 (step 5 notes). Mockup: `review-customize.html`.

## Global Constraints

- §6 step 5: "No tabs any more: the Devices tab is gone, and the Flow tab moves to after go live".
  "**1. Defaults:** "How every device is monitored, unless its profile says otherwise"" with Ping and
  SNMP on/off and intervals; "**2. Profiles:** every profile in use, in a table" with Profile (and
  its second line), Type, Devices, Metrics, Ping, SNMP, Actions. "Customize and Edit open the profile
  editor as before. Saving a customized standard profile makes the Local profile." "Changing a
  default or an override re-sizes the plan. Continue is always available".
- §6 step 5 engineering note beside the defaults (`SETUP_NOTES.reviewEntity`); behaviour notes
  `reviewDefaults`, `reviewCustomize`, `reviewDrafts`.
- §7: "The Network Agent section has **Overview**, **Profiles**, and **Flow** once flow is live. The
  Devices page and its link go." "The Flow page holds what the old Flow tab did: keep or drop flow per
  device and per interface, and the monthly ingest that saves". "Old links to the Devices page open
  the Flow page when they asked for its Flow tab, and the Overview otherwise". "Profiles is step 5's
  screen."
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **Defaults panel.** A panel titled "How every device is monitored, unless its profile says
  otherwise": a row "Ping every [select]" and a row "SNMP every [select]", each with an On checkbox
  before it (`Checkbox`) and the interval `Select` (Ping 10 s, 30 s, 1 min, 2 min, 5 min; SNMP 30 s,
  1 min, 2 min, 5 min). The last one on has its checkbox disabled, with "Keep Ping or SNMP on." beside
  it. Notes: `reviewEntity` (engineering) on the panel, `reviewDefaults` on its title.
- **Profiles table.** Columns Profile (name, and the row's `detail` under it, muted), Type (a quiet
  pill "Standard" / "Local"), Devices, Metrics ("114", with "+4 added" under it when some were
  added), Ping, SNMP, Actions. Ping and SNMP cells are a small `Select` per row: "Default", the
  choices as "Every 30 s"…, and "Off" (SNMP "Off · Ping only"); a choice that `pollingProblem`
  refuses is left out of that row's list. A greyed row: muted text, opacity .55, no selects, no
  actions. Actions: Customize (Standard) and Edit (Local) open the editor as today's action button
  does; "Reset to standard" (Local made by customizing) resets at once, as today. Notes:
  `reviewCustomize` on the first Customize or Edit button, `reviewDrafts` on the first draft row.
- **Step 5** is: heading "Review and customize", the defaults panel, the heading "Profiles" with the
  table, the footer. **Profiles page**: title row "Profiles" with `NotesSwitch`, the setup's
  BackToSetupLink as today, then the same panel and table in `NotesLayout`; before discovery is done
  its empty state as today.
- **Flow page.** `/network-agent/flow`: title row "Flow" with `NotesSwitch`, then today's Flow tab
  content (keep or drop per device and interface, the monthly ingest). Until flow is live (monitoring
  started and flow on in force) it shows the area empty state "Flow appears here once flow is
  arriving." Nav: `NavLinkDef` gains `useShown?: () => boolean`, a hook the nav calls for that link
  every render; the Flow link's says whether flow is live. `/network-agent/devices` redirects:
  `?tab=flow` → `/network-agent/flow`, otherwise `/network-agent`.
- **Links.** Every link to `setupPath('review') + '?tab=…'` goes to `setupPath('review')`, except
  `?tab=flow`, which goes to `/network-agent/flow`; the profile editor's back path and label follow
  (`?tab=profiles` → step 5 or the Profiles page, as it was opened from).

## Review Focus

- SNMP turned off in the defaults while Ping is off → impossible; the reason shows (Task 1).
- A row's SNMP set to Off while its Ping is Off by override → "Off" isn't offered in that row
  (Task 2).
- Old bookmark `/network-agent/devices?tab=flow` before flow is live → the Flow page's empty state,
  not a blank page (Task 4).
- The Flow nav link appears the moment monitoring starts with flow on, and goes when flow is turned
  off and saved (Task 4).
- The profile editor opened from the Profiles page → its Back link returns to the Profiles page, not
  to setup (Task 4).

---

### Task 1: The polling defaults panel

**Files:**
- Create: `src/features/network-agent/review/PollingDefaults.tsx` (+ test)

**Interfaces:**
- Consumes: 06a's `PING_CHOICES`, `SNMP_CHOICES`, `setDefault`; phase 02's `Noted`,
  `SETUP_NOTES.reviewDefaults`, `.reviewEntity`.
- Produces: `PollingDefaults()`.

- [ ] **Step 1: Write the failing tests:** `shows Ping and SNMP on, every 1 min`; `changing an interval
  saves it`; `the last one on can't be turned off` (Ping off → SNMP's checkbox disabled with "Keep
  Ping or SNMP on."); `pins the defaults and the one-entity notes`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/review 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the polling defaults`.

### Task 2: The profiles table

**Files:**
- Create: `src/features/network-agent/review/ProfilesTable.tsx` (+ test)

**Interfaces:**
- Consumes: 06a's `profileRows`, `setOverride`, `pollingProblem`, `resetProfile`; the editor's
  path helper used by today's `ProfilesTab`.
- Produces: `ProfilesTable({ backTo }: { backTo: string })` (where the editor's Back returns).

- [ ] **Step 1: Write the failing tests:** `lists the profiles in use with type, devices and metrics`
  (the sample's rows; a Standard row with Customize); `an override changes the row and re-sizes the
  plan` (SNMP "Every 2 min" on the busiest profile → the cell says so, `collectorPlan` changes);
  `SNMP off reads Off · Ping only`; `a customized profile shows its Local row and the greyed base row`
  (no selects or actions on the greyed one); `Reset to standard moves the devices back`; `an option
  that would leave a row with nothing on is not offered`; `pins the customize and drafts notes`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/review 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): profiles table with Ping and SNMP overrides`.

### Task 3: Step 5 and the Profiles page without tabs

**Files:**
- Modify: `setup/StepReview.tsx`, `review/ProfilesPage.tsx`
- Delete: `review/ProfilesTab.tsx`, `review/UnrecognizedList.tsx`, `logic/unrecognized.ts` (if
  nothing else uses it) and their tests

**Interfaces:**
- Consumes: Tasks 1–2; phase 03's `StepFooter`; phase 02's `NotesSwitch`, `NotesLayout`.

- [ ] **Step 1: Write the failing tests:** step 5 `has the defaults and the profiles, no tabs`
  (no tablist; Continue always on); Profiles page `shows the same defaults and table` (with the
  Notes switch); `before discovery the Profiles page shows its empty state`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): step 5 and Profiles, one screen with no tabs`.

### Task 4: The Flow page, the nav and the old links

**Files:**
- Create: `src/features/network-agent/review/FlowPage.tsx` (+ test)
- Modify: `networkAgent.feature.tsx` (routes, nav), `src/app/types.ts` (`NavLinkDef.useShown`),
  `src/app/AppNav.tsx` (+ test), `setup/StepGoLive.tsx`, `logic/setupSummary.ts`,
  `overview/FleetOverview.tsx`, `logic/profileEditor.ts` (old `?tab=` links)
- Delete: `review/DevicesPage.tsx`, `review/ReviewTabs.tsx` (if unused) and their tests

**Interfaces:**
- Produces: `FlowPage()`; `NavLinkDef.useShown?: () => boolean`; `isFlowLive(s): boolean`.

- [ ] **Step 1: Write the failing tests:** `the nav has Overview, Profiles, and Flow once flow is
  live`; `the Flow page keeps or drops flow per device`; `before flow is live the Flow page says
  so`; `old Devices links redirect` (`?tab=flow` → `/network-agent/flow`; plain → `/network-agent`);
  `no link goes to a ?tab= of step 5`; `the editor's Back returns to where it was opened from`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent src/app 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS, then `npm run build 2>&1 | tail -n 40`.
- [ ] **Step 5: Commit** `feat(network-agent): a Flow page, and a nav of Overview, Profiles and Flow`.

## Phase end

`npm test` and `npm run build` (each `| tail -n 40`). In the running app: step 5 → defaults and the
profiles table → SNMP every 2 min on a profile → step 6's plan re-sized → Customize Ruckus ICX in the
editor → the Local row and greyed base row → Reset to standard; after go live the Flow link appears,
the Flow page drops a device's flow; `/network-agent/devices?tab=flow` lands on it. Commit; update
the progress file.
