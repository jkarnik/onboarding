# Network Agent 07a — Step 6 logic: the collector plan, machines and starting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The pure logic and saved state behind step 6 "Go live": the collector plan computed from
the devices being monitored (capacity from polling and metrics, ~85% fill, subnets kept together,
oversized ranges split), the machines it needs (plus one for failover), placing collectors on
machines, starting what fits now, machines joining with rebalancing, and "First data received".

**Architecture:** `logic/plan.ts` computes the plan from the state (memoized per state; nothing
generated is saved). The saved slice `NetworkAgentState.golive` holds only what the customer did:
whether monitoring started and which machines joined (beyond the first). `logic/machines.ts` adds
machines (the Demo "Add a machine") and works out placement; `advance()` ticks collectors from
"Starting" to "First data received". Phase 07b builds the screen.

**Tech Stack:** React 18, TypeScript, Vitest. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §4 orchestrator
rules 1–6, §5 step 6, §9 (machines, collector plan, start now), §10 (Demo: add a machine), §5 gating
("Go live becomes available once discovery has finished").

## Global Constraints

- §4: "one collector handles about 1,000 devices at 60-second polling, about 110 metrics per device,
  and 18 ms average response. Doubling the polling interval roughly doubles capacity, and doubling
  metrics per device roughly halves it." "Collectors are filled to about 85% of capacity." "Devices on
  the same subnet stay together on one collector where possible … Several subnets can share a
  collector. A subnet is split across collectors only when it alone is bigger than one collector can
  handle." Machines by CPU and memory; if short, say how many more and what size and start what fits
  now; rebalance when a machine joins; "The first machine also runs collectors"; one more machine than
  the plan needs is recommended for failover; all machines share the work.
- §9: "12 SNMP collectors, plus the flow and syslog listeners": `10.10.0.0/20` (1,420) split into
  `10.10.0.0/21` and `10.10.8.0/21`, 710 each; `10.10.16.0/21` (860) alone; `10.10.24.0/22` (HQ, 640)
  with `10.64.60.0/24` (4 stores, 232): 872; the other 116 stores in 8 collectors of about 840–870,
  each a /22 (e.g. `10.64.0.0/22`, 868). "Start now: 2,280 devices (the three 10.10.x collectors on
  nyc-netagent-01)". `nyc-netagent-01` is 4 vCPU / 8 GB; "the plan needs 3 machines, plus 1 more
  recommended for failover". §5: header "9,870 devices · 12 SNMP collectors + flow + syslog · needs
  ~12 vCPU on 3 machines"; "Changing the polling interval or metrics in step 4 re-sizes the plan".
- Inputs are 04a's `effectiveMonitoring` (mode and polling per device) and 05b's profiles (metric
  counts, Customized counts); every number the screen shows comes from this phase's logic.
- Persist choices only (whether monitoring started, machines joined, collector start ticks); the plan
  itself is worked out each time. Normalizers repair field by field; no randomness.
- Same agent rules: no Write/Edit over ~80 lines; ≤200 lines per Read; never Read
  `docs/reference/selector.html` or `public/profile-editor/*`; `tail -n 40` on output.

## Decisions (mine, where the spec is silent)

- **Load.** The plan covers the found devices (`foundDevices`) that `effectiveMonitoring` monitors.
  An SNMP device's load is `(metrics ÷ standardMetrics) × (60 ÷ pollingSeconds)`: `metrics` is its
  profile row's `metrics` (`profileRows`, so a Customized profile counts what it collects) and
  `standardMetrics` the catalog's (`STANDARD_PROFILES` / `DRAFT_MODELS`). So every sample device at
  its defaults loads 1, the sample's "about 110 metrics per device" average. A Ping only device loads
  0.1. Every device answers at the sample's 18 ms (no device is slower), and every machine can reach
  every found range (the sample's separate network has no found devices).
- **Capacity.** `COLLECTOR_CAPACITY = 1030` load units ("about 1,000 devices" at the sample's
  settings), `FILL = 0.85`, so a collector takes up to `COLLECTOR_LIMIT = 875` units (the §9
  collectors hold 710–872). Capacity "at the current settings" = 1,030 ÷ the average load of the
  monitored devices, rounded to the nearest 10 (1,030 with none).
- **Units.** A device's unit is the `STORE_BLOCKS` block holding its address, else the subnet of the
  HQ or data-center site holding it (`ACME_SITES`), else its own /24 — by address, never by site
  name. A unit over the limit is halved along its CIDR (a /20 into two /21s, by address) until every
  part fits; empty parts are dropped; parts are numbered in address order: "part 1 of 2: too big for
  one collector".
- **Packing.** Best-fit decreasing: units by load, largest first (ties in address order), each into
  the open collector with the least room left that still fits it, else a new collector. A
  collector's ranges are its units' CIDRs in address order; collectors are numbered by their first
  range's address ("Collector 1" = `10.10.0.0/21`, "Collector 4" = `10.10.24.0/22` + `10.64.60.0/24`).
- **Machines.** A collector needs 0.75 vCPU / 1.5 GB. The listeners run on the first machine: flow
  0.75 vCPU / 1 GB, syslog 0.5 / 1, the extra flow listener 0.5 / 1, each only while step 2 has it on.
  Machines the plan asks for are 4 vCPU / 8 GB. So the first machine holds 3 collectors with the
  listeners (5 without), any other 5. Needed = the fewest machines (the joined ones, then 4 vCPU / 8
  GB ones) that hold every collector; the header's vCPU is those machines' total ("~12 vCPU on 3
  machines" = 3 × 4).
- **Placement.** Machines in join order; each takes the next collectors in collector order, as many
  as its share — the collectors left ÷ the machines left, rounded up — and no more than it holds.
  One machine: Collectors 1–3 (2,280 devices). Three: 3 / 5 / 4. Four (failover): 3 / 3 / 3 / 3 —
  the rebalance. A machine card's planned load = the larger of its vCPU and memory shares, a whole
  percent (the first machine 88%).
- **Machines joining.** The Demo's "Add a machine" adds `nyc-netagent-02`, `-03`, … (4 vCPU / 8 GB,
  Docker 26.1, connected), from the first machine up to nine; it does nothing before the first
  machine has connected.
- **Statuses.** A collector's key is its ranges and machine (`10.10.0.0/21@nyc-netagent-01`).
  "Waiting for machine" (not placed); "Ready" (placed, monitoring not started); "Starting" for 2
  ticks after it starts; then "Running", which the screen pairs with "First data received". The save
  keeps each started key's ticks (0–2), so a collector that moves or changes ranges starts again and
  a key no longer placed is dropped. After the start, newly placed collectors start on their own.
- **Start.** `startMonitoring(s)` needs discovery done and a placed collector; it sets
  `golive.started`, `status: 'live'`, and starts every placed collector (ticks 0). "Start monitoring
  what fits now (2,280 devices)" counts the placed collectors' devices.

## Review Focus

- Step 4 changes after the plan is seen: a large profile to 30 s or everything to 120 s → the
  collectors, splits, machines and start count all follow; started collectors whose key changed
  start again rather than vanish (Tasks 3, 4, 5).
- A narrower scan (only `10.64.0.0/22`) → 1 collector, 1 machine needed, only the failover card
  missing; "what fits now" is all 868 (Tasks 3, 4).
- Nothing monitored (all ignored or excluded) or all Ping only → no collector over the limit; with
  no collectors, nothing to start and the header still reads sensibly (Tasks 2, 3, 5, 6).
- Machines added before vs. after the start → "Ready" vs. starting on their own; the fourth machine
  rebalances to 3 / 3 / 3 / 3 and moved collectors start again (Tasks 4, 5).
- A save from before this phase (no `golive`) or a damaged one → loads as not started; unknown keys
  and out-of-range ticks are repaired field by field; Reset empties it (Task 1).

---
### Task 1: The saved go-live state

**Files:**
- Modify: `src/features/network-agent/types.ts` (`GoLiveState`, `NetworkAgentState.golive`),
  `data/networkAgentStore.ts` (initial `golive: { started: false, collectors: {} }`), `data/normalize.ts`
- Create: `data/normalizeGoLive.ts`; `logic/golive.ts` holding only `export const STARTING_TICKS = 2`
  for now (Task 6 adds the rest)
- Test: `data/networkAgentStore.test.ts`

**Interfaces:**
- Produces: `GoLiveState { started: boolean; collectors: Record<string, number> }` — `started` is
  whether the customer pressed Start monitoring; `collectors` maps each started collector's key
  (Task 6: `<cidr>[,<cidr>…]@<machine name>`) to the ticks since it started, 0 to `STARTING_TICKS`.
  `normalizeGoLive(saved: unknown, initial: GoLiveState): GoLiveState`.

- [ ] **Step 1: Write the failing tests** (beside the other slices' load tests): `a save without
  golive loads as not started`; `golive is repaired field by field` (`started: 'yes'` → false while
  good `collectors` stay; a non-record `collectors` → `{}`); `collector entries are checked` (a key not
  shaped `<cidrs>@<name>` dropped; ticks `-1`, `1.5`, `'2'` dropped; `9` → `2`); `nothing has
  started before the start` (`started: false` with entries → `collectors: {}`); `Reset empties it`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** with `normalizeHelpers` (`isRecord`, `booleanOr`, `tickCountOr`), in the
  style of `normalizeDrafts.ts`; the key check is `/^\d+\.\d+\.\d+\.\d+\/\d+(,\d+\.\d+\.\d+\.\d+\/\d+)*@[\w.-]+$/`.
- [ ] **Step 4: Run** the same command → PASS; then `npm test 2>&1 | tail -n 40` (other tests build
  states by hand and may need `golive` added) and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): save whether monitoring has started`.

### Task 2: Each device's load, and capacity at the current settings

**Files:**
- Create: `src/features/network-agent/logic/load.ts` (+ `load.test.ts`)

**Interfaces:**
- Consumes: `foundDevices(s)` (`logic/discovery.ts`); `effectiveMonitoring(s, device)`
  (`logic/deviceRows.ts`); `profileRows(s)`, `profileIdOf(device)` (`logic/profiles.ts`);
  `STANDARD_PROFILES`, `DRAFT_MODELS` (`data/profiles.ts`); `oncePerState` (`logic/memo.ts`).
- Produces: `COLLECTOR_CAPACITY = 1030`, `FILL = 0.85`, `COLLECTOR_LIMIT = 875` (written as
  `Math.floor(COLLECTOR_CAPACITY * FILL)`), `PING_LOAD = 0.1`; `interface LoadedDevice { device:
  Readonly<Device>; load: number }`; `monitoredLoads(s): ReadonlyArray<LoadedDevice>` (the found
  devices that are monitored, in inventory order, memoized per state); `capacityAtSettings(s):
  number` (Decisions: 1,030 ÷ the average load, to the nearest 10; 1,030 with nothing monitored).

- [ ] **Step 1: Write the failing tests**: `every sample device loads 1` (discovery of the sample
  done → 9,870 entries, each load 1); `polling scales the load` (the profile of `dev-1` set to 30 s
  with `setProfilePolling` → its devices load 2; 120 → 0.5; `dev-1`'s own interval 300 s → 0.2);
  `metrics scale the load` (a `profiles.customized` entry for that profile with twice its standard
  metrics → 2); `Ping only loads 0.1`; `ignored and excluded devices are left out`; `capacity at the
  settings` (sample → 1,030; every device's own interval 30 s → 520; nothing monitored → 1,030).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/load 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** (one `profileRows` lookup per profile, not per device).
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): work out each device's polling load`.

### Task 3: Packing units: subnets kept whole, oversized ranges halved

**Files:**
- Create: `src/features/network-agent/logic/plan.ts` (+ `plan.test.ts`)

**Interfaces:**
- Consumes: Task 2 (`monitoredLoads`, `COLLECTOR_LIMIT`); `STORE_BLOCKS`, `ACME_SITES`
  (`src/sample/acmeRetail.ts`); the address helpers in `logic/targets.ts` (`ipToNumber`, …).
- Produces: `interface PlanUnit { cidr: string; label: string; devices: number; load: number;
  split: { from: string; part: number; of: number } | null }` — `label` names what sits there: "HQ",
  "data center", "15 stores" / "1 store" (distinct store sites among its devices), or "other";
  `unitCidrOf(ip: string): string` (Decisions: block, else HQ or data-center subnet, else the /24);
  `buildUnits(loads: ReadonlyArray<LoadedDevice>, limit: number): PlanUnit[]` (address order, halved
  until every part fits, empty parts dropped, a split part keeps the whole's label);
  `planUnits(s): ReadonlyArray<PlanUnit>` (memoized; `buildUnits(monitoredLoads(s), COLLECTOR_LIMIT)`).

- [ ] **Step 1: Write the failing tests**: `unitCidrOf` (`10.64.21.14` → `10.64.20.0/22`; `10.10.25.3`
  → `10.10.24.0/22`; `10.10.3.9` → `10.10.0.0/20`; `10.64.61.5` → `10.64.60.0/24`; `10.200.1.7` →
  `10.200.1.0/24`); `the sample's units` (13, in address order: `10.10.0.0/21` 710 "data center"
  split `{ from: '10.10.0.0/20', part: 1, of: 2 }`, `10.10.8.0/21` 710 part 2 of 2,
  `10.10.16.0/21` 860, `10.10.24.0/22` 640 "HQ", then the 8 store blocks 868, 852, 846, 840, 832,
  830, 826, 824 ("15 stores" ×4, "14 stores" ×4), `10.64.60.0/24` 232 "4 stores"); `a range halves
  until each part fits` (`buildUnits` with every sample load doubled: `10.10.0.0/20` → 6 parts,
  `10.10.0.0/24` 255 "part 1 of 6", `10.10.1.0/24` 256, `10.10.2.0/23` 199, `10.10.8.0/24` 255,
  `10.10.9.0/24` 256, `10.10.10.0/23` 199; `10.64.0.0/22` → `10.64.0.0/24` 232, `10.64.1.0/24` 232,
  `10.64.2.0/23` 404; every part's load ≤ 875);
  `left-out devices don't count` (ignore every device in `10.10.16.0/21` → no unit for it).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/plan 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): group devices into ranges for the collector plan`.

### Task 4: The collector plan

**Files:**
- Modify: `src/features/network-agent/logic/plan.ts` (+ `plan.test.ts`)

**Interfaces:**
- Consumes: Task 3 (`PlanUnit`, `buildUnits`, `planUnits`); Task 2 (`monitoredLoads`,
  `capacityAtSettings`, `COLLECTOR_LIMIT`).
- Produces: `interface PlannedCollector { id: string; name: string; ranges: PlanUnit[]; devices:
  number; load: number }` (`id` `collector-1`, `name` "Collector 1"); `packUnits(units: readonly
  PlanUnit[], limit: number): PlanUnit[][]` (best-fit decreasing as in Decisions; each group's ranges
  in address order; groups in the order of their first range's address); `interface CollectorPlan {
  devices: number; load: number; capacity: number; collectors: PlannedCollector[]; splits: Array<{
  cidr: string; label: string; devices: number; parts: PlanUnit[] }>; whatIf: { capacity: number;
  collectors: number } }` — `whatIf` is the same devices at twice their polling interval (every load
  halved, units rebuilt, so nothing splits that no longer needs to); `collectorPlan(s): CollectorPlan`
  (memoized).

- [ ] **Step 1: Write the failing tests**: `the sample's plan` (12 collectors: 1 `10.10.0.0/21` 710,
  2 `10.10.8.0/21` 710, 3 `10.10.16.0/21` 860, 4 `10.10.24.0/22` + `10.64.60.0/24` 872, 5–12 the
  blocks `10.64.0.0/22` 868 … `10.64.28.0/22` 824; devices 9,870; capacity 1,030; one split,
  `10.10.0.0/20` "data center" 1,420 in 2 parts; whatIf `{ capacity: 2060, collectors: 6 }`); `best
  fit` (`packUnits` on loads 500, 400, 300, 200 at limit 875 → [500 + 300], [400 + 200]); `equal
  loads go in address order`; `a narrower scan` (discovery of `10.64.0.0/22` only → 1 collector, 868,
  no split); `nothing monitored` (every device ignored → 0 collectors, 0 devices, no split); `step 4
  re-sizes the plan` (every device's own interval 120 s → 6 collectors and no split; a large profile
  at 30 s → more collectors than 12).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/plan 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): pack the devices into collectors`.

### Task 5: Machines: what the plan needs, and where each collector runs

**Files:**
- Create: `src/features/network-agent/logic/machines.ts` (+ `machines.test.ts`)

**Interfaces:**
- Consumes: Task 4 (`collectorPlan`, `PlannedCollector`); `s.machines`, `s.monitor` (`flow`,
  `syslog`, `extraFlowListener`); `FIRST_MACHINE` (`data/sampleData.ts`).
- Produces: `COLLECTOR_SIZE = { vcpu: 0.75, memoryGb: 1.5 }`; `NEW_MACHINE_SIZE = { vcpu: 4,
  memoryGb: 8 }`; `MAX_MACHINES = 9`; `listenerSize(monitor): { vcpu: number; memoryGb: number }`
  (Decisions; zero with both off); `collectorsHeld(size, listeners): number`; `interface
  MachinePlan { name: string; vcpu: number; memoryGb: number; joined: boolean; collectorIds:
  string[]; listeners: boolean; loadPercent: number }` (a machine still needed is named "Machine 2",
  "Machine 3" by its place); `interface Placement { machines: MachinePlan[]; machineOf:
  Record<string, string | null>; needed: number; neededVcpu: number; recommendFailover: boolean;
  startNow: number }` — `machines` is the joined ones in join order, then the still-needed ones;
  `machineOf` maps a collector id to its joined machine's name, or null; `recommendFailover` while
  fewer than `needed + 1` machines have joined; `startNow` the devices on collectors with a machine;
  `placement(s): Placement` (memoized; the joined machines share first, then the still-needed ones share the rest); `addMachine(s):
  NetworkAgentState` (Decisions; same `s` before the first machine or at nine).

- [ ] **Step 1: Write the failing tests**: `one machine` (sample: needed 3, neededVcpu 12;
  `nyc-netagent-01` joined, collectors 1–3 + listeners, 88%; "Machine 2" not joined with 4–8,
  "Machine 3" with 9–12; `machineOf['collector-4']` null; startNow 2,280; recommendFailover);
  `machines joining` (one `addMachine` → `nyc-netagent-02` holds 4–8, startNow 6,558; two →
  9,870, still recommendFailover); `the failover machine rebalances` (three → 3 / 3 / 3 / 3, no
  recommendFailover); `listeners off` (flow and syslog off → the first machine holds 1–5, startNow
  4,020); `a narrower scan` (needed 1, no still-needed machine, startNow 868); `addMachine limits`
  (nothing before the first machine; nothing at nine; names `-02`, `-03`; 4 vCPU / 8 GB, Docker 26.1).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/machines 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): place the collectors on machines`.

### Task 6: Starting monitoring, and each collector's status

**Files:**
- Modify: `src/features/network-agent/logic/golive.ts` (+ `golive.test.ts`), `logic/simulation.ts`
  (+ `simulation.test.ts`)

**Interfaces:**
- Consumes: Task 1 (`GoLiveState`, `STARTING_TICKS`); Task 4 (`collectorPlan`); Task 5
  (`placement`); `s.discovery.status`.
- Produces: `collectorKey(c: PlannedCollector, machine: string): string`; `type CollectorStatus =
  'waiting' | 'ready' | 'starting' | 'running'`; `collectorStatuses(s): Readonly<Record<string,
  CollectorStatus>>` (by collector id, memoized); `canStartMonitoring(s): boolean`;
  `startMonitoring(s): NetworkAgentState`; `advanceGoLive(s): NetworkAgentState`, chained last in
  `advance()` (after `advanceDrafts`).

- [ ] **Step 1: Write the failing tests**: `before the start` (sample, one machine: collectors 1–3
  'ready', 4–12 'waiting'; `canStartMonitoring` true); `can't start early` (discovery running → false
  and `startMonitoring` returns `s`; no collector → false); `starting` (→ `status: 'live'`,
  `golive.started`, 1–3 'starting'; after 2 `advance` ticks 'running'; a third tick returns the same
  object); `machines joining after the start` (`addMachine` → 4–8 'starting', then 'running', 1–3
  stay 'running'); `the rebalance restarts moved collectors` (the fourth machine → each collector
  whose machine changed is 'starting', the others stay 'running'; the old keys are gone from
  `golive.collectors`); `a re-size restarts what changed` (a profile's interval changed after the
  start → collectors whose ranges changed start again); `machines before the start stay ready`
  (`addMachine` ×2 before starting → 1–12 'ready', and `advance` changes nothing).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/golive src/features/network-agent/logic/simulation 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** `advanceGoLive` returns `s` unless started; it adds each placed
  collector's key at 0, moves each below `STARTING_TICKS` up by 1, and drops keys no longer placed —
  the same object when nothing changes.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): start monitoring and bring collectors up`.

### Task 7: The plan's words

**Files:**
- Create: `src/features/network-agent/logic/planText.ts` (+ `planText.test.ts`)

**Interfaces:**
- Consumes: Tasks 2, 4, 5, 6; `formatCount` (`logic/targets.ts`).
- Produces (all from the state, no other numbers):
  - `planHeader(s)`: "9,870 devices · 12 SNMP collectors + flow + syslog · needs ~12 vCPU on 3
    machines" (singulars "1 SNMP collector", "1 machine"; "+ flow", "+ syslog" or nothing by step 2).
  - `sizingNotes(s): string[]`, five lines in this order: "At your current settings, one collector
    can poll about 1,030 devices."; "Each collector is filled to about 85% (up to about 875 devices),
    leaving room for devices that later discoveries find."; "Devices on the same subnet stay
    together on one collector, and several subnets can share one: Collector 4 polls 10.10.24.0/22
    (HQ) and 10.64.60.0/24 (4 stores)." (the first collector with two ranges; without one, the
    sentence ends after "one collector."); "10.10.0.0/20 (data center, 1,420 devices) is too big for
    one collector, so it's split into 10.10.0.0/21 and 10.10.8.0/21, 710 each." (unequal parts list
    their counts: "into 10.10.0.0/24 (255), …"; several splits, one sentence each; none: "No range is
    too big for one collector, so none is split."); "Doubling the polling interval would let one
    collector poll about 2,060 devices, so these devices would need 6 collectors instead of 12."
  - `rangeText(unit)`: "10.10.0.0/21 · part 1 of 2: too big for one collector", else the CIDR.
  - `STATUS_TEXT: Record<CollectorStatus, string>`: "Waiting for machine", "Ready", "Starting",
    "Running"; `FIRST_DATA = 'First data received'`.
  - `machineTitle(m)`: joined → its name; still needed → "Machine 2 · needs 4 vCPU / 8 GB";
    `machineSizeText(m)` "4 vCPU / 8 GB"; `machineLoadText(m)`: "3 collectors + flow and syslog
    listeners" / "5 collectors" / "1 collector" / "No collectors yet".
  - `FAILOVER_TITLE = 'Extra machine for failover (recommended)'`, `FAILOVER_TEXT = 'All machines
    share the work and take over for each other: if one fails, the others pick up its collectors.'`
  - `startLabel(s)`: "Start monitoring what fits now (2,280 devices)"; when every collector has a
    machine: "Start monitoring (9,870 devices)".

- [ ] **Step 1: Write the failing tests**: each function on the sample with one machine (the exact
  strings above); `singulars` (a narrower scan of one /26 → "1 SNMP collector" … "on 1 machine");
  `listeners off`; `no split` (every device at 120 s → the "none is split" sentence, and the polling
  line's numbers follow); `no shared collector`; `everything fits` (two `addMachine` → "Start
  monitoring (9,870 devices)"); `nothing monitored` (every device ignored → "0 devices · 0 SNMP
  collectors + flow + syslog · needs ~4 vCPU on 1 machine", and the split sentence's "none" form).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/planText 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command, then `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): describe the collector plan in words`.

**Phase wrap-up (controller):** no screen yet (07b builds step 6); record the plan's numbers in the
progress file.
