# Network Agent r2 08b — Discovery after go live Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After go live, discovery runs every 24 hours on its own or when the customer presses Run
discovery now (progress on the Overview, one at a time); the last discovery is always shown with
what it found and when the next one runs; the schedule choice goes; ignoring a new device excludes
it.

**Architecture:** The scheduled slice gains the last run and a run in progress; `logic/scheduled.ts`
gets the run's reducers, its tick and the line's text; the Overview shows the line and the button
(after 08a rebuilds the Overview); `ignoreScheduled` also excludes (phase 05's `excludeDevices`).
Task 1 can run early (logic only); Task 2 needs 08a's Overview, Task 3 needs phase 05.

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §7 "Discovery after
go live", §9 (Discovery after go live), §10 (Trigger a scheduled discovery), §4 (Overview discovery
note).

## Global Constraints

- §7: "**Every 24 hours on its own**, which replaces the schedule choice (hourly, every 6 hours or
  daily). The next one runs 24 hours after the last discovery, whether that one was scheduled or run
  by the customer." "**Run discovery now:** the customer can start one at any time. It re-discovers
  all the setup's ranges, and its progress shows on the Overview. One discovery runs at a time."
  "**When the last discovery happened is always shown,** with what it found and when the next one
  runs: "Last discovery: today at 02:14 (scheduled) · 14 new devices · Next: tomorrow at 02:14 · Run
  discovery now". The setup summary shows the same line." "New devices raise the alert and review
  list, as before. Its Ignore excludes the device, which then shows in step 4's list as "Excluded by
  you"." "Added devices go to the SNMP machine for their subnet."
- §9: "the sample's last scheduled discovery ran "today at 02:14", the next is "tomorrow at 02:14".
  The scheduled discovery event (14 new devices in 3 ranges) is unchanged; Run discovery now finds
  those same 14 if they haven't been decided yet, and nothing new otherwise". §10: "**Trigger a
  scheduled discovery** stays, and now also moves the last-discovery line on. The customer's own
  **Run discovery now** is on the Overview, not in Demo controls."
- §3: deterministic, no clock: times are fixed sample text.
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **State.** `ScheduledState` loses `schedule` and gains `lastRun: { kind: 'setup' | 'scheduled' |
  'manual'; time: string; found: number }` and `running: number | null` (ticks of a Run discovery
  now in progress, null when none). Initially `{ kind: 'setup', time: '02:14', found: 0 }` and null.
  A saved `schedule` is ignored.
- **Times.** No clock: a scheduled run happens at the time of day of the run before it (the sample's
  02:14 at first); a run by the customer happens at "10:42" (the demo's fixed now). "Next" is always
  "tomorrow at <last run's time>".
- **Run now.** `runDiscoveryNow(s)`: only once live and with none running; `running` = 0.
  `advanceDiscoveryRun(s)`: +1 a tick; at `DISCOVERY_RUN_TICKS = 10` it ends: if the event's
  devices are not found yet it finds them (`found: true`) and `lastRun` is `{ manual, '10:42', 14 }`;
  if they are found but some are still undecided, it finds those again (found = that many); else
  `found: 0`. `triggerScheduledDiscovery(s)` (Demo) also sets `lastRun` to `{ scheduled, <time>, 14 }`
  (once the event is found: the devices still undecided, as Run discovery now finds them — ruling after Task 1's review), and does nothing while a run is in progress.
- **The line.** `discoveryLine(s)`: "Last discovery: during setup · Next: tomorrow at 02:14" before
  any run after go live; then "Last discovery: today at 02:14 (scheduled) · 14 new devices · Next:
  tomorrow at 02:14" or "… today at 10:42 (run by you) · nothing new · Next: tomorrow at 10:42" ("1
  new device"). While a run is in progress: "Discovering… 40%" in place of the line, with a
  `role="progressbar"`. The button "Run discovery now" follows the line, off while one runs.
- **Ignore.** `ignoreScheduled` also adds the devices to `review.excluded` (phase 05), and
  `foundDevices` includes the event's devices once decided (added or ignored), so an ignored one
  shows in step 4 as "Excluded by you" and can be included again there.
- **Notes.** `LIVE_NOTES.overviewDiscovery` is pinned on the line.

## Review Focus

- Run discovery now pressed twice → one run; the button is off while it runs (Task 1).
- Trigger a scheduled discovery while a run is in progress → nothing happens until it ends (Task 1).
- A reload in the middle of a run → it carries on from its tick (Task 1).
- Run discovery now after every new device was decided → "nothing new", no alert (Task 1).
- A new device ignored, then included in step 4 → monitored, and it leaves the review list for good
  (Task 3).

---

### Task 1: Runs of discovery after go live (logic)

**Files:**
- Modify: `src/features/network-agent/types.ts` (`ScheduledState`), `data/initialState.ts`,
  `data/normalizeScheduled.ts`, `logic/scheduled.ts` (drop `SCHEDULE_CHOICES`, `setSchedule`,
  `isDiscoverySchedule`; add the run), `logic/simulation.ts` (the run's tick),
  `overview/FleetOverview.tsx` (drop the schedule select only)
- Test: `logic/scheduled.test.ts`, the store test (or `data/normalizeScheduled.test.ts`),
  `overview/FleetOverview.test.tsx`

**Interfaces:**
- Produces: `DISCOVERY_RUN_TICKS = 10`; `runDiscoveryNow(s)`; `advanceDiscoveryRun(s)`;
  `canRunDiscoveryNow(s): boolean`; `discoveryLine(s): string`; `discoveryRunFraction(s): number |
  null`; `triggerScheduledDiscovery` as in Decisions.

- [ ] **Step 1: Write the failing tests:** `before any run the line says during setup`; `a scheduled run
  moves the line on` ("Last discovery: today at 02:14 (scheduled) · 14 new devices · Next: tomorrow at
  02:14"); `Run discovery now runs for DISCOVERY_RUN_TICKS ticks, then finds the 14` (line "… today at
  10:42 (run by you) · 14 new devices · Next: tomorrow at 10:42"); `one run at a time`; `a run finds
  nothing new once every device is decided`; `Trigger waits while a run is in progress`; normalizer
  `a saved schedule is ignored`, `repairs lastRun and running`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/scheduled.test.ts src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): discovery every 24 hours, or now`.

### Task 2: The line and Run discovery now on the Overview

**Files:**
- Modify: the Overview's discovery section as 08a leaves it (`overview/FleetOverview.tsx` or its
  successor) (+ test)

**Interfaces:**
- Consumes: Task 1; phase 02's `Noted`, `LIVE_NOTES.overviewDiscovery`.

- [ ] **Step 1: Write the failing tests:** `the Overview shows the last-discovery line and Run
  discovery now`; `pressing it shows the progress, then the new line`; `the button is off while a run
  is in progress`; `pins the discovery note on the line`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the Overview says when discovery last ran`.

### Task 3: Ignoring a new device excludes it

**Files:**
- Modify: `logic/scheduled.ts` (`ignoreScheduled`), `logic/discovery.ts` (`foundDevices` includes
  decided event devices), `overview/NewDevicesPage.tsx` (its Ignore help text, if any)
- Test: `logic/scheduled.test.ts`, `logic/excludeRows.test.ts`, `overview/NewDevicesPage.test.tsx`

**Interfaces:**
- Consumes: phase 05's `excludeDevices`, `includeDevice`, `excludeRows`.

- [ ] **Step 1: Write the failing tests:** `ignoring a new device excludes it` (status "Excluded by you"
  in step 4's rows; not monitored); `an ignored device included in step 4 is monitored and stays out
  of the review list`; `added devices are monitored and go to the SNMP machine for their subnet` (the
  nine DC02 switches join the plan's DC02 block).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): ignoring a new device excludes it`.

## Phase end

`npm test` and `npm run build` (each `| tail -n 40`). In the running app (live demo): the line under
discovery → Run discovery now → progress → "14 new devices" and the alert → Ignore two → step 4
shows them Excluded by you → Demo "Trigger a scheduled discovery" after all are decided → "nothing
new". Commit; update the progress file.
