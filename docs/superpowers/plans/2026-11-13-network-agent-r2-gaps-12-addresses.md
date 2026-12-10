# Revision 2 additions, phase 12: An address per flow and syslog machine — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each flow and syslog machine receives at an address of its own, by the slot it holds,
and every screen, banner and note says so; the failover machine takes over a failed machine's
address, a machine added for growth gets the next slot's, and flow and syslog capacity alerts name
the machines near what one machine takes.

**Architecture:** The rule and the per-slot list in `logic/routing.ts`, the holders in
`logic/containers.ts`; `logic/failover.ts`, `machineRows.ts`, `roleCapacity.ts` and `sizing.ts`
read them; the screens lay out what the logic says; note text in `notes/`. Paths are under
`src/features/network-agent/`. **Tech Stack:** React 18, TypeScript, Vitest with Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md`: the "Updated
2026-11-30" note; §1 (sharding); §2 anti-goals; §5 Terms (Address), rules 3, 5, 6, "Flow and
syslog"; §6 step 2 (Flow and syslog), step 6 (diagrams, machine cards, engineering note); §7
Overview (Flow and syslog, Capacity alerts, Recovering from a failure); §9 Machines; §10 Raise flow
volume; §12 items 1, 2, 5, 7, 10. Wireframes `6-go-live.svg`, `7-overview.svg`. **Index:**
`2026-11-13-network-agent-r2-gaps-00-index.md` (the Addresses constraint, "Roles and addresses").

**Branch and lane:** `network-agent-r2-fleet` in worktree
`~/.superpowers/scratch/onboarding/network-agent-r2/worktrees/nm`, from `c350e80` (08a Task 13).
It runs after 08a Task 13 and before 08a Task 7, one task at a time except where a task says
"parallel with" (side worktrees branched from the lane, merged back in task order), and merges
with 08a. **Progress:** `2026-11-13-network-agent-r2-gaps.progress.md` and the lane's ledger, main's
`.superpowers/sdd/2026-11-04-network-agent-r2-08a-running-fleet/progress.md`. **Scratch folder:**
`~/.superpowers/scratch/onboarding/network-agent-r2-gaps/`.

**Every task** runs its failing tests first, then `npx vitest run --minWorkers=1 --maxWorkers=2
<files> 2>&1 | tail -n 40` (FAIL, then PASS after the change), then the full suite (the same
command without files) and `npx tsc -b 2>&1 | tail -n 40`, clean, and commits with the message
given, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Values

| What | Value |
|---|---|
| The rule (`addressIp`) | setup: `10.20.<r>.<h>`; a cluster's (06 uses it): `10.<30 + r>.<seq>.<h>`; `r` = `(setupIdNumber(s.id) ?? 1) − 1` |
| `h` | traps 23 (any slot); flow `31 + i`, syslog `41 + i` for slot `i` < 10; from slot 10 the setup's go on in a block per kind, flow `10.22.<r>.<i − 9>` and syslog `10.23.<r>.<i − 9>` (ruled after Task 2's review) |
| Ports (`ADDRESS_PORTS`) | flow 9995 (`FLOW_PORT`), syslog 514 (`SYSLOG_PORT`), traps 162 (new `TRAPS_PORT`), all UDP |
| An address as text | `<ip> UDP <port>`: "10.20.0.31 UDP 9995" |
| Acme, every machine in | flow `-13`…`-20` at `10.20.0.31`…`10.20.0.38`; syslog `-21`, `-22` at `10.20.0.41`, `10.20.0.42` |
| `-13` fails | `-23` holds `10.20.0.31` (flow slot 0); `-14`…`-20` keep `.32`…`.38` |
| Raise flow, a machine joins | `-24`, flow slot 8, `10.20.0.39`; "9 machines · ~1,667 records a second each" |
| A second setup | `10.20.1.31`…, `10.20.1.41`… |
| `addressSpan` | "10.20.0.31 to 10.20.0.38 UDP 9995"; one address: "10.20.0.41 UDP 514"; runs of consecutive hosts joined by ", ": "10.20.0.31 to 10.20.0.40, 10.22.0.1 to 10.22.0.2 UDP 9995" |
| Card line (each flow and syslog machine) | "holds 10.20.0.31 UDP 9995" |
| Machines table role | "Flow · holds 10.20.0.31 UDP 9995", "Syslog · holds 10.20.0.41 UDP 514" |
| Provision table, Machines | the count alone: "8", "2" ("9" raised); "(one holds the address)" goes |
| Step 2's line | "You'll get the addresses to send to as the machines connect, in step 6." |
| Takeover banner | "nyc-netagent-13 stopped responding. nyc-netagent-23 took over its flow processing (1,500 records a second) and its flow address 10.20.0.31, restored from your saved setup (version <n>, saved <when>). No re-discovery needed." |
| Waiting banner | "nyc-netagent-13 stopped responding. Its flow processing (1,500 records a second) and its flow address 10.20.0.31 wait for a replacement." (SNMP as now: "… Its SNMP polling (710 devices) waits for a replacement.") |
| `replacementTakes` | "it joins as the new failover machine." / "it takes over the flow processing (1,500 records a second) waiting for it, with the flow address 10.20.0.31." / "it takes over the SNMP polling (710 devices) waiting for it." |
| Diagram, devices box | "Your devices" over "each device sends to one flow machine's address" (syslog: "…one syslog machine's address") |
| Diagram, a machine's box | "nyc-netagent-21 · 1 container · ~1,500 messages a second" over "10.20.0.41 UDP 514" |
| Diagram, group box | "8 machines · ~1,500 records a second each" over "10.20.0.31 to 10.20.0.38 UDP 9995" |
| Diagram, lists | machines `aria-label` "Flow machines" / "Syslog machines"; addresses `aria-label` "Flow addresses" / "Syslog addresses" |
| Address list's lead | "Point each device at one of these addresses. Spread the devices so no machine gets more than it can take." |
| Address list item | "10.20.0.31 UDP 9995", "on nyc-netagent-13", button "Copy 10.20.0.31" (copies "10.20.0.31 UDP 9995"); down: "on nyc-netagent-13 · offline", no button |
| Tip (once any address is live) | "Tip: give each address a DNS name or a virtual IP, so devices never need re-pointing." |
| Capacity, `nearText` | "nyc-netagent-13, nyc-netagent-14, nyc-netagent-15, nyc-netagent-16, nyc-netagent-17, nyc-netagent-18, nyc-netagent-19 and nyc-netagent-20 are each at 94% of what one machine takes. Point some of their devices at the machine you add, once it connects." One machine: "nyc-netagent-21 is at 90% of what one machine takes. Point some of its devices at the machine you add, once it connects." |
| Flow tab line | "Flow from 37 devices arrives at 8 flow machines: 10.20.0.31 to 10.20.0.38 UDP 9995"; one: "… at 1 flow machine: 10.20.0.31 UDP 9995"; no flow machine yet: "Flow from 37 devices" |
| Engineering note title | `goLiveEndpoints`: "An address per flow and syslog machine" |

## Decisions (mine, each with why)

- **An address belongs to its slot and shows once a machine holds it:** `addresses(s)` lists the
  slots held within the plan's need (the first `roleNeeds(s)[kind]` names of the role), in slot
  order, so a mistyped volume needing thousands of machines lists only the machines that joined.
- **The takeover keeps the slot** (08a's `takeOver` swaps by slot), so the address follows it and no
  other moves; growth takes the next slot. Standing in for an upgrade moves no address (08a Task
  6's ruling).
- **Copy lives in the diagram's address list; cards show the address as text,** as 07b built it:
  one Copy per address, cards compact for 23, "Copy <ip>" to keep ten apart. A holder that is down
  keeps its address, offline, with no Copy.
- **The Machines cell is the count alone,** as §6 step 6's example ("8", "2").
- **The waiting banner names the address too** (my call; §7 names it for a takeover): it waits with
  its slot. **`replacementTakes`** replaces round 1's "it takes over the collectors…", wrong on
  the roles.
- **Capacity naming is logic here (Task 6), shown by 08a Task 7.** "Near" is 90% or more of one core
  (`takesOne`), the figure of the role alert and the rows' Load: raised flow puts the eight at 94%
  and names them; the ninth brings them to 83% and the alert goes. Connected slot holders only.
- **Round 1's one-address leftovers go with their last reader:** `listeners()` with the Flow tab's
  line (Task 7), `listenerNote` and `LISTENER_IP` with RecoveryPanel's (08a Task 7),
  `listenersDown` with `needsAttention`'s rewrite (08a Task 12).
- **Until Task 4 the diagram keeps its one address box** (`Routing.address`, slot 0's), so Tasks
  1–3 stay small; `routing()`'s shape changes with the component that draws it.

## Review Focus

1. `-13` fails → `-23` holds `10.20.0.31`, the others keep theirs, the banner names it (Task 2);
   with no free failover machine the address waits with its slot, and the banner says so (Task 3).
2. Raise flow, then a machine joins → `-24` at `10.20.0.39`, listed ninth (Tasks 2, 4); the alert
   names the eight before and is gone after (Task 6).
3. A second setup is `10.20.1.x`, a cluster `10.30.<seq>.x` (Task 1); the start needs only one flow
   or syslog machine in, whatever its slot (Task 2); nothing says one address per kind,
   forwarding or `10.20.0.15` (Tasks 4, 5, 7, 8).

---

### Task 1: The address rule (one address per kind still, at the new numbers)

**Files:**
- Modify: `logic/routing.ts`, `data/sampleData.ts` (`TRAPS_PORT`)
- Test: `logic/routing.test.ts`; the values only in `logic/failover.test.ts`,
  `logic/simulation.test.ts`, `logic/machineRows.test.ts`, `overview/FleetMachinesTable.test.tsx`,
  `golive/RoleMachineCards.test.tsx`, `golive/RoutingDiagram.test.tsx`, `setup/StepGoLive.test.tsx`

**Interfaces:**
- Consumes: `setupIdNumber` (`logic/setupNames.ts`), `DataKind` (`logic/sizing.ts`), `FLOW_PORT`,
  `SYSLOG_PORT` (`data/sampleData.ts`).
- Produces: `export type AddressKind = DataKind | 'traps'`; `export const ADDRESS_PORTS:
  Readonly<Record<AddressKind, number>>`; `export function addressIp(s: NetworkAgentState, kind:
  AddressKind, slot: number, cluster: { readonly seq: number } | null = null): string`;
  `export const TRAPS_PORT = 162` (sampleData). 06 builds the trap address and each cluster's on
  `addressIp`, never a second rule.

- [ ] **Step 1: Failing tests** in `logic/routing.test.ts` (on `discovered()`):
  `the address rule, by kind and slot` (flow slots 0, 7, 8, 9, 10 → `10.20.0.31`, `.38`, `.39`,
  `.40`, `.111`; syslog 0, 1, 9, 10 → `.41`, `.42`, `.50`, `.161`; traps at slots 0 and 4 →
  `.23`; `ADDRESS_PORTS` is `{ flow: 9995, syslog: 514, traps: 162 }`); `another setup's range,
  and a cluster's` (`{ ...discovered(), id: 'setup-2' }` flow 0 → `10.20.1.31`; cluster `{ seq: 1
  }` flow, syslog, traps → `10.30.1.31`, `10.30.1.41`, `10.30.1.23`; `setup-2` with `{ seq: 3 }`
  flow 2 → `10.31.3.33`); `no two of a setup's addresses match` (traps plus flow and syslog slots
  0–49: 101 different IPs). Run `src/features/network-agent/logic/routing.test.ts` → FAIL.
- [ ] **Step 2: Implement.** `data/sampleData.ts`: `export const TRAPS_PORT = 162` beside
  `FLOW_PORT` and `SYSLOG_PORT`; their comment says these are the UDP ports devices send to, and
  that `LISTENER_IP` is round 1's one listener address, going with `listenerNote` (08a Task 7).
  `logic/routing.ts`: `KINDS` keeps only `perMachine`; add `AddressKind`, `ADDRESS_PORTS` (from
  the three constants) and the exported `addressIp` in place of the private one: `r =
  (setupIdNumber(s.id) ?? 1) - 1`; `h` is 23 for traps, else `(slot < 10 ? first : past) + slot`
  (flow 31 and 101, syslog 41 and 151); the IP is `` `10.20.${r}.${h}` ``, or
  `` `10.${30 + r}.${cluster.seq}.${h}` `` for a cluster. `addressOf` uses `addressIp(s, kind, 0)`
  and `ADDRESS_PORTS`. Comments state the rule.
- [ ] **Step 3: Move the old numbers.** In `logic/routing.test.ts`, the seven test files above and
  the comments of `logic/routing.ts`, `logic/failover.ts` and `logic/machineRows.ts`: check with
  `grep -nE '10\.20\.[0-9]+\.2[12]([^0-9]|$)'` that every hit is a flow or syslog address, then
  `perl -pi -e 's/\b(10\.20\.\d+)\.21\b/$1.31/g; s/\b(10\.20\.\d+)\.22\b/$1.41/g' <files>`.
  Nothing else changes in them. Run the routing tests → PASS; the full suite and `tsc -b` → clean.
- [ ] **Step 4: Commit** `feat(network-agent): the address rule, by kind and slot`.

### Task 2: Each flow and syslog slot has its own address

One task, as the type of `addresses(s)` changes: every reader moves with it or the build breaks.

**Files:**
- Modify: `logic/routing.ts`, `logic/containers.ts`, `logic/failover.ts` (`addressText`),
  `logic/machineRows.ts` (`roleText`), `golive/RoleMachineCards.tsx` (`addressesHeld`),
  `setup/StepGoLive.tsx` (`Diagrams`)
- Test: `logic/routing.test.ts`, `logic/containers.test.ts`, `logic/failover.test.ts`,
  `logic/simulation.test.ts`, `logic/machineRows.test.ts`, `overview/FleetMachinesTable.test.tsx`,
  `golive/RoleMachineCards.test.tsx`

**Interfaces:**
- Consumes: Task 1 (`addressIp`, `ADDRESS_PORTS`, `AddressKind`); 07a's `roleNeeds`; 08a's
  `takeOver`, which swaps by slot.
- Produces: `AddressInfo { kind: AddressKind; slot: number; address: string; ip: string; port:
  number; holder: string | null; live: boolean }`; `addresses(s): { flow: AddressInfo[]; syslog:
  AddressInfo[] }`; `addressOfMachine(s, name: string): AddressInfo | null`; `addressSpan(list:
  readonly AddressInfo[]): string | null`; `addressHolders(s, kind: DataKind): Array<{ name:
  string; connected: boolean }> | null` (containers.ts, null for a kind that is off).

- [ ] **Step 1: Failing tests** (helpers in `logic/testStates.ts`: `fleetOf`, `nameOf`, `named`,
  `withStatus`, `sampleReady`, `startedFleet`):
  - routing.test.ts, in place of the two "…on the first … machine" tests and "no machine holds an
    address before roles are given": `each flow machine receives at its own address, by slot`
    (`fleetOf(12)` → `flow` `[]`; `fleetOf(13)` → `[{ kind: 'flow', slot: 0, address: '10.20.0.31
    UDP 9995', ip: '10.20.0.31', port: 9995, holder: nameOf(13), live: true }]`; `fleetOf(20)` →
    `.31`…`.38` held by `named(13, 20)`; `-15` offline → slot 2 `live: false`, the rest unchanged);
    `each syslog machine receives at its own address` (`fleetOf(22)`: `.41` on `-21`, `.42` on
    `-22`); `no address before roles are given` (`sampleReady()` → `{ flow: [], syslog: [] }`);
    `addressOfMachine names the address a machine holds` (`fleetOf(23)`: `-13` → `.31`, `-22` →
    `.42`, `-01` and `-23` → null); `addressSpan says a kind's addresses in runs` (lists built with
    `addressIp`: the Values table's four spans, `[]` → null). "A kind that is off…" expects `flow:
    []`; "another setup's addresses" checks `flow[0]`, `syslog[0]` of `{ ...fleetOf(23), id }` (and
    `routing(…)?.address` until Task 4).
  - containers.test.ts: `addressHolders lists the machines of a kind's slots` replaces the
    `addressHolder` test (`fleetOf(12)` → `[]`; `fleetOf(20)` → eight, `-13` first; `-13` offline
    → `connected: false`; flow saved off → null); the start test at "No SNMP machine is connected…"
    also passes with `-13` offline and `-14` connected.
  - failover.test.ts, "the address goes with the work": `flow[0]` is slot 0, `10.20.0.31 UDP
    9995`, held by `FAILOVER`, live; slots 1–7 keep `.32`…`.38` on `-14`…`-20`; the banner is the
    Values table's takeover banner. New: `a failed syslog machine's address moves too` (`-22` fails
    → `-23` holds `10.20.0.42`; "…its syslog processing (1,500 messages a second) and its syslog
    address 10.20.0.42, restored from …").
  - simulation.test.ts: its `addresses(s)` check reads the two lists by IP and holder.
  - machineRows.test.ts, FleetMachinesTable.test.tsx: each flow and syslog row holds its own address
    ("Flow · holds 10.20.0.32 UDP 9995" for `-14` … "Syslog · holds 10.20.0.42 UDP 514").
  - RoleMachineCards.test.tsx: "every machine in" has ten `holds` lines, one per card; the
    holder test becomes `each flow and syslog machine shows its own address once it connects`
    (`-13` → `.31`, then `-14` → `.32`, two in all).
  Run `src/features/network-agent/logic src/features/network-agent/golive src/features/network-agent/overview` → FAIL.
- [ ] **Step 2: Implement.**
  - containers.ts: `addressHolders(s, kind)` replaces `addressHolder`: null when `roleNeeds(s)[kind]
    === 0`, else the first `need` names of `s.fleet.roles[kind]` as `{ name, connected }`;
    `canStartRoles` also starts when some flow or syslog holder is connected (`dataMachineIn` in
    place of `addressHolderIn`). Comments: each slot receives at its own address, and the start and
    the addresses read the holders here, so they can't disagree.
  - routing.ts: `AddressInfo` gains `kind` and `slot`; a private `slotInfo(s, kind, slot, holder,
    live)` builds one from `addressIp` and `ADDRESS_PORTS`; `kindAddresses(s, kind)` maps
    `addressHolders(s, kind) ?? []` to it by slot; `addresses(s)` gives both kinds;
    `addressOfMachine(s, name)` is the entry of either list held by `name`; `addressSpan(list)` is
    null for none, else the IPs in slot order cut into runs (same first three numbers, the last up
    by one), each "<first> to <last>" or its one IP, joined by ", ", then " UDP <port>". `routing()`
    is null when `addressHolders` is; until Task 4 its `address` is `kindAddresses(s, kind)[0] ??
    slotInfo(s, kind, 0, null, false)`. The header comment: devices point at one of the kind's
    machines; nothing forwards.
  - failover.ts `addressText(s, role, slot)`: '' for SNMP, else from the entry of
    `addresses(s)[role]` with that slot `` ` and its ${role} address ${ip}` ``, or '' with none.
  - machineRows.ts `roleText`: the address is `held[role].find((a) => a.holder === name)`.
  - RoleMachineCards.tsx `addressesHeld`: every entry of both lists maps its holder to its address.
  - StepGoLive.tsx `Diagrams`: null when `routing(state, 'flow')` and `routing(state, 'syslog')`
    both are; it imports `routing`, not `addresses`.
  Run the Step 1 command → PASS; the full suite and `tsc -b` → clean.
- [ ] **Step 3: Commit** `feat(network-agent): each flow and syslog machine has its own address`.

### Task 3: The waiting banner, and what a replacement takes (after Task 2; parallel with Tasks 4–7)

**Files:**
- Modify: `logic/failover.ts` (`failureBanner`, new `replacementTakes`)
- Test: `logic/failover.test.ts`

**Interfaces:** Consumes Task 2's `addressText`, `roleOf`, `workText`. Produces `export function
replacementTakes(s: NetworkAgentState, name: string): string`, which 08a Task 7 shows after "Run
this command on the new machine: " in place of round 1's `TAKES_OVER`.

- [ ] **Step 1: Failing tests** (failover.test.ts, on `up()`): `a waiting flow machine's banner
  names its address` (fail `-02`, taken over by `-23`, then `-13`, which waits: the Values table's
  waiting banner; the SNMP waiting banner is unchanged); `the replacement's lead-in says what it
  takes` (after `-02`'s takeover, `replacementTakes(s, TWO)` is "it joins as the new failover
  machine."; the waiting `-13` and, after failing `-02` then `-01`, the waiting `-01` give the
  Values table's other two). Run `src/features/network-agent/logic/failover.test.ts` → FAIL.
- [ ] **Step 2: Implement.** `failureBanner`'s waiting branch: `` `Its ${work}${address} ${verb} for
  a replacement.` `` with `address` = `addressText(s, role, slot)` and `verb` "wait" with an
  address, "waits" without. `replacementTakes(s, name)`: for a machine holding a work slot,
  `` `it takes over the ${work} waiting for it${with}.` `` with `work` = `workText(s, role, slot)`
  and `with` = `` `, with the ${role} address ${ip}` `` when the slot has one; for any other name
  "it joins as the new failover machine.". Run the file → PASS; the full suite and `tsc -b` → clean.
- [ ] **Step 3: Commit** `feat(network-agent): a waiting machine's address, and what its replacement takes`.

### Task 4: The diagrams draw each machine at its own address (after Task 2; parallel with Tasks 3, 5–7)

**Files:**
- Modify: `logic/routing.ts` (`RoutedMachine`, `Routing`, `routing`), `golive/RoutingDiagram.tsx`
- Test: `logic/routing.test.ts` (its `routing()` checks), `golive/RoutingDiagram.test.tsx`,
  `setup/StepGoLive.test.tsx` (its Copy and tip constants)

**Interfaces:**
- Consumes: Task 2 (`addresses`, `addressSpan`, `AddressInfo`); `liveShare`, `roleFill`.
- Produces: `RoutedMachine { name: string; share: string; address: AddressInfo }`; `Routing {
  total: string; machines: RoutedMachine[]; span: string | null; group: string | null; missing:
  number; next: string }`, with no `address`; `RoutingDiagram({ kind })` as below.

- [ ] **Step 1: Failing tests.** RoutingDiagram.test.tsx: `machineItems` reads the list named
  "Flow machines" (or "Syslog machines"), a new `addressItems` the one named "Flow addresses" (or
  "Syslog addresses"). The tests that read the address box become:
  - `draws devices, each machine at its own address, and New Relic` (`joined(20)`, flow): the
    devices line; the group box with its span (Values table); the lead; eight items in slot order,
    item i "10.20.0.<31 + i> UDP 9995", "on nyc-netagent-<13 + i>", button "Copy 10.20.0.<31 + i>";
    the tip; no "forwards".
  - `syslog draws each of its two machines at its address` (`joined(22)`): the boxes of `-21` over
    "10.20.0.41 UDP 514" and `-22` over "10.20.0.42 UDP 514", the third dashed as now; two items.
  - `an address shows with Copy once its machine connects` (`joined(12)`: no address list, button
    or tip; `-13` joins → one item whose Copy copies "10.20.0.31 UDP 9995" and reads "Copied"; tip).
  - `a machine that is down keeps its address, without Copy` (`-13` offline in `joined(20)`: item 1
    "on nyc-netagent-13 · offline", no "Copy 10.20.0.31", the others keep theirs, the tip shows;
    `-13` back → its Copy returns).
  - `the failover machine is at the failed machine's address` (`failMachine(startedFleet(),
    nameOf(13))`: item 1 is "10.20.0.31 UDP 9995" on nyc-netagent-23).
  - `the ninth flow machine shows its address` (`settle(joinMachine(raised(startedFleet())))`: "9
    machines · ~1,667 records a second each" over "10.20.0.31 to 10.20.0.39 UDP 9995"; item 9 is
    "10.20.0.39 UDP 9995" on nyc-netagent-24).
  - The dashed-box, big-plan, no-volume, kind-off and one-element tests stay, on the scoped lists.
  - routing.test.ts: `the diagram's machines carry their addresses` (`fleetOf(22)` syslog:
    `machines[i].address.ip` `.41`, `.42`, `span` "10.20.0.41 to 10.20.0.42 UDP 514"; `fleetOf(12)`
    flow: `span` null); the `routing(…)?.address` checks go.
  - StepGoLive.test.tsx: `COPY_FLOW` "Copy 10.20.0.31", `COPY_SYSLOG` "Copy 10.20.0.41", `TIP` new.
  Run `golive/RoutingDiagram.test.tsx`, `logic/routing.test.ts`, `setup/StepGoLive.test.tsx` → FAIL.
- [ ] **Step 2: Implement.** `routing()`: `machines` from `kindAddresses(s, kind)` as `{ name:
  holder, share: liveShare(s, kind).text, address }`, `span` = `addressSpan` of their addresses,
  `address` gone. `RoutingDiagram`, top to bottom: the title; the devices box with its new quiet
  line; an arrow; `<ul aria-label="Flow machines">` with, for a plan of up to `MOST_DRAWN`, a box
  per machine (line 1 as now, line 2 its address in the mono face) or, for a bigger one, the group
  box (line 1 the group text, line 2 `span` in the mono face), then the dashed boxes as now; an
  arrow; New Relic. Under it, once there are machines: the lead, then `<ul aria-label="Flow
  addresses">`, one item per machine in slot order: the address in a `<code>` that doesn't wrap,
  "on <name>" (" · offline" while not live) and, while live, `CopyButton` (`text` the address,
  `label` `` `Copy ${ip}` ``), items wrapping in a flex row (gap 8) to fit a 442 px column. The tip
  shows once any machine is live. The address box, `SENDS`, `heldBy` and the one Copy row go.
  Run the Step 1 files → PASS; the full suite and `tsc -b` → clean.
- [ ] **Step 3: Commit** `feat(network-agent): the diagrams draw each machine at its own address`.

### Task 5: The plan rows and step 2's line (parallel with Tasks 1–4, 6 and 7)

**Files:**
- Modify: `logic/sizing.ts` (`dataRow`), `golive/ProvisionTable.tsx` (the widths comment),
  `setup/FlowSyslogSection.tsx` (the line and the component's comment)
- Test: `logic/sizing.test.ts`, `golive/ProvisionTable.test.tsx`, `setup/FlowSyslogSection.test.tsx`,
  `setup/StepMonitor.test.tsx`

**Interfaces:** Produces `ProvisionRow.machines` = `formatCount(machines)` for flow and syslog.

- [ ] **Step 1: Failing tests.** sizing.test.ts: the Acme rows' `machines` are `'8'` and `'2'`,
  raised flow `'9'`; "flow on with the volume %j needs one machine, which holds the address"
  becomes "…needs one machine" with `'1'`; "a role of one machine holds the address itself" becomes
  `flow and syslog rows give the count alone` (`'12', '1', '1', '1'`). ProvisionTable.test.tsx:
  `['Flow', '12,000 records a second', '~1,700', '8']`, `['Syslog', '3,000 messages a second',
  '~1,700', '2']`; the width test's comment loses "8 (one holds the address)".
  FlowSyslogSection.test.tsx's `ADDRESS_LINE` and StepMonitor.test.tsx's line take the new text.
  Run `logic/sizing.test.ts`, `golive/ProvisionTable.test.tsx`, `setup/FlowSyslogSection.test.tsx`,
  `setup/StepMonitor.test.tsx` → FAIL.
- [ ] **Step 2: Implement.** `dataRow` drops `held` and gives `formatCount(machines)`; its comment:
  each of the kind's machines has its own address. ProvisionTable's `COLUMNS` comment: no cell
  wraps at 583 or 635 px now; the widths stay. FlowSyslogSection: the new line; its comment says
  there is no question about flow types because every flow machine takes every type, and no
  address to show because each machine's comes as it connects. Run → PASS; suite and `tsc -b` clean.
- [ ] **Step 3: Commit** `feat(network-agent): the plan counts flow and syslog machines, and step 2 says the addresses come`.

### Task 6: Capacity alerts name the machines near what one takes (parallel with Tasks 1–5 and 7)

**Files:**
- Modify: `logic/roleCapacity.ts`
- Test: `logic/roleCapacity.test.ts`

**Interfaces:** Consumes `machineShare`, `takesOne`, `roleNeeds`, `listOf` (`logic/planText.ts`,
kept: it has readers). Produces `RoleCapacityAlert.nearText?: string` (flow and syslog only), which
08a Task 7 shows under the alert's text.

- [ ] **Step 1: Failing tests:** "raised flow alerts flow" expects the Values table's `nearText`
  beside its text, percent and actions; `a machine that is down is not named` (raised, `-13`
  offline by the file's `withOffline`: still 94%, naming `-14` to `-20`); `one machine near what it
  takes is named alone` (`savedAs(startedWith(21), { syslogRate: '1,800' })`: "Syslog is at 90% of
  what its 1 machine takes" with the one-machine `nearText`); `SNMP polling's alert names no
  machine` (`startedWith(10)`). "a ninth flow machine clears it" stays: no alert at all. Run
  `logic/roleCapacity.test.ts` → FAIL.
- [ ] **Step 2: Implement.** For flow and syslog, the near machines are the connected ones among
  the first `roleNeeds(s)[role]` names of the role, in slot order, each at `Math.round((100 *
  perSecond) / takesOne(s, role))` from its `machineShare`, kept at `ALERT_AT` or more. With any,
  `nearText` is `` `${listOf(names)} ${one ? 'is' : 'are each'} at ${percent}% of what one machine
  takes. Point some of ${one ? 'its' : 'their'} devices at the machine you add, once it connects.` ``
  with the first one's percent (they share the kind's live share). `alertWith` adds it only when
  set, so alerts without one compare as now. The header comment says why: the customer decides
  which devices send to which machine (§7). Run → PASS; suite and `tsc -b` clean.
- [ ] **Step 3: Commit** `feat(network-agent): flow and syslog capacity alerts name the machines near full`.

### Task 7: The Flow tab's line, and round 1's listeners go (after Task 2; parallel with Tasks 3–6)

**Files:**
- Modify: `review/FlowTab.tsx` (`arrivesLine` and where it is called), `logic/monitor.ts`
  (`listeners`, `listener`, `Listener`, `ListenerId` and the imports only they used),
  `logic/senders.ts` (header comment)
- Test: `review/FlowTab.test.tsx`, `review/DevicesPage.test.tsx`, `logic/monitor.test.ts` (the
  listeners test goes)

**Interfaces:** Consumes Task 2 (`addresses`, `addressSpan`). Afterwards `LISTENER_IP`'s only
reader is `listenerNote` (recovery.ts), which 08a Task 7 deletes.

- [ ] **Step 1: Failing tests.** FlowTab.test.tsx: `says which machines flow arrives at`
  (`startedFleet()`: the Values table's line for 8); `with one flow machine in, it names that one`
  (`fleetOf(13)`: the line for 1); the tests on states with no flow machine (only `-01`, and
  `liveOver()`) find "Flow from 37 devices" (or "1 device") alone, with no "arrives at"; the
  flow-off tests keep theirs. DevicesPage.test.tsx takes the same lines. Run `review` → FAIL.
- [ ] **Step 2: Implement.** `FlowTab` reads `addresses(state).flow`; `arrivesLine(count, list)`
  gives `` `${from} arrives at ${countOf(list.length, 'flow machine')}: ${addressSpan(list)}` ``, or
  `from` alone for an empty list. Delete monitor.ts's `ListenerId`, `Listener`, `listener`,
  `listeners`, the imports only they used, and their test in monitor.test.ts. senders.ts's header:
  the senders push to the flow and syslog machines' addresses. A later merge of main may conflict in
  FlowTab.tsx's comments (06b reworded them for the Flow page): keep both. Run → PASS; suite and
  `tsc -b` clean.
- [ ] **Step 3: Commit** `feat(network-agent): the Flow tab names the machines flow arrives at`.

### Task 8: The notes (after Task 4)

**Files:**
- Modify: `notes/setupNotes.ts` (`monitorVolumes`, `discoverSeparate`, `goLiveEndpoints`,
  `goLiveStart`), `notes/liveNotes.ts` (`overviewMachines`, `overviewCapacity`)
- Test: `notes/setupNotes.test.ts`, `notes/liveNotes.test.ts`, `setup/StepGoLive.test.tsx` (the
  pins' titles)

**Interfaces:** the texts below, on the behaviour of Tasks 2–6; 08a Task 8 pins `overviewCapacity`.

- [ ] **Step 1: Failing tests:** `no note says one address per kind or forwarding` (no part of any
  setup or live note matches `/forward|one address per kind/i`); `the diagrams' engineering note
  asks §12's questions 1, 5, 6, 7 and 10` (its Open questions contain "virtual IP", "template",
  "scale", "UDP" and "every flow type", and not "forwarder"); `the capacity note says flow and
  syslog alerts name machines` (contains "names the machines near what one machine takes");
  StepGoLive.test.tsx's pin list reads 'Note 2: An address per flow and syslog machine'. Run
  `notes` and `setup/StepGoLive.test.tsx` → FAIL.
- [ ] **Step 2: Implement** the texts, labels kept (behaviour: What happens, Backend, Open question;
  `goLiveEndpoints`: Today, New, Must get right, Needs validation, Open questions):
  - `monitorVolumes` Backend: "The volumes are used only for sizing. Every flow machine takes every
    flow type, Cisco ASA, NBAR and Palo Alto flow included." New Open question: "Can one flow
    container take every flow type? Today Cisco ASA, NBAR and Palo Alto flow each need a kTranslate
    container of their own. If one can't take them all, a flow machine needs a container per type,
    or this step asks which types you send."
  - `discoverSeparate` Open question: "Does a separate network need its own flow and syslog
    machines, and its own failover machine?"
  - `goLiveEndpoints`, title "An address per flow and syslog machine". Today: as now. New: "The
    plan says how many flow and syslog machines to provision, and each shows its own address as it
    connects; each device points at one of its kind's machines. When a machine fails, the failover
    machine takes over its address, so no device is re-pointed. A machine added for growth gets its
    own address, and some devices are pointed at it." Must get right: "The address moves to the
    failover machine within the short gap the Overview shows. Each machine's measured load shows on
    the Overview, so the customer can see which machine is filling up." Needs validation: "This is a
    direction, not a proven design. How far containers scale and what the protocols allow on one
    machine decide how many flow and syslog machines a large customer needs, and massive scale may
    not be feasible." Open questions: "How does an address survive the failure of its machine: a
    virtual IP the control plane moves to the failover machine, or a DNS name it re-points? What
    happens to a device's flow when it moves to another machine, after a failover or when it's
    pointed at a new one, before that machine has its NetFlow v9 or IPFIX template, and how long a
    gap is acceptable? How far does one container scale? What do UDP, flow templates and syslog over
    UDP allow on one machine? A device that sends more than one machine takes can't be split across
    machines. Can one flow container take every flow type?"
  - `goLiveStart` Backend: "Each machine's container starts with its share as soon as the machine
    has its role. Each flow and syslog machine starts receiving when it connects; its address then
    shows on its card, and in the diagram with Copy."
  - `overviewMachines` What happens: "Each machine shows its role, the address it holds if any, its
    one container's share and load, and the host's CPU, memory, disk and network. A flow or syslog
    machine's load shows which one is filling up."
  - `overviewCapacity` What happens: as now, then "For flow and syslog it also names the machines
    near what one machine takes, since you decide which devices send to which machine." Backend:
    "The control plane compares each role's load, and each flow and syslog machine's, with what the
    machines take. A new machine joins with the same command and gets that role; a new flow or
    syslog machine has its own address, and some devices are pointed at it."
  Run → PASS; suite and `tsc -b` clean.
- [ ] **Step 3: Commit** `docs(network-agent): the notes describe an address per flow and syslog machine`.

## Phase end

- [ ] The full suite and `npm run build 2>&1 | tail -n 40`, clean; `grep -rnE "10\.20\.[0-9]+\.2[12]([^0-9]|$)|one holds the address|forwards each device|every device sends to one address" src/features/network-agent`
  finds nothing.
- [ ] In the running app (`tools/browser.md` in the scratch folder), notes on, then off, at 1280
  and 1366 px: step 2's new line; Demo "Fill in Acme Retail's ranges and credentials", discovery
  to the end, step 6's 8 and 2; Demo "Add every machine the plan needs": each flow and syslog card
  holds its own address, the flow group box with eight addresses and Copy, syslog's two boxes and
  addresses, the tip, the diagrams side by side or stacked; Copy one; the note "An address per flow
  and syslog machine". Start monitoring; Overview, Demo "Fail a machine" `-13`: the banner names
  10.20.0.31. The Devices page's Flow tab line. (The Overview's diagrams, table and capacity alert
  come with 08a Tasks 7–9 and are checked at 08a's phase end.)
- [ ] The progress file and the 08a ledger say phase 12 is done and 08a Task 7 is next.

## Requests

1. **08a** (`2026-11-04-network-agent-r2-08a-running-fleet.md`, amended in place with this plan):
   Tasks 7, 8, 9 and 12, its Global Constraints, Decisions, Review Focus and Phase end.
2. **08c** (`network-agent-r2-summary-t3`, worktree `disc`): after it merges main, `roleLines`
   (`logic/setupSummary.ts`) no longer compiles. Its flow and syslog lines end with
   `addressSpan(addresses(s)[role])`, or nothing with no slot held: "Flow · 8 machines · 10.20.0.31
   to 10.20.0.38 UDP 9995", "Syslog · 2 machines · 10.20.0.41 to 10.20.0.42 UDP 514", a second
   setup's at `10.20.1.x`; its tests and its plan's Machines line take them. In conflicts in
   `review/FlowTab.tsx`, `logic/monitor.ts`, `logic/recovery.ts`, `overview/RecoveryPanel.tsx` and
   their tests, take main's side (round 1's one listener address is gone there).
3. **09** (`network-agent-r2-setups`, worktree `notes`): nothing; its changes assume no single
   address, and a second setup's addresses still come from its number.
4. **Additions 06 and 07** (amended beside this plan): the trap and cluster addresses come from
   `addressIp` (a `Cluster` passes as `{ seq }`) as `AddressInfo` lists, with this phase's wording.
   Done in their amendments of 2026-12-09, which also moved 06 Task 7's machine IPs to
   `10.21.<r>.<n>`, clear of every receiving address.

## Self-check against the spec

- 2026-11-30 note, §1, §5 Terms and rule 3: an address per machine, nothing forwarded (Tasks 1, 2,
  4, 8); §2: no re-pointing after a failure (2), devices pointed at addresses (4); rules 5 and 6:
  the address moves to the failover machine (2, 3), growth gets its own (2, 4, 6, 8).
- §6 step 2's line (5); step 6's table (5), diagrams (4), cards (2), note (8). §7: rows (2),
  diagrams (4; 08a T8), capacity naming (6; 08a T7), takeover banner (2; 08a T7). §9 addresses and
  `10.20.0.15` gone (1, 2, 7; 08a T7). §10 the ninth at `.39` (2, 4, 6; 08a T9). §12 items 1, 5,
  6, 7, 10 asked, item 2 not (8). `6-go-live.svg`'s "Send data to these machines" is the address
  lists; its traps at `10.20.0.11` predate the index's `10.20.0.23`.
