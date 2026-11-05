# Network Agent r2 07b — Step 6 "Go live": provision by role, the diagrams, machines joining Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step 6 says what to provision by role, explains the sizing, draws how flow and syslog
reach New Relic through one address each, gives the one command, shows machines joining grouped by
role, and starts monitoring what fits; the Demo adds one machine or every machine the plan needs.

**Architecture:** Views on 07a's logic (`logic/sizing.ts`, `roles.ts`, `joining.ts`,
`containers.ts`, `routing.ts`): new `golive/ProvisionTable.tsx`, `golive/RoutingDiagram.tsx`
(reused by the Overview in 08a), `golive/RoleMachineCards.tsx`; `setup/StepGoLive.tsx` rebuilt on
them; round 1's `golive/CollectorTable.tsx` and `golive/MachineCards.tsx` deleted; Demo buttons in
`NetworkAgentDemoControls.tsx`. Footer from phase 03, notes from phase 02. Until 08a, the Overview
still shows round 1's collectors (known interim).

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §6 step 6, §5 "Flow
and syslog", §9 (machines), §10 (Add a machine, Add every machine the plan needs), §4 (step 6
notes). Mockup: `plan-machines-v4.html` (its sizes and counts predate §3).

## Global Constraints

- §6 step 6: "**What to provision**, a table by role: Role · Load · One machine takes · Machines."
  "Above it: "Provision 23 machines · 1 vCPU / 1 GB each"". "**How this was sized**, in plain
  words under the table". "**Two diagrams**, one for flow and one for syslog: devices → the address,
  on the machine that holds it → that role's machines, one container each, with its share → New
  Relic." "**The command**, in full with Copy: "Run this on each machine. It's the same command for
  all of them."" "**Machine cards**, under "Machines · 1 of 23 connected", grouped by role with a
  count per group ("SNMP polling · 1 of 12"), compact enough for 23. A connected machine shows its
  name, "Connected", its role, its container's share ("710 devices", "1,500 records a second") and
  the address it holds, if any. A machine still needed is dashed and named by role ("Syslog machine
  · Waiting · needs 1 vCPU / 1 GB"). Cards turn Connected in place as machines run the command".
  "**Main action:** "Start monitoring what fits now (710 devices)" while machines are missing,
  "Start monitoring (9,870 devices)" once every machine the plan needs is in." "Flow and syslog
  start when the machine holding their address connects. Its address then shows on its card and
  under its diagram, with Copy and the DNS-name tip."
- §5: "Each address appears then, with a Copy button, and a tip recommending a DNS name or virtual
  IP."
- §10: "**Add a machine:** the next machine joins and gets the next role in the order of §5 rule 4."
  "**New: Add every machine the plan needs**: … They join in order, quickly enough to watch the
  cards turn Connected."
- §4 rows for step 6: sizing table, the command, the diagrams (engineering), Start monitoring
  (`SETUP_NOTES.goLiveSizing`, `.goLiveCommand`, `.goLiveEndpoints`, `.goLiveStart`).
- Notes rule for screens: wrap blocks, buttons or headings with `Noted` — never a word inside a
  sentence — and don't re-sort noted blocks in place.
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **Layout**, top to bottom: h2 "Go live"; the provision header as a bold line; the table; "How
  this was sized" (h3) with `sizingText` as a list and a link "Change polling or profiles" to step 5;
  the two diagrams side by side (stacked under 900 px); "Run this on each machine" (h3), the line
  "It's the same command for all of them." and `InstallCommand`; the machine cards; the footer.
- **Table.** A `<table aria-label="What to provision">` of `provisionRows`; the Machines cell of a
  data role reads "8 (one holds the address)".
- **Diagram.** One `RoutingDiagram({ kind })` per kind that is on: a row of four boxes joined by
  arrows (→): "Your devices" with "every device sends to one address"; the address box (the address,
  "on <holder>" or "on the first flow machine to join", "forwards each device's records"); the
  machines box (each machine as "<name> · 1 container · ~1,500 records a second", or the group line
  when more than 3, then the dashed next machine with its "joins when volume passes ~N" line);
  "New Relic". Above it "How flow reaches New Relic · 12,000 records a second". Under it, once the
  address is live: the address in a code box, `CopyButton`, and the tip "Tip: give this address a
  DNS name or a virtual IP, so devices never need re-pointing." `aria-label` "How flow reaches New
  Relic". Box style: `var(--panel)` with `var(--border)`, radius `var(--radius)`, 12 px padding;
  the dashed machine has a dashed border and muted text.
- **Cards.** Heading "Machines · 1 of 23 connected" (connected machines with a role over
  `totalNeeded`). One group per role in role order, its heading "SNMP polling · 1 of 12". A card is
  compact (padding 8 px 10 px, 13 px text, a 200 px min width in a wrapping grid): connected — name,
  "Connected" (green dot), share text, and "holds 10.20.0.21 UDP 9995" when it holds an address;
  still needed — dashed border, "<Role> machine · Waiting · needs 1 vCPU / 1 GB"; failover —
  "Failover machine" with "stands in for any machine". After the start each connected card adds its
  container status: "Starting…" or "Running · first data received".
- **Footer.** Continue is `startRolesLabel(s)`, off with "Discovery is still running." before
  discovery is done or "Connect a machine first." when nothing fits; pressing it runs `startRoles`
  and stays. After the start: a status line "Monitoring has started. Machines that join later start
  on their own." and the link "Go to the network dashboard" (to `/`), Back only in the footer.
- **Demo.** "Add a machine" (`joinMachine`, off when it changes nothing) and "Add every machine the
  plan needs" (`addEveryMachine`, off when nothing is needed or a queue is joining) in the Network
  Agent section, replacing round 1's "Add a machine".
- **Notes.** `goLiveSizing` on the table, `goLiveCommand` on the command block, `goLiveEndpoints`
  (engineering) on the diagrams' row, `goLiveStart` on the footer's Continue (`Noted inline`).

## Review Focus

- Step 6 open while "Add every machine the plan needs" runs → cards turn Connected one by one, the
  group counts and the heading's "N of 23" follow, the label switches to "Start monitoring (9,870
  devices)" once the 22nd non-failover machine is in (Tasks 3–4).
- Start pressed with only `-01` → only `-01` runs; machines that join later start on their own; the
  flow address appears under its diagram once `-13` connects (Tasks 2–4).
- Syslog turned off in step 2 → no syslog row, no syslog diagram, no syslog group; the header
  counts 21 (Tasks 1–3).
- 23 cards at 1400 px and at 900 px → they wrap without overflowing the content column (Task 3).
- Notes off → the four notes and their pins go and the diagrams take the full width (Task 4).

---

### Task 1: The provision table and sizing text

**Files:**
- Create: `src/features/network-agent/golive/ProvisionTable.tsx` (+ test)

**Interfaces:**
- Consumes: 07a's `provisionRows`, `provisionHeader`, `sizingText`.
- Produces: `ProvisionTable()` — the header line, the table and the sizing list.

- [ ] **Step 1: Write the failing tests:** `asks for 23 machines of 1 vCPU / 1 GB`; `lists the four
  roles with their load, what one machine takes and how many` (the §6 values); `explains the sizing in
  plain words` (the five sentences, including "instead of 12"); `follows a change of polling` (SNMP
  every 2 min → the SNMP row says 6, the header 17).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/golive 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): step 6 says what to provision, by role`.

### Task 2: The flow and syslog diagrams

**Files:**
- Create: `src/features/network-agent/golive/RoutingDiagram.tsx` (+ test)

**Interfaces:**
- Consumes: 07a's `routing(s, kind)`, `addresses(s)`; `CopyButton`.
- Produces: `RoutingDiagram({ kind }: { kind: 'flow' | 'syslog' })` (renders nothing for a kind that
  is off).

- [ ] **Step 1: Write the failing tests:** `draws devices, the address, the machines and New Relic`
  (flow: "How flow reaches New Relic · 12,000 records a second", "10.20.0.21 UDP 9995", "8 machines ·
  ~1,500 records a second each", the dashed "joins when volume passes ~13,600 records a second", "New
  Relic"); `syslog lists its two machines and the third dashed`; `the address shows with Copy and the
  tip once its machine connects` (before `-13` joins: no Copy; after: Copy and the DNS tip); `a kind
  that is off draws nothing`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/golive 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): diagrams of one address per kind of data`.

### Task 3: Machine cards by role

**Files:**
- Create: `src/features/network-agent/golive/RoleMachineCards.tsx` (+ test)

**Interfaces:**
- Consumes: 07a's `roleOf`, `machineShare`, `containerStatus`, `totalNeeded`, `roleNeeds`,
  `addresses`.
- Produces: `RoleMachineCards()`.

- [ ] **Step 1: Write the failing tests:** `with only -01 the heading says 1 of 23` (SNMP group "SNMP
  polling · 1 of 12": `-01` "Connected", "710 devices", then 11 dashed "SNMP polling machine ·
  Waiting · needs 1 vCPU / 1 GB"); `every machine in: each group full` (flow `-13` "holds 10.20.0.21
  UDP 9995"; `-23` "Failover machine · stands in for any machine"); `cards turn Connected in place as
  machines join` (rendered, then `joinMachine` → the next card connected without a remount);
  `after the start each card shows its container's status`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/golive 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** a wrapping grid, compact enough for 23.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): machine cards grouped by role`.

### Task 4: Step 6 rebuilt, and the Demo's machines

**Files:**
- Modify: `setup/StepGoLive.tsx` (+ test), `NetworkAgentDemoControls.tsx` (+ test)
- Delete: `golive/CollectorTable.tsx`, `golive/MachineCards.tsx` and their tests

**Interfaces:**
- Consumes: Tasks 1–3; 07a's `canStartRoles`, `startRoles`, `startRolesLabel`, `joinMachine`,
  `addEveryMachine`; phase 03's `StepFooter`; phase 02's `Noted`, `SETUP_NOTES`.

- [ ] **Step 1: Write the failing tests:** step 6 `lays out the plan, the diagrams, the command and
  the machines`; `Continue starts what fits now and stays` (label with 710; after pressing: the
  started line, Back only); `Continue is off before discovery is done, and says so`; `pins its four
  notes` (Note 1 … 4 in page order); Demo `Add a machine adds the next machine with its role`, `Add
  every machine the plan needs fills the plan over the ticks`, `both are off when they would change
  nothing`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS, then `npm run build 2>&1 | tail -n 40`.
- [ ] **Step 5: Commit** `feat(network-agent): step 6, provision by role and watch machines join`.

## Phase end

`npm test` and `npm run build` (each `| tail -n 40`). In the running app: discovered sample on step
6 → the table, sizing text and two diagrams → Demo "Add every machine the plan needs" → cards
connect in order, the flow address appears with Copy → Start monitoring (9,870 devices) → cards
Running; notes on and off; a narrow window. Commit; update the progress file.
