# Network Agent 08c — Step 7: the live Overview (fleet, alerts, new devices, upgrades) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Once monitoring has started, `/network-agent` is the day-to-day Overview: the fleet
(machines, collectors, listeners), labeled problems, capacity alerts, the upgrade banner, the
left-for-later reminder, the discovery schedule, and the scheduled-discovery alert that opens a
review list of the new devices with Add / Ignore. The Demo panel can trigger a scheduled discovery
and offer an upgrade.

**Architecture:** Views over 08a (`machineRows`, `collectorRows`, `listenerRows`, `problems`,
`capacityAlerts`, `deferredReminder`, `upgrade.ts`) and 08b (`scheduled.ts`). `OverviewPage`'s live
branch renders `overview/FleetOverview.tsx`, made of small parts in `overview/`; the review list is
its own page, `/network-agent/new-devices`. No logic in the views.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §5 step 7, §5 step 5
(the notice), §6 (tagging rules apply), §10 (Demo: trigger a scheduled discovery, offer an upgrade),
§11 (the Network Agent's nav). Earlier plans: 07a/07b, 08a, 08b, 11a (tagging rules).

## Global Constraints

- §5 step 7 as in 08a and 08b's Global Constraints (fleet view columns, problem labels, capacity
  alert with its two options, the upgrade line and "Upgrade all, or per machine, shown as a rolling
  upgrade", the schedule choices, the alert text, Add / Ignore, unknown types highlighted with the
  step-5 notice, tagging rules applied).
- Views compute nothing: every number and sentence comes from 08a / 08b / 07a / 06 functions.
- Same UI and agent rules: theme tokens + inline styles; shared `Button`, `Select`, `StatusPill`,
  `CopyButton`, `Modal`; tests beside code with `beforeEach(() => localStorage.clear())`; no
  "kTranslate"; no Write/Edit over ~80 lines; ≤200 lines per Read; never Read
  `docs/reference/selector.html` or `public/profile-editor/*`; `tail -n 40` on output.

## Decisions (mine, where the spec is silent)

- **Layout** (top to bottom): h1 "Network Agent" and the integration summary line (10a's
  `agentIntegration(s).summary`); the alerts (each a bordered row: problems with their label as a
  chip, capacity alerts, the upgrade banner, the scheduled-discovery alert, the reminder); then h2
  "Machines" (table), h2 "Collectors" (table), h2 "Listeners" (two figures), h2 "Discovery schedule"
  (a `Select` of `SCHEDULE_CHOICES` and "Scheduled discovery checks your ranges for new devices.").
- **Capacity alert options:** "Copy install command" (`CopyButton`, step 1's command) and a link
  "Poll less often" to `/network-agent/profiles`, with the alert's `effect` sentence under it.
- **Upgrade:** banner "Network Agent 2.4.1 is available" with "Upgrade all" while any machine is
  'available'; the Machines table's last column has "Upgrade" on 'available' machines, "Queued" /
  "Upgrading…" / "Up to date" otherwise (`machineUpgradeStatus`).
- **Scheduled alert:** the 08b text and a button "Review new devices" to `/network-agent/new-devices`.
- **New devices page:** h1 "New devices", a back link "Back to overview", the alert text, "Add all" /
  "Ignore all", and a table: hostname, address, model, range, tags (each saved Network management
  regex rule's `applyRegexRule(rule, hostname)`, shown "state: TX · city: Dallas …", "—" for none),
  and Add / Ignore per row. Unexpected rows carry `UNEXPECTED_TEXT` as a chip and, under the table,
  the step-5 notice and the Linkwave model's stage lines (06's `noticeText`, `draftStages`). With
  nothing pending it says "No new devices to review." and links back.
- **Demo:** "Trigger a scheduled discovery" and "Offer an upgrade", disabled when their reducers
  return the same state.

## Review Focus

- The Overview open while ticks run (collectors starting, an upgrade rolling, a machine added) →
  every table updates in place (Tasks 2–4).
- Live with no collectors, or flow and syslog off → empty tables say so; no listener figures; no
  crash (Tasks 1, 3).
- The new-devices page opened directly, before the event or after everything is decided → its
  empty line, not an error (Task 5).
- Adding devices from the page, then going back → the alert's count, the Devices page and the plan
  follow (Task 5).
- The machines table with nine machines and the collectors table with 13+ rows fit the page width
  (Tasks 2, 3).

---
### Task 1: The live Overview's frame, schedule and reminder

**Files:**
- Create: `src/features/network-agent/overview/FleetOverview.tsx` (+ test)
- Modify: `overview/OverviewPage.tsx` (+ test): the live branch renders `FleetOverview`

**Interfaces:**
- Consumes: 10a `agentIntegration`; 08a `deferredReminder`; 08b `SCHEDULE_CHOICES`, `setSchedule`;
  `Select`, `updateState`, `useNetworkAgent`, `setupPath`.
- Produces: `FleetOverview()` with the Decisions' layout; the alert, table and listener parts are
  slots filled by Tasks 2–4 (render nothing for them yet).

- [ ] **Step 1: Write the failing tests**: `a live demo shows the overview` (h1 "Network Agent", the
  summary "9,870 devices · 3 machines · flow + syslog" after two `addMachine`); `the schedule`
  ("Every 6 hours" selected; choosing "Every day" saves it); `the reminder` (deferred → the text
  and a link to step 4; not deferred → none); `setup and empty demos are unchanged` (existing tests).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the live Overview's frame`.

### Task 2: Machines and upgrades

**Files:**
- Create: `src/features/network-agent/overview/MachinesTable.tsx` (+ test), `overview/UpgradeBanner.tsx` (+ test)
- Modify: `overview/FleetOverview.tsx`

**Interfaces:**
- Consumes: 08a `machineRows`, `machineUpgradeStatus`, `upgradeAll`, `upgradeMachine`, `UPGRADE_VERSION`.
- Produces: `MachinesTable()` (`aria-label="Machines"`; columns Machine, Status, Version, CPU,
  Memory, Disk, Network in / out, Collectors, and the upgrade cell); `UpgradeBanner()` (Decisions).

- [ ] **Step 1: Write the failing tests**: `rows` (three machines: `nyc-netagent-01` "Online",
  "2.4.0", "70%", "73%", "24%", "2.3 MB/s / 0.4 MB/s", "3"); `upgrade all` (after `offerUpgrade` →
  the banner; "Upgrade all" → `-01` "Upgrading to 2.4.1", the others "Queued"; after 4 ticks `-01`
  "2.4.1" and "Up to date"); `per machine` ("Upgrade" on `-03` → only it); `no banner` before the
  offer or once all are done.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): show the machines and roll upgrades`.

### Task 3: Collectors, listeners and problems

**Files:**
- Create: `src/features/network-agent/overview/CollectorsTable.tsx` (+ test), `overview/Listeners.tsx`
  (+ test), `overview/ProblemList.tsx` (+ test)
- Modify: `overview/FleetOverview.tsx`

**Interfaces:**
- Consumes: 08a `collectorRows`, `listenerRows`, `problems`; 07a `STATUS_TEXT`; `StatusPill`.
- Produces: `CollectorsTable()` (`aria-label="Collectors"`; Collector, Ranges, Devices, Machine,
  Poll success, Timeouts, Avg response, Last poll; "—" for nulls; a status pill when not running);
  `Listeners()` (one figure per row: "Flow · 4,440 flows/s"); `ProblemList()` (each problem a row
  with its label as a chip: red for agent/machine, amber-ish `var(--muted)` border for
  device/network — use the theme's tokens that exist).

- [ ] **Step 1: Write the failing tests**: `collectors` (12 rows; Collector 10 "99.3%", "6", "41 ms";
  Collector 1 "100.0%", "0", "18 ms", "12 s ago"); `waiting collectors` (one machine → rows 4–12
  "Waiting for machine" and "—"); `listeners` (both; flow off → syslog only; both off → "No
  listeners are on."); `problems` (the device problem with "Device or network issue"; one machine →
  also "Agent or machine issue" "9 collectors are waiting for a machine.").
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): show the collectors, listeners and problems`.

### Task 4: Capacity and scheduled-discovery alerts

**Files:**
- Create: `src/features/network-agent/overview/CapacityAlerts.tsx` (+ test),
  `overview/ScheduledAlert.tsx` (+ test)
- Modify: `overview/FleetOverview.tsx`

**Interfaces:**
- Consumes: 08a `capacityAlerts`; 08b `scheduledAlert`; `CopyButton`, `installCommand`, `JOIN_TOKEN`.
- Produces: `CapacityAlerts()` (each alert: text, effect, the two options in Decisions);
  `ScheduledAlert()` (text + "Review new devices" link).

- [ ] **Step 1: Write the failing tests**: `capacity` (three machines → "nyc-netagent-02 is at 94%
  planned load", the effect, a copy button with step 1's command, "Poll less often" →
  `/network-agent/profiles`; four machines → nothing); `scheduled` (after the trigger → the alert
  and the link; all decided → nothing).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): capacity and new-device alerts`.

### Task 5: The new devices page

**Files:**
- Create: `src/features/network-agent/overview/NewDevicesPage.tsx` (+ test)
- Modify: `networkAgent.feature.tsx` (+ test): route `/network-agent/new-devices`

**Interfaces:**
- Consumes: 08b `pendingDevices`, `scheduledAlert`, `addScheduled`, `ignoreScheduled`,
  `UNEXPECTED_TEXT`; 06 `noticeText`, `draftStages`; 11a `applyRegexRule` and the Network
  management store (`useNetworkManagement`, its regex rules); `formatCount`.
- Produces: `NewDevicesPage()` (Decisions).

- [ ] **Step 1: Write the failing tests**: `lists the 14` (after the trigger: 14 rows; the two
  Linkwave rows have the chip; tags from the sample regex rule on a DC row, e.g. "state: NJ"); `add
  one` (Add on a row → it leaves the list, the alert reads 13; the Devices page lists it); `add all`
  / `ignore all`; `the notice` (the Linkwave stage lines and the step-5 notice under the table);
  `nothing pending` (before the trigger, or all decided → "No new devices to review." and the link).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview src/features/network-agent/networkAgent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): review the new devices`.

### Task 6: The Demo's scheduled discovery and upgrade

**Files:**
- Modify: `src/features/network-agent/NetworkAgentDemoControls.tsx` (+ test)

- [ ] **Step 1: Write the failing tests**: "Trigger a scheduled discovery" (disabled before go live;
  click → the alert on the Overview; disabled after); "Offer an upgrade" (disabled before go live;
  click → the banner; disabled after).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/NetworkAgentDemoControls 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** (ghost buttons after "Add a machine", disabled when the reducer returns `s`).
- [ ] **Step 4: Run** the same command, then `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): trigger a scheduled discovery and offer an upgrade`.

**Phase wrap-up (controller):** in the app at full speed after go live with three machines: the
Overview's tables and figures; the capacity alert; trigger → the alert → the page → add all → the
plan's Collector 3 restarts; offer an upgrade → upgrade all rolls through; a fourth machine clears
the capacity alert; no sideways scroll.
