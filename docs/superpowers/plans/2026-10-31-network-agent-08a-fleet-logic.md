# Network Agent 08a — The live fleet: machines, collectors, listeners, problems, capacity, upgrades Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The logic behind the Overview's fleet view once monitoring has started (step 7): machine,
collector and listener rows with their numbers, problems labeled as a device/network issue or an
agent/machine issue, capacity alerts with the effect of polling less often, and rolling upgrades
from 2.4.0 to 2.4.1 offered from the Demo panel.

**Architecture:** Pure functions over the state and 07a's plan (`collectorPlan`, `placement`,
`collectorStatuses`). One saved slice, `NetworkAgentState.upgrade`, holds the upgrade's progress;
every number shown is worked out from the plan, deterministically (no randomness, no clock). A
machine that is upgrading holds no collectors while it does, so `placement` gains the idea of an
available machine, which phase 09 reuses for a failed one. `advance()` ticks the upgrade. Phase 08c
builds the screens.

**Tech Stack:** React 18, TypeScript, Vitest. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §5 step 7
("Fleet view", "Capacity alerts", "Upgrades"), §4 orchestrator rules 4 and 6, §9 (flow 37 senders,
syslog 120 senders), §10 (Demo: offer an upgrade). Earlier plans: 07a (plan, machines, go live).

## Global Constraints

- §5 step 7 "Fleet view": "Machines: status, version, CPU, memory, disk and network I/O, collector
  count." "Collectors: ranges, devices, poll success rate, timeouts, average response time, last
  poll." "Listeners: flow per second, syslog messages per second." "Problems are labeled as either a
  device/network issue or an agent/machine issue."
- "**Capacity alerts**, e.g. "Machine 2 is at 92% planned load", with options: add a machine, or
  poll less often (showing the effect)." "**Upgrades.** "Network Agent 2.4.1 is available" →
  Upgrade all, or per machine, shown as a rolling upgrade."
- §4 rule 6: "All machines share the work (active-active …). If one fails, the others take over its
  collectors automatically." §9: flow 37 senders, syslog 120 senders. §10: "offer an upgrade".
- Deterministic: the same state always gives the same numbers; the save keeps only the upgrade's
  progress. Normalizers repair field by field.
- Same agent rules: no Write/Edit over ~80 lines; ≤200 lines per Read; never Read
  `docs/reference/selector.html` or `public/profile-editor/*`; `tail -n 40` on output.

## Decisions (mine, where the spec is silent)

- **Versions.** Machines run `AGENT_VERSION = '2.4.0'`; the Demo's "Offer an upgrade" makes
  `UPGRADE_VERSION = '2.4.1'` available. "Upgrade all" queues every joined machine not on 2.4.1 in
  join order; a machine's own "Upgrade" queues it. One machine upgrades at a time, for
  `UPGRADE_TICKS = 4` ticks, then runs 2.4.1 and the next in the queue starts: the rolling upgrade.
- **Availability.** A machine that is upgrading is unavailable. `placement` first places as 07a
  does over every joined machine; then each unavailable machine's collectors move, in collector
  order, onto the available machines with room (join order, each up to what it holds), and the rest
  wait. Every other collector stays where it was, and when the machine is back its collectors
  return (07a's keys restart a collector that moved). So with three machines (3 / 5 / 4) an
  upgrading `nyc-netagent-02` sends Collector 4 to `-03` and Collectors 5–8 wait; with four (3 / 3 /
  3 / 3) its three go to `-03` (4, 5) and `-04` (6) and nothing waits. `needed`, the dashed cards
  and the failover card count every joined machine. Phase 09 makes a failed machine unavailable too.
- **Machine rows.** Status "Online" / "Upgrading to 2.4.1"; version; CPU = round(80 × vCPU share);
  memory = round(90 × memory share); disk = 18 + 2 × collectors, in %; network in = (devices polled
  × 0.8 + flows/s × 0.1 + syslog/s × 0.3) kB/s on the machine with the listeners, (devices × 0.8)
  elsewhere, shown in MB/s to one decimal, out = 15% of in; collector count. The shares are 07a's
  (collectors × 0.75 vCPU / 1.5 GB, plus the listeners on the first machine). Sample, three
  machines: `nyc-netagent-01` 70% CPU, 73% memory, 24% disk, 3 collectors; `-02` 75%, 84%, 28%, 5;
  `-03` 60%, 68%, 26%, 4.
- **Collector rows.** Ranges and devices from the plan; machine from `placement`; every collector
  answers at 18 ms with no timeouts and a 100.0% poll success rate, except the one polling the store
  `10.64.21.0/26`: 6 of its devices don't answer → 6 timeouts, success = (devices − 6) ÷ devices to
  one decimal, 41 ms. Last poll = "N s ago", N = 5 + (collector number × 7) mod 50. Only running
  collectors have numbers; others show their 07a status and "—".
- **Listeners.** Flow (when step 2 has it on): 37 senders × 120 = 4,440 flows/s; syslog: 120 senders
  × 2 = 240 messages/s.
- **Problems.** Device/network: "6 devices in 10.64.21.0/26 aren't answering polls." (while that
  collector runs). Agent/machine: "N collectors are waiting for a machine." while any collector is
  waiting after the start; "<machine> is upgrading; its collectors run on other machines." while one
  upgrades. Phase 09 adds failures.
- **Capacity alerts.** Each joined machine at or above 90% planned load: "nyc-netagent-02 is at 94%
  planned load", with the effect of polling less often: "Polling half as often would need 6
  collectors and bring nyc-netagent-02 to about 38%." (07a's `whatIf` collectors, shared over the
  same machines). The options themselves are screens (08c).

## Review Focus

- An upgrade while machines join or monitoring re-sizes → the queue keeps its order, a machine that
  joins mid-upgrade isn't queued by an earlier "Upgrade all", and nothing upgrades twice (Task 3).
- Upgrading the only machine (no room elsewhere) → its collectors wait, the problem says so, and
  they come back when it's done (Tasks 2, 3, 5).
- Flow or syslog off in step 2 → no listener row for it and the first machine's numbers drop the
  listener share (Task 4).
- Rows before monitoring started or with no collectors → empty lists, no alert, no crash (Tasks 4, 5).
- A save from before this phase (no `upgrade`) or a damaged one → loads as not offered; names that
  aren't joined machines are ignored by the logic (Tasks 1, 3).

---
### Task 1: The saved upgrade state

**Files:**
- Modify: `src/features/network-agent/types.ts` (`UpgradeState`, `NetworkAgentState.upgrade`),
  `data/networkAgentStore.ts` (initial `{ offered: false, queue: [], current: null, ticks: 0, done: [] }`),
  `data/normalize.ts`
- Create: `data/normalizeUpgrade.ts`; `logic/upgrade.ts` holding only the constants for now:
  `AGENT_VERSION = '2.4.0'`, `UPGRADE_VERSION = '2.4.1'`, `UPGRADE_TICKS = 4`
- Test: `data/networkAgentStore.test.ts` (use `test.each` for input tables)

**Interfaces:**
- Produces: `UpgradeState { offered: boolean; queue: string[]; current: string | null; ticks:
  number; done: string[] }` — `queue` machines waiting, in order; `current` the one upgrading;
  `ticks` its ticks so far (0 to `UPGRADE_TICKS - 1`); `done` machines on 2.4.1.
  `normalizeUpgrade(saved: unknown, initial: UpgradeState): UpgradeState`.

- [ ] **Step 1: Write the failing tests**: `a save without upgrade loads as not offered`; `fields are
  repaired one by one` (bad `offered` → false with a good queue kept; non-string or empty names
  dropped; duplicates kept once); `a name is in one place only` (a name in `done` is dropped from
  `queue` and `current`; `current` also in `queue` → dropped from the queue); `ticks are capped`
  (`ticks` 9 → 3; with no `current` → 0); `nothing is under way before the offer` (`offered: false`
  → `queue: []`, `current: null`, `ticks: 0`, `done` kept); `Reset empties it`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** in the style of `normalizeGoLive.ts` (07a).
- [ ] **Step 4: Run** the same command → PASS; then `npm test 2>&1 | tail -n 40` (hand-built states
  may need `upgrade`) and `npm run build 2>&1 | tail -n 40`.
- [ ] **Step 5: Commit** `feat(network-agent): save an upgrade's progress`.

### Task 2: Machines that can't run collectors right now

**Files:**
- Modify: `src/features/network-agent/logic/machines.ts` (+ `machines.test.ts`)

**Interfaces:**
- Consumes: 07a's `placement`, `collectorsHeld`; Task 1's `UpgradeState`.
- Produces: `isMachineAvailable(s, name): boolean` (false while `s.upgrade.current === name`; phase 09
  adds failures here); `placement(s)` as in Decisions ("Availability"); `Placement` gains `moved:
  Record<string, { from: string; to: string | null }>` (each collector of an unavailable machine:
  where it went, null while it waits).

- [ ] **Step 1: Write the failing tests**: `an upgrading machine's collectors move` (three machines,
  `-02` upgrading → collector-4 on `-03`, collector-5…8 `machineOf` null, `moved['collector-4']` `{
  from: 'nyc-netagent-02', to: 'nyc-netagent-03' }`; the others where they were); `with failover
  room nothing waits` (four machines → collector-4, -5 on `-03`, -6 on `-04`); `they come back`
  (upgrade over → the 07a placement again, `moved` empty); `needed and the cards count every joined
  machine` (`needed` 3 and no dashed card while `-02` upgrades); `the only machine` (one machine
  upgrading → every collector waits, `startNow` 0).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/machines 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command, then `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): move collectors off a machine that is busy`.

### Task 3: The rolling upgrade

**Files:**
- Modify: `src/features/network-agent/logic/upgrade.ts` (+ `upgrade.test.ts`), `logic/simulation.ts`
  (+ `simulation.test.ts`)

**Interfaces:**
- Consumes: Task 1; `s.machines`.
- Produces: `offerUpgrade(s)` (Demo; same `s` once offered or before monitoring started);
  `upgradeAll(s)` (queues every joined machine not done, not current, not queued, in join order;
  starts the first when none is current); `upgradeMachine(s, name)` (the same for one machine);
  `advanceUpgrade(s)` (current's ticks + 1; at `UPGRADE_TICKS` it joins `done` and the next queued
  starts at 0; same `s` when nothing upgrades), chained last in `advance()`;
  `machineVersion(s, name): string`; `machineUpgradeStatus(s, name): 'current' | 'upgrading' |
  'queued' | 'available'` (`available` = offered, not done, not queued).

- [ ] **Step 1: Write the failing tests**: `offering` (before the start → same `s`; after → offered,
  every machine 'available', version 2.4.0); `upgrade all is rolling` (three machines → `-01`
  upgrading, `-02`, `-03` queued; 4 ticks → `-01` on 2.4.1, `-02` upgrading; 12 ticks → all done, a
  further tick returns the same object); `one machine` (`upgradeMachine('-03')` → only it);
  `nothing twice` (`upgradeAll` while one upgrades doesn't re-queue it or the done ones); `a machine
  joining mid-upgrade` (not queued until "Upgrade all" again; 'available'); `unknown names` (a saved
  queue name that isn't a joined machine is skipped when its turn comes).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/upgrade src/features/network-agent/logic/simulation 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): roll an upgrade across the machines`.

### Task 4: The fleet's rows

**Files:**
- Create: `src/features/network-agent/logic/fleet.ts` (+ `fleet.test.ts`)

**Interfaces:**
- Consumes: 07a `collectorPlan`, `placement` (with Task 2), `collectorStatuses`, `listenerSize`,
  `COLLECTOR_SIZE`; Task 3 `machineVersion`; `s.machines`, `s.monitor`; `formatCount`.
- Produces (all memoized per state, all `[]` before monitoring started):
  - `interface MachineRow { name; status: 'Online' | 'Upgrading to 2.4.1'; version; cpu: number;
    memory: number; disk: number; networkIn: string; networkOut: string; collectors: number }`
    (percentages as whole numbers; network as "2.3 MB/s"); `machineRows(s)`, joined machines in
    join order.
  - `interface CollectorRow { id; name; ranges: string[]; devices: number; machine: string | null;
    status: CollectorStatus; successRate: string | null; timeouts: number | null; responseMs: number
    | null; lastPoll: string | null }` ("99.3%", "12 s ago"; null unless running); `collectorRows(s)`.
  - `interface ListenerRow { kind: 'flow' | 'syslog'; label: string; rate: string }` ("Flow",
    "4,440 flows/s"; "Syslog", "240 messages/s"); `listenerRows(s)`, only those step 2 has on.
  - `PROBLEM_RANGE = '10.64.21.0/26'`, `PROBLEM_DEVICES = 6`.

- [ ] **Step 1: Write the failing tests** (sample, monitoring started, three machines, ticked to
  running): `machine rows` (the three rows' numbers in Decisions; network on `-01` "2.3 MB/s" in,
  "0.4 MB/s" out; `-02` "3.4 MB/s" in, "0.5 MB/s" out); `collector rows` (12; every
  one but collector 10 "100.0%", 0 timeouts, 18 ms; collector 10 (`10.64.20.0/22`, 830) "99.3%", 6,
  41 ms; last poll of collector 1 "12 s ago"); `not running yet` (before the start → `[]`; a waiting
  collector after it → status 'waiting' and nulls); `listener rows` (both; flow off → syslog only;
  both off → `[]`); `an upgrading machine` (`-02` upgrading → its row "Upgrading to 2.4.1", 0
  collectors, and its moved collectors on `-03`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/fleet 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): work out the fleet's machine, collector and listener rows`.

### Task 5: Problems, capacity alerts and the left-for-later reminder

**Files:**
- Create: `src/features/network-agent/logic/fleetAlerts.ts` (+ `fleetAlerts.test.ts`)

**Interfaces:**
- Consumes: Task 4; 07a `collectorPlan().whatIf`, `placement`; `s.review.deferred`.
- Produces: `interface Problem { kind: 'device' | 'agent'; label: 'Device or network issue' |
  'Agent or machine issue'; text: string }`; `problems(s): Problem[]` (Decisions, device ones
  first); `interface CapacityAlert { machine: string; text: string; effect: string }`;
  `CAPACITY_ALERT_AT = 90`; `capacityAlerts(s): CapacityAlert[]`; `deferredReminder(s): string |
  null` ("You left Review and customize for later. Your devices are monitored with the defaults until
  you review them." while `review.deferred` and monitoring has started).

- [ ] **Step 1: Write the failing tests**: `problems` (running sample → the device problem only;
  before machines 2 and 3 join → also "9 collectors are waiting for a machine."; `-02` upgrading
  with three machines → the waiting line and "nyc-netagent-02 is upgrading; its collectors run on
  other machines."); `capacity` (three machines → one alert, "nyc-netagent-02 is at 94% planned
  load", effect "Polling half as often would need 6 collectors and bring nyc-netagent-02 to about
  38%."; four machines → none); `the reminder` (deferred and started → the text; not deferred, or
  not started → null).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/fleetAlerts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command, then `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): label problems and warn about capacity`.

**Phase wrap-up (controller):** no screen yet (08c builds the Overview); record the numbers.
