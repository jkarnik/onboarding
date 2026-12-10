# Network Agent r2 08a — Running the fleet: failover, upgrades, capacity, the Overview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After go live the fleet runs on the role model: a failed machine's work moves to the
failover machine (or waits), a replacement becomes the new failover machine, upgrades roll with the
failover machine standing in, capacity alerts come per role, and the Demo can raise flow volume;
the Overview shows one machines table and the two diagrams; round 1's collector placement and
listener machinery are removed and every machine is 1 vCPU / 1 GB.

**Architecture:** New logic on 07a's roles (`logic/roles.ts`, `containers.ts`, `routing.ts`,
`sizing.ts`): `logic/failover.ts` (failure, takeover, replacement, banners), a reworked
`logic/upgrade.ts` (stand-in), `logic/roleCapacity.ts` (alerts per role, raise flow) and
`logic/machineRows.ts` (the table's rows). The Overview (`overview/FleetOverview.tsx`) is rebuilt on
them with a new `overview/FleetMachinesTable.tsx` and 07b's `RoutingDiagram`. Then round 1's
`logic/machines.ts` placement, `golive.ts` collectors, `fleet.ts` collector/listener rows, the
Collectors and Listeners sections and `extraFlowListener` are deleted. Tasks 1–5 (logic only) run
on a branch from 07a's end while 07b finishes; Tasks 6–13 run on the main branch once 07a, 07b and
that branch are merged.

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §5 rules 5–6, §7
(Overview, Recovering from a failure, Upgrades, Capacity alerts), §9 (machines, the failover
example), §10 (Fail a machine, Offer an upgrade, Raise flow volume), §4 (Overview notes), §12 items
1 and 5. Mockup: `sites-and-live.html`, lower half.

**Amended 2026-12-09:** Tasks 7, 8, 9 and 12 build on the additions' phase 12
(`2026-11-13-network-agent-r2-gaps-12-addresses.md`), which runs in this lane after Task 13 and
before Task 7: revision 2's change of 2026-11-30 gives each flow and syslog machine an address of
its own, by its slot (§5 rules 3, 5 and 6, §6 step 6, §7 Overview and Recovering from a failure,
§9, §10 Raise flow volume). So the takeover banner names the failed machine's own address
("…and its flow address 10.20.0.31" when `-13` fails), a waiting machine's banner names the
address waiting with it, the replacement box says what the new machine takes
(`replacementTakes`), the Overview's diagrams draw each machine at its own address, Raise flow's
ninth machine (`-24`) is at `10.20.0.39`, flow and syslog capacity alerts also name the machines
near what one machine takes (`nearText`, phase 12 Task 6), and round 1's `listenerNote`,
`LISTENER_IP` and `listenersDown` go. The quotes and values below that predate the change are
updated, marked "(amended 2026-12-09)".

## Global Constraints

- §5 rule 5: "When a machine fails, the failover machine takes over its container, its config and
  any address it held, so no device is re-pointed. Without a failover machine, the failed machine's
  work waits until a replacement joins". §7: "**With a failover machine:** "nyc-netagent-02 stopped
  responding. nyc-netagent-23 took over its SNMP polling (710 devices), restored from your saved
  setup (version 14, saved 2 days ago). No re-discovery needed." If the failed machine held an
  address, the banner adds it ("…and its flow address 10.20.0.31") (amended 2026-12-09). A short gap shows, then data
  continues. **Replace machine** gives the command; the replacement joins as the new failover
  machine." "**Without one:** the failed machine's work waits. **Replace machine**; the replacement
  takes the waiting work, with the same "Restored from your saved setup…" line." "A failed machine
  that comes back becomes the failover machine". "Credentials, the saved setup and its history, and
  Support access are unchanged."
- §7 Overview: "**Machines:** one table, as the Collectors table folds into it … Each row: machine,
  role, status, version, its container's share (devices and ranges for SNMP, records or messages a
  second for flow and syslog), load, the address it holds if any, and the host figures (CPU, memory,
  disk and network I/O) as before. SNMP rows keep the poll statistics (success rate, timeouts,
  response time). The failover machine's row reads "none; stands in for any machine"."
  "**Flow and syslog:** the two diagrams from step 6, with each machine's live share. They replace
  the Listeners section." "**Problems** are still labelled as a device or network issue, or an agent
  or machine issue."
- §7: "**Capacity alerts, per role,** e.g. "Flow is at 92% of what its 2 machines take": **Add a
  machine** (the command; the machine that joins gets that role) or, for SNMP polling, poll less
  often, showing the effect. For flow and syslog, where the customer decides which devices send to
  which machine, an alert also names any machine nearing what one machine takes (my call)" (amended
  2026-12-09). "**Upgrades:** a rolling upgrade, one machine at a time, with the
  failover machine standing in for each machine while it upgrades. Without a failover machine, each
  machine's work pauses for its own upgrade".
- §10: "**Fail a machine:** the failover machine takes over, or the work waits". "**Offer an
  upgrade:** the rolling upgrade has the failover machine standing in, machine by machine." "**New:
  Raise flow volume**: Measured flow grows from 12,000 to 15,000 records a second, above what eight
  flow machines take (~13,600). The flow capacity alert appears; when the next machine joins it
  becomes a ninth flow machine, and the flow diagram shows its address with some devices pointed at
  it." (amended 2026-12-09)
- §3: every machine is 1 vCPU / 1 GB (`-01`'s card and preflight now say so).
- §4 rows: Overview machines table, failover and replacement (engineering), upgrade, capacity alert
  (`LIVE_NOTES.overviewMachines`, `.overviewFailover`, `.overviewUpgrade`, `.overviewCapacity`).
- Screen rules for notes (progress file): blocks, buttons or headings only; nothing inside a table
  cell; header notes inside the page's `NotesLayout`; hidden noted blocks unmounted.
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **Failure.** `failMachine(s, name)` (live only, a connected machine): its `status` becomes
  `offline` and `recovery.failed` gains it (as now). If a failover machine is connected and not
  standing in for an upgrade, the takeover happens at once: in `fleet.roles` the failover machine
  takes the failed machine's role and slot, and the failed machine moves to the failover list (where
  it stays offline); `recovery.takeovers` gains `{ failed, by, role, slot }`. Without a free
  failover machine the failed machine keeps its slot, and its work waits. A second failure with no
  failover machine left also waits. Whenever a failover machine is free while a failed machine's
  work waits (after a failure or a replacement), it takes the oldest waiting work at once.
  `recovery.restored` clears as now.
- **Banners** (`failureBanners(s)`, one per failed machine, oldest first): with a takeover,
  "<failed> stopped responding. <by> took over its
  <role words> (<share>), restored from your saved setup (version <n>, saved <when>). No re-discovery
  needed." — role words "SNMP polling", "flow processing", "syslog processing"; share as on the
  cards ("710 devices", "1,500 records a second"); " and its flow address 10.20.0.31" (or syslog)
  inserted after the share for any flow or syslog slot, each of which has its own address (amended
  2026-12-09, phase 12 Task 2); the version and age are round 1's `restoredText` figures for the
  latest saved version. Without one: "<failed> stopped responding. Its <role words> (<share>) waits
  for a replacement.", or for a flow or syslog slot "Its flow processing (1,500 records a second)
  and its flow address 10.20.0.31 wait for a replacement." (amended 2026-12-09, phase 12 Task 3).
  Both offer **Replace machine** (round 1's replacement flow and token); the replacement box says
  what the new machine takes with phase 12's `replacementTakes` (amended 2026-12-09).
- **Replacement** (round 1's `startReplacement` / `joinReplacement`, kept): when it joins, the failed
  machine's name comes back `connected`; after a takeover it is already in the failover list, so it
  is the new failover machine; without one it takes its waiting slot again. Either way the "Restored
  from your saved setup…" line shows (round 1's `restoredText`) and its takeover record goes; a
  failover machine that comes back free takes any waiting work at once (above). Settling roles never
  moves an offline machine.
- **Upgrade.** `offerUpgrade` queues the failover machine first (if any), then the rest in join order.
  While machine M upgrades, a connected, free failover machine stands in for it: M's row reads
  "Upgrading to 2.4.1", the failover machine's "Standing in for M", and M's share keeps running.
  Without one, M's container pauses for its upgrade ("paused for its upgrade" on its row). The
  failover machine's own upgrade needs no stand-in. Banner text as round 1, plus "<F> stands in for
  each machine while it upgrades." or "Each machine's work pauses while it upgrades." (no failover
  machine).
- **Capacity per role** (`roleCapacityAlerts(s)`): a role's use is its load over its connected
  machines' capacity at one core each — SNMP `capacityAtSettings(s)` devices (1,030 at the defaults),
  flow and syslog 2,000 a second — and an alert shows at 90% or more: "<Role> is at 94% of what its
  8 machines take". Actions: "Add a machine" (opens the command; the machine that joins gets that
  role, as settling gives a gap first to the role short of machines); for SNMP also "Poll every
  2 min" with its effect ("would need 6 machines"). A role with a gap (needs more machines than it
  has) also alerts, even under 90%. Raised flow: `raiseFlowVolume(s)` sets `fleet.flowRaised`
  (Demo), so flow's load is 15,000 and the alert reads "Flow is at 94% of what its 8 machines take".
  (Amended 2026-12-09.) Flow and syslog alerts also carry phase 12's `nearText`, naming the
  connected machines at 90% or more of one core: raised, "nyc-netagent-13, … and nyc-netagent-20
  are each at 94% of what one machine takes. Point some of their devices at the machine you add,
  once it connects."; the ninth machine brings each to 83% and the alert goes.
- **Rows** (`fleetMachineRows(s)`): one per machine in join order: name; role ("SNMP polling", "Flow
  · holds 10.20.0.31 UDP 9995" for `-13`, ".32" for `-14` and so on, each flow and syslog machine
  its own (amended 2026-12-09), …, "Failover"); status ("Online", "Offline", "Upgrading to 2.4.1",
  "Standing in for nyc-netagent-04"); version; share (SNMP "710 devices · 10.10.0.0/21", data "1,500
  records a second", failover "none; stands in for any machine"); load % (share over one core);
  host figures and, for SNMP rows, poll statistics from round 1's deterministic generators
  (`fleet.ts`), moved over.
- **Overview layout:** title row (h1 "Network Agent", Edit setup, `NotesSwitch`) inside
  `NotesLayout` with the rest; the summary line; alerts (recovery, problems, capacity per role,
  upgrade, scheduled); "Machines" with the table; "Flow and syslog" with the two `RoutingDiagram`s;
  "Discovery" (08b fills it); "Saved setup". Notes: `overviewMachines` on the Machines heading,
  `overviewFailover` (engineering) on the table, `overviewCapacity` on the capacity alert while it
  shows, `overviewUpgrade` on the upgrade banner while it shows.
- **Demo.** "Fail a machine" keeps its picker (connected machines); "Offer an upgrade" as now; new
  "Raise flow volume" (off once raised).
- **Removed** (Tasks 10–13): round 1's `golive.ts` collectors and start, `machines.ts` placement and
  sizes (`COLLECTOR_SIZE`, `NEW_MACHINE_SIZE`, `MAX_MACHINES`, `listenerSize`, `placement`,
  `addMachine`), `fleet.ts` collector and listener rows, `planText.ts`'s round-1 header and machine
  texts, `CollectorsTable`, `Listeners`, `listenerNote`, `LISTENER_IP`/`EXTRA_FLOW_PORT`,
  `extraFlowListener` everywhere; `FIRST_MACHINE` becomes 1 vCPU / 1 GB. Whatever else read them
  (summary.ts, history.ts, setupSummary.ts, SavedSetup) switches to the role model with the least
  change (08c rebuilds the setup summary). (Amended 2026-12-09: phase 12 Task 7 removes
  monitor.ts's `listeners()`; `listenerNote` and `LISTENER_IP` go in Task 7, `listenersDown` in
  Task 12.)
- **From 07a's review** (amended 2026-12-09). Since phase 12, `routing()` lists machines as `{ name,
  share, address }`, each with its own `AddressInfo`, and `addresses(s)` lists one per held slot;
  `live` means the holder is connected, not that data arrives.
- **Order.** 1 → 2 → 4 → 5; 3 beside 1–2; 6 after 4; 7 after 1–3; 8 after 6–7; 9 after 1 and 3;
  10 → 11 → 12 → 13 after 8. (Amended 2026-12-09: 13 ran first, then the additions' phase 12, then
  7 beside 9, 8, and 10 → 11 → 12.)

## Review Focus

- `-13` (at `10.20.0.31`) fails → `-23` takes slot 0 and `10.20.0.31`, the other flow machines keep
  theirs; the banner names it; the Overview's flow diagram lists `10.20.0.31` on `-23` (Tasks 1, 7
  and 8; amended 2026-12-09).
- Two machines fail one after the other → the first is taken over; the second waits; replacing the
  second gives it back its own work; replacing the first brings it back as the failover machine,
  which at once takes the second's waiting work (Task 1).
- An upgrade while a machine has failed and been taken over → the queue skips the offline machine;
  the stand-in is whichever failover machine is free, or none (Task 2).
- Raise flow, then Add a machine → `-24` is the ninth flow machine at `10.20.0.39`, `-23` stays
  failover; the alert named the eight flow machines and goes (Tasks 3, 7, 9; amended 2026-12-09).
- A round-1 save with collectors on 4 vCPU machines → loads with 1 vCPU / 1 GB machines and the
  roles settle from scratch; nothing round 1 saved under `golive.collectors` breaks a load (Tasks
  11 and 13).

---

### Task 1: Failure, takeover and replacement on roles

Model: opus (cross-slice state transitions everything after builds on).

**Files:**
- Create: `src/features/network-agent/logic/failover.ts` (+ test)
- Modify: `types.ts` (`RecoveryState.takeovers`), `data/initialState.ts`,
  `data/normalizeRecovery.ts`, `logic/recovery.ts` (`failMachine` and `failureBanner` move to
  failover.ts; `joinReplacement` drops the takeover record and lets a free failover machine take
  waiting work); their importers `overview/RecoveryPanel.tsx` (shows the first banner until Task 7)
  and `NetworkAgentDemoControls.tsx` switch to failover.ts

**Interfaces:**
- Consumes: 07a's `roleOf`, `machineShare`, `addressHolder`, `settleRoles`.
- Produces: `failMachine(s, name)`, `failureBanners(s): string[]`, `canFailMachine(s, name)`,
  `RecoveryState.takeovers: ReadonlyArray<{ failed: string; by: string; role: MachineRole; slot:
  number }>`.

- [ ] **Step 1: Write the failing tests** (the 23-machine Acme fleet, started): `a failure with a
  failover machine moves the work` (`-02` fails → roles: snmp slot 1 is `-23`, failover is `[-02]`,
  `-02` offline; banner "nyc-netagent-02 stopped responding. nyc-netagent-23 took over its SNMP
  polling (710 devices), restored from your saved setup (version 17, saved 2 days ago). No
  re-discovery needed." — take the version and age from `restoredText`'s figures); `the address goes
  with the work` (`-13` fails → banner "…took over its flow processing (1,500 records a second) and
  the flow address 10.20.0.21, restored…"; `addresses(s).flow.holder` is `-23`); `without a failover
  machine the work waits` (second failure → "… Its SNMP polling (710 devices) waits for a
  replacement."); `the replacement becomes the new failover machine` (after a takeover; status
  connected, in the failover list, no takeover record); `a replacement without a takeover takes its
  work back`; `a failover machine that comes back takes the waiting work` (fail `-02`, then `-05`;
  replace `-02` → `-02` holds `-05`'s slot; one banner, for `-05`, taken over by `-02`); `the
  failover machine's container starts again, then runs` (the short gap, 07a's start ticks); `a
  failure changes no credentials, history or Support access`; `settling never moves an offline
  machine`; normalizer `repairs takeovers`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the failover machine takes over a failed machine's work`.

### Task 2: Upgrades with the failover machine standing in

**Files:**
- Modify: `src/features/network-agent/logic/upgrade.ts` (+ test)

**Interfaces:**
- Consumes: Task 1; 07a's `roleOf`.
- Produces: `standsInFor(s): { by: string; for: string } | null`; `offerUpgrade` queueing the
  failover machine first; `upgradeBanner(s)` with the stand-in sentence; `machineUpgradeStatus` as
  now.

- [ ] **Step 1: Write the failing tests:** `the failover machine upgrades first, then the rest in join
  order`; `while a machine upgrades the failover machine stands in for it`; `without a failover
  machine the upgrading machine's work pauses`; `the banner says who stands in` ("nyc-netagent-23
  stands in for each machine while it upgrades."); `an offline machine is skipped`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/upgrade.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): rolling upgrades with the failover machine standing in`.

### Task 3: Capacity per role, and raised flow

**Files:**
- Create: `src/features/network-agent/logic/roleCapacity.ts` (+ test)

**Interfaces:**
- Consumes: 07a's `roleNeeds`, `roleLoads`, `capacityAtSettings`; the fleet slice.
- Produces: `RoleCapacityAlert { role; text; percent; actions: Array<'add-machine' | 'poll-less'> ;
  pollLessText?: string }`; `roleCapacityAlerts(s): RoleCapacityAlert[]`; `raiseFlowVolume(s)`.

- [ ] **Step 1: Write the failing tests:** `the sample has no capacity alert`; `raised flow alerts
  flow` ("Flow is at 94% of what its 8 machines take", Add a machine); `a ninth flow machine clears
  it` (raise, join `-24` → no alert, `-24` in flow slot 8); `SNMP near capacity offers polling less
  often` (with its "would need N machines" text); `a role short of machines alerts`; `raising twice
  changes nothing`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/roleCapacity.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): capacity alerts per role`.

### Task 4: The machines' rows

**Files:**
- Create: `src/features/network-agent/logic/machineRows.ts` (+ test)

**Interfaces:**
- Consumes: Tasks 1–2; 07a's `roleOf`, `machineShare`, `addresses`; round 1's host-figure and
  poll-statistic generators in `logic/fleet.ts` (move the private helpers over; fleet.ts's own rows
  stay until Task 10).
- Produces: `FleetMachineRow { name; role; status; version; share; load: number | null; cpu;
  memory; disk; networkIn; networkOut; successRate; timeouts; responseMs }` (figures null for an
  offline machine, poll figures null except on a running SNMP container); `fleetMachineRows(s)`
  (`oncePerState`).

- [ ] **Step 1: Write the failing tests** (the started 23-machine Acme fleet): `rows in join order`;
  `the flow address holder` (`-13`: "Flow · holds 10.20.0.21 UDP 9995", "1,500 records a second",
  load 75); `the failover row` (`-23`: "Failover", "none; stands in for any machine", load null);
  `an SNMP row has poll figures, a data row has none`; `the store that doesn't answer shows on the
  machine that polls it` (timeouts only on the SNMP machine whose share holds 10.64.21.0/26); `a
  failed machine reads Offline with no figures, and the failover machine's row takes its work`;
  `upgrading and standing in`; `the same state gives the same figures`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/machineRows.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): one row per machine, by role`.

### Task 5: Problems on the role model

**Files:**
- Modify: `src/features/network-agent/logic/fleetAlerts.ts` (`problems` only) (+ test)

**Interfaces:**
- Consumes: Tasks 1, 2, 4.
- Produces: `problems(s)` with the same `Problem` shape: the device issue "6 devices in 10.64.21.0/26
  aren't answering polls." read from the rows (Task 4); one agent issue per machine whose work
  pauses for its upgrade ("nyc-netagent-04 is upgrading; its SNMP polling pauses until it's back.");
  nothing about collectors. A failed machine is the recovery banner's, not a problem line.

- [ ] **Step 1: Write the failing tests:** `the store's devices are a device issue once its machine
  polls`; `an upgrade without a failover machine is an agent issue per paused machine`; `with a
  failover machine standing in, an upgrade is no problem`; `no collector wording`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/fleetAlerts.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): problems by machine and role`.

### Task 6: The machines table

**Files:**
- Create: `src/features/network-agent/overview/FleetMachinesTable.tsx` (+ test)

**Interfaces:**
- Consumes: Task 4; `overview/tableStyles.ts`.
- Produces: `FleetMachinesTable()`: columns Machine, Role, Status, Version, Share, Load, Host
  ("CPU 42% · Memory 61%" over "Disk 30% · 2.3 / 1.1 MB/s"), Polls ("99.3% answered" over "2
  timeouts · 41 ms"; a dash on other rows); inside a region `aria-label="Machines"` that scrolls
  sideways when narrow (the table has no per-row action); dashes for null figures.

- [ ] **Step 1: Write the failing tests:** `one row per machine with its role and share`; `the
  failover row`; `an offline machine shows dashes`; `a standing-in row`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the Overview's machines table, by role`.

### Task 7: The Overview's alerts on the role model (amended 2026-12-09)

**Files:**
- Modify: `src/features/network-agent/overview/CapacityAlerts.tsx`, `overview/UpgradeBanner.tsx`,
  `overview/RecoveryPanel.tsx` (+ their tests); `logic/recovery.ts` (`listenerNote` goes),
  `data/sampleData.ts` (`LISTENER_IP` goes)
- Test: also `logic/recovery.test.ts` and `logic/listenersInForce.test.ts` (their `listenerNote`
  checks go), `data/networkAgentStore.test.ts` (its `LISTENER_IP` check goes)

**Interfaces:**
- Consumes: Tasks 1–3 (`failureBanners`, `upgradeBanner`, `roleCapacityAlerts`); phase 12's
  banners (each flow and syslog slot's own address), `replacementTakes(s, name)` and
  `RoleCapacityAlert.nearText`; round 1's replacement flow in RecoveryPanel (Replace machine, the
  command and token, the wait, the restored line), with its lead-in on the roles.
- Produces: the three components, each reading only the new logic.

- [ ] **Step 1: Write the failing tests:** `the takeover banner names the address` (fail `-13`:
  "…took over its flow processing (1,500 records a second) and its flow address 10.20.0.31,
  restored from …"); `one banner per failed machine`; `without a failover machine the work waits`
  (fail `-02`, then `-13`: "…Its flow processing (1,500 records a second) and its flow address
  10.20.0.31 wait for a replacement."); `the replacement box says what the new machine takes`
  (Replace machine for `-02` after its takeover: "Replacing nyc-netagent-02. Run this command on
  the new machine: it joins as the new failover machine."; for the waiting `-13`: "…: it takes
  over the flow processing (1,500 records a second) waiting for it, with the flow address
  10.20.0.31."); `the replacement joins as the failover machine` (the "Restored from your saved
  setup…" line); `no note about one listener address` (fail `-01`: no "Your devices send");
  `the upgrade banner says who stands in`; `raised flow alerts flow, names its machines, and Add a
  machine opens the command` (the alert's text and, under it, its `nearText`); `the ninth flow
  machine clears the alert` (raised, then a machine joins: no capacity alert); `SNMP near capacity
  offers Poll every 2 min with its effect`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** RecoveryPanel: the `listenerNote` row goes; the replacement box's
  lead-in is `` `Replacing ${name}. Run this command on the new machine: ${replacementTakes(state,
  name)}` `` in place of round 1's `TAKES_OVER`. CapacityAlerts: `nearText`, when set, is a line of
  its own under the alert's text. Delete `listenerNote` (recovery.ts, with the imports only it used)
  and `LISTENER_IP` (sampleData.ts), and their tests; `listenersDown` stays until Task 12.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the Overview's alerts follow the roles`.

### Task 8: The Overview's layout and notes (amended 2026-12-09)

**Files:**
- Modify: `src/features/network-agent/overview/FleetOverview.tsx` (+ test)

**Interfaces:**
- Consumes: Tasks 6–7; `RoutingDiagram` and `routing` as phase 12 left them (each machine at its
  own address, with its address list and Copy); phase 02's `NotesLayout`, `Noted`, `NotesSwitch`;
  `LIVE_NOTES.overviewMachines`, `.overviewFailover`, `.overviewCapacity`, `.overviewUpgrade`.
- Produces: the Decisions' layout. "Flow and syslog" is left out when `routing(s, 'flow')` and
  `routing(s, 'syslog')` are both null, as step 6's diagrams row is;
  "Discovery" keeps today's line until 08b Task 2; the Collectors and Listeners sections go (their
  components are deleted in Task 10). The summary line under the title stays as `agentIntegration`
  gives it (08c rebuilds it).

- [ ] **Step 1: Write the failing tests:** `the sections in order` (Machines, Flow and syslog,
  Discovery, Saved setup); `no Collectors or Listeners`; `the title row is inside the notes layout`
  (the first pin is Note 1, on the Machines heading); `the capacity and upgrade notes show only with
  their alerts`; `notes off: no pins or cards`; `only the diagrams of kinds that are on`; `each
  flow machine is at its own address` (the started fleet: the "Flow addresses" list has
  `10.20.0.31`…`.38` on `-13`…`-20`, and the table's role for `-14` is "Flow · holds 10.20.0.32 UDP
  9995"); `after -13 fails, its address is on -23` (`10.20.0.31 UDP 9995` "on nyc-netagent-23").
  The address lists must fit the Overview's column with notes on at 1280 and 1366 px (the phase
  end checks it in the browser).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS, then `npm run build 2>&1 | tail -n 40`.
- [ ] **Step 5: Commit** `feat(network-agent): the Overview by role, with its notes`.

### Task 9: The Demo's fleet events (amended 2026-12-09)

**Files:**
- Modify: `src/features/network-agent/NetworkAgentDemoControls.tsx` (+ test)

**Interfaces:**
- Consumes: Tasks 1, 3 (`canFailMachine`, `raiseFlowVolume`); phase 12's `addressOfMachine`.
- Produces: "Fail a machine" lists the connected machines only; "Raise flow volume" after 07b's
  machine buttons, off once raised or while flow is off; "Offer an upgrade" unchanged.

- [ ] **Step 1: Write the failing tests:** `Raise flow volume raises it once`; `Raise flow volume is
  off while flow is off`; `Fail a machine lists connected machines only`; `Raise flow volume, then
  Add a machine: the ninth flow machine gets the next address` (on the started fleet: `-24` holds
  flow slot 8, `addressOfMachine(getState(), 'nyc-netagent-24')?.ip` is `10.20.0.39`, and
  `roleCapacityAlerts(getState())` is empty).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/NetworkAgentDemoControls.test.tsx 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): Demo raises flow volume`.

### Task 10: The old Overview tables and fleet rows go

**Files:**
- Delete: `overview/CollectorsTable.tsx`, `overview/Listeners.tsx`, `overview/MachinesTable.tsx` and
  their tests
- Modify: `logic/fleet.ts` (drop `machineRows`, `collectorRows`, `listenerRows`, `pausesListeners`
  and their row types; `PROBLEM_RANGE`/`PROBLEM_DEVICES` move to `machineRows.ts` if nothing else
  needs fleet.ts — then delete it), `logic/fleetAlerts.ts` (drop round 1's `capacityAlerts`),
  `logic/setupSummary.ts`, `overview/UpgradeBanner.tsx` (anything still reading round 1's rows reads
  Task 4's)
- Test: delete tests of removed code; rewrite tests that only used it to build a state

- [ ] **Step 1: Delete and switch** the readers, in small edits.
- [ ] **Step 2: Run** `npx tsc --noEmit 2>&1 | tail -n 40` → clean.
- [ ] **Step 3: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 4: Commit** `refactor(network-agent): no collector or listener rows`.

### Task 11: Round 1's collectors at go live go

**Files:**
- Modify: `logic/golive.ts` (drop `collectorStatuses`, `CollectorStatus`, `STARTING_TICKS` and the
  round-1 start if 07a's `startRoles` and `advanceContainers` replace them), `data/normalizeGoLive.ts`
  (a save's `golive.collectors` loads as nothing; the load never fails), `logic/simulation.ts`,
  `logic/planText.ts` (round 1's header and machine texts), `logic/testStates.ts`
- Test: as Task 10

- [ ] **Step 1: Write the failing test:** `a round-1 save with collectors loads, and its machines
  settle into roles` (store test).
- [ ] **Step 2: Delete and switch** the readers; `npx tsc --noEmit 2>&1 | tail -n 40` → clean.
- [ ] **Step 3: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 4: Commit** `refactor(network-agent): no collectors at go live`.

### Task 12: Round 1's placement goes (amended 2026-12-09)

**Files:**
- Modify: `logic/machines.ts` (drop `COLLECTOR_SIZE`, `NEW_MACHINE_SIZE`, `MAX_MACHINES`,
  `listenerSize`, `placement`, `addMachine` and what only they use), and its readers:
  `logic/recovery.ts`, `logic/summary.ts`, `logic/upgrade.ts`, `logic/fleetAlerts.ts`,
  `overview/SetupSummaryPage.tsx`, `logic/testStates.ts` (each switches to the role model with the
  least change; 08c rebuilds the setup summary); `logic/failover.ts` (exports `workWaits`)
- Test: as Task 10; also `logic/summary.test.ts` and `logic/listenersInForce.test.ts` (the
  `listenersDown` checks go)

- [ ] **Step 1: Delete and switch** the readers, in small edits. `needsAttention` (summary.ts) is
  true while a replacement is on its way or a failed machine's work waits: `workWaits(s)`, exported
  from failover.ts on its `waitingWork`. Round 1's `uncoveredFailures` and `listenersDown` go: no
  listener runs on the first machine, and a failed flow or syslog machine's address moves with its
  slot (phase 12). Tests: the row needs attention while `-13`'s work waits with no failover machine
  free, and not once `-23` has taken it over.
- [ ] **Step 2: Run** `npx tsc --noEmit 2>&1 | tail -n 40` → clean.
- [ ] **Step 3: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 4: Commit** `refactor(network-agent): no collector placement`.

### Task 13: The extra flow listener goes, and every machine is 1 vCPU / 1 GB

**Files:**
- Modify: `types.ts` (`extraFlowListener` out of `MonitorState`, `ListenerAnswers` and the
  snapshot), `data/initialState.ts`, `data/normalizeMonitor.ts`, `data/normalizeDiscovery.ts` (a
  saved `extraFlowListener` is dropped, also from snapshots), `logic/monitor.ts`
  (`setExtraFlowListener`), `logic/discovery.ts`, `logic/history.ts`, `logic/testStates.ts`; the
  first machine's size (`FIRST_MACHINE` or where 07a left it) and step 1's preflight line read "1
  vCPU / 1 GB"
- Test: the 28 uses of `setExtraFlowListener` in 7 files build their states without it

- [ ] **Step 1: Write the failing tests:** `a save with the extra listener on loads without it` (and
  from a snapshot); `-01's card and preflight say 1 vCPU / 1 GB`.
- [ ] **Step 2: Delete and switch**; `npx tsc --noEmit 2>&1 | tail -n 40` → clean.
- [ ] **Step 3: Run** `npm test 2>&1 | tail -n 40` → PASS, then `npm run build 2>&1 | tail -n 40`.
- [ ] **Step 4: Commit** `refactor(network-agent): no extra flow listener; every machine 1 vCPU / 1 GB`.

## Phase end

`npm test` and `npm run build` (each `| tail -n 40`). In the running app, notes on, at 1280 and
1366 px: go live with the sample (Demo: Add every machine the plan needs) → the Overview's machines
table (each flow and syslog machine with its own address) and both diagrams with their address
lists → Demo: Fail a machine `-13` → the banner names "its flow address 10.20.0.31" and the flow
diagram lists `10.20.0.31` on `-23` → Replace machine → the box says it joins as the new failover
machine, and it does → Offer an upgrade → the failover machine (`-13` now) stands in → Raise flow volume → the flow alert
names the eight flow machines near what one takes → Add a machine → `-24` is the ninth flow machine,
listed at `10.20.0.39`, and the alert goes. Then notes off. Commit; update the progress file.
(Amended 2026-12-09.)
