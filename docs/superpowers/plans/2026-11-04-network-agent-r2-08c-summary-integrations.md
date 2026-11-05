# Network Agent r2 08c — The setup summary, new kinds of saved change, the Integrations row Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The setup summary shows revision 2's sections (Name, Machines by role, What to monitor,
Excluded devices, Profiles and polling, Flow, Deployment plan) with their Edit links and note;
exclusions by the customer, exceptions, polling defaults, overrides and volumes are saved changes
with versions, and the joins of one queue make one version; the Integrations row reads "9,870
devices · 23 machines · flow + syslog".

**Architecture:** `logic/setupSummary.ts` builds the seven sections from the logic of phases 05
(`excludeCounts`), 06a (`PollingState`, `profileRows`), 07a (`roleOf`, `addresses`,
`provisionHeader`) and 08b (`discoveryLine`); `overview/SetupSummaryPage.tsx` renders them, with the
name editable and the page inside `NotesLayout`. `logic/history.ts` gains the new kinds of change.
`logic/summary.ts`'s `agentIntegration` gives the row text. Runs on the main branch after 05, 06a,
07a, 08a and 08b merge.

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §7 (Editing the
setup later), §4 (Setup summary note), §9 (the Lab row), §12. Mockup: none for this page (it keeps
round 1's look).

## Global Constraints

- §7: "The setup summary's sections become: **Name**: the setup's name, editable. **Machines**, by
  role: add one (same command) or replace one. **What to monitor**: ranges and IPs, never scan,
  exclusion rules, credentials, flow and syslog with their expected volumes, and the last-discovery
  line. **Excluded devices**: the count; Edit opens step 4. **Profiles and polling**: the defaults and
  the overrides; Edit opens step 5. **Flow**: the keep and drop choices; Edit opens the Flow page.
  **Deployment plan**: step 6's plan, which re-sizes after any change."
- §7: "Changes still apply live with no restarts, and each saved change adds a version; exclusions,
  defaults, overrides and volumes are new kinds of change. The Integrations row's summary reads
  "9,870 devices · 23 machines · flow + syslog". Sizing uses the expected volumes as entered:
  dropping flow cuts ingest, not machines."
- §9: the Lab setup's row reads "64 devices · 2 machines".
- §4 row: "Setup summary | Edit links | Changes apply live with no restarts, and each saved change
  adds a version." (`LIVE_NOTES.summaryEdit`).
- Screen rules for notes (progress file): blocks, buttons or headings only, nothing inside a table
  cell, header notes inside the page's `NotesLayout` (wrap the title row too), note constants.
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **Sections** (`SummarySection.id`: `'name' | 'machines' | 'monitor' | 'excluded' | 'profiles' |
  'flow' | 'plan'`), in this order:
  - **Name:** one line, the setup's name; the page shows it as a field (below). No links.
  - **Machines:** one line per role that has machines, in role order: "SNMP polling · 12 machines",
    "Flow · 8 machines · 10.20.0.21 UDP 9995", "Syslog · 2 machines · 10.20.0.22 UDP 514",
    "Failover · 1 machine"; then one line per machine that has stopped responding
    ("nyc-netagent-02 · stopped responding", with Replace machine beside it, as now). The page's
    "Add a machine" opens round 1's join command panel (the same command).
  - **What to monitor:** round 1's lines (ranges and IPs, never scan, credentials), then "Exclusion
    rules: 3 · 344 devices", "Flow: on · 12,000 records a second expected" (or "Flow: off"), the
    same for syslog, and `discoveryLine(s)` last. Edit → step 2, as now (its notes stay).
  - **Excluded devices:** "344 devices excluded · 3 rules · 0 by you · 0 exceptions" from
    `excludeCounts`; Edit → step 4 (`setupPath('exclude')`).
  - **Profiles and polling:** "Ping every 60 s · SNMP every 60 s by default", then "N profiles
    with their own polling" and "N Local profiles" (lines left out at 0); Edit → step 5.
  - **Flow** (only while flow is on): "Keeping N interfaces · dropping M" from round 1's flow
    sources; Edit → the Flow page (`/network-agent/flow`, phase 03's route).
  - **Deployment plan:** `provisionHeader(s)` ("Provision 23 machines · 1 vCPU / 1 GB each"); View
    plan → step 6.
- **Name field:** the Name section is a `TextField` labelled "Setup name" with Save beside it,
  saving through 01's `renameSetup` after `setupNameProblem` (problem text under the field, Save off
  while there is one); a saved name is a change with a version ("Renamed the setup to …").
- **Notes:** `LIVE_NOTES.summaryEdit` on What to monitor's Edit link, `inline`; the page's title row
  (h1, Back, `NotesSwitch`) inside its `NotesLayout`.
- **New kinds of change** (history items, each a version, worded like round 1's): "Excluded 2
  devices by hand" / "Monitored dev-0412 again" (exclusions by you, exceptions); "Set the Ping
  default to every 120 s" / "Gave Cisco Catalyst its own SNMP polling: every 60 s" (defaults,
  overrides); "Expected flow: 12,000 → 15,000 records a second" (volumes, the save line 04 Task 5
  added). Machines that join in one queue make one version: "22 machines joined" (or "nyc-netagent-24
  joined" for one; `-01` joins at step 1).
- **Integrations row:** `summaryOf` gives devices, machines and "flow + syslog" / "flow" / "syslog"
  from the answers in force; nothing else (no listeners wording).

## Review Focus

- A rename to a name another setup has → the problem shows, nothing is saved (Task 2).
- Add every machine the plan needs → the history gains one version, "22 machines joined" (Task 6).
- A setup with flow off → no Flow section, and the row reads "… · syslog" or no data part (Tasks 1,
  7).

---

### Task 1: The summary's sections

**Files:**
- Modify: `src/features/network-agent/logic/setupSummary.ts` (+ `setupSummary.test.ts`)

**Interfaces:**
- Consumes: `excludeCounts` (05), `PollingState` and `profileRows` (06a), `roleOf`, `addresses`,
  `provisionHeader` (07a), `discoveryLine` (08b), round 1's flow-source counts.
- Produces: `setupSummary(s)` with the Decisions' seven sections; `SummarySection.id` widened.

- [ ] **Step 1: Write the failing tests** (the started Acme fleet): `the sections in order`; `machines
  by role, with the addresses`; `a stopped machine has its own line`; `what to monitor ends with the
  volumes and the last discovery`; `excluded devices count rules, yours and exceptions`; `profiles
  and polling`; `no Flow section while flow is off`; `the plan line is step 6's`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/setupSummary.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the setup summary's sections for revision 2`.

### Task 2: The setup summary page

**Files:**
- Modify: `src/features/network-agent/overview/SetupSummaryPage.tsx` (+ test)

**Interfaces:**
- Consumes: Task 1; `renameSetup`, `setupNameProblem` (01); `NotesLayout`, `Noted`, `NotesSwitch`,
  `LIVE_NOTES.summaryEdit`; round 1's join command panel and `ReplaceCell`.
- Produces: the page as the Decisions say.

- [ ] **Step 1: Write the failing tests:** `the name is a field that saves`; `a name in use shows
  its problem and saves nothing`; `Add a machine shows the command`; `Replace machine beside a
  stopped machine`; `each Edit opens its step`; `the Edit note is pinned, notes off hides it`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview/SetupSummaryPage.test.tsx 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the setup summary page, name editable`.

### Task 3: Exclusions by the customer and exceptions are versions

**Files:**
- Modify: `src/features/network-agent/logic/history.ts` (+ `history.test.ts` or `historyLive.test.ts`)

- [ ] **Step 1: Write the failing tests:** `excluding devices by hand adds a version`; `monitoring a
  device again adds a version`; `before go live they are part of the setup's first version`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** a history group for them, worded as the Decisions say.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): exclusions by hand are versions`.

### Task 4: Polling defaults and overrides are versions

**Files:**
- Modify: `src/features/network-agent/logic/history.ts` (+ test)

- [ ] **Step 1: Write the failing tests:** `a changed default adds a version`; `an override adds a
  version, and its removal another`; `round 1's polling versions are gone` (06a removed them).
- [ ] **Step 2–5:** run the logic tests → FAIL; implement; `npm test` → PASS; commit
  `feat(network-agent): polling changes are versions`.

### Task 5: Volumes are versions

**Files:**
- Modify: `src/features/network-agent/logic/history.ts` (+ test), only if the test fails

- [ ] **Step 1: Write the failing test:** `a saved volume change adds a version` ("Expected flow:
  12,000 → 15,000 records a second", from 04 Task 5's save line).
- [ ] **Step 2–5:** run → FAIL (or PASS: then commit the test alone); implement; `npm test` → PASS;
  commit `feat(network-agent): volume changes are versions`.

### Task 6: One version for the machines that join together

**Files:**
- Modify: `src/features/network-agent/logic/history.ts` (the `joined` group) (+ test)

- [ ] **Step 1: Write the failing tests:** `Add every machine the plan needs adds one version`
  ("22 machines joined"); `one machine joining later is its own version` ("nyc-netagent-24 joined").
- [ ] **Step 2–5:** run → FAIL; implement; `npm test` → PASS; commit
  `feat(network-agent): one version per queue of machines`.

### Task 7: The Integrations row

**Files:**
- Modify: `src/features/network-agent/logic/summary.ts` (`summaryOf`, `listenersPart` goes) (+
  test), and the Integrations page tests that read the row

- [ ] **Step 1: Write the failing tests:** `the Acme row reads 9,870 devices · 23 machines · flow +
  syslog`; `flow only` / `syslog only` / `neither`; `a setup in progress shows what it has so far`.
- [ ] **Step 2–5:** run → FAIL; implement; `npm test` → PASS, then `npm run build 2>&1 | tail -n 40`;
  commit `feat(network-agent): the Integrations row in revision 2's words`.

## Phase end

`npm test` and `npm run build` (each `| tail -n 40`). In the running app, notes on, at 1280 px:
the Acme setup live → Edit setup → the seven sections; rename the setup; Edit each section and
back; Add every machine → History shows one "22 machines joined" version; the Integrations page row.
Then notes off. Commit; update the progress file.
