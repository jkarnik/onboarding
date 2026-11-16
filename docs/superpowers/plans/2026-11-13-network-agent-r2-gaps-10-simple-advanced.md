# Revision 2 additions, phase 10: Simple and advanced — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A simple setup shows none of advanced's parts on any screen; a setup switches to advanced
at any time, and back to simple only while nothing advanced is in use.

**Architecture:** `logic/setup.ts` (`setSetupMode`, the rule), screens that phases 02–08 built with
`mode` checks (step 1's registry, step 2's clusters) plus step 5's profiles table and the setup
summary. Runs in this checkout after 02–09.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §10. **Index:**
`2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under `src/features/network-agent/`.

What only advanced has: clusters (and everything that comes with them), the company image registry,
customizing a profile, and polling overrides per profile. Everything else is in both, exclusion
rules included.

---

### Task 1: The rule for going back to simple

**Files:**
- Modify: `logic/setup.ts` (`setSetupMode`, `advancedInUse`, `simpleRefusal`)
- Test: `logic/setup.test.ts`

**Interfaces:**
- Produces: `advancedInUse(s: NetworkAgentState): string[]` (in this order: `'the 4 clusters'` or
  `'the cluster'` for one, `'the company registry'`, `'the polling overrides'`); `simpleRefusal(s): string | null`
  (`null` when nothing advanced is in use, else `Remove ${list} first.` with the parts joined as
  revision 2 joins lists, e.g. "Remove the 4 clusters and the company registry first."); `setSetupMode(s, 'simple')`
  returns `s` when refused; switching to advanced always works. A Local profile in the account
  (made in any setup) doesn't count.

- [ ] **Step 1: Write the failing tests**

```ts
const advanced = (): NetworkAgentState => ({ ...initialState(), mode: 'advanced' })
test('nothing advanced in use, back to simple', () => {
  expect(simpleRefusal(advanced())).toBeNull()
  expect(setSetupMode(advanced(), 'simple').mode).toBe('simple')
})
test('clusters and the company registry stop the switch, and say so', () => {
  let s = advanced()
  for (const name of ['A', 'B', 'C', 'D']) s = addCluster(s, name)
  s = setRegistrySource(s, 'company')
  expect(simpleRefusal(s)).toBe('Remove the 4 clusters and the company registry first.')
  expect(setSetupMode(s, 'simple')).toBe(s)
})
test('polling overrides stop it too, a Local profile doesn\'t', () => {
  const withOverride = setOverride(advanced(), 'ruckus-icx', 'snmp', 30)
  expect(simpleRefusal(withOverride)).toBe('Remove the polling overrides first.')
  const withLocal = { ...advanced(), profiles: { customized: { 'juniper-mx': CUSTOMIZED_JUNIPER } } }
  expect(simpleRefusal(withLocal)).toBeNull()
})
test('a simple setup can always switch to advanced', () => {
  expect(setSetupMode(initialState(), 'advanced').mode).toBe('advanced')
})
```

  (`CUSTOMIZED_JUNIPER` is any valid `CustomizedProfile` from revision 2's tests; use the one they have.)
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): going back to simple only while nothing advanced is in use"`

### Task 2: Step 5 in a simple setup

**Files:**
- Modify: `review/ProfilesTable.tsx`, `review/StepReview.tsx` or the Profiles page that hosts it
- Test: `review/ProfilesTable.test.tsx`

**Interfaces:**
- Produces: in a simple setup the profiles table shows which profile each device got, with no
  Customize, Edit or Reset to standard, and no Ping or SNMP lists per profile (the cells say
  "Default"); a Local profile made in another setup shows read-only, its row as revision 2 draws it
  without its actions; the polling defaults stay, the offline count included.

- [ ] **Step 1: Write the failing tests** — after the sample's discovery in a simple setup: no
  button named Customize, Edit or Reset to standard in the table; no Ping or SNMP list; the same
  table in an advanced setup has them.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 5 in a simple setup has no customizing or overrides"`

### Task 3: A simple setup shows nothing advanced, anywhere

**Files:**
- Create: `simpleSetup.test.tsx` (beside `NetworkAgentDemoControls.tsx`)
- Modify: any screen the test finds showing an advanced part (one file per fix; a fix in more than
  two files is reported, not made, per the index's rules)
- Test: `simpleSetup.test.tsx`

**Interfaces:**
- Produces: one test that renders, for the sample in a simple setup, steps 1 to 6, the Overview and
  the setup summary, and checks that none shows "Where machines get the agent's images", "Clusters
  (optional)", "Machines for clusters", a Cluster column, Customize, Edit, Reset to standard, a
  per-profile Ping or SNMP list, or an "Images:" line; and that the same screens in an advanced
  setup with a cluster and the company registry show them. Step 5 in the simple setup still has
  the "Missed pings before offline" list, since the offline count is in both.

- [ ] **Step 1: Write the test.** **Step 2: Run it** — note each failure.
- [ ] **Step 3: Fix each failure** in the screen it names.
- [ ] **Step 4: Run it and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "test(network-agent): a simple setup shows none of advanced's parts"`

### Task 4: Switching in the setup summary and in step 1

**Files:**
- Modify: `overview/SetupSummaryPage.tsx` (the Install section's setup type line),
  `setup/SetupModeChoice.tsx`
- Test: `overview/SetupSummaryPage.test.tsx`, `setup/SetupModeChoice.test.tsx`

**Interfaces:**
- Consumes: `setSetupMode`, `simpleRefusal` (Task 1); the `installMode` note (phase 02).
- Produces: in the summary, "Setup type: Simple" with **Switch to advanced**, or "Setup type:
  Advanced" with **Switch to simple**, which is off with `simpleRefusal` beside it when refused;
  in step 1, picking Simple when refused leaves Advanced picked and shows the refusal under the
  cards; each switch is a version (phase 08's "Switched to …").

- [ ] **Step 1: Write the failing tests** — Switch to advanced in a simple live setup sets the mode
  and adds the version; Switch to simple is off with "Remove the cluster first." in an advanced setup
  with one cluster; the step 1 cards show the same refusal.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40`; switch both
  ways in the running app** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): switching between simple and advanced"`
