# Network Agent r2 11 — Demo controls and polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Demo control does what §10 says; Reset leaves the Notes switch; every note §4
lists is pinned on its element; the minors the phases deferred are fixed; the journey is clicked
through with both sample setups and notes on and off.

**Architecture:** Audits written as tests (one for the Demo controls, one for the notes), then
small fixes in the files they point at, then sweeps of comments and test helpers. No new feature.
Runs on the main branch after every other phase has merged.

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §10 (Simulation and
Demo controls), §4 (Notes, the table "Notes to write"), §13.

## Global Constraints

- §10's controls: Connect the agent now (also shows step 1's connection panel); Fill in Acme
  Retail's ranges and credentials (also the exclusion rules and the two volumes; the Lab sample in a
  second setup); Trigger a scheduled discovery (also moves the last-discovery line on); Add a
  machine; Add every machine the plan needs; Fail a machine; Merge a draft profile's PR; Offer an
  upgrade; Raise flow volume; Run the topology job; Reset demo to empty ("It leaves the Notes switch
  as it is").
- §4: "A **Notes: On / Off** switch in the page header hides every note at once. Notes are on by
  default. The switch is saved, and Reset demo doesn't change it." "Hidden notes leave no gaps.
  Notes never change how a screen behaves." The table "Notes to write" lists the notes (at least
  these).
- The customer-facing text names neither Kentik nor kTranslate (notes may).
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **Audits are tests that stay:** `NetworkAgentDemoControls.audit.test.tsx` (one test per §10
  control, on the state where it applies) and `src/features/network-agent/notes/notesAudit.test.tsx`
  (each screen of the §4 table rendered at the state where its element shows, asserting the pin and
  the card's title). A gap an audit finds is fixed in the same task when it is one file; otherwise it
  becomes a task of its own here.
- **Step numbers in comments:** Review and customize is step 5 and Go live step 6; every comment
  that still numbers them 4 and 5 (about 35) is reworded; no code change.
- **Shared test helpers** move to `src/features/network-agent/testing.tsx`: `reload()`, the
  clipboard scaffolding, `boxOfPin`, `widthOf` (with the notes module importing it from
  `src/components/notes/testing.ts` instead, so features don't import from each other), and the
  router wrapper with React Router's future flags, so no test prints the flag warnings.
- **"SD-WAN" stays whole:** the customer-facing strings of Network management use a non-breaking
  hyphen (U+2011) in "SD‑WAN"; tests compare through one exported constant.

## Review Focus

- Reset demo with notes off → notes stay off (Task 1).
- A note §4 lists but no screen pins → the audit fails until it's pinned (Task 2).

---

### Task 1: The Demo controls audit

**Files:**
- Create: `src/features/network-agent/NetworkAgentDemoControls.audit.test.tsx`
- Modify: whatever a failing case points at, when it is one file

- [ ] **Step 1: Write the tests**, one per §10 control (and "Reset leaves the Notes switch").
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/NetworkAgentDemoControls.audit.test.tsx 2>&1 | tail -n 40`.
- [ ] **Step 3: Fix** each one-file gap; list any larger gap in the report.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `test(network-agent): the Demo controls do what §10 says`.

### Task 2: The notes audit

**Files:**
- Create: `src/features/network-agent/notes/notesAudit.test.tsx`
- Modify: a screen missing its pin, when it is one file

- [ ] **Step 1–5:** as Task 1, for every row of §4's table (and the Network management pages);
  commit `test(network-agent): every note §4 lists is pinned`.

### Task 3: Step numbers in comments

**Files:**
- Modify: comments only, across `src/features/network-agent` (`grep -rn "step 4\|step 5"` first)

- [ ] **Step 1: Reword** each stale step number; change no code.
- [ ] **Step 2: Run** `npx tsc --noEmit 2>&1 | tail -n 40` and `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 3: Commit** `docs(network-agent): comments number the six steps`.

### Task 4: Shared test helpers and the router's future flags

**Files:**
- Create: `src/features/network-agent/testing.tsx`, `src/components/notes/testing.ts`
- Modify: the test files that copy them

- [ ] **Step 1: Move** the helpers and switch each copy to the shared one, in small edits.
- [ ] **Step 2: Run** `npm test 2>&1 | tail -n 40` → PASS, with no React Router warning in the output.
- [ ] **Step 3: Commit** `test(network-agent): shared test helpers, no router warnings`.

### Task 5: Network management's polish

**Files:**
- Modify: `src/features/network-management/logic/siteNaming.ts`, `logic/topology.ts`, their tests,
  `data/sdwanTags.test.ts`, `src/sample/acmeRetail.ts` (comment)

- [ ] **Step 1: Write the failing test:** `"SD‑WAN" never breaks` (the strings use the constant).
- [ ] **Step 2–5:** run → FAIL; implement; the HQ and data-center test checks the whole tag set
  (`toEqual`); the acmeRetail.ts:15 comment says what the inventory reads; `npm test` → PASS;
  commit `fix(network-management): SD-WAN stays whole`.

### Task 6: Step 2's live footer

**Files:**
- Modify: `src/features/network-agent/setup/StepFooter.tsx` or `setup/StepMonitor.tsx` (+ test)

- [ ] **Step 1:** With a pending live change, step 2's footer takes three rows at every width (step
  2's section is 640 px wide): Back, the main button with its line, Discard. Make it two: the line
  under the buttons on Continue's side, right-aligned. Check in the browser at 1280 px.
- [ ] **Step 2–4:** `npm test` → PASS; commit `fix(network-agent): step 2's footer at narrow widths`.

### Task 7: The remaining carried minors

**Files:** as listed in the brief (the controller copies the open minors from every ledger).

- [ ] **Step 1–3:** fix each, test where behaviour changes, `npm test` → PASS; commit
  `chore(network-agent): carried minors`.

## Phase end

`npm test` and `npm run build` (each `| tail -n 40`). Then the full click-through in the running
app (the kickoff prompt's end steps): both sample setups, notes on and off, at 1280 and 1366 px.
Commit; update the progress file.
