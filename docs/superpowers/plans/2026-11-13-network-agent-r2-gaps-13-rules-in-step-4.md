# Revision 2 additions, phase 13: Exclusion rules in step 4 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step 2 keeps only exclusions by IP, with one line saying the other rules come in step 4;
step 4 holds the rules by MAC vendor or hostname, with Add rule, edit and remove, and one line for
step 2's IP exclusions. The fill sets only step 2's IP exclusion and a new Demo control adds the
printer and camera rules in step 4. A save made before the change keeps every rule.

**Architecture:** One saved list stays (`review.rules`): an IP exclusion is a `range` rule, made and
shown only in step 2; `mac-vendor` and `hostname` rules only in step 4 (Decision 1). Logic in
`logic/exclusions.ts`; the cards in `review/ExclusionRules.tsx` (`IpExclusions` for step 2,
`ExclusionRules` for step 4) and `review/RuleForm.tsx`. Paths are under `src/features/network-agent/`.

**Tech Stack:** React 18, Vite, TypeScript, Vitest with Testing Library, as the repo has them.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` ("revision 2"): the
"Updated 2026-12-09" note; §6 step 2 (Exclude IP ranges, the line to step 4) and step 4 (Exclusion
rules, the Also excluded line, the devices found); §4's rows "Step 2 · Never scan, Exclude IP ranges"
and "Step 4 · Exclusion rules, Exclude devices"; §7 "Editing the setup later"; §9; §10; §11. The
additions spec §4 and §12. Wireframes `2-what-to-monitor.svg` and `4-exclude-devices.svg` in
`docs/network-agent-onboarding/wireframes/` (their examples are the journey's, not the sample's).
**Index:** `2026-11-13-network-agent-r2-gaps-00-index.md`, binding.

**Branch and lane:** `network-agent-r2-gaps-13`, worktree
`~/.superpowers/scratch/onboarding/network-agent-r2-gaps/worktrees/p13` (from `network-agent-deployment`
at a42ea8c, `npm install` done). Tasks 1–4 run now on main's code. **Task 5 waits** until revision 2's
06b → 08a (with 12) → 08b T2 → 08c → 09 (with 15) have merged, then merges them in; Tasks 6–13 build
on that code. The phase lands before 14 and the additions' 01.
**Progress:** `docs/superpowers/plans/2026-11-13-network-agent-r2-gaps.progress.md` and the lane's
ledger, `<p13>/.superpowers/sdd/2026-11-13-network-agent-r2-gaps-13-rules-in-step-4/progress.md`.
**Scratch folder:** `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/` (this phase's files in
its `p13/` subfolder).

## Values

| What | Value |
|---|---|
| Step 2's card heading, hint | "Exclude IP ranges (optional)"; "Devices in these ranges are discovered but not monitored, such as a lab." |
| Step 2's add row | the box labelled "Range" (placeholder "e.g. 10.64.60.0/24") and the button "Add range"; no "Rule type" picker; editing shows the Range box, Save, Cancel |
| Step 2's rows | "Range 10.10.30.0/24 · removes 64 devices"; until discovery is done "Range 10.10.30.0/24 · Applies as devices are found"; buttons "Edit Range 10.10.30.0/24", "Remove Range 10.10.30.0/24" (as built) |
| Step 2's line to step 4 | "Rules by MAC vendor or hostname come in step 4, once devices are found." (spec, verbatim), last in the card |
| Step 4's card | heading "Exclusion rules", hint "Rules also apply to future discoveries.", button "Add rule" (as built); "Rule type" offers "MAC vendor", "Hostname contains", MAC vendor first |
| Step 4's rows (sample) | "Hostname contains printer · removes 38 devices", "MAC vendor Axis Communications · removes 242 devices" |
| Step 4's line for step 2's | "Also excluded: 64 devices in 10.10.30.0/24, set in step 2." (index, verbatim); "1 device in 10.10.30.5"; two "in 10.10.30.0/24 and 10.64.60.0/24"; three or more "in A, B and C"; before discovery is done "Also excluded: devices in 10.10.30.0/24, set in step 2."; no line without IP exclusions. Under the rules, above the add row |
| Step 4's count line | after the fill alone "Discovery found 10,214 devices · 10,150 to monitor · 64 excluded"; after the control "… · 9,870 to monitor · 344 excluded" |
| Step 4's table, a device an IP exclusion takes | "Excluded in step 2: 10.10.30.0/24" (was "Excluded by rule: IP range 10.10.30.0/24"); Include as for a rule |
| Demo control | "Add Acme Retail's exclusion rules" (index, verbatim), right after "Skip discovery to the end" |
| Sample | IP exclusion `10.10.30.0/24` (64 lab devices); step 4's rules hostname contains `printer` (38), MAC vendor `Axis Communications` (242), in that order |
| Ids on the click path | the fill on a new setup: `rule-1` range, counter 2; the control: `rule-2` hostname printer, `rule-3` mac-vendor Axis Communications, counter 4 |
| Setup summary | What to monitor: "IP exclusions: 10.10.30.0/24 · 64 devices" right after "Never scan: …" ("IP exclusions: none"), in place of "Exclusion rules: 3 · 344 devices"; Excluded devices: "344 devices excluded · 2 rules · 0 by you · 0 exceptions" |
| Notes | `monitorExclusions` titled "Never scan and IP exclusions"; `excludeDevices` titled "Exclusion rules and excluded devices", pinned on step 4's rules card |
| Code names | `RuleStep`, `kindsMadeIn`, `rulePreviewsIn`, `alsoExcludedLine`, `addSampleExclusionRules` (`logic/exclusions.ts`); `IpExclusions` (`review/ExclusionRules.tsx`); `SAMPLE_IP_EXCLUSION`, `SAMPLE_RULES` (`data/sampleData.ts`); `filledSample` (`logic/testStates.ts`) |

## Decisions (mine, where the spec is silent)

1. **One list, two cards.** Step 2's IP exclusions stay `range` rules in `review.rules`; each card
   shows and makes only its own kinds. Why: a save from before needs no migration (Review Focus 7
   holds by construction), everything that reads the list keeps working, and a changed IP exclusion
   still applies at once, as §6 asks of step 2 after discovery.
2. **Counting stays first match in the order added**, whichever step made the rule, so the counts add
   up to the excluded total, as built. An IP-first order would change built counts (10.64.60.0/24
   from 232 to 240) for a case the sample doesn't have.
3. **Each card offers one step's kinds** (§6): step 2's has no picker and its edit keeps a range;
   step 4's offers MAC vendor and Hostname contains. "(optional)" as the Never scan heading beside it.
4. **Step 4's line** sits under the rules, above the add row (§6 "under them"), sums step 2's rows
   and has no count until discovery is done, as the rows do.
5. **A device an IP exclusion takes** reads "Excluded in step 2: <range>", since step 4 lists no such
   rule; Include still makes it an exception (§6 step 4).
6. **The fill and the control** (§10): the fill replaces only step 2's IP exclusions and takes a new
   id from the counter, so it never reaches into step 4 or reuses an id; the control appends the
   printer then the camera rule, each unless there, during setup once step 4 is reached, in any setup.
7. **Tests keep the sample's three exclusions through `filledSample`**, which gives what the fill gave
   before this phase (`rule-1` printer, `rule-2` Axis, `rule-3` range, counter 4), the state a save
   from before holds, with the click path's counts. Why: ~45 test files built on 9,870 devices keep
   their numbers, ids and order; the click path's own order is tested in Task 7.
8. **The summary** follows §7; **`excludeDevices` moves onto step 4's rules card** from the "Devices
   found" heading, since the rules now exist only there and show before the table does.
9. **Wording kept as built:** "removes N devices", "Range 10.10.30.0/24", "Applies as devices are
   found", "This rule is already in the list", the history's "Excluded devices by range …".

## Review Focus

1. Each rule shows in exactly one step, and neither card can make or turn a rule into the other
   step's kind (Tasks 2, 3, 9).
2. A save from before 2026-11-30 loads with every rule kept: step 2 shows its IP exclusion, step 4
   its two rules and the line (Task 13; index Review Focus 7).
3. Step 4's line equals the sum of step 2's rows, and with step 4's rows and the devices excluded by
   you makes the count line's excluded (Tasks 1, 9).
4. The fill touches only step 2's IP exclusions and never reuses an id; the control is off outside
   step 4 and adds each rule once (Task 7). Task 6 changes no test's result.

---

Every task: run its tests with `npx vitest run --minWorkers=1 --maxWorkers=2 <files> 2>&1 | tail -n 40`,
the full suite with `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`, and commit with
`git commit -m "<message>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`.

### Task 1: Which step makes each kind of exclusion, and step 4's line (before the merge; parallel with Task 2)

**Files:** Modify `logic/exclusions.ts`. Test `logic/exclusions.test.ts`.

**Interfaces:**
- Consumes: `rulePreviews`, `EXCLUSION_RULE_KINDS` (this file); `countOf` (`logic/targets.ts`); `SetupStepKey` (`types.ts`).
- Produces: `type RuleStep = Extract<SetupStepKey, 'monitor' | 'exclude'>`; `kindsMadeIn(step: RuleStep):
  readonly ExclusionRuleKind[]`; `rulePreviewsIn(s, step): Array<{ rule: ExclusionRule; removes: number }>`;
  `alsoExcludedLine(s: NetworkAgentState): string | null`.

- [ ] **Step 1: Write the failing tests** (the file's `sampleReady` and `discovered`, with the sample's three rules):
  - `each kind of rule is made in one step: ranges in step 2, MAC vendors and hostnames in step 4` —
    `kindsMadeIn('monitor')` is `['range']`, `kindsMadeIn('exclude')` `['mac-vendor', 'hostname']`.
  - `each step's previews are its own rules, in the list's order, with the one list's counts` —
    `discovered()`, as `[ruleLabel, removes]`: step 2 `[['Range 10.10.30.0/24', 64]]`; step 4
    `[['Hostname contains printer', 38], ['MAC vendor Axis Communications', 242]]`.
  - `step 4's line counts step 2's IP exclusions and names them` — `discovered()`: the Values line
    with 64; adding the range `10.64.60.0/24` (232: its 8 cameras are Axis's) gives "Also excluded:
    296 devices in 10.10.30.0/24 and 10.64.60.0/24, set in step 2."; adding `10.99.0.0/24` too, "…
    in 10.10.30.0/24, 10.64.60.0/24 and 10.99.0.0/24, …"; `withoutRules(discovered())` with the
    range `10.10.30.5`, "Also excluded: 1 device in 10.10.30.5, set in step 2."
  - `before discovery is done the line has no count, and with no IP exclusion there is no line` —
    `sampleReady()` gives "Also excluded: devices in 10.10.30.0/24, set in step 2."; `withoutRules`,
    alone or with a hostname rule, gives `null`.
- [ ] **Step 2: Run them** — FAIL (the functions don't exist).
- [ ] **Step 3: Implement.** A record keyed by the type, as `KIND_MEMBERS` is, maps `range` to
  `'monitor'` and the other two to `'exclude'`; `kindsMadeIn` filters `EXCLUSION_RULE_KINDS` by it;
  `rulePreviewsIn` filters `rulePreviews(s)` by it, keeping order and counts. `alsoExcludedLine`:
  `null` without step 2 rows; else the values as typed, said "A", "A and B", "A, B and C" as
  `listOf` (`logic/planText.ts`) says names, in three local lines (importing planText would make a
  cycle through the plan); with `s.discovery.status === 'done'` the count is `countOf(their removes
  summed, 'device')`, else "devices". The file's header comment says which step makes which kind.
- [ ] **Step 4: Run them, then the full suite** — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): which step makes each kind of exclusion, and step 4's line for step 2's`

### Task 2: The rule fields offer the kinds they are given (before the merge; parallel with Task 1)

**Files:** Modify `review/RuleForm.tsx`, `review/ExclusionRules.tsx` (its two call sites and the
focus after the last rule). Create `review/RuleForm.test.tsx`.

**Interfaces:**
- Consumes: `EXCLUSION_RULE_KINDS`, `RULE_KIND_LABELS` (`logic/exclusions.ts`).
- Produces: `RuleFields({ kinds, kind, value, onKind, onValue, valueField })` with `kinds: readonly
  ExclusionRuleKind[]` (required; the `kindField` prop goes); `EditRule({ rule, kinds, onClose })`.

- [ ] **Step 1: Write the failing tests** (`review/RuleForm.test.tsx`): `with one kind the fields have
  no Rule type picker, only that kind's value` (`['range']`: no "Rule type", a "Range" box with the
  placeholder "e.g. 10.64.60.0/24"); `with two kinds the picker offers only those, in their order`
  (`['mac-vendor', 'hostname']`: "MAC vendor", "Hostname contains", then the vendor list); `the edit
  form offers only its kinds, and with one keeps the rule's kind` (hostname `printer` with those two:
  no "Range" option; the range `10.10.30.0/24` with `['range']`: no picker, the box holds it, Save on).
- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement.** The picker's options come from `kinds`; with one kind there is no picker.
  `ExclusionRules.tsx` passes `EXCLUSION_RULE_KINDS` to both, so nothing changes on screen; its
  `kindField` ref becomes a ref on the add row's `<form>`, and removing the last rule focuses that
  form's first `input, select` (the picker today, the value box with no picker). Update the comments.
- [ ] **Step 4: Run them with `review/ExclusionRules.test.tsx`, then the full suite** — PASS, the card's tests unchanged.
- [ ] **Step 5: Commit** — `refactor(network-agent): the rule fields offer the kinds they are given`

### Task 3: Step 2's card holds only the IP exclusions (before the merge; after Tasks 1 and 2)

**Files:** Modify `review/ExclusionRules.tsx` (new export `IpExclusions`), `setup/StepMonitor.tsx`.
Test `review/ExclusionRules.test.tsx` (a block for step 2's card), `setup/StepMonitor.test.tsx` (its
section on the rules card, about lines 950–1035, and the list of headings near line 74).

**Interfaces:**
- Consumes: `kindsMadeIn`, `rulePreviewsIn` (Task 1); `RuleFields`, `EditRule` with `kinds` (Task 2).
- Produces: `IpExclusions()`, step 2's card. `ExclusionRules()` still shows every kind until Task 9.

- [ ] **Step 1: Write the failing tests:**
  - `ExclusionRules.test.tsx`, on the sample discovered with its rules (`discovered(true)`): `step 2's
    card lists only the IP exclusions and points to step 4` (the Values heading and hint, the one row
    "Range 10.10.30.0/24 · removes 64 devices", no "Rule type", the line to step 4 last); `step 2
    adds, edits and removes an IP exclusion` (`10.64.60.0/24` previews "Removes 232 devices"; "Add
    range"; Edit shows only the Range box, Save `10.64.61.0/24`; Remove); `removing the only IP
    exclusion moves the focus to the Range box`.
  - `StepMonitor.test.tsx`, for the card now titled "Exclude IP ranges (optional)": `step 2 lists the
    IP exclusions` (only `Range 10.10.30.0/24 · Applies as devices are found`, under Never scan, ahead
    of the credentials); `after discovery each IP exclusion says how many it excludes`; `an IP
    exclusion added in step 2 is in the one saved list` (`rule-4` after the sample's three; the card
    shows the two ranges; Remove takes it out); the each-test becomes `%s, an IP exclusion changed in
    step 2 is counted at once and the footer stays at Continue` (removing "Range 10.10.30.0/24"); the
    headings list names the new heading.
- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement.** The card's list and add row take the kinds and the add button's words.
  `IpExclusions` is the same panel: its h3, the hint in the card's note style, the rows of
  `rulePreviewsIn(state, 'monitor')`, the add row with `kindsMadeIn('monitor')` and "Add range", the
  line to step 4 last. `ExclusionRules` keeps every kind for now. StepMonitor mounts `<IpExclusions />`
  in its place, inside the same `Noted`. Update both files' comments.
- [ ] **Step 4: Run them, then the full suite** — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): step 2 keeps only the IP exclusions`

### Task 4: The card's tests use the card of their kind (before the merge; after Task 3)

**Files:** Test `review/ExclusionRules.test.tsx` only. No code changes.

- [ ] **Step 1: Re-point each test** at the card whose kinds it uses, keeping its assertions. Tests
  that work only with ranges (the add row started on Range) render `<IpExclusions />`, press "Add
  range" and drop the "Rule type" steps: e.g. `previews a rule before adding it`, the Enter, Save,
  Cancel and Escape tests, `a range with no device found in it…` and the focus tests (read each one).
  Tests with a range and another kind (`adds and removes rules`, `threeRules()`) render both cards,
  which read one list, and make each rule in its own; the counts stay (the range takes 168 of
  Polycom's 5,030, so Polycom removes 4,862). Vendor, hostname and kind-switching tests stay put.
- [ ] **Step 2: Run the file, then the full suite** — PASS, no test dropped.
- [ ] **Step 3: Commit** — `test(network-agent): the exclusion card tests use the card of their kind`

### Task 5: Merge `network-agent-deployment` in (waits for revision 2's lanes; Tasks 6–13 follow it)

- [ ] **Step 1: Wait** until `network-agent-deployment` holds revision 2's 09 merge, with 12 and 15
  inside their lanes. **Step 2: Merge** it in p13; conflicts keep both sides (few expected: comments
  in `logic/exclusions.ts`, `setup/StepMonitor.tsx` if 12 touched it); `npm install` if needed.
- [ ] **Step 3: Run the full suite and `npm run build 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 4: Pre-flight for Tasks 6–13**, ruled in the ledger: `fillSampleMonitor`'s signature and
  how it gives the Lab sample (09 T12; 08a dropped the extra flow listener); `logic/testStates.ts`'s
  builders (08a; 15's `labLive()`, `accountOf`); the What to monitor and Excluded devices lines of
  `logic/setupSummary.ts` (08c); the buttons of `NetworkAgentDemoControls.tsx` (08a, 09). Step 4 as
  plan 15 leaves it (its Tasks 3, 5, 6), which Tasks 9, 10, 12 and 13 build on and keep:
  `ExcludeRow.alsoBy`, Show's `shared` choice, `useAlsoMonitoredBy`, `excludeShowCounts(s, alsoBy)`;
  the line under the count line (`alsoMonitoredLine`) with its note `excludeShared`, first among
  step 4's notes; 15's `excludeDevices` (Backend "Rules and single exclusions are saved with the
  setup, and later discoveries apply them to the devices they find. An excluded device isn't polled
  and isn't counted when sizing.", no Open question). A renamed name is followed, not recreated.
- [ ] **Step 5: Commit the merge** — `merge network-agent-deployment into network-agent-r2-gaps-13`

### Task 6: Tests build the presenter's sample with `filledSample` (after Task 5)

**Files:** Modify `logic/testStates.ts`, and every test that calls `fillSampleMonitor` only to build
the sample (`grep -rl fillSampleMonitor src --include='*.test.ts' --include='*.test.tsx'`), except
`logic/monitor.test.ts`, the fill button's tests in `NetworkAgentDemoControls.test.tsx` and 09 Task
12's tests of the Lab fill. Test `logic/exclusions.test.ts` (the helper's test).

**Interfaces:**
- Consumes: `fillSampleMonitor` (as merged), `SAMPLE_EXCLUSION_RULES` (`data/sampleData.ts`).
- Produces: `filledSample(s: NetworkAgentState): NetworkAgentState`: the fill, then `review.rules`
  set to copies of `SAMPLE_EXCLUSION_RULES` (`rule-1` printer, `rule-2` Axis, `rule-3` the range)
  and `nextRuleSeq` to at least 4; the very state when that changes nothing; outside setup, and
  where the fill gives the Lab sample, exactly what the fill gives. Its comment says it is the
  sample as a save from before 2026-11-30 holds it (Decision 7). testStates' own builders
  (`sampleReady`, `liveOver`, any 08a, 09 or 15 added on the fill) use it, so 15's tests that remove
  `rule-3`, the range, keep working.

- [ ] **Step 1: Note the full suite's pass count**, then write `filledSample is the fill with the
  sample's three exclusions, and a reducer` (a new setup gets the fill's `monitor` and `review.rules`
  equal to `SAMPLE_EXCLUSION_RULES` at counter 4, true before and after Task 7; applied twice, the
  very state; a live state comes back as it is).
- [ ] **Step 2: Run it** — FAIL (no `filledSample`).
- [ ] **Step 3: Implement**, then switch the files with a short node script kept in the scratch
  folder's `p13/`: the call becomes `filledSample`, imported from `./testStates` in `logic/`,
  `../logic/testStates` beside it, `../../network-agent/logic/testStates` from `features/integrations/`.
- [ ] **Step 4: Run the full suite and the build** — PASS with the noted count plus one.
- [ ] **Step 5: Commit** — `test(network-agent): tests build the presenter's sample with filledSample`

### Task 7: The fill sets only step 2's IP exclusion; step 4's sample rules get a reducer (after Task 6; parallel with Tasks 9–11)

**Files:** Modify `data/sampleData.ts`, `logic/monitor.ts` (`fillSampleMonitor`), `logic/exclusions.ts`
(`addSampleExclusionRules`), `logic/inventory.ts` (header comment). Test `logic/monitor.test.ts`,
`logic/exclusions.test.ts`.

**Interfaces:**
- Consumes: `isStepReachable` (`logic/setup.ts`), `addExclusionRule`, `ruleKey`; `filledSample` (Task 6).
- Produces: `SAMPLE_IP_EXCLUSION = '10.10.30.0/24'`; `SAMPLE_RULES: ReadonlyArray<Pick<ExclusionRule,
  'kind' | 'value'>>` (hostname `printer`, then mac-vendor `Axis Communications`); `SAMPLE_EXCLUSION_RULES`
  kept, built from those two so they can't drift, as the three a save from before 2026-11-30 holds;
  `addSampleExclusionRules(s: NetworkAgentState): NetworkAgentState`.

- [ ] **Step 1: Write the failing tests** (`monitor.test.ts`'s two rule tests are rewritten):
  `the fill sets step 2's IP exclusion and nothing of step 4's` (a new setup: `[{ id: 'rule-1', kind:
  'range', value: '10.10.30.0/24' }]`, counter 2, copies, the rest of `review` as it was); `filling
  replaces step 2's IP exclusions and keeps step 4's rules; the counter never moves back` (`[rule-1
  range 192.168.0.0/24, rule-6 hostname lab]` at 7 gives `[rule-6 hostname lab, rule-7 range
  10.10.30.0/24]` at 8); `a step 2 filled in, its IP exclusion too, changes nothing` (the very state,
  also with the range typed `10.10.30.9/24`, kept as typed); `after the fill alone discovery leaves
  10,150 devices to monitor` (`excludeCounts` 10,214 / 10,150 / 64). In `exclusions.test.ts`: `Add
  Acme Retail's exclusion rules is offered in step 4 during setup and adds the two rules once` (after
  the fill and discovery: at `currentStep` `'discover'` the very state; at `'exclude'` `rule-2`
  hostname printer and `rule-3` mac-vendor Axis Communications, counter 4, counts 9,870 / 344, rows
  64, 38, 242; again, the very state; with hostname `PRINTER` typed first, only Axis; live, the very state).
- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement.** The fill's `monitor` part is unchanged. In `review`, a `range` rule with
  the sample's `ruleKey` stays as it is, other `range` rules go, other kinds stay in place, and
  without the sample's range it is appended as `rule-<nextRuleSeq>`, the counter moving on one; where
  the fill gives the Lab sample, step 2's IP exclusions become none. `addSampleExclusionRules`: the
  very state unless `s.status === 'setup'` and `isStepReachable(s, 'exclude')`; else `addExclusionRule`
  for each of `SAMPLE_RULES` in order (it refuses one in the list). Reword the three files' comments.
- [ ] **Step 4: Run them, then the full suite** — PASS (`filledSample` keeps every other test as it was).
- [ ] **Step 5: Commit** — `feat(network-agent): the fill sets step 2's IP exclusion, and step 4's sample rules have a reducer`

### Task 8: The Demo's "Add Acme Retail's exclusion rules" (after Task 7)

**Files:** Modify `NetworkAgentDemoControls.tsx`. Test `NetworkAgentDemoControls.test.tsx`.

- [ ] **Step 1: Write the failing tests:** `Add Acme Retail's exclusion rules is off until step 4 is
  reached in setup, then adds the two rules once` (off in an empty demo and in step 2 after Fill in;
  on at `currentStep: 'exclude'`; a click gives the three rules; off again); `fills step 2 with the
  sample during setup` also expects `review.rules` to be `[{ id: 'rule-1', kind: 'range', value:
  '10.10.30.0/24' }]`; the new button comes right after "Skip discovery to the end".
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement** a ghost button like the others, off when
  `addSampleExclusionRules(state) === state`. **Step 4: Run them, then the full suite** — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): the Demo adds Acme Retail's exclusion rules in step 4`

### Task 9: Step 4's card makes only MAC vendor and hostname rules, with the line for step 2's (after Task 6; parallel with Tasks 7, 10, 11)

**Files:** Modify `review/ExclusionRules.tsx` (`ExclusionRules`), `setup/StepExclude.tsx` (comments).
Test `review/ExclusionRules.test.tsx`, `setup/StepExclude.test.tsx`.

**Interfaces:** Consumes `kindsMadeIn`, `rulePreviewsIn`, `alsoExcludedLine` (Task 1), `filledSample`
(Task 6). Produces step 4's card as in Values.

- [ ] **Step 1: Write the failing tests:** `step 4's card offers only MAC vendor and hostname rules,
  MAC vendor first`; `step 4 lists its two rules and one line for step 2's` (the sample discovered:
  the two rows, then "Also excluded: 64 devices in 10.10.30.0/24, set in step 2." between the list
  and the add row); `an IP exclusion added in step 2 shows in step 4's line at once` (both cards: add
  `10.64.60.0/24` in step 2's, the line says 296 devices in both ranges); `with no IP exclusion there
  is no line`; `before discovery ends the line names the range with no count`. In
  `StepExclude.test.tsx`, the sample's rule lists (after discovery and before) expect the two rows
  and the line, and `a rule added here…` reads the new rule as the third row; 15's count line, its
  shared line and their tests stay as they are, above the card.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement:** `ExclusionRules` passes `kindsMadeIn('exclude')`
  and `rulePreviewsIn(state, 'exclude')`; the line is a paragraph in the hint's style, shown only when
  `alsoExcludedLine(state)` isn't null. Tests Task 4 left on `ExclusionRules` that still pick Range
  switch to a hostname or vendor rule. Update the comments (step 4 makes MAC vendor and hostname
  rules; step 2's IP exclusions are in the same list and counted on the line).
- [ ] **Step 4: Run them, then the full suite** — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): step 4 makes the MAC vendor and hostname rules and counts step 2's IP exclusions`

### Task 10: Step 4's table says where an IP exclusion was set (after Task 6; parallel with Tasks 7, 9, 11)

**Files:** Modify `logic/excludeRows.ts`. Test `logic/excludeRows.test.ts`, and any other test that
expects the old words (`grep -rn "Excluded by rule: IP range" src`).

- [ ] **Step 1: Write the failing tests:** the expectations of "Excluded by rule: IP range
  10.10.30.0/24" (15's counts by status included: 64) read "Excluded in step 2: 10.10.30.0/24", and
  15's `alsoBy` stays `null` on those rows; `a device step 2's IP exclusion takes says
  where it was set, and Include makes it an exception` (Show's counts unchanged; after
  `includeDevice` the row is Monitored and step 2's row removes 63).
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement:** where the merged file words a rule's device,
  a `range` rule reads `` `Excluded in step 2: ${rule.value}` ``; the row's status stays `'rule'`.
- [ ] **Step 4: Run them, then the full suite** — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): step 4's table says a device was excluded in step 2`

### Task 11: The setup summary's IP exclusions and rules (after Task 6; parallel with Tasks 7, 9, 10)

**Files:** Modify `logic/setupSummary.ts`. Test `logic/setupSummary.test.ts`.

- [ ] **Step 1: Write the failing tests:** `What to monitor names step 2's IP exclusions and what they
  take` ("IP exclusions: 10.10.30.0/24 · 64 devices" right after "Never scan: none", and no
  "Exclusion rules: …" line; two ranges "IP exclusions: 10.10.30.0/24, 10.64.60.0/24 · 296 devices";
  none "IP exclusions: none"); `Excluded devices counts the rules made in step 4` ("344 devices
  excluded · 2 rules · 0 by you · 0 exceptions"). Update the old lines' expectations.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement:** the rules line goes, and the new line comes
  right after Never scan's (§7's order), from `rulePreviewsIn(s, 'monitor')`: the values joined ", "
  as Never scan's are, then " · " and `countOf(their removes, 'device')`, left off while discovery
  isn't done; Excluded devices counts `rulePreviewsIn(s, 'exclude')`.
- [ ] **Step 4: Run them, then the full suite** — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): the setup summary lists step 2's IP exclusions and step 4's rules`

### Task 12: The notes of steps 2 and 4 (after Task 9)

**Files:** Modify `notes/setupNotes.ts`, `setup/StepExclude.tsx` (the pin). Test
`setup/StepExclude.test.tsx`, `setup/StepMonitor.test.tsx`.

- [ ] **Step 1: Write the failing tests:** step 2's notes test expects "Note 1: Never scan and IP
  exclusions"; `pins the step's note on the rules card` (the card inside the pinned element, the
  table outside it; after discovery 15's order holds: `cardNames()` is `['Note 1: Monitored by more
  than one agent', 'Note 2: Exclusion rules and excluded devices']`); `the note shows before
  discovery is done` (alone, as Note 1, since 15's line waits for discovery; in place of "has no note
  until there is a table"); the notes-off test as it is.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement** the texts (behaviour notes) and the pin:
  - `monitorExclusions`, title "Never scan and IP exclusions". *What happens:* "Never scan means no
    packets at all go to those addresses. An excluded range's devices are found by discovery, then
    left unmonitored, and each range shows how many it caught. Rules by MAC vendor or hostname wait
    for step 4, since they match what discovery learns about each device." *Backend:* "The never-scan
    list is applied before any probe is sent. IP exclusions are saved with the setup and applied to
    every device discovery finds in those ranges, now and in later discoveries."
  - `excludeDevices`, title "Exclusion rules and excluded devices". *What happens:* "Rules by MAC
    vendor or hostname are made only here, once discovery has found the devices, and later
    discoveries apply them. Excluding devices one at a time catches what the rules miss. Excluded
    devices drop out of the profiles and the plan at once, and can be included again. After go live,
    the setup summary's Edit opens this same step." *Backend:* 15's two sentences kept, with one
    between them: "Rules and single exclusions are saved with the setup, and later discoveries apply
    them to the devices they find. A MAC vendor rule matches the company that owns the device's MAC
    address block (OUI), and a hostname rule part of its hostname, both of which discovery records.
    An excluded device isn't polled and isn't counted when sizing." No Open question (15 moved it).
  - StepExclude: `<Noted note={SETUP_NOTES.excludeDevices}>` wraps `<ExclusionRules />`; the
    "Devices found" heading loses it; 15's `excludeShared` stays on its line. Update the comments.
- [ ] **Step 4: Run them, the full suite and the build; look at steps 2 and 4 at 1280 and 1366 px
  with notes on** — PASS, both notes beside their blocks.
- [ ] **Step 5: Commit** — `feat(network-agent): step 2's and step 4's notes for rules made in step 4`

### Task 13: A save from before 2026-11-30 keeps every rule (after Tasks 9 and 10; parallel with Task 12)

**Files:** Create `setup/exclusionsSave.test.tsx`.

- [ ] **Step 1: Write the test** `a save from before 2026-11-30, with every kind of rule made in step
  2, loads with every rule kept`: `JSON.stringify` of `filledSample` with discovery done at step
  `'exclude'`, written to storage as `loadSaved` in `data/networkAgentStore.test.ts` does (the key and
  shape the merged store reads a one-setup save from). Then `review.rules` equals
  `SAMPLE_EXCLUSION_RULES`; step 2's card lists only "Range 10.10.30.0/24 · removes 64 devices"; step
  4 lists the two rules, the Also excluded line with 64 and the count line with 9,870 and 344.
- [ ] **Step 2: Run it, then the full suite** — PASS: it guards Tasks 3 and 9 (a failure is in the screens).
- [ ] **Step 3: Commit** — `test(network-agent): a save from before 2026-11-30 keeps every exclusion rule`

## Phase end

- [ ] Full suite and `npm run build 2>&1 | tail -n 40` — PASS.
- [ ] The walk (`tools/browser.md`: dev server on 5181–5199, Chrome on 9230–9249, `drive.mjs`, shots
  in the scratch folder's `p13/`), notes on and off, at 1280 and 1366 px: Fill in → step 2's "Exclude
  IP ranges (optional)" with 10.10.30.0/24 and the line to step 4, no MAC vendor or hostname rule;
  Skip discovery → step 4: "10,150 to monitor · 64 excluded", the Also excluded line, no rule; "Add
  Acme Retail's exclusion rules" → "9,870 to monitor · 344 excluded", printer 38, Axis 242; edit a
  rule, remove one and add it back; Show Excluded, search `10.10.30.`: "Excluded in step 2:
  10.10.30.0/24"; in step 2 add 10.64.60.0/24, step 4's line names both, remove it; go live → the
  setup summary's IP exclusions and Excluded devices lines. Nothing overflows with notes on at 1280.
- [ ] Commit; update the progress file and the ledger. The controller merges `network-agent-r2-gaps-13`
  into `network-agent-deployment` before phase 14 and removes the p13 worktree.

## Requests

- **Index, Rules for every task:** from phase 13 on, a test that needs the presenter's sample with
  its 344 exclusions builds it with `filledSample` (`logic/testStates.ts`) or the shared states, never
  `fillSampleMonitor`, which sets only step 2's IP exclusion. **14:** switch its tests so when it
  merges 13 in (Task 6's script).
- **15** (lands first): none left. Its request to 13 is in Tasks 5, 6, 9, 10 and 12 (its
  `excludeDevices` wording and step 4 notes kept, its `rule-3` tests through `filledSample`, both
  step 4 lines kept); its Task 3 already keeps a device a setup excludes out of "Also monitored by".
- **03 (amended):** the Add cluster screen's Exclude IP ranges shows, once discovery is done, how many
  devices each entry excludes, as step 2's card does (§6 step 2).
- **04 (amended):** a device a cluster's IP exclusion takes reads "Excluded in step 2: <entry>
  (<cluster name>)" in step 4's table, and `alsoExcludedLine` counts it, naming the entry after the
  cluster: "… in 10.10.30.0/24 and Data center's 10.10.8.0/24, set in step 2."
- **08 (amended):** a cluster's Never scan and IP exclusions stay on its own summary line; 13's "IP
  exclusions: …" is the setup's. **11:** its click path uses 13's values (Values table).

## Self-check against the spec

- §6 step 2: only IP exclusions, each counted after discovery, the line verbatim (Task 3). §6 step 4:
  MAC vendor and hostname rules made only here, Add rule, edit, remove, in every setup (Task 9); the
  Also excluded line (Tasks 1, 9); the table and Include (Task 10).
- §4's two notes rows (Task 12); §7's two sections (Task 11); §9's 344 = 64 + 38 + 242 and §10's two
  controls (Tasks 7, 8); index Review Focus 7 (Task 13); the index's names for 13 used verbatim.
