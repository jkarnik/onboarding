# Network Agent r2 05 — Step 4, Exclude devices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step 4 is where devices are dropped after discovery: a count line, the exclusion rules
(with counts, add, edit, remove), and a table of every device found with search, a Show filter,
selection one by one or by range, "Exclude N selected", and Include on excluded rows. Excluded
devices leave the profiles and the plan at once.

**Architecture:** The review slice gains the devices excluded by the customer and the exceptions to
rules. `effectiveMonitoring` (`logic/deviceRows.ts`, the one place that says how a device is
monitored) honours both, so loads, profiles and the plan follow. Step 4's rows come from a new
`logic/excludeRows.ts` (round 1's `deviceRows` stays for the Devices tab until phase 06 removes
it). Views: `setup/ExcludeTable.tsx` and the real `setup/StepExclude.tsx`; `review/ExclusionRules.tsx`
gains editing and is shared with step 2.

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §6 step 4, §6 step
2 (one list of rules), §4 (the step 4 note). Mockup: `exclude-step.html` (its numbers predate §9).

## Global Constraints

- §6 step 4: "A count line: "Discovery found 10,214 devices · 9,870 to monitor · 344 excluded"."
  "**Exclusion rules:** the same list as step 2's, each with how many devices it excludes, plus
  **Add rule**, edit and remove." "**The devices found:** a table with search (hostname, IP,
  vendor) and a Show filter (All, Monitored, Excluded). Columns: hostname, IP, vendor and model,
  status ("Monitored", "Excluded by rule: hostname contains printer", "Excluded by you"). Devices
  can be selected one by one or by range, then **Exclude N selected**. An excluded row has
  **Include**; including a device a rule excludes makes it an exception to that rule".
  "Excluded devices drop out of the profiles and the plan at once. They stay excluded in later
  discoveries, and can be included again." "Nothing is required here: Continue is always
  available." "This is the only device list in setup."
- §4 row: "Step 4 | Exclude devices | Catches what step 2's rules missed; saved with the setup;
  later discoveries apply it." (`SETUP_NOTES.excludeDevices`).
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **State.** `ReviewState` gains `excluded: string[]` (device ids the customer excluded) and
  `included: string[]` (exceptions to rules), each sorted as text, each id once, never both.
  `excludeDevices(s, ids)` adds to `excluded` and drops those ids from `included`;
  `includeDevice(s, id)` drops it from `excluded` and, when a rule matches it, adds it to
  `included`. Ids that aren't devices found are ignored. Saved ids of devices not found now stay
  in the save (a later discovery may find them).
- **Status.** `exclusionOf(s, device)`: an id in `included` is monitored; else an id in `excluded` is
  `you`; else the first matching rule is `rule`; else monitored. Status text: "Monitored", "Excluded
  by rule: <rule text>", "Excluded by you". Rule text: "hostname contains printer", "MAC vendor is
  Axis Communications", "IP range 10.10.30.0/24"; the rules list shows the same text with a capital
  first letter and the count: "Hostname contains printer · 38 devices".
- **Counts.** A rule's count leaves out its exceptions and devices the customer excluded.
  `excludeCounts(s)`: `{ found, monitored, excluded }`; the line "Discovery found 10,214 devices ·
  9,870 to monitor · 344 excluded" ("1 device" singular). Before discovery is done the step shows
  "Discovery hasn't found any devices yet." and the rules only.
- **Rows.** `excludeRows(s, search, show)`: one row per device found, in found order: `{ id,
  hostname, ip, vendorModel, status: 'monitored' | 'rule' | 'you', statusText }`. Search (trimmed,
  any case) looks in hostname, IP, vendor and model; Show is `all` / `monitored` / `excluded`, with
  counts. Paged 50 a page with round 1's `pageOf`.
- **Table.** Columns: a checkbox, Hostname, IP, Vendor and model, Status. Monitored rows can be
  selected; "Select by range" takes one CIDR, IP or start–end (`devicesInRange`) and selects the
  monitored devices in it; "Exclude N selected" (off at 0) excludes them and clears the selection.
  An excluded row has an "Include" ghost button. The selection is screen state, not saved, and is
  cleared when the filter or search changes.
- **Editing rules.** Each rule row gains "Edit": the row turns into the add row's fields, with Save
  and Cancel; Save is off while `exclusionRuleProblem` has something to say. `replaceExclusionRule(s,
  id, kind, value)` keeps the rule's id and place.
- **Step.** Heading "Exclude devices", the lead "Exclude what you don't want monitored. Excluded
  devices stay excluded in later discoveries.", the count line, the rules card, the table, the
  footer (Continue always). The note `excludeDevices` is pinned on the table.

## Review Focus

- A device a rule excludes, included, then the rule removed and added again → still an exception;
  the rule's count leaves it out (Task 1).
- 344 excluded, then Include on 10 → the count line says 9,880 to monitor and the step 6 plan
  covers 9,880 devices (Task 1: loads follow).
- Select by range with a CIDR that holds excluded and monitored devices → only the monitored ones
  are selected and "Exclude N selected" counts them (Task 3).
- Searching or changing Show with devices selected → the selection is cleared, so nothing hidden is
  excluded by surprise (Task 3).
- A reload with devices excluded by you and an exception → both kept (Task 1).

---

### Task 1: Exclusions by the customer, and exceptions

**Files:**
- Modify: `src/features/network-agent/types.ts` (`ReviewState.excluded`, `.included`),
  `data/initialState.ts`, `data/normalizeReview.ts`, `logic/exclusions.ts` (`excludeDevices`,
  `includeDevice`, `exclusionOf`, `ruleText`, counts that skip exceptions and exclusions by you,
  `excludeCounts`), `logic/deviceRows.ts` (`effectiveMonitoring` honours them)
- Test: `logic/exclusions.test.ts`, `logic/load.test.ts` or `plan.test.ts`, the store test

**Interfaces:**
- Produces: `excludeDevices(s, ids: readonly string[])`, `includeDevice(s, id: string)`;
  `exclusionOf(s, device): { kind: 'monitored' } | { kind: 'rule'; rule: ExclusionRule } | { kind:
  'you' }`; `ruleText(rule): string`; `excludeCounts(s): { found: number; monitored: number;
  excluded: number }`.

- [ ] **Step 1: Write the failing tests** (filled, discovered sample): `the sample excludes 344 and
  monitors 9,870`; `excluding devices takes them out of the plan` (exclude 5 SNMP devices → the plan
  covers 9,865); `including a rule-excluded device makes it an exception` (Include one of the 38
  printers → status monitored, the printer rule's count 37, monitored 9,871); `including a device
  you excluded takes it back`; `excluding an exception makes it excluded by you`; `ruleText reads the
  three kinds` ("hostname contains printer", "MAC vendor is Axis Communications", "IP range
  10.10.30.0/24"); normalizer `keeps the two lists sorted, each id once and never in both`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): exclude devices one by one, and make exceptions to rules`.

### Task 2: Step 4's rows

**Files:**
- Create: `src/features/network-agent/logic/excludeRows.ts` (+ test)

**Interfaces:**
- Consumes: Task 1; `foundDevices`, `oncePerState`, `pageOf`, `PAGE_SIZE`.
- Produces: `ExcludeShow = 'all' | 'monitored' | 'excluded'`; `ExcludeRow`; `excludeRows(s, search:
  string, show: ExcludeShow): ReadonlyArray<Readonly<ExcludeRow>>`; `excludeShowCounts(s):
  Readonly<Record<ExcludeShow, number>>`.

- [ ] **Step 1: Write the failing tests:** `one row per device found, in found order` (10,214);
  `statuses read as the spec's` (a printer "Excluded by rule: hostname contains printer"; a device
  you excluded "Excluded by you"; others "Monitored"); `Show keeps monitored or excluded rows` (counts
  9,870 / 344); `search looks in hostname, IP and vendor and model, in any case`; `the same question
  gives the same array` (memoized like `deviceRows`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/excludeRows.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): step 4's rows of the devices found`.

### Task 3: The table of devices found

**Files:**
- Create: `src/features/network-agent/setup/ExcludeTable.tsx` (+ test)

**Interfaces:**
- Consumes: Tasks 1–2; `devicesInRange`; `Checkbox`, `Button`, `Select`, `TextField`.
- Produces: `ExcludeTable()`.

- [ ] **Step 1: Write the failing tests:** `lists the devices with search and Show` (columns Hostname,
  IP, Vendor and model, Status; 50 rows a page); `select one by one, then exclude` (two checked →
  "Exclude 2 selected" → both "Excluded by you", the selection cleared); `select by range selects
  the monitored devices in it` (a /24 → the count on the button; a bad range → its message);
  `Include brings a device back` (an excluded row's Include → "Monitored"); `changing the search or
  Show clears the selection`; `Exclude is off with nothing selected`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup/ExcludeTable.test.tsx 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** Keep the table's header and page controls in the look of round 1's
  device table (`review/DevicesTable.tsx`), without copying its per-device monitoring columns.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): exclude devices from the table of devices found`.

### Task 4: Editing a rule

**Files:**
- Modify: `src/features/network-agent/logic/exclusions.ts` (`replaceExclusionRule`),
  `review/ExclusionRules.tsx` (Edit, Save, Cancel)
- Test: `logic/exclusions.test.ts`, `review/ExclusionRules.test.tsx`

**Interfaces:**
- Produces: `replaceExclusionRule(s, id: string, kind: ExclusionRuleKind, value: string):
  NetworkAgentState` (same state for an unknown id or a value with a problem).

- [ ] **Step 1: Write the failing tests:** `a rule is edited in place` (edit the range rule to
  `10.10.31.0/24` → same id, same place, new count); `Save is off while the value has a problem`;
  `Cancel leaves the rule as it was`; `the focus returns to the rule's Edit button after Save or
  Cancel`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/review src/features/network-agent/logic/exclusions.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): edit an exclusion rule`.

### Task 5: The Exclude devices step

**Files:**
- Modify: `src/features/network-agent/setup/StepExclude.tsx` (the placeholder becomes the step)
  (+ test)

**Interfaces:**
- Consumes: Tasks 1–4; phase 03's `StepFooter`; phase 02's `Noted`, `SETUP_NOTES.excludeDevices`.

- [ ] **Step 1: Write the failing tests:** `shows the count line, the rules and the devices`
  ("Discovery found 10,214 devices · 9,870 to monitor · 344 excluded"; "Hostname contains printer ·
  38 devices"); `excluding updates the count line at once`; `Continue is always available`; `before
  discovery is done there is nothing to list`; `pins the step's note on the table`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup/StepExclude.test.tsx 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** with the Decisions' heading and lead.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS, then `npm run build 2>&1 | tail -n 40`.
- [ ] **Step 5: Commit** `feat(network-agent): step 4, Exclude devices`.

## Phase end

`npm test` and `npm run build` (each `| tail -n 40`). In the running app: after discovery, step 4 →
the count line and three rules → search "printer" → Include one → 9,871 to monitor → select by
range `10.10.0.0/24` → Exclude N selected → Show Excluded → Continue → step 5 and step 6 counts
follow. Commit; update the progress file.
