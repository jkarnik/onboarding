# Network Agent r2 09 — Several setups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An account holds several Network Agent setups: a picker and Add a setup in the Network
Agent header, one Integrations row per setup with its own Edit and Delete, the catalog tile always
starting a new setup, each device and machine belonging to one setup (step 2 flags an overlapping
range, step 4 shows "Monitored by …"), and the Lab sample ("Acme Retail – Lab") for the Demo.

**Architecture:** Phase 01 already keeps an account of setups behind the store (`logic/setups.ts`:
`startNewSetup`, `pickSetup`, `deleteSetup`, `renameSetup`, `setupNameProblem`; the store's
`getAccount`, `updateAccount`, `useNetworkAgentAccount`). This phase finishes the store (views kept
per setup, `updateSetup`, names repaired in two passes, machine names per setup), adds account-level
logic in a new `logic/ownership.ts` (which setup monitors a device, overlapping ranges), and the
screens: `SetupPicker.tsx`, the Integrations page and catalog, steps 2 and 4, the Lab sample in
`logic/monitor.ts`. Tasks 1–4 can run early on a branch of their own; the rest run on the main branch
after 05, 06a, 07a and 08c merge.

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §7 (Several setups),
§9 (the Lab sample), §10 (Fill in… in a second setup; Demo acts on the picked setup; Reset), §4 (the
setup picker note), §6 step 1 (the setup name).

## Global Constraints

- §7: "**What belongs to a setup:** its name, its machines and join token, what to monitor,
  discovery and its schedule, excluded devices, polling defaults and profile overrides, the plan, the
  flow and syslog addresses, the history and Support access." "**What the account shares:** the
  profiles themselves, so a Local profile made in one setup can be used in the others (each setup
  sets its own overrides); and Network management …" "**Credentials:** each setup has its own list".
- §7: "**A device is monitored by one setup at most.** Step 2 flags a range that overlaps another
  setup's. In step 4, devices another setup monitors show "Monitored by Acme Retail – Production" and
  can't be included. A device the other setup excludes is free to monitor." "**A machine belongs to
  one setup:** the one whose join token it ran."
- §7: "**Navigation:** with two or more setups, the Network Agent area's header has a setup picker
  and **Add a setup**. Overview, Profiles and Flow show the picked setup." "**Integrations page and
  catalog:** one row per setup, each with its own status, Edit and Delete. The catalog's Network
  Agent tile always starts a new setup". "**Demo controls** act on the picked setup. Reset clears
  every setup."
- §9: "Acme Retail – Lab", monitoring `10.10.30.0/24`, the 64 lab devices Production excludes. No
  flow or syslog, polls SNMP every 300 seconds, needs 1 SNMP machine plus the recommended failover
  machine (`lab-netagent-01` and `-02`). Its Integrations row reads "64 devices · 2 machines". It
  starts only when the presenter adds it.
- §10: "**Fill in Acme Retail's ranges and credentials** … In a second setup it fills the Lab sample
  instead (§9)."
- §4 row: "Network Agent header | Setup picker | Several setups per account; each device and each
  machine belongs to one setup." (`LIVE_NOTES.headerPicker`).
- Screen rules for notes (progress file); header notes go inside the page's `NotesLayout`, with the
  title row wrapped too.
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **Views per setup** (from phase 01's review): the store keeps one view per stored setup object,
  rebuilt only when that setup or the account's `localProfiles` changes, so the picked view survives
  another setup's tick. `updateSetup(id, fn)` applies `fn` to that setup's view and writes it back;
  `updateEverySetup` uses it. `fn` must build on the view it is given (the store comment says so).
- **Names on load** are repaired in two passes: first every typed name that is not blank and not a
  repeat of an earlier one is kept; then the rest are named by `unusedSetupName`. A typed name is
  never replaced by a generated one.
- **Machine names:** `machineName(s, n)` and `namePrefix(s)` move from `logic/joining.ts` to
  `logic/setupNames.ts` (setup-1 → `nyc`, setup-2 → `lab`, setup-N → `sN`, as 07a has them);
  `logic/install.ts` names a setup's first machine `machineName(s, 1)`. Each setup has its own join
  token (setup-1 keeps the sample's; another setup's token is the sample's with the setup's number
  in place of its last digits), shown in its install command, so a machine joins the setup whose
  token it ran.
- **Picker:** with two or more setups, each Network Agent page's title row (Overview, Profiles, and
  the Devices/Flow page) has a `Select` labelled "Setup" listing the setups by name, the picked one
  selected, and an "Add a setup" button. Choosing a setup picks it and stays on the page. Add a setup
  calls `startNewSetup` (which picks the new one) and opens its step 1. With one setup the header has
  neither. `LIVE_NOTES.headerPicker` is pinned on the picker, `inline`, inside the page's
  `NotesLayout`.
- **Integrations rows:** `agentIntegrations(a)` gives one row per setup in setup order, named by the
  setup's name, each with its own status and summary (08c's words). Edit picks that setup and opens
  its setup summary (live) or its current step (in setup). Delete asks round 1's per-setup message
  and calls `deleteSetup`; deleting the last setup leaves the account empty, as Reset does.
- **Catalog tile:** always starts a new setup: on an empty account the first setup's step 1, as now;
  otherwise `startNewSetup`, then the new setup's step 1.
- **Ownership** (`logic/ownership.ts`, pure, once per account): `monitoredElsewhere(a, setupId)` is a
  map from each device another setup monitors to that setup's name; `rangeOverlaps(a, setupId)` lists
  this setup's ranges that overlap another setup's ("10.10.0.0/16 overlaps Acme Retail – Lab's
  10.10.30.0/24").
- **Step 2:** under the ranges box, one amber line per overlap: "<range> overlaps <setup>'s <range>.
  Devices that setup monitors stay with it." It doesn't block Continue.
- **Step 4:** a device another setup monitors reads "Monitored by <setup name>" whatever this setup's
  rules say, counts as excluded here, and has no checkbox and no Include. A device the other setup
  excludes is like any other.
- **Lab sample:** in any setup but setup-1, "Fill in Acme Retail's ranges and credentials" (same
  label) fills the Lab sample: range `10.10.30.0/24`, the sample's SNMP credentials, flow and syslog
  No, no exclusion rules, the SNMP default every 300 s (Ping as the defaults). Its plan is 1 SNMP
  machine and the failover machine (`lab-netagent-01`, `-02`); its row "64 devices · 2 machines".
- **Demo and Reset:** the Demo acts on the picked setup (the store's `updateState` already does);
  Reset clears every setup. Tests confirm both.

## Review Focus

- Two setups, the Lab picked, a tick in Production → the Lab's open page doesn't re-render from it,
  and Production's history gains what its tick recorded (Tasks 1, 4).
- A saved account where setup-2 typed "Acme Retail – Lab" and setup-3 has a blank name → setup-2
  keeps its name; setup-3 gets a generated one that isn't "Acme Retail – Lab" (Task 2).
- Production monitors 10.10.0.0/16 except the lab rule; the Lab monitors 10.10.30.0/24 → Production's
  step 4 shows the 64 lab devices "Monitored by Acme Retail – Lab"; the Lab's step 4 shows its 64 as
  monitored (Tasks 9, 11).
- Deleting the picked setup → another setup is picked and its pages show (Task 7).

---

### Task 1: Each setup's view kept, and `updateSetup`

**Files:**
- Modify: `src/features/network-agent/data/networkAgentStore.ts` (+ `networkAgentStore.test.ts`)

**Interfaces:**
- Produces: `updateSetup(id: string, fn: (s: NetworkAgentState) => NetworkAgentState): void`; the
  picked view is the same object until the picked setup or `localProfiles` changes.

- [ ] **Step 1: Write the failing tests:** `another setup's change keeps the picked view`;
  `updateSetup changes only that setup`; `updateEverySetup goes through each setup's view`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement**, and reword the store comment on fresh states.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `fix(network-agent): each setup's view kept until it changes`.

### Task 2: Names repaired in two passes

**Files:**
- Modify: `src/features/network-agent/data/normalizeAccount.ts` (+ test)

- [ ] **Step 1: Write the failing tests:** `a typed name is never replaced by a generated one`;
  `a repeat keeps the first and renames the later`; `blank names get unused generated ones`.
- [ ] **Step 2–5:** run the data tests → FAIL; implement; `npm test` → PASS; commit
  `fix(network-agent): saved setup names keep what was typed`.

### Task 3: Machine names and join tokens per setup

**Files:**
- Modify: `src/features/network-agent/logic/setupNames.ts`, `logic/joining.ts`, `logic/install.ts`
  (+ their tests)

- [ ] **Step 1: Write the failing tests:** `the Lab's first machine is lab-netagent-01` (install's
  machine card and the first joined name); `the first setup keeps nyc-netagent-01`; `each setup's
  install command carries its own token`.
- [ ] **Step 2–5:** run the logic tests → FAIL; move `machineName` / `namePrefix`, use them in
  install.ts; `npm test` → PASS; commit `feat(network-agent): each setup names its own machines`.

### Task 4: Every setup's tick records its own history

**Files:**
- Test: `src/features/network-agent/NetworkAgentRuntime.test.tsx` (and the code it shows is wrong,
  if any)

- [ ] **Step 1: Write the test:** `a tick in a live setup that isn't picked records history in that
  setup` (two live setups, the second picked; Demo-style change in the first through the ticker →
  the first's history has the version, the second's is unchanged).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/NetworkAgentRuntime.test.tsx 2>&1 | tail -n 40`.
  If it passes, commit the test alone; if it fails, fix the store or runtime, then run `npm test`.
- [ ] **Step 3: Commit** `test(network-agent): every setup's tick records its own history`.

### Task 5: The setup picker

**Files:**
- Create: `src/features/network-agent/SetupPicker.tsx` (+ test)

**Interfaces:**
- Consumes: `useNetworkAgentAccount`, `updateAccount`, `pickSetup`, `startNewSetup`, `setupPath`,
  `Select`, `Button`, `Noted`, `LIVE_NOTES.headerPicker`.
- Produces: `SetupPicker()` — renders nothing with fewer than two setups.

- [ ] **Step 1: Write the failing tests:** `nothing with one setup`; `lists the setups by name, the
  picked one chosen`; `choosing a setup picks it`; `Add a setup opens the new setup's step 1`; `the
  picker carries its note`.
- [ ] **Step 2–5:** run → FAIL; implement; run → PASS; commit `feat(network-agent): the setup picker`.

### Task 6: The picker in the Network Agent headers

**Files:**
- Modify: the title rows of `overview/FleetOverview.tsx` (and the Overview's empty state if it has a
  title row), `review/ProfilesPage.tsx`, `review/DevicesPage.tsx` (+ their tests)

- [ ] **Step 1: Write the failing tests:** `the Overview shows the picked setup and switches with
  the picker`; `Profiles shows the picked setup's overrides`; `the picker's note is Note 1 on each
  page` (inside the page's `NotesLayout`).
- [ ] **Step 2–5:** run → FAIL; implement; `npm test` → PASS; commit
  `feat(network-agent): pick a setup from the Network Agent pages`.

### Task 7: One Integrations row per setup

**Files:**
- Modify: `src/features/network-agent/logic/summary.ts` (`agentIntegrations(a)`),
  `src/features/integrations/IntegrationsPage.tsx`, its `NetworkAgentRow` and
  `NetworkAgentDeleteDialog` (+ their tests)

**Interfaces:**
- Produces: `agentIntegrations(a): Array<AgentIntegration & { setupId: string }>`.

- [ ] **Step 1: Write the failing tests:** `one row per setup, named by the setup`; `Edit opens that
  setup`; `Delete removes only that setup` (uses `deleteSetup`, not `resetNetworkAgent`); `deleting
  the picked setup picks another`; `deleting the last leaves the empty state`.
- [ ] **Step 2–5:** run → FAIL; implement; `npm test` → PASS; commit
  `feat(network-agent): one Integrations row per setup`.

### Task 8: The catalog tile starts a new setup

**Files:**
- Modify: the Network Agent tile in `src/features/integrations/catalog/` (+ its test)

- [ ] **Step 1: Write the failing tests:** `on an empty account the tile opens step 1`; `with a setup
  the tile adds a second and opens its step 1` (named "Acme Retail – Lab").
- [ ] **Step 2–5:** run → FAIL; implement; `npm test` → PASS; commit
  `feat(network-agent): the catalog tile always starts a new setup`.

### Task 9: Which setup monitors a device

**Files:**
- Create: `src/features/network-agent/logic/ownership.ts` (+ test)

**Interfaces:**
- Consumes: `setupView`, `effectiveMonitoring` (06a), `foundDevices`, `parseTargets`.
- Produces: `monitoredElsewhere(a, setupId): ReadonlyMap<string, string>`; `rangeOverlaps(a,
  setupId): string[]`.

- [ ] **Step 1: Write the failing tests:** `devices the other setup monitors, with its name`; `a
  device the other setup excludes is free`; `overlapping ranges, both ways`; `one setup: nothing`.
- [ ] **Step 2–5:** run → FAIL; implement; run → PASS; commit
  `feat(network-agent): each device belongs to one setup`.

### Task 10: Step 2 flags an overlapping range

**Files:**
- Modify: `src/features/network-agent/setup/TargetsSection.tsx` (+ test)

- [ ] **Step 1: Write the failing tests:** `a range that overlaps another setup's is flagged`; `the
  flag doesn't stop Continue`; `one setup: no flag`.
- [ ] **Step 2–5:** run → FAIL; implement; `npm test` → PASS; commit
  `feat(network-agent): step 2 flags ranges another setup covers`.

### Task 11: Step 4 shows devices another setup monitors

**Files:**
- Modify: `src/features/network-agent/logic/excludeRows.ts`, `setup/ExcludeTable.tsx` (+ tests)

- [ ] **Step 1: Write the failing tests:** `Production's step 4 shows the lab devices as Monitored by
  Acme Retail – Lab`; `they have no checkbox and no Include`; `they count as excluded`.
- [ ] **Step 2–5:** run → FAIL; implement; `npm test` → PASS; commit
  `feat(network-agent): step 4 shows devices another setup monitors`.

### Task 12: The Lab sample, the Demo and Reset

**Files:**
- Modify: `src/features/network-agent/logic/monitor.ts` (`fillSampleMonitor`), the sample data it
  reads (+ tests); `NetworkAgentDemoControls.test.tsx`

- [ ] **Step 1: Write the failing tests:** `in a second setup Fill in gives the Lab sample`
  (10.10.30.0/24, no flow or syslog, SNMP every 300 s); `the Lab discovers 64 devices and plans 2
  machines` (`lab-netagent-01`, `-02`); `its Integrations row reads 64 devices · 2 machines`; `the
  Demo acts on the picked setup`; `Reset clears every setup`.
- [ ] **Step 2–5:** run → FAIL; implement; `npm test` → PASS, then `npm run build 2>&1 | tail -n 40`;
  commit `feat(network-agent): the Lab sample for a second setup`.

## Phase end

`npm test` and `npm run build` (each `| tail -n 40`). In the running app, notes on, at 1280 px:
Production live → Integrations → the catalog tile → the Lab's step 1 (name "Acme Retail – Lab",
`lab-netagent-01`) → Fill in → discovery (64 devices) → step 4 → step 6 (2 machines) → live → the
picker on the Overview switches between the two; Production's step 4 shows the lab devices as
"Monitored by Acme Retail – Lab"; Integrations shows two rows; delete the Lab. Then notes off.
Commit; update the progress file.
