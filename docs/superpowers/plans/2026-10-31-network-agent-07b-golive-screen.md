# Network Agent 07b — Step 6 "Go live": the screen and the Demo's "Add a machine" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Setup step 6 shows the collector plan 07a works out — the plan header, how it was sized,
machine cards (joined, still needed, failover), the collector table — and starts monitoring what
fits now; collectors then show "First data received", machines added from the Demo panel pick up
the waiting collectors, and changes in step 4 re-size the plan.

**Architecture:** Views only: every number and sentence comes from 07a (`logic/plan.ts`,
`logic/machines.ts`, `logic/golive.ts`, `logic/planText.ts`). Two presentational parts in a new
`golive/` folder (`CollectorTable`, `MachineCards`), the step view `setup/StepGoLive.tsx` replacing
step 6's placeholder in `SetupPage`, and an "Add a machine" button in `NetworkAgentDemoControls`.
Built on `network-agent-deployment` after 07a and 06 merge.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §5 step 6, §5
gating ("Go live becomes available once discovery has finished"), §9 (machines, collector plan,
start now), §10 (Demo: add a machine). Earlier plans: 07a (all logic), 01 (`InstallCommand`).

## Global Constraints

- §5 step 6: "**Plan header**, e.g. "9,870 devices · 12 SNMP collectors + flow + syslog · needs ~12
  vCPU on 3 machines"." "**How this was sized** explains the plan in plain words" (capacity per
  collector at the current settings; the ~85% fill; same-subnet devices kept together; which range
  was split and why; what a different polling interval would do). "**Machine cards** show name,
  size, number of collectors, and a planned-load bar. Machines still needed appear as dashed
  "Machine 2 · needs 4 vCPU / 8 GB" cards. An "Extra machine for failover (recommended)" card
  explains that all machines share the work and take over for each other." "**Collector table**
  columns: collector, ranges it polls, devices, machine, status (Running / Waiting for machine). A
  split range is labeled ("part 1 of 2: too big for one collector")." "**Primary action:** "Start
  monitoring what fits now (2,280 devices)". Secondary: "Copy install command for more machines",
  the same `docker run`. As simulated machines join, waiting collectors start on their own."
  "Changing the polling interval or metrics in step 4 re-sizes the plan." "When collectors start,
  each shows "First data received". A link goes to the existing network dashboard route."
- §10: the Demo controls panel has "add a machine".
- Every number and sentence on the screen comes from 07a's functions (`planHeader`, `sizingNotes`,
  `rangeText`, `STATUS_TEXT`, `FIRST_DATA`, `machineTitle`, `machineSizeText`, `machineLoadText`,
  `FAILOVER_TITLE`, `FAILOVER_TEXT`, `startLabel`, `collectorPlan`, `placement`,
  `collectorStatuses`, `canStartMonitoring`, `startMonitoring`, `addMachine`); views compute none.
- Same UI and agent rules: theme tokens + inline styles; shared `Button`, `CopyButton`,
  `StatusPill`; tests beside code with `beforeEach(() => localStorage.clear())`; no "kTranslate";
  no Write/Edit over ~80 lines; ≤200 lines per Read; never Read `docs/reference/selector.html` or
  `public/profile-editor/*`; `tail -n 40` on output.

## Decisions (mine, where the spec is silent)

- Layout, top to bottom: h2 "Go live"; the plan header as a bold line; "How this was sized" (h3,
  the five notes as a list, then a link "Change polling or metrics" to step 4's Profiles tab,
  `setupPath('review') + '?tab=profiles'`); "Machines" (h3, the cards in a wrapping row); "Collectors"
  (h3, the table); the actions in a footer row.
- Machine card: title (`machineTitle`), size (`machineSizeText`), `machineLoadText`, and a load bar
  (a `role="meter"` bar, `aria-label` "Planned load", `aria-valuenow` the percent, the percent also
  written beside it). A still-needed card has a dashed border and no bar; the failover card (shown
  while `recommendFailover`) is dashed too, with `FAILOVER_TITLE` and `FAILOVER_TEXT`.
- Collector table: "Collector" (`name`), "Ranges" (one `rangeText` line per range), "Devices"
  (`formatCount`), "Machine" (the machine's name, "—" while waiting), "Status" (`StatusPill`, which
  has `connected` green, `syncing` muted and `error` red: running → `connected` "Running", with
  "First data received" muted under it; waiting, ready and starting → `syncing` with their
  `STATUS_TEXT`).
- Actions before the start: primary `startLabel(s)` (disabled when `!canStartMonitoring(s)`, with
  "Discovery is still running." under it when discovery isn't done), and secondary "Copy install
  command for more machines" (a `CopyButton` of `installCommand(JOIN_TOKEN)`, the same command as
  step 1). After the start: a `role="status"` line "Monitoring has started. Collectors on machines
  that join later start on their own." and a link "Go to the network dashboard" to `/` (the
  existing Network → Summary route); the secondary copy action stays.
- Demo "Add a machine": a button in `NetworkAgentDemoControls` calling `addMachine`, disabled when
  `addMachine(s) === s` (before the first machine, or at nine), like the other Demo buttons.

## Review Focus

- Step 6 open while the Demo adds machines or the ticks run → cards, table and the start label
  update in place, without a reload (Tasks 1–3).
- Start pressed with one machine → only Collectors 1–3 start; later machines' collectors start on
  their own, and the button doesn't come back (Task 3).
- A re-size in step 4 after the start → back on step 6 the table shows the new collectors, with
  changed ones "Starting" again (Tasks 1, 3).
- Nothing to start (no collector) or discovery not done → the start button is disabled and says why;
  the page still renders (Task 3).
- Twelve rows with long split labels and four machine cards fit the page width without
  overflowing it (Tasks 1, 2).

---
### Task 1: The collector table

**Files:**
- Create: `src/features/network-agent/golive/CollectorTable.tsx` (+ `CollectorTable.test.tsx`)

**Interfaces:**
- Consumes: 07a `collectorPlan`, `placement().machineOf`, `collectorStatuses`, `rangeText`,
  `STATUS_TEXT`, `FIRST_DATA`; `formatCount`; `StatusPill`; `useNetworkAgent`.
- Produces: `CollectorTable()` — a `<table aria-label="Collectors">` with the columns and cells in
  Decisions, one row per collector in plan order.

- [ ] **Step 1: Write the failing tests**: `lists the sample's collectors` (12 rows; row 1 "Collector
  1", "10.10.0.0/21 · part 1 of 2: too big for one collector", "710", "nyc-netagent-01", "Ready";
  row 4 has two range lines; row 5 "—" and "Waiting for machine"); `running collectors say first data
  arrived` (after `startMonitoring` and 2 `advance` ticks → rows 1–3 "Running" and "First data
  received"); `follows the state` (an `addMachine` while rendered → row 5's machine
  "nyc-netagent-02").
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/golive 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): list the planned collectors`.

### Task 2: The machine cards

**Files:**
- Create: `src/features/network-agent/golive/MachineCards.tsx` (+ `MachineCards.test.tsx`)

**Interfaces:**
- Consumes: 07a `placement` (`machines`, `recommendFailover`), `machineTitle`, `machineSizeText`,
  `machineLoadText`, `FAILOVER_TITLE`, `FAILOVER_TEXT`; `useNetworkAgent`.
- Produces: `MachineCards()` — one `<section aria-label={title}>` card per machine in
  `placement().machines`, then the failover card while `recommendFailover` (Decisions).

- [ ] **Step 1: Write the failing tests**: `one machine joined` (cards "nyc-netagent-01" with "4 vCPU
  / 8 GB", "3 collectors + flow and syslog listeners" and a meter at 88; "Machine 2 · needs 4 vCPU /
  8 GB" and "Machine 3 · needs 4 vCPU / 8 GB", dashed, no meter; the failover card with both texts);
  `machines joining` (two `addMachine` → three joined cards, no still-needed card, failover card
  still there); `the failover machine` (three → four joined cards, each "3 collectors…", no
  failover card).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/golive 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): show the machines the plan needs`.

### Task 3: Step 6, Go live

**Files:**
- Create: `src/features/network-agent/setup/StepGoLive.tsx` (+ `StepGoLive.test.tsx`)
- Modify: `setup/SetupPage.tsx` (`'go-live': StepGoLive`; the placeholder helper goes if no step
  uses it), `setup/SetupPage.test.tsx` if a test names the step 6 placeholder

**Interfaces:**
- Consumes: Tasks 1–2; 07a `planHeader`, `sizingNotes`, `startLabel`, `canStartMonitoring`,
  `startMonitoring`; `installCommand`, `JOIN_TOKEN` (`data/sampleData.ts`); `CopyButton`, `Button`;
  `setupPath`; `updateState`, `useNetworkAgent`; `StepProps` (unused: step 6 has no Continue).
- Produces: `StepGoLive(_: StepProps)` laid out as in Decisions.

- [ ] **Step 1: Write the failing tests** (rendered through the setup route, as the other steps'
  tests do): `shows the plan` (h2 "Go live"; "9,870 devices · 12 SNMP collectors + flow + syslog ·
  needs ~12 vCPU on 3 machines"; the five notes; the cards and the table); `starts what fits now`
  ("Start monitoring what fits now (2,280 devices)" → `status` 'live', the status line, the
  dashboard link to `/`, no start button; after 2 ticks rows 1–3 "Running"); `copies the install
  command` (the copy button's text is step 1's command); `re-size link` ("Change polling or
  metrics" → `/network-agent/setup/review?tab=profiles`); `can't start early` (discovery running →
  the start button disabled, "Discovery is still running."; every device ignored → disabled).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): build step 6, Go live`.

### Task 4: The Demo's "Add a machine"

**Files:**
- Modify: `src/features/network-agent/NetworkAgentDemoControls.tsx` (+ `NetworkAgentDemoControls.test.tsx`)

**Interfaces:**
- Consumes: 07a `addMachine`, `MAX_MACHINES`.
- Produces: a ghost "Add a machine" button after the existing ones, running `addMachine`, disabled
  when it would change nothing.

- [ ] **Step 1: Write the failing tests**: `adds a machine` (connected demo → click → a second
  machine `nyc-netagent-02`); `waits for the first machine` (an empty or just-started demo →
  disabled); `stops at nine` (nine machines → disabled).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/NetworkAgentDemoControls 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command, then `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): add a machine from the Demo panel`.

**Phase wrap-up (controller):** in the app at full speed: skip discovery → step 6 shows the header,
notes, 3 machine cards + failover, 12 collectors (1–3 Ready); Start → 1–3 Running with first data;
Demo "Add a machine" ×3 → 4–8 then 9–12 start, the fourth machine rebalances to 3 / 3 / 3 / 3;
change a large profile to 30 s in step 4 → step 6 re-sizes; the page doesn't scroll sideways.
