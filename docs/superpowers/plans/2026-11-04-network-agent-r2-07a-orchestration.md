# Network Agent r2 07a — Orchestration logic: roles, sizing, containers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The pure logic of the revision's orchestration model: what each role needs (sizing from
New Relic's per-core figures, one container per 1 vCPU / 1 GB machine), which machine gets which
role as machines join, each machine's one container and its share, the flow and syslog addresses,
and the texts step 6 shows. No screen changes (07b builds step 6 on it).

**Architecture:** New modules beside round 1's collector placement, which keeps running the
Overview until 08a: `logic/sizing.ts` (figures, needs, the provision table and sizing text),
`logic/roles.ts` (role settling, from phase 01's `MACHINE_ROLES`), `logic/joining.ts` (machines
joining, the join queue), `logic/containers.ts` (container status, start, shares, addresses) and
`logic/routing.ts` (what the flow and syslog diagrams draw). The SNMP role's machines are round 1's
collector plan (`collectorPlan(s).collectors`, one block per machine). The fleet slice from phase
01 gains `containers`. Round 1's `startMonitoring`/`advanceGoLive` keep working: the new start sets
`golive.started`, so round 1's tick still fills its own collectors for the old Overview.

**Tech Stack:** TypeScript, Vitest. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §3 (sizing figures,
machines and containers), §5 (terms, orchestration rules 1–6, flow and syslog), §6 step 6, §9
(machines, start now), §10 (Add a machine, Add every machine the plan needs, Raise flow volume).

## Global Constraints

- §3: "SNMP polling: 1 CPU core for every ~1,000 devices. Flow: 1 CPU core for every ~2,000 flow
  records per second. Syslog: 1 CPU core for every ~2,000 messages per second." "capacity is filled
  to about 85%". "a machine takes one core's worth at 85% fill: about **875 SNMP devices** …,
  **1,700 flow records a second**, or **1,700 syslog messages a second**." "**Every machine is 1
  vCPU / 1 GB**". "**One worker container per machine**, beside the agent itself."
- §5 rule 1: "SNMP devices ÷ ~875, flow records a second ÷ ~1,700, syslog messages a second ÷
  ~1,700, each rounded up. A role that's off needs no machines. Acme: 12 + 8 + 2, plus 1 failover
  machine: 23 machines." Rule 2: SNMP devices packed by capacity, subnets kept together (round 1's
  collector plan does this). Rule 3: "One flow machine holds the flow address and forwards each
  device's records … The same goes for syslog." Rule 4: "The control plane assigns roles as
  machines connect, in a fixed order: SNMP polling until it has enough machines, then flow, then
  syslog, then failover. The customer never picks a machine's role. When the plan changes, roles
  are re-assigned the same way." Rule 6: a role near capacity asks for one more machine, which
  "joins with the same command and gets that role."
- §6 step 6 table: "SNMP polling, 9,870 devices, ~875, 12; Flow, 12,000 records a second, ~1,700, 8
  (one holds the address); Syslog, 3,000 messages a second, ~1,700, 2 (one holds the address);
  Failover, stands in for any machine, nothing until needed, 1. Above it: "Provision 23 machines ·
  1 vCPU / 1 GB each"." Sizing text: "the per-core figures, the ~85% fill, one container per
  machine doing about one core's work, subnets kept together (and any subnet split), and what
  polling half as often would save in SNMP machines (12 → 6)." Diagrams: "Eight flow machines can be
  drawn as a group ("8 machines · ~1,500 records a second each"). A machine that would join only if
  volume grew is drawn dashed (syslog's third machine, "joins when volume passes ~3,400 messages a
  second")." Main action: "Start monitoring what fits now (710 devices)" while machines are missing,
  "Start monitoring (9,870 devices)" once every machine the plan needs is in. "The failover machine
  isn't needed to start."
- §9: machines `nyc-netagent-01` to `-23` in join order: `-01`–`-12` SNMP (`-01` takes
  `10.10.0.0/21`, 710 devices), `-13`–`-20` flow (~1,500 records a second each, `-13` holds
  **`10.20.0.21 UDP 9995`**), `-21`–`-22` syslog (~1,500 each, `-21` holds **`10.20.0.22 UDP
  514`**), `-23` failover. §10: Raise flow volume: "Measured flow grows from 12,000 to 15,000
  records a second, above what eight flow machines take (~13,600)."
- §11: "Sizing uses the volumes as entered".
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **Figures.** `MACHINE_SIZE = { vcpu: 1, memoryGb: 1 }`; `PER_CORE = { snmp: 1000, flow: 2000,
  syslog: 2000 }`; `FILL = 0.85` (reuse `logic/load.ts`'s). One machine takes: SNMP
  `Math.floor(capacityAtSettings(s) * FILL)` devices (875 at the defaults), flow 1,700 records a
  second, syslog 1,700 messages a second (`FLOW_PER_MACHINE`, `SYSLOG_PER_MACHINE`).
- **Loads.** SNMP: the monitored devices (`collectorPlan(s).devices`). Flow: `expectedVolumes(s).flow`
  (phase 04), or `RAISED_FLOW = 15000` while `fleet.flowRaised` and that is more; syslog:
  `expectedVolumes(s).syslog`. A role whose kind is off has no load and is left out of the table.
- **Needs.** `roleNeeds(s): Record<MachineRole, number>`: snmp = `collectorPlan(s).collectors.length`;
  flow and syslog = `Math.ceil(load / 1700)` (0 when off); failover = 1 when any other role needs a
  machine, else 0. Sizing reads the volumes as entered (and the raised flow), not what the Flow page
  drops.
- **Provision table** (`provisionRows(s)`, in role order): label "SNMP polling" / "Flow" / "Syslog"
  / "Failover"; load "9,870 devices", "12,000 records a second", "3,000 messages a second", "stands
  in for any machine"; takes "~875", "~1,700", "~1,700", "nothing until needed"; machines "12", "8
  (one holds the address)", "2 (one holds the address)", "1" (a role of one machine: "1 (holds the
  address)"). `provisionHeader(s)`: "Provision 23 machines · 1 vCPU / 1 GB each" ("1 machine" for
  one). Before discovery is done there is no table: `provisionRows` is `[]`.
- **Sizing text** (`sizingText(s): string[]`): "New Relic's figures per CPU core: about 1,000 SNMP
  devices, 2,000 flow records a second or 2,000 syslog messages a second." · "Machines are filled to
  about 85%, so one 1 vCPU / 1 GB machine takes about 875 SNMP devices, 1,700 flow records a second
  or 1,700 syslog messages a second." · "Each machine runs one container, which does about one
  core's work." · "Devices on the same subnet stay on one machine." plus, for each split, "<cidr> is
  split in <n> because it's too big for one machine." · "Polling half as often would need 6 SNMP
  machines instead of 12." (from `collectorPlan(s).whatIf`; left out when it saves none).
- **Roles** (`settleRoles(s)`): from `fleet.roles`, drop names that are not machines; for SNMP, flow
  and syslog in that order, keep the first `need` slots and release the rest; then fill each role's
  missing slots, lowest slot first and roles in that order, from (1) released machines, (2) failover
  machines beyond the first, (3) connected machines with no role, each in join order; whatever is
  left joins the failover list. The first failover machine is never taken to fill a gap: a gap waits
  for a new machine (§5 rule 6). An offline machine keeps its slot. Nothing happens before the first
  discovery is done (needs aren't known). Returns the same state when nothing moves.
- **Joining.** Names: `<prefix>-netagent-NN` in join order, prefix `nyc` for `setup-1`, `lab` for
  `setup-2`, `s<N>` otherwise. `joinMachine(s)` adds the next machine (1 vCPU / 1 GB, the first
  machine's Docker version, connected, on the offered version if an upgrade is on offer
  (`upgradeOnJoin`)) and settles roles; it does nothing before the first machine has connected.
  `addEveryMachine(s)` sets `fleet.joining` to what the plan still needs, failover included;
  `advanceJoining(s)` joins one machine per tick while `joining` > 0.
- **Containers.** `fleet.containers: Record<string, number>`, keyed `<role>-<slot>@<machine>`, ticks
  since it started (0 up to `CONTAINER_START_TICKS = 6`), only after the start. Status per machine:
  `waiting` (no role, or offline), `ready` (a role, monitoring not started), `starting`, `running`;
  a failover machine is `standby`. A container whose key changes starts again.
- **Shares.** SNMP slot k takes collector k of the plan (its devices and ranges); flow and syslog
  machines each take `load / need` (1,500 for Acme), whatever has connected; what has no machine
  yet waits. `fitsNow(s)`: the devices of connected SNMP machines (710 with only `-01`).
- **Start.** `canStartRoles(s)`: not started, discovery done, and `fitsNow(s) > 0` or an address
  holder connected. `startRoles(s)`: takes the step 2 answers as round 1's start does
  (`takeUnscannedAnswers`), sets status `live`, `golive.started`, `golive.baseline`, and a container
  entry at 0 for each machine with a role. `startRolesLabel(s)`: "Start monitoring what fits now (710
  devices)" while a non-failover slot has no connected machine, else "Start monitoring (9,870
  devices)". `advanceContainers(s)` adds and counts entries after the start.
- **Addresses.** Flow `10.20.0.21 UDP 9995` on `roles.flow[0]`, syslog `10.20.0.22 UDP 514` on
  `roles.syslog[0]` (`setup-1`; other setups take `10.20.<N-1>.21` / `.22`). `addresses(s)` gives,
  for each kind that is on, the address, its holder (or null) and whether it is live (holder
  connected).
- **Diagrams** (`routing(s, kind)`): the total ("12,000 records a second"), the address and holder,
  the machines with their share, grouped as "8 machines · ~1,500 records a second each" when more
  than 3, and one dashed next machine "joins when volume passes ~3,400 messages a second" (need ×
  1,700).
- **Tick order.** `advance` gains `advanceJoining`, then `settleRoles`, then `advanceContainers`,
  after round 1's steps.

## Review Focus

- 23 machines joined in order on the Acme sample → `-01`–`-12` SNMP (`-01` 710 devices), `-13`–`-20`
  flow (`-13` holds the flow address), `-21`–`-22` syslog (`-21` holds the syslog address), `-23`
  failover (Task 6).
- Polling slowed so SNMP needs 6, then back to 60 s → the released machines become failover
  machines, then return to their SNMP slots; `-23` stays the failover machine (Task 2).
- Flow raised to 15,000 → flow needs 9; no machine moves; the next machine to join is the ninth flow
  machine (Tasks 2, 3).
- Flow turned off after machines joined → the flow machines are released and become failover
  machines; nothing holds the flow address (Tasks 2, 5).
- `-01` connected before discovery is done → no role until discovery ends, then SNMP slot 0
  (Task 2).

---

### Task 1: Sizing

**Files:**
- Create: `src/features/network-agent/logic/sizing.ts` (+ `sizing.test.ts`)

**Interfaces:**
- Consumes: `collectorPlan`, `capacityAtSettings`, `FILL`; phase 04's `expectedVolumes`; the fleet
  slice (`flowRaised`); `formatCount`.
- Produces: `MACHINE_SIZE`, `PER_CORE`, `FLOW_PER_MACHINE = 1700`, `SYSLOG_PER_MACHINE = 1700`,
  `RAISED_FLOW = 15000`; `snmpPerMachine(s): number`; `roleLoads(s): { snmp: number; flow: number
  | null; syslog: number | null }`; `roleNeeds(s): Record<MachineRole, number>`; `totalNeeded(s):
  number`; `provisionRows(s): ProvisionRow[]` (`{ role; label; load; takes; machines }`, all text
  but `role`); `provisionHeader(s): string`; `sizingText(s): string[]`.

- [ ] **Step 1: Write the failing tests** on the filled, discovered sample: `Acme needs 12 + 8 + 2 +
  1` (`roleNeeds`, `totalNeeded` 23); `the provision table reads as the spec's` (the four rows'
  texts in Decisions); `the header asks for 23 machines of 1 vCPU / 1 GB`; `the sizing text names
  the figures, the fill, one container, subnets and the half-polling saving` (includes "Polling half
  as often would need 6 SNMP machines instead of 12."); `a role that is off is left out` (syslog off
  → no Syslog row, failover still 1); `raised flow needs nine flow machines`; `nothing to provision
  before discovery is done`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/sizing.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): size the plan by role`.

### Task 2: Settling roles

**Files:**
- Modify: `src/features/network-agent/logic/roles.ts` (+ test), `types.ts` (`FleetState.containers`),
  `data/initialState.ts`, `data/normalizeFleet.ts` (+ store test for `containers`)

**Interfaces:**
- Consumes: Task 1's `roleNeeds`.
- Produces: `settleRoles(s): NetworkAgentState`; `roleOf(s, name): { role: MachineRole; slot:
  number } | null`; `FleetState.containers: Record<string, number>`.

- [ ] **Step 1: Write the failing tests:** `machines that join take roles in order` (machines added
  one by one with roles settled after each → the §9 roles); `a role's surplus becomes failover and
  comes back` (the 12 → 6 → 12 case of the Review Focus); `the first failover machine never fills a
  gap` (raised flow: flow keeps 8, `-23` stays failover); `a machine with no role fills the first
  gap` (`-24` joins → flow slot 8); `an offline machine keeps its slot`; `nothing settles before
  discovery is done`; `a settled state settles to itself` (same object); normalizer `repairs
  containers` (non-numbers and negatives dropped).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/roles.test.ts src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the Decisions' rule.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): give each machine one role, in order`.

### Task 3: Machines joining

**Files:**
- Create: `src/features/network-agent/logic/joining.ts` (+ `joining.test.ts`)

**Interfaces:**
- Consumes: Tasks 1–2; `upgradeOnJoin` (`logic/machines.ts`); `FIRST_MACHINE`'s Docker version.
- Produces: `machineName(s, n: number): string`; `joinMachine(s): NetworkAgentState`;
  `addEveryMachine(s): NetworkAgentState`; `advanceJoining(s): NetworkAgentState`.

- [ ] **Step 1: Write the failing tests:** `the next machine is named by join order` (`nyc-netagent-02`
  after `-01`; `setup-2` → `lab-netagent-01`; `setup-3` → `s3-netagent-01`); `a joining machine is 1
  vCPU / 1 GB and gets its role at once`; `nothing joins before the first machine has connected`;
  `Add every machine queues what the plan still needs` (sample with `-01` → `joining` 22; with 23 →
  0); `the queue joins one machine per tick` (22 ticks → 23 machines, the §9 roles); `a machine that
  joins during an offered upgrade joins on the new version`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/joining.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** No cap on the number of machines (round 1's `MAX_MACHINES` stays with
  round 1's `addMachine` until 08a).
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): machines join with the same command`.

### Task 4: Containers, shares and the start

**Files:**
- Create: `src/features/network-agent/logic/containers.ts` (+ `containers.test.ts`)

**Interfaces:**
- Consumes: Tasks 1–3; `takeUnscannedAnswers` (`logic/discovery.ts`); `collectorPlan`.
- Produces: `CONTAINER_START_TICKS = 6`; `containerKey(role, slot, machine): string`;
  `ContainerStatus = 'waiting' | 'ready' | 'starting' | 'running' | 'standby'`;
  `containerStatus(s, name): ContainerStatus`; `machineShare(s, name): MachineShare | null`
  (`{ role; slot; devices?; ranges?; perSecond?; text }`, text "710 devices" / "1,500 records a
  second" / "1,500 messages a second" / "none; stands in for any machine"); `fitsNow(s): number`;
  `canStartRoles(s): boolean`; `startRoles(s): NetworkAgentState`; `startRolesLabel(s): string`;
  `advanceContainers(s): NetworkAgentState`.

- [ ] **Step 1: Write the failing tests:** `only -01 connected fits 710 devices` (label "Start
  monitoring what fits now (710 devices)"); `with every machine the plan needs the label counts them
  all` ("Start monitoring (9,870 devices)", failover not needed for it); `the start sets live and
  starts each machine with a role` (entries at 0; round 1's `golive.started` true so its tick still
  runs); `containers run after CONTAINER_START_TICKS ticks`; `a machine that joins after the start
  starts on its own`; `a container whose slot changes starts again`; `shares follow the plan` (`-01`
  "710 devices" with its ranges, `-13` "1,500 records a second", `-23` standby); `the start is off
  before discovery is done or with nothing that fits`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/containers.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): one container per machine, started as roles are given`.

### Task 5: Addresses and the diagrams' data

**Files:**
- Create: `src/features/network-agent/logic/routing.ts` (+ `routing.test.ts`)

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: `addresses(s): { flow: AddressInfo | null; syslog: AddressInfo | null }` (`AddressInfo
  = { address: string; holder: string | null; live: boolean }`); `routing(s, kind: 'flow' |
  'syslog'): Routing | null` (`{ total: string; address: AddressInfo; machines: RoutedMachine[];
  group: string | null; next: string }`).

- [ ] **Step 1: Write the failing tests:** `the flow address is on the first flow machine`
  (`10.20.0.21 UDP 9995` on `-13`, live once `-13` connects; before, holder null); `the syslog address
  is on the first syslog machine` (`10.20.0.22 UDP 514` on `-21`); `eight flow machines are drawn as
  a group` ("8 machines · ~1,500 records a second each"); `the next machine is dashed with the volume
  it joins at` (syslog "joins when volume passes ~3,400 messages a second"; flow "~13,600 records a
  second"); `a kind that is off has no address and no diagram`; `another setup's addresses` (`setup-2`
  → `10.20.1.21 UDP 9995`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/routing.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): one address per kind of data`.

### Task 6: The tick, and the whole Acme fleet

**Files:**
- Modify: `src/features/network-agent/logic/simulation.ts` (+ `simulation.test.ts`)

**Interfaces:**
- Consumes: `advanceJoining`, `settleRoles`, `advanceContainers`.

- [ ] **Step 1: Write the failing tests:** `the tick joins queued machines, settles roles and starts
  containers` (sample with `-01`, `addEveryMachine`, ticks until `joining` is 0 → 23 machines with the
  §9 roles and addresses; after `startRoles` and `CONTAINER_START_TICKS` ticks every container
  runs); `an idle setup's tick still returns the same state`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/simulation.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the Decisions' tick order.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS, then `npm run build 2>&1 | tail -n 40`.
- [ ] **Step 5: Commit** `feat(network-agent): the orchestration runs on the ticker`.

## Phase end

`npm test` and `npm run build` (each `| tail -n 40`). No screen uses the new logic yet; the app
still runs round 1's step 6 and Overview (check one go live in the running app). Commit; update the
progress file.
