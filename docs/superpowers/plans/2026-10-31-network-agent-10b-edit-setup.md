# Network Agent 10b — Editing the setup later: the setup summary, live edits and their versions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After go live, the Integrations row's **Edit** opens a setup summary with one section per
part of the setup (machines, what to monitor, devices/profiles/flow, deployment plan), each with an
Edit link back into its step. Editing step 2 after go live applies at once with no restarts: added
ranges or IPs offer "Discover it now", turning flow or syslog off stops that listener, and each saved
change adds a version to the setup history.

**Architecture:** Step 2 after go live no longer restarts discovery: `applyLiveMonitor` takes the new
snapshot as done (devices outside it drop out at once) and starts a short `extraScan` of only the
added ranges, whose devices join the found ones when it ends. `startMonitoring` saves the step-2
answers as `golive.baseline`; the history (phase 09) adds versions from the difference. The summary
is worked out by `logic/setupSummary.ts` and shown at `/network-agent/setup-summary`.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §5 "Editing the setup
later", §11 ("Edit opens the setup summary"), §5 step 8 (history), §8. Earlier plans: 02a/02b (step 2),
03a (discovery), 07a/07b, 08c, 09 (history), 10a (the row).

## Global Constraints

- Spec: "**Edit** opens a setup summary, following the Mist/Meraki pattern of opening on Review. It has
  one section per part of the setup, each with an Edit link back into that step: **Machines:** add one
  (same command) or replace one. **What to monitor:** ranges and individual IPs, never-scan list,
  credentials, flow and syslog. Adding a range or IP offers "Discover it now". Turning flow or syslog
  off stops that listener. **Devices, profiles and flow:** the step-4 and step-5 screens.
  **Deployment plan:** the step-6 plan, which re-sizes after any change." "Changes apply to the running
  agents straight away, with no restarts. Each saved change adds a version to the setup history (step 8)."
- Deterministic; persist choices only; normalizers repair field by field. Same UI and agent rules as
  earlier phases (theme tokens, shared components, tests beside code, ≤80-line edits, ≤200-line reads,
  never Read the selector or `public/profile-editor/*`, `tail -n 40`).

## Decisions (mine, where the spec is silent)

- **Live step 2.** While live, step 2's button reads "Discover it now" when ranges or IPs were added,
  "Save changes" for any other change, and is disabled with "No changes to save." when nothing
  changed; it saves and goes to the setup summary (not step 3). Removed ranges and new never-scan
  entries apply at once (their devices stop being monitored; the plan re-sizes).
- **extraScan:** `discovery.extraScan: { ranges: string[]; ticks: number } | null`, 6 ticks; while it
  runs, devices inside those ranges aren't found yet; when it ends they are, and the summary says
  "Found N new devices in <ranges>." ("No new devices in 10.20.0.0/16." for the sample's empty ranges).
- **Baseline and versions:** `golive.baseline` = the discovery snapshot at `startMonitoring`. The
  history adds, after "Started monitoring…": "Added <range> to what's monitored" / "Stopped
  monitoring <range>" (one per range), "Stopped the flow listener" / "Started the flow listener", the
  same for syslog, "Changed the SNMP credentials" — each "today".
- **Summary page** (`/network-agent/setup-summary`, h1 "Setup summary", reachable once live): sections
  h2 "Machines" (each joined machine "name · 4 vCPU / 8 GB · Online", "Copy install command", and
  "Replace machine" on a failed one, as 09), "What to monitor" ("3 ranges: …", "Never scan: …",
  "2 credentials", "Flow and syslog listeners on" … · Edit → step 2), "Devices, profiles and flow"
  ("9,870 devices monitored · 1 exclusion rule · 1 customized profile · 0 flow interfaces dropped" ·
  links to step 4's tabs and step 5), "Deployment plan" (07a's header · "View plan" → step 6).
- **Edit:** 10a's row Edit → `/network-agent/setup-summary` once live (setup in progress keeps Resume
  and Edit → the Overview as today); the live Overview gets an "Edit setup" link to it.

## Review Focus

- Editing step 2 after go live never collapses the plan: no collector stops while nothing it polls
  left the scope (Task 1).
- A range removed, then added back → its devices return, the versions read sensibly (Tasks 1, 5).
- Step 2 visited after go live with nothing changed → no version, the button disabled (Task 2).
- The summary before go live (direct URL) → the Overview, not an error (Task 4).
- An old save without `baseline` / `extraScan` → loads; no edit versions (Tasks 1, 5).

---
### Task 1: Live edits of step 2

**Files:**
- Modify: `src/features/network-agent/logic/discovery.ts` (+ test), `types.ts` (`DiscoveryState.extraScan`,
  `GoLiveState.baseline`), `data/normalizeDiscovery.ts`, `data/normalizeGoLive.ts` (+ store tests),
  `logic/golive.ts` (`startMonitoring` saves the baseline) (+ test), `logic/simulation.ts` (ticks extraScan)

**Interfaces:**
- Produces: `liveMonitorAction(s): 'none' | 'save' | 'discover'`; `applyLiveMonitor(s)` (Decisions;
  same `s` for 'none' or when not live); `extraScanView(s): { ranges: string[]; running: boolean;
  found: number } | null`; `advanceExtraScan(s)`.

- [ ] **Step 1: Write the failing tests**: `adding a range scans only it` (live sample, add
  `10.20.0.0/16` → 'discover'; apply → found devices unchanged throughout, extraScan runs 6 ticks,
  then "found 0"; no collector restarts); `removing a range` ('save'; its devices drop out at once,
  the plan re-sizes); `flow off` ('save'; the snapshot's flow false; no scan); `nothing changed`
  ('none'); `not live` (startDiscovery behaves as today); `the baseline` (startMonitoring saves the
  snapshot; a reload keeps it; an old save loads with none).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**  **Step 4: Run** it, then `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): change what to monitor while live, with no restarts`.

### Task 2: Step 2's button after go live

**Files:**
- Modify: `src/features/network-agent/setup/StepMonitor.tsx` (+ test)

- [ ] **Step 1: Write the failing tests**: while live, the button reads "Discover it now" / "Save
  changes" / disabled with "No changes to save." per `liveMonitorAction`; pressing it applies and goes
  to `/network-agent/setup-summary`; during setup it is "Start discovery" as today.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**  **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): save step 2 while live`.

### Task 3: The setup summary's contents

**Files:**
- Create: `src/features/network-agent/logic/setupSummary.ts` (+ test)

**Interfaces:**
- Produces: `interface SummarySection { id: 'machines' | 'monitor' | 'devices' | 'plan'; title: string;
  lines: string[]; links: Array<{ label: string; to: string }> }`; `setupSummary(s): SummarySection[]`
  (Decisions; the plan section's line is 07a's `planHeader`).

- [ ] **Step 1: Write the failing tests**: the sample live with three machines (each section's title,
  lines and links exactly as in Decisions); singulars; a failed machine (09) → its line says Offline.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/setupSummary 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**  **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): work out the setup summary`.

### Task 4: The setup summary page, and Edit

**Files:**
- Create: `src/features/network-agent/overview/SetupSummaryPage.tsx` (+ test)
- Modify: `networkAgent.feature.tsx` (+ test) (route), `src/features/integrations/components/NetworkAgentRow.tsx`
  (+ test) (Edit → the summary once live), `overview/FleetOverview.tsx` ("Edit setup" link), the
  extraScan line on the summary

- [ ] **Step 1: Write the failing tests**: the page lists the four sections with their links and the
  copy button; "Replace machine" on a failed machine; the extraScan line while it runs and after;
  before go live → redirect to `/network-agent`; the row's Edit → the summary when live, the Overview
  during setup; the Overview's "Edit setup".
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent src/features/integrations 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**  **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the setup summary behind Edit`.

### Task 5: Versions for live edits

**Files:**
- Modify: `src/features/network-agent/logic/history.ts` (+ test)

- [ ] **Step 1: Write the failing tests**: after the start, add a range, turn syslog off, remove a
  range → three new versions after "Started monitoring…", each "today", in that order of meaning
  (ranges first, then listeners, then credentials); turning syslog back on → "Started the syslog
  listener" replaces nothing, the net difference from the baseline decides; no edits → no versions.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/history 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**  **Step 4: Run** it, then `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): a version for each change made while live`.

**Phase wrap-up (controller):** in the app, live: Integrations → Edit → the summary; Edit what to
monitor → add 10.20.0.0/16 → "Discover it now" → the summary shows the scan, then "No new devices";
turn syslog off → the listener row goes; the history shows both; the plan never collapses.
