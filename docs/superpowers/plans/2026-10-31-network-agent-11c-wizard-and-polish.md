# Network Agent 11c — Wizard change, Network management polish and saved-state checks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Take the optional Tagging step out of the Juniper Mist / Cisco Meraki wizard and point
its success screen at Network management; finish the presenter polish carried from 11a/11b; and
give Network management's saved state a field-by-field normalizer.

**Architecture:** The wizard keeps its draft/step model with one step fewer; dead tagging-step
code is deleted (`compileRegex` stays — Network management uses it). The Network management
store passes a `normalizeNm` to `createPersistedStore` (the hook from phase 02a), in
`data/normalize.ts`, with exhaustive value lists like the Network Agent's.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §7 (wizard
change), §6 (tagging and sites behaviour), §12 ("The wizard's success screen points to Network
management. Old taggingRules data is ignored.").

## Global Constraints

- Built in the worktree `/Users/jkarnik/Code/onboarding-network-management`, branch
  `network-management`; phases 02b+ run in parallel on `network-agent-deployment`. Don't modify
  `src/components/ui/*`, `src/features/network-agent/*`, `src/app/*`, `src/lib/*` or progress
  files. In `src/features/integrations/` touch only the wizard, `logic/tagging.ts` (+ test) and
  `components/DeleteDialog.tsx`. Only `git add` the files your task lists.
- Wizard: Connect → Select scope → Review (no Tagging step); no "Tagging rules" row in Review; the
  success screen says "Set up tagging rules in Network management" and goes to
  `/network-management/tagging-rules`. Saved integrations may still carry `taggingRules`: ignore
  the field, no migration (spec §7, §12).
- Saved state must stay JSON-safe; a slice whose shape changes gets defaults in its normalizer;
  normalizers repair field by field and never throw for a fixable field; allowed-value lists are
  exhaustive over their unions at compile time (`Record<Union, true>`).
- Same UI and agent rules as before (theme tokens, inline styles, no "kTranslate"; no Write/Edit
  over ~80 lines; ≤200 lines per Read; never Read `docs/reference/selector.html`; `tail -n 40`).

## Decisions (mine, where the spec is silent)

- The delete dialog no longer mentions tagging rules: "Delete <name>? This removes the
  integration. This can't be undone."
- The success screen keeps "View dashboard" and "Done", and adds a ghost button "Set up tagging
  rules in Network management" that closes the wizard and navigates there.
- Tagging preview: the area keeps a fixed height whatever the pattern's state, so the modal
  doesn't jump; the summary names the non-matching devices: "Matches 13 of 16 devices · No match:
  printer-3f-east, lab-switch-old, Mist-AP-guest-12".
- Sites: after saving a rename, focus returns to the row's Rename button without scrolling the
  list (`preventScroll`); "Done" on an invalid naming draft throws the draft away (back to the
  saved rule) and folds the editor, so no hidden error is left behind.

## Review Focus

- Editing an old saved Mist integration that still has `taggingRules` → the wizard opens at
  Review without errors and saving keeps working (Task 1).
- Saved Network management state with `"topology": null`, `"naming": {"mode":"regex","pattern":5}`
  or a rule missing `pattern` → loads repaired; Demo controls and both pages render (Task 4).
- A rules list whose ids run past `nextRuleSeq` → the next new rule doesn't reuse an id (Task 4).
- A long pattern that switches between valid and invalid while typing → the modal stays still (Task 3).

---
### Task 1: Remove the wizard's Tagging step

**Files:**
- Modify: `src/features/integrations/wizard/draft.ts` (+ `draft.test.ts`),
  `wizard/SetupWizard.tsx` (+ `SetupWizard.test.tsx`), `wizard/steps/StepReview.tsx`
  (+ `StepReview.test.tsx`), `logic/tagging.ts` (+ `tagging.test.ts`),
  `components/DeleteDialog.tsx`
- Delete: `wizard/steps/StepTaggingRules.tsx`, `wizard/steps/StepTaggingRules.test.tsx`,
  `wizard/steps/RulePreview.tsx`

**Interfaces:**
- Produces: `STEP_KEYS = ['connect', 'scope', 'review']`; `canAdvance` without a tagging case;
  `SetupWizard` with three `STEP_META` entries (Connect, Select scope, Review) and no Skip
  button; `StepReview` without the "Tagging rules" row; `logic/tagging.ts` keeps only
  `compileRegex` (Network management imports it) — `matchTagging` and its tests go. `WizardDraft`
  keeps `taggingRules` (copied from an edited integration, sent back unchanged on save) so old
  saved data passes through untouched. Delete dialog copy: "Delete <strong>{name}</strong>? This
  removes the integration. This can't be undone."

- [ ] **Step 1: Write the failing tests**: SetupWizard `shows three steps: Connect, Select scope,
  Review` (no "Tagging", no "(optional)"); `editing an integration with old tagging rules opens
  at Review and saves` (fixture with `taggingRules: [{ id: 'rule-0', pattern: 'x' }]`); StepReview
  `has no tagging rules row`; draft `STEP_KEYS has three steps`.
- [ ] **Step 2: Run** `npx vitest run src/features/integrations 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement**, delete the three files, and drop `matchTagging` (keep `compileRegex`
  and its tests).
- [ ] **Step 4: Run** `npx vitest run src/features/integrations src/features/network-management 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(integrations): remove the wizard's tagging step`.

### Task 2: Success screen points to Network management

**Files:**
- Modify: `src/features/integrations/wizard/steps/WizardSuccess.tsx`, `wizard/SetupWizard.tsx`
- Test: `src/features/integrations/wizard/steps/WizardSuccess.test.tsx` (new), `SetupWizard.test.tsx`

**Interfaces:**
- Produces: `WizardSuccess` gains `onOpenTaggingRules: () => void` and a ghost Button "Set up
  tagging rules in Network management" before "View dashboard"; `SetupWizard` passes
  `() => { onComplete(); onClose(); navigate('/network-management/tagging-rules') }`.

- [ ] **Step 1: Write the failing tests**: WizardSuccess `offers tagging rules in Network
  management` (button calls its handler); SetupWizard `finishing setup and choosing tagging rules
  goes to Network management` (connect → scope → review → "Connect integration" → the button →
  `MemoryRouter` location `/network-management/tagging-rules`, e.g. via a route that renders a
  marker).
- [ ] **Step 2: Run** `npx vitest run src/features/integrations/wizard 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(integrations): point the wizard's success screen at Network management`.

### Task 3: Tagging preview stays still and names non-matches

**Files:**
- Modify: `src/features/network-management/tagging/RulePreviewTable.tsx` (+ its tests in
  `RegexRuleForm.test.tsx` or a new `RulePreviewTable.test.tsx`)

**Interfaces:**
- Produces: the preview area keeps one fixed height (summary line + table box) in every state —
  empty pattern, invalid pattern, results — so the modal doesn't re-centre while typing; with
  results, the summary reads `Matches 13 of 16 devices · No match: printer-3f-east,
  lab-switch-old, Mist-AP-guest-12` (names in table order; "· No match: …" omitted when all match).

- [ ] **Step 1: Write the failing tests**: `names the devices that don't match` (sample pattern →
  that exact line); `keeps the same height for empty, invalid and valid patterns` (the preview
  container has the same explicit `height`/`minHeight` style in all three).
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/tagging 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `fix(network-management): keep the tagging preview still and name non-matches`.

### Task 4: Normalize saved Network management state

**Files:**
- Create: `src/features/network-management/data/normalize.ts` (+ `normalize.test.ts`)
- Modify: `data/networkManagementStore.ts` (pass `normalizeNm` as `createPersistedStore`'s third argument)

**Interfaces:**
- Consumes: `createPersistedStore(key, initial, normalize?)` (`src/lib/persistedStore.ts`, from
  phase 02a; read its header contract); the Network Agent's `data/normalize.ts` as the pattern.
- Produces: `normalizeNm(saved, initial): NetworkManagementState` — `rules`: an array, dropping
  rules whose `kind`, `source`, fields or target don't fit the types (regex needs string
  `name`/`pattern` and a record of string records for `valueMaps`; custom needs string
  `name`/`key`/`value` and a valid target), duplicate ids dropped; `nextRuleSeq`: a positive
  integer, raised past every `rule-N` id; `topology`: valid `status`, non-negative integer
  `runTicks`/`runs`, else `initial.topology`; `naming`: a valid `NamingRule` (parts: integers ≥ 1
  and a string separator; regex: a string pattern), else `initial.naming`; `renames`: only string →
  non-blank string entries. Value lists (`SourceFilter`, rule kinds, target kinds and `by`,
  topology statuses, naming modes) are built from `Record<Union, true>` objects.

- [ ] **Step 1: Write the failing tests**: `repairs each slice` (`"topology": null`,
  `"naming": {"mode":"regex","pattern":5}`, a rule without `pattern`, `"renames": {"a": 3}`);
  `raises nextRuleSeq past saved ids`; `keeps valid saved state as it is` (a state after adding
  a rule, running the job and renaming round-trips `toEqual`); `Demo controls and the Sites page
  render with "topology": null saved`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-management 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `fix(network-management): repair wrong-shaped saved state on load`.

### Task 5: Sites polish

**Files:**
- Modify: `src/features/network-management/sites/SitesTable.tsx`, `sites/NamingRuleEditor.tsx` (+ tests)

**Interfaces:**
- Produces: after Save or Cancel in a rename, focus returns to that row's Rename button with
  `focus({ preventScroll: true })`; "Done" on the naming editor while the draft has a problem
  resets the draft to the saved rule and folds the editor (no hidden error on reopen).

- [ ] **Step 1: Write the failing tests**: `returning focus after a rename doesn't scroll`
  (spy on `HTMLElement.prototype.focus`, expect `{ preventScroll: true }`); `Done throws away an
  invalid draft` (type an invalid regex → Done → reopen shows the saved rule and no error).
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/sites 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `fix(network-management): steady focus after renames; Done drops a bad draft`.

**Phase wrap-up (controller):** in the worktree app: Mist wizard (three steps, success screen
link to Tagging rules); tagging modal steady while typing; Sites rename focus; then merge into
`network-agent-deployment` and update the progress file there.
