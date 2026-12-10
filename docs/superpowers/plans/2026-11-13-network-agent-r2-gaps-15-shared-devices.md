# Revision 2 additions, phase 15: Devices more than one setup monitors — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A device can be monitored by more than one setup, with a warning (the user, 2026-11-23).
Nothing blocks it: each setup monitors, counts and sizes for it; step 2 says a range overlaps another
setup's; step 4 shows "Also monitored by <setup name>" or "Also monitored by an agent outside your
setups" and lets it be excluded or included as usual; the Overview lists such devices. This
replaces the one-setup rule revision 2's phase 09 built in its Tasks 9–11.

**Architecture:** A new pure `logic/sharedDevices.ts` (who else monitors each device a setup
monitors, from the account) replaces `monitoredElsewhere`; `logic/ownership.ts` keeps `rangeOverlaps`.
Step 4's rows (`logic/excludeRows.ts`) count a shared device as monitored and name who else monitors
it; one hook, `useAlsoMonitoredBy()`, asks with the account. Screens: `setup/TargetsSection.tsx`,
`setup/ExcludeTable.tsx`, `setup/StepExclude.tsx`, a new `overview/SharedDevices.tsx` in
`overview/FleetOverview.tsx`; notes in `notes/`. No new state, so no normalizer changes.

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — the "Updated
2026-12-09" note; §7 Several setups and §7 Overview's "Devices more than one agent monitors"; §4's
rows "Step 4, Overview | Monitored by more than one agent" and "Network Agent header | Setup picker";
§9 (the Lab's 4 core switches, the 2 devices polled from outside); §11; §12 item 9. **Index:**
`2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under `src/features/network-agent/`
unless they start with `docs/` or `src/`.

**Branch and lane:** `network-agent-r2-setups`, notes worktree
`~/.superpowers/scratch/onboarding/network-agent-r2/worktrees/notes` (09's lane), after 09 Tasks 6–7
and before 09 Task 12. Task 7 merges `network-agent-deployment` in once 08a and 08c have landed
there, because Task 8 builds on the Overview as 08a rebuilds it; so Task 8 is last.
**Progress:** `2026-11-13-network-agent-r2-gaps.progress.md` and the lane's ledger
`/Users/jkarnik/Code/onboarding/.superpowers/sdd/2026-11-04-network-agent-r2-09-several-setups/progress.md`.
**Scratch folder:** `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/`.

## Values

| What | Value |
|---|---|
| Step 2's line, one per range and other setup (amber, as built) | `<range as typed> overlaps <setup name>. Devices both setups monitor will show 'Monitored by more than one agent'.` |
| …in the sample | Production: "10.10.0.0/16 overlaps Acme Retail – Lab. …"; the Lab: "10.10.30.0/24 overlaps Acme Retail – Production. …" and "10.10.24.9-10.10.24.12 overlaps Acme Retail – Production. …" |
| Step 4 status of a shared device (`var(--amber)`, not muted, keeps its box) | `Also monitored by <names>` |
| `<names>` | the other setups that monitor it, by name in the order they were added, then `an agent outside your setups` (`OUTSIDE_AGENT`); joined "A", "A and B", "A, B and C" |
| Step 4's Show choices | "All (n)", "Monitored (n)", "Excluded (n)", "Monitored by more than one agent (n)" (value `shared`, a part of Monitored) |
| The line in step 4 and on the Overview (`alsoMonitoredLine(n)`) | n = 1: "1 device is also monitored by another agent · its data is sent once by each"; else "6 devices are also monitored by another agent · their data is sent once by each" (`formatCount`) |
| Overview section heading | "Devices more than one agent monitors" |
| Overview button after the line, joined by " · " | "See them" / "Hide them"; for one device "See it" / "Hide it" |
| Overview list | columns "Device", "IP", "Also monitored by"; the cell is `<names>` with its first letter capitalized ("Acme Retail – Lab", "An agent outside your setups"); at most 50 rows, then "Showing 50 of 9,870." |
| Notes | `SETUP_NOTES.excludeShared` "Monitored by more than one agent" (step 4's line); `LIVE_NOTES.overviewShared` "Devices more than one agent monitors" (the Overview's heading); `SETUP_NOTES.excludeDevices` and `LIVE_NOTES.headerPicker` reworded. Texts in Task 5 |
| Devices polled from outside (`data/sampleData.ts`) | `POLLED_OUTSIDE_IDS = ['dev-2061', 'dev-2062']`: NJ-SEC-DC02-RTR1 `10.10.16.1` and NJ-SEC-DC02-RTR2 `10.10.16.2`, Cisco ASR 1001-X |
| The Lab's ranges (`data/sampleData.ts`) | `LAB_TARGETS_TEXT = '10.10.30.0/24\n10.10.24.9-10.10.24.12'`: the 64 lab devices (`dev-10165` to `dev-10228`) and HQ01's core switches NY-NYC-HQ01-SW1 to SW4 (`dev-9` to `dev-12`, `10.10.24.9` to `.12`, Cisco Catalyst 9300-48P): 68 |
| Counts | Production alone: 2 shared. Production with the Lab: 6 (4 "Acme Retail – Lab", 2 outside). The Lab: 4 ("Acme Retail – Production"). Production's step 4 still "Discovery found 10,214 devices · 9,870 to monitor · 344 excluded"; the Lab's "Discovery found 68 devices · 68 to monitor · 0 excluded"; the Lab's Integrations row "68 devices · 2 machines" (09 T12) |
| Names | `logic/sharedDevices.ts`: `OUTSIDE_AGENT`, `type AlsoBy = ReadonlyMap<string, string>`, `alsoMonitoredBy(a, setupId)`, `interface SharedDeviceRow { id; hostname; ip; alsoBy }`, `sharedDeviceRows(s, alsoBy)`, `alsoMonitoredLine(n)`; `useAlsoMonitoredBy()` in `useAlsoMonitoredBy.ts`; `ExcludeRow.alsoBy: string \| null`; `ExcludeShow` gains `'shared'`; test helpers `labLive()` and `accountOf(...)` in `logic/testStates.ts` |

## Decisions (mine, where the spec is silent)

- **What a setup monitors:** the devices it has found, by its step 2 answers in force, that no rule
  or exclusion of its own takes out (as the profiles and the plan count them), live or not. Why: 09
  Task 9's reviewed reading, and the warning shows before go live, while the customer can exclude.
- **Only devices both monitor carry the warning;** a device this setup excludes shows only its
  exclusion, and the other setup's row loses the warning. Why: "Also", and the spec's "devices both
  setups monitor"; excluding in one setup is how the customer ends it.
- **Step 2's quoted phrase is step 4's fourth Show choice**, "Monitored by more than one agent", a
  part of Monitored (as Building profile is of SNMP in `deviceRows.ts`). Why: step 2 says the
  devices "will show" it, and among 10,214 rows the choice is how they are found.
- **Step 4's note goes on a line of its own** under the count line, shown only while the setup
  shares a device. Why: a note wraps a block or a line, and the line says how many and that each
  agent sends the data (§4); an inline note on the Show select would stretch the flex toolbar.
- **The 2 devices polled from outside** are DC02's first two routers, a fixed sample fact by id,
  shown in any setup that monitors them, with no Demo control. Why: §9's "from the start"; they are
  off step 4's first page and in no test that reads whole rows or pages; Show finds them.
- **The Lab's 4 core switches** are HQ01's first four Catalyst 9300s, the dash range
  `10.10.24.9-10.10.24.12`. Why: the lab is on HQ01's site, the range holds exactly those 4, and they
  head the Lab's step 4.
- **The same answer while it says the same:** each setup's monitored ids are worked out once per
  stored setup object, and a setup gets its previous map back when the new one has the same
  entries. Why: step 4's table is kept per map, so another setup's tick no longer rebuilds 10,214
  rows (09 Task 11's ruling on subscriptions and its review's Minor 1).
- **The Overview's section** sits between "Flow and syslog" and "Discovery" while the setup shares
  a device; "See them" opens the list in place, at most 50 rows. Why: §7's order; it is a warning,
  and step 4, where Show lists every one, is where the customer acts.

## Review Focus

1. Production with the Lab: the 4 switches are monitored, counted and sized by both (9,870 and 68
   to monitor), each step 4 shows "Also monitored by <the other>", and Production also its 2 "Also
   monitored by an agent outside your setups" (Tasks 1, 3; 09 T12).
2. Exclude NY-NYC-HQ01-SW1 in the Lab → "Excluded by you" there; Production's row reads "Monitored"
   and its counts don't move; Include → both warn again (Task 3).
3. A tick in Production with the Lab's step 4 open → the same map, so no rebuild (Task 1).
4. Step 2's lines in the spec's words, one per range and setup; Start discovery stays on (Task 2).
5. A setup that shares nothing: no step 4 line, no Overview section (Tasks 6, 8).

## What the new rule cancels or changes in 09's ledger

For the controller to record in 09's ledger. T = this plan's tasks.

| 09 ledger item | Now |
|---|---|
| Task 9 ruling: a device more than one setup would monitor stays with the setup added first | **Cancelled.** Every setup that monitors it keeps it and names the others (T1, T3) |
| Task 9 review Minor 1: an empty answer at once for an account of one setup | **Cancelled.** One setup can still share its 2 devices polled from outside; T1's memo per stored setup does the saving |
| Task 10 ruling (→ phase end): the flag's second sentence says who keeps the devices | **Cancelled.** The spec's sentence, "Devices both setups monitor will show 'Monitored by more than one agent'." (T2) |
| Task 11 ruling (→ phase-end follow-up): a device another setup monitors leaves this setup everywhere (profiles, plan, review, step 6) | **Cancelled.** Nothing leaves; never built. T3 and 09 T12 pin that Production's numbers don't move |
| Task 11 review Minor 3: "No monitored devices in …" beside "Monitored by …" rows | **Cancelled** (moot): a shared device can be selected |
| Task 11 review Minor 4: excludeRows.ts says the table "agrees with the plan" | **Cancelled** (true again); T3 rewrites that header |
| Task 9 accepted line format `<range> overlaps <setup>'s <range>` | **Changed:** `<range> overlaps <setup>`, one per range and setup, plus the spec's sentence (T2). Typed ranges only: kept |
| Task 9 carry: call `monitoredElsewhere(account, state.id)` with the account | **Changed:** the screens call `useAlsoMonitoredBy()` (T3), the hook Task 11 review's Minor 2 asked for |
| Task 9 review ⚠️: the not-live pending-edit case (added in Task 10) | **Changed:** the same cases for `alsoMonitoredBy` (T1); the old ones go (T4) |
| Task 10 review Minor 1: Continue tested only before the first discovery | **Changed:** T2 adds the case after discovery |
| Task 10 ⚠️: confirm the flag and step 4's "Monitored by …" end to end | **Changed:** confirm step 2's line, step 4's "Also monitored by …" and Show's choice agree (the walk) |
| Task 10 ⚠️: both sample setups show the flag though Production excludes the lab range | **Changed:** still so for `10.10.30.0/24`; the Lab also flags `10.10.24.9-10.10.24.12`, whose devices are shared (the walk) |
| Task 11 ruling: the count line reads `excludeShowCounts`; the exclusions.ts comment | **Changed:** it still does, and a shared device now counts as monitored (T3); the comment is reworded (T4) |
| Task 11 ruling (→ phase end): another setup's tick rebuilds the 10k-row table; review Minor 1 | **Changed:** closed by T1's same-map rule; step 4 still subscribes to the account |
| Task 11 review ⚠️: row height (Status `minHeight` 19) | **Changed:** shared rows have their box; check two-line amber statuses keep rows level (the walk) |
| Task 11 ruling: separate Lab fixtures per test file | **Changed:** the new tests share `labLive()` (four files need the same two-range Lab); the old fixtures go with their tests |
| 09's plan: Global Constraints, Decisions, Review Focus, Task 12, Phase end | **Changed:** amended in place on 2026-12-09 |

Unchanged: Task 9's reading of other setups' answers in force, with the asking setup's flag
following its own box; Task 10 review's Minors 2–3; Task 11's `excludeCounts` minor (→ 11 Task 7);
the 06a carry to Task 12.

---

**Order.** Tasks 1, 2 and 5 can run at once in side worktrees (they touch different files). Task 3
after 1; Task 4 after 2 and 3; Task 6 after 3 and 5; Task 7 after 1–6, once 08a and 08c are in
`network-agent-deployment`; Task 8 after 7. Then 09 Task 12 (amended), then the walk below.

### Task 1: Who else monitors a device (logic)

**Files:** Create `logic/sharedDevices.ts` (+ `sharedDevices.test.ts`). Modify `data/sampleData.ts`
(`LAB_TARGETS_TEXT`, `POLLED_OUTSIDE_IDS`, at the end), `logic/testStates.ts` (`labLive()`, `accountOf`).

**Interfaces:**
- Consumes: `setupView` (`logic/setups.ts`), `foundDevices`, `exclusionOf`, `oncePerState`, `formatCount`.
- Produces: the values table's names. `alsoMonitoredBy(a: NetworkAgentAccount, setupId: string):
  AlsoBy`; `sharedDeviceRows(s: NetworkAgentState, alsoBy: AlsoBy): ReadonlyArray<Readonly<
  SharedDeviceRow>>`; `alsoMonitoredLine(n: number): string`; `labLive()` = `{ ...withoutRules(
  liveOver(LAB_TARGETS_TEXT)), id: 'setup-2', name: 'Acme Retail – Lab' }`; `accountOf(...setups)` =
  `{ setups, pickedId: setups[0].id, nextSetupSeq: setups.length + 1, localProfiles: {} }`.
  `monitoredElsewhere` stays until Task 4.

- [ ] **Step 1: Write the failing tests** (Production is `liveOver()`):
  - `a device both setups monitor is also monitored by the other, in each`: with `labLive()`,
    Production's map is dev-9..12 → "Acme Retail – Lab", then dev-2061, dev-2062 → "an agent outside
    your setups" (6); the Lab's is dev-9..12 → "Acme Retail – Production" (4).
  - `a device either setup excludes is not shared`: no lab device is in either map (`rule-3`);
    excluding dev-9 in Production, or in the Lab, takes it out of both maps.
  - `the 2 devices polled from outside show in a setup that monitors them`: Production alone → those
    2; `liveOver('10.64.0.0/16')` → none; Production excluding dev-2061 → dev-2062 only.
  - `the others are named in the order the setups were added, the agent outside last`: beside
    Production, `setup-2` "Acme Retail – Lab" and `setup-3` "Setup 3", both live over
    `10.10.16.0/30` with no rules → Production's dev-2061 reads "Acme Retail – Lab, Setup 3 and an
    agent outside your setups"; with `setup-2` alone, "Acme Retail – Lab and an agent outside your
    setups".
  - `another setup's edit of its ranges counts once it is applied, not before`, and the same before
    go live (steps 3 and 4), as `ownership.test.ts` has them for `monitoredElsewhere`; `a setup that
    has found no device yet shares none`; `a device that is only pinged is still shared` (Production's
    SNMP default off by `setDefault`); `an unknown id: nothing`.
  - `the same map comes back while it says the same`: Production copied with a new `fleet` object →
    the Lab's map `toBe` the earlier one; dev-9 excluded in Production → a new map without it.
  - `sharedDeviceRows lists them in found order, with who else monitors each`: first `{ id: 'dev-9',
    hostname: 'NY-NYC-HQ01-SW1', ip: '10.10.24.9', alsoBy: 'Acme Retail – Lab' }`; the same array
    again for the same state and map. `alsoMonitoredLine` for 1, 6 and 9870.
- [ ] **Step 2: Run** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/sharedDevices.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** A setup's monitored ids: a `WeakMap` keyed by the stored setup object
  (profiles don't enter into it), holding `{ order: string[]; has: Set<string> }` from
  `foundDevices(setupView(a, setup))` where `exclusionOf(view, d).kind === 'monitored'`.
  `alsoMonitoredBy`: an unknown id → one shared empty map; else, kept per account, for each id of
  the asked setup's `order`, the names of the other setups whose `has` holds it, in account order,
  then `OUTSIDE_AGENT` if `POLLED_OUTSIDE_IDS` holds it, joined ("A", "A and B", "A, B and C"); then
  if the last map handed out for that setup id (a module-level `Map`) has the same entries in the
  same order, hand that one back. `sharedDeviceRows`: `foundDevices(s)` the map holds, in order,
  kept per state (`oncePerState`) and per map (`WeakMap`), as `excludeRows`' tables are. Comments in
  `ownership.ts`'s style: why the account and not a view, why the same map.
- [ ] **Step 4: Run** the file → PASS, then `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(network-agent): who else monitors each device a setup monitors" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 2: Step 2's line in the spec's words (parallel with Task 1)

**Files:** Modify `logic/ownership.ts` (`rangeOverlaps` only), `setup/TargetsSection.tsx`. Test
`logic/ownership.test.ts` (its `rangeOverlaps` assertions), `setup/TargetsSection.test.tsx`.

**Interfaces:** Consumes 09 Tasks 9–10's `rangeOverlaps` and `OverlapList`. Produces
`rangeOverlaps(a, setupId): string[]`: "10.10.0.0/16 overlaps Acme Retail – Lab", one per range of
this setup and other setup sharing an address, in this setup's typed order and then the setups'
order, each once. The rest stays: this setup's ranges as typed, the others' in force
(`savedMonitor(other) ?? other.monitor`), never-scan lists and exclusions not taken off.

- [ ] **Step 1: Change the tests and add two.** Every `rangeOverlaps` expectation loses `'s <their
  range>`; in `every overlap is listed once, …` the list is "10.10.0.0/16 overlaps B", "10.20.0.0/16
  overlaps B", "10.20.0.0/16 overlaps C". In `TargetsSection.test.tsx`, `STAYS` becomes `BOTH =
  "Devices both setups monitor will show 'Monitored by more than one agent'."` and each flag reads
  "10.10.0.0/16 overlaps Acme Retail – Lab. " + `BOTH`. New: `two ranges of one setup inside mine
  are one line`; `after discovery, with the line showing, Continue is on` (Task 10 review's Minor 1).
- [ ] **Step 2: Run** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/ownership.test.ts src/features/network-agent/setup/TargetsSection.test.tsx 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** The line is `` `${mine.text} overlaps ${name}` `` (the `Set` gives each
  once); `OverlapList` writes `` `${overlap}. ${BOTH}` ``, amber, never blocking; comments say why.
- [ ] **Step 4: Run** the two files → PASS, then `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(network-agent): step 2 says which setup a range overlaps" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 3: Step 4 treats a shared device as monitored

**Files:** Create `useAlsoMonitoredBy.ts`. Modify `logic/excludeRows.ts`, `setup/ExcludeTable.tsx`,
`setup/StepExclude.tsx`. Test the three beside them.

**Interfaces:**
- Consumes: Task 1's `alsoMonitoredBy`, `AlsoBy`, `labLive()`, `accountOf`; `useNetworkAgent`,
  `useNetworkAgentAccount`.
- Produces: `useAlsoMonitoredBy(): AlsoBy`; `ExcludeRow` with `status: 'monitored' | 'rule' | 'you'`
  and `alsoBy: string | null`; `ExcludeShow` gains `'shared'`; `excludeShowCounts(s, alsoBy)` with
  `shared`; `excludeRows` and `monitoredIds` take `alsoBy` where they took `elsewhere`.

- [ ] **Step 1: Replace Task 11's tests with the new rule's** (Production `liveOver()`, the Lab
  `labLive()`; Production always shares its 2 devices polled from outside):
  - `excludeRows.test.ts`: `a device another setup monitors too is monitored here, with who else
    does` (Production: 9,864 "Monitored", 4 "Also monitored by Acme Retail – Lab", 2 "Also monitored
    by an agent outside your setups", the rules' 38, 242, 64; the Lab: 64 and 4 "Also monitored by
    Acme Retail – Production"); `a device this setup excludes carries no warning` (dev-9 excluded:
    "Excluded by you", `alsoBy` null); `shared devices count as monitored, and Show's fourth choice
    keeps them` (`{ all: 10214, monitored: 9870, excluded: 344, shared: 6 }`); `the monitored ids
    include the shared devices`; keep `a device the other setup excludes is like any other` and the
    table-kept test on the new map. Full-row `toEqual`s gain `alsoBy: null`.
  - `ExcludeTable.test.tsx`: `Production's step 4 shows the core switches as Also monitored by Acme
    Retail – Lab` (SW1's status in `var(--amber)`, row not muted, Show lists "Monitored by more than
    one agent (6)"); `a shared device has its box and no Include, and excluding it here leaves the
    other setup alone` (exclude SW1 in the Lab; setup-1's `review.excluded` unchanged); `the Lab's
    step 4 shows its 68 devices as monitored, the 4 switches first` (`['All (68)', 'Monitored (68)',
    'Excluded (0)', 'Monitored by more than one agent (4)']`); `Show's Monitored by more than one
    agent lists them` (SW1–SW4, then NJ-SEC-DC02-RTR1, -RTR2); `select by range picks a shared device
    like any other` ("4 monitored devices in 10.10.24.9-10.10.24.12"); `a change in the other setup
    shows at once, and the selection stays` (Lab: SW1, SW2 selected; Production excludes dev-9 → SW1
    "Monitored", SW2 warns, "Exclude 2 selected"). Every other Show list gains "Monitored by more
    than one agent (2)".
  - `StepExclude.test.tsx`: keep `the count line is Production's as before with the Lab beside it`;
    `the count line counts a shared device as monitored` replaces Task 11's (the Lab: "Discovery
    found 68 devices · 68 to monitor · 0 excluded", unchanged when Production excludes dev-9).
- [ ] **Step 2: Run** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/excludeRows.test.ts src/features/network-agent/setup/ExcludeTable.test.tsx src/features/network-agent/setup/StepExclude.test.tsx 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** `excludeRows.ts`: `exclusionOf` decides the status; a monitored device
  the map holds gets `alsoBy` and `statusText` `` `Also monitored by ${alsoBy}` ``, any other row
  `alsoBy: null`; `SHOW_FILTERS.shared` keeps `alsoBy !== null`; `Elsewhere` gives way to `AlsoBy`;
  the header says a shared device is monitored here, so the table agrees with the plan again.
  `useAlsoMonitoredBy.ts`: `alsoMonitoredBy(useNetworkAgentAccount(), useNetworkAgent().id)`, the one
  place that asks with the account (09 Task 9). `ExcludeTable.tsx`: the hook; `SHOW_LABELS.shared =
  'Monitored by more than one agent'`; `canInclude` is `!monitored`; the status words in
  `var(--amber)` when `row.alsoBy !== null`. `StepExclude.tsx`: the hook; the count line stays on
  `excludeShowCounts`. Comments follow the rule.
- [ ] **Step 4: Run** the three files → PASS, then `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(network-agent): step 4 monitors a device another setup monitors too" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 4: The one-setup rule's code goes

**Files:** Modify `logic/ownership.ts`, `logic/exclusions.ts` (the `excludeCounts` comment). Test
`logic/ownership.test.ts`.

**Interfaces:** Consumes Tasks 2–3 (`grep -rn monitoredElsewhere src` finds no caller). Produces
`logic/ownership.ts` with only `rangeOverlaps`.

- [ ] **Step 1: Delete the old rule's tests:** `devices the other setup monitors, with its name`, `a
  device the other setup excludes is free`, `a device two setups would both monitor stays with the
  one added first`, `a device is named for the first setup that monitors it`, `a device that is only
  pinged is still monitored`, `an account is worked out once, and a changed account on its own`, and
  every `monitoredElsewhere` assertion in tests that also check `rangeOverlaps` (Task 1 covers them).
- [ ] **Step 2: Implement.** Delete `monitoredElsewhere`, `computeOwners`, `Owner`, `Kept`, `keptOf`,
  `NOTHING` and imports only they used; the header says the file finds ranges two setups both cover
  and the shared devices are in `sharedDevices.ts`. `excludeCounts`' comment: step 4's count line and
  Show give the same numbers, since a shared device is monitored here.
- [ ] **Step 3: Run** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic 2>&1 | tail -n 40`, `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40` → clean.
- [ ] **Step 4: Commit** `git commit -m "refactor(network-agent): the one-setup rule for devices goes" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 5: The notes (parallel with Tasks 1–4)

**Files:** Modify `notes/setupNotes.ts`, `notes/liveNotes.ts`. Test `notes/setupNotes.test.ts` (KEYS
gains `excludeShared`: "The 17 elements"), `notes/liveNotes.test.ts` (keys and titles gain
`overviewShared`).

**Interfaces:** Produces `SETUP_NOTES.excludeShared` (Task 6 pins it), `LIVE_NOTES.overviewShared`
(Task 8 pins it), and the rewording of `excludeDevices` and `headerPicker`. Behaviour notes, verbatim:
- `excludeDevices`: What happens unchanged. *Backend:* "Rules and single exclusions are saved with
  the setup, and later discoveries apply them to the devices they find. An excluded device isn't
  polled and isn't counted when sizing." Its Open question goes (it moves, reworded, below).
- `excludeShared`, title "Monitored by more than one agent". *What happens:* "Nothing stops another
  setup, or an agent outside the setups, from monitoring a device this setup monitors. The device
  is monitored here like any other and can be excluded or included as usual; its row names who
  else monitors it, and Show lists them together. Today, customers who split their ranges across
  kTranslate containers by hand get such devices polled twice without being told." *Backend:* "The
  account knows which devices each of its setups monitors, so the warning can name the other setup.
  Each agent polls the device and sends its data, so its data arrives once from each, and the device
  must stay one entity whichever setups poll it." *Open question:* "What does the device's entity
  show when two setups poll it, and how does a setup learn that an agent outside the Network Agent
  polls a device too? What happens to its entity and history if it moves from one setup to
  another?"
- `overviewShared`, title "Devices more than one agent monitors". *What happens:* "Lists the
  devices this setup monitors that another setup, or an agent outside the setups, monitors too,
  each with who else does. Nothing blocks it; excluding a device in one setup's step 4 ends it
  there." *Backend:* "Each agent polls the device and sends its data, so its data arrives once from
  each, and the device must stay one entity whichever setups poll it." *Open question:* "How does a
  setup learn that an agent outside the Network Agent polls a device, and what happens to a
  device's entity and history if it moves from one setup to another?"
- `headerPicker`: What happens unchanged. *Backend:* "Each machine belongs to one setup, the one
  whose join token it ran. A device can be monitored by more than one setup, and then shows a
  warning in each. Profiles belong to the account, and each setup sets its own polling defaults and
  overrides."

- [ ] **Step 1: Write the failing tests:** the key lists and titles; `excludeDevices has no open
  question and doesn't say a device can't be included`; `headerPicker says a device can be monitored
  by more than one setup`.
- [ ] **Step 2: Run** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/notes 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the four texts; the files' header comments count their notes anew.
- [ ] **Step 4: Run** the folder → PASS, then `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `git commit -m "docs(network-agent): notes for a device more than one agent monitors" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 6: Step 4's line and its note

**Files:** Modify `setup/StepExclude.tsx`. Test `setup/StepExclude.test.tsx`.

**Interfaces:** Consumes Task 3's `useAlsoMonitoredBy` and `excludeShowCounts(...).shared`, Task 1's
`alsoMonitoredLine`, Task 5's `SETUP_NOTES.excludeShared`, `Noted`. Produces the line under step 4's
count line.

- [ ] **Step 1: Write the failing tests:** `the line under the count line says how many another
  agent monitors too` (Production alone: "2 devices are also monitored by another agent · their data
  is sent once by each"; with the Lab "6 devices …"; the Lab picked "4 devices …"); `no line when the
  setup shares nothing, or before discovery is done` (live over `10.64.0.0/16`); `the line carries
  its note before Devices found's` (`cardNames()` is `['Note 1: Monitored by more than one agent',
  'Note 2: Exclude devices']`, which the old `['Note 1: Exclude devices']` test becomes; notes off:
  no pins, the line stays).
- [ ] **Step 2: Run** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/setup/StepExclude.test.tsx 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** After the count line, while discovery is done and `shared > 0`, a
  `<p>` of its own with `alsoMonitoredLine(shared)` inside `<Noted note={SETUP_NOTES.excludeShared}>`:
  `var(--amber)`, margin `0 0 12px`, a polite live region (`aria-live`, `aria-atomic`) as the count
  line is, so a new number is read out.
- [ ] **Step 4: Run** the file → PASS, then `npm test 2>&1 | tail -n 40` → PASS; look at step 4 at
  1280 and 1366 px, notes on and off: the line, its card level with it, two-line amber statuses.
- [ ] **Step 5: Commit** `git commit -m "feat(network-agent): step 4 says how many devices another agent monitors too" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 7: Merge network-agent-deployment once 08a and 08c have landed

It waits for 08a (with phase 12), 08b Task 2 and 08c in `network-agent-deployment`: Task 8 needs
08a's Overview, 09 Task 12 needs 08c's Integrations row.

**Files:** the conflicts, expected with their resolution: `overview/FleetOverview.tsx` (+ test), 09
Task 6's picker against 08a's layout → 08a's layout with the picker in its title row inside the
`NotesLayout`; `logic/summary.ts`, `src/features/integrations/IntegrationsPage.tsx` (+ tests), 09
Task 7's row per setup against 08c's words → a row per setup in 08c's words;
`data/sampleData.ts`, `logic/testStates.ts`, `notes/liveNotes.ts` → keep both sides; plans under
`docs/` → `network-agent-deployment`'s.

**Interfaces:** Produces 08a's Overview (its sections, and a heading carrying its note as the
Machines heading carries `LIVE_NOTES.overviewMachines`) for Task 8, and 08c's words for 09 Task 12.

- [ ] **Step 1: Check** `git log --oneline network-agent-deployment | head -n 30` shows 08a's, 08b
  Task 2's and 08c's merges; if one is missing, stop and report BLOCKED.
- [ ] **Step 2: Merge** `git merge network-agent-deployment` in the notes worktree; resolve as above;
  `npx tsc -b 2>&1 | tail -n 40` → clean.
- [ ] **Step 3: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → clean,
  fixing only what the merge broke, each fix named in the report.
- [ ] **Step 4: Commit** `git commit -m "Merge network-agent-deployment (08a, 08b T2, 08c) into network-agent-r2-setups" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 8: The Overview's list of devices more than one agent monitors

Last, after Task 7: it needs the Overview as 08a rebuilds it.

**Files:** Create `overview/SharedDevices.tsx` (+ test). Modify `overview/FleetOverview.tsx` (+ test).

**Interfaces:** Consumes Task 1's `sharedDeviceRows`, `SharedDeviceRow`, `alsoMonitoredLine`; Task
3's `useAlsoMonitoredBy`; Task 5's `LIVE_NOTES.overviewShared`; Task 7's Overview; `Button` (ghost,
small); `overview/tableStyles.ts`; `formatCount`. Produces `SharedDevices({ rows }: { rows:
ReadonlyArray<Readonly<SharedDeviceRow>> })`.

- [ ] **Step 1: Write the failing tests.** `SharedDevices.test.tsx`: `the line says how many and
  that each sends the data once` (6 rows: the line, a "See them" button with `aria-expanded="false"`,
  no table); `See them lists each device with who else monitors it` ("NY-NYC-HQ01-SW1", "10.10.24.9",
  "Acme Retail – Lab" … "NJ-SEC-DC02-RTR1", "10.10.16.1", "An agent outside your setups"; "Hide
  them", `aria-expanded="true"`, which folds it); `one device: is, its, See it`; `more than 50: the
  first 50 and how many there are` (60 rows → "Showing 50 of 60."). `FleetOverview.test.tsx`: `the
  section sits between Flow and syslog and Discovery while the setup shares a device` (live
  Production, its line with 2); `with the Lab beside it, Production lists 6, and the Lab's Overview
  its 4 as also monitored by Acme Retail – Production`; `no section when the setup shares nothing`
  (live over `10.64.0.0/16`); `the section's heading carries its note` (notes off: no card, the
  section stays).
- [ ] **Step 2: Run** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/overview/SharedDevices.test.tsx src/features/network-agent/overview/FleetOverview.test.tsx 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** `SharedDevices`: a `<p>` with `alsoMonitoredLine(rows.length)`, " · "
  and the button ("See them" / "Hide them", "See it" / "Hide it" for one; `aria-expanded`,
  `aria-controls`), closed at first and not saved; open, a table `aria-label` "Devices more than one
  agent monitors" with columns "Device", "IP" (no wrap) and "Also monitored by" (the names, first
  letter capitalized), the first 50 rows, then "Showing 50 of <n>." when there are more.
  `FleetOverview`: `sharedDeviceRows(state, useAlsoMonitoredBy())`; while it has a row, a section
  "Devices more than one agent monitors" after "Flow and syslog" (after "Machines" when that one is
  left out) and before "Discovery", its heading carrying `LIVE_NOTES.overviewShared` as the Machines
  heading carries `overviewMachines`, holding `<SharedDevices rows={…} />`.
- [ ] **Step 4: Run** the two files → PASS; `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 |
  tail -n 40` → clean; look at the Overview at 1280 and 1366 px, notes on and off, list open.
- [ ] **Step 5: Commit** `git commit -m "feat(network-agent): the Overview lists devices more than one agent monitors" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

---

## Phase end

After Task 8, `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` clean. The walk
needs the Lab sample, so it runs after 09 Task 12, within 09's phase-end walk: notes on at 1280 px,
then 1366 px, then notes off, with the values table's texts.
1. Reset; the Demo's journey takes Production live. The Overview's section lists the 2 DC02 routers;
   step 4 (the summary's Edit) has the line (2) with its note and Show's fourth choice (2).
2. Add a setup → the Lab → Fill in: step 2's two lines, Start discovery on; discovery finds 68. Its
   step 4: SW1–SW4 first, "Also monitored by Acme Retail – Production", the line (4); exclude SW1,
   include it again. Step 6 (2 machines), live: the Lab's Overview lists 4.
3. The picker to Production: its Overview lists 6; step 4 warns on the 4 switches with its count
   line unchanged; step 2 shows "10.10.0.0/16 overlaps Acme Retail – Lab. …". Integrations: the Lab's
   row "68 devices · 2 machines". Delete the Lab: Production lists 2 again.
Check two-line amber statuses keep step 4's rows level, the longer Show list wraps the toolbar
cleanly at 1280 with notes on, and the Overview's list fits beside the notes. Commit; update 09's
ledger and the additions' progress file.

## Requests

| To | Request |
|---|---|
| 09's plan | Amended in place with this plan (Global Constraints, Decisions, Review Focus, Task 12, Phase end); the notes worktree's copy arrives with Task 7's merge |
| 09's ledger | Record the table above, and that 09 Task 12 now follows this phase's Task 8 |
| The index | Its Phases row for 15 and "When this runs" item 1: 15's Task 7 merges `network-agent-deployment` in once 08a and 08c have landed, Task 8 follows it, and 09 Task 12 follows Task 8 |
| Plan 13, when it merges `network-agent-deployment` after 09 | Keep this phase's edit of `SETUP_NOTES.excludeDevices` (no "can't be included" sentence, no Open question) inside 13's rewording; step 4's notes are then "Monitored by more than one agent" (Production shows its line from the start) before "Exclude devices", which 13's note tests follow; this phase's tests that remove `rule-3` follow 13's move of `10.10.30.0/24` to step 2; in `StepExclude.tsx` 13's "Also excluded: …" line and the shared line both stay |
| Plan 04 of the additions | Place none of the 542 devices that answer only ping inside the Lab's ranges, so the Lab finds 68; count a device monitored with ping only among a setup's monitored ids in `logic/sharedDevices.ts`, with a test, so two setups monitoring it both warn |
| Plan 08c | Its quote "the Lab setup's row reads '64 devices · 2 machines'" now reads 68 (no 08c task tests it) |

## Self-check against the spec

§7 Several setups: nothing blocks a shared device and each setup monitors it (Tasks 1, 3); step 2's
line verbatim with Start discovery on (2); step 4's "Also monitored by …", excluded or included as
usual (3); the Overview's list with its line verbatim (8); "an agent outside your setups" (1, 3, 8);
a machine in one setup (unchanged). §4: the two rows' notes, with §12 item 9's open question (5).
§9: the Lab's 4 core switches, 68 in all (1, 09 T12), and the 2 devices polled from outside from the
start (1). §11: the user's decision of 2026-11-23; "one setup at most" overturned (3, 4).
