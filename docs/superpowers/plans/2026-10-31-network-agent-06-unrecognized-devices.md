# Network Agent 06 — Step 5 "Unrecognized devices" and merging a draft's PR Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Setup step 5: the unrecognized device models grouped by model with counts and ranges, each
with its three automatic stages, a notice about the draft profiles and their pull requests, View
draft into the 05a editor, and Continue; plus the simulated PR merge (a Demo control) that turns a
draft into a standard profile everywhere it shows.

**Architecture:** `logic/unrecognized.ts` builds the cards from the found devices and the drafts;
`mergeDraftPr` in `logic/drafts.ts` sets the saved `merged` flag; the readers of a draft's name and
source (`profileNameOf`, `draftStages`, `profileRows`) honour it. `review/UnrecognizedList.tsx` is
used by `setup/StepUnrecognized.tsx` and, in the last task, under the Profiles page's table.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.
Tasks 1–4 run in the worktree `/Users/jkarnik/Code/onboarding-network-management` on branch
`network-agent-unrecognized` (from `network-agent-deployment` after phase 10a's merge), in parallel
with phase 05b; Task 5 runs on `network-agent-deployment` after both are merged.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §5 step 5, §4
(draft profile kind), §9 (the three models, PRs #482–#484), §10 (Demo: "merge a draft profile's PR"),
§11 (the Profiles link holds the step-5 list after setup).

## Global Constraints

- "A list of unrecognized devices grouped by model (sysObjectID), with counts and ranges. The main
  demo model is the RUCKUS ICX 8200-48PF." For each model the three stages — "Pulling an SNMP walk
  from a RUCKUS ICX 8200-48PF at 10.64.21.14… 84 OIDs answered", "Drafting a profile with the SNMP
  profile creation skill… 41 OIDs picked", "Monitoring now with the draft · PR #482 opened to the New
  Relic profile repo", "with a non-functional link"; the other two models get PRs #483 and #484.
- The notice, verbatim: "3 device models had no profile, so we built profiles from SNMP walks and
  opened pull requests to the New Relic profile repo. Until each pull request merges, its draft
  profile is stored in your New Relic account." It also says the pull requests contain only the
  profiles, never the walk data or anything that identifies the customer.
- "View draft opens the draft in the step-4 profile editor." "When a PR merges (simulated), the draft
  becomes Standard and its copy in the customer's account is removed. Any changes the customer made
  stay as a Customized profile." "Nothing here blocks go-live. Continue moves on."
- Reuse unchanged: 03a's `draftStages`, `DRAFT_MODELS`; 05a's `editorTargetFor` and the editor page;
  05b's `profileRows`; 04a's `oncePerState`. While in the worktree, change only the files a task
  lists; `logic/profiles.ts` changes only in Task 1 (05b works beside it).
- Same UI and agent rules: theme tokens + inline styles; tests beside code; no "kTranslate"; no
  Write/Edit over ~80 lines; ≤200 lines per Read; never Read `docs/reference/selector.html` or the
  files under `public/profile-editor/`; `tail -n 40` on output.

## Decisions (mine, where the spec is silent)

- Cards, in `DRAFT_MODELS` order, for each model with a found device: h3 "RUCKUS ICX 8200-48PF";
  muted "sysObjectID 1.3.6.1.4.1.1991.1.3.68.2.3"; the devices and ranges line — the subnets of the
  sites its found devices belong to, in inventory order, first three then "and N more": "48 devices
  in 24 ranges: 10.64.18.128/26, 10.64.18.192/26, 10.64.19.0/26 and 21 more"; one range reads "40
  devices in 10.10.16.0/21"; then the three stage lines with step 3's marks (✓ / ● / ○, each
  `role="img"` labelled Done / In progress / Not started); "PR #482" in the third line is a link
  that goes nowhere (`href="#"`, default prevented, `title` "The pull request in the New Relic
  profile repo"); a ghost "View draft" to `/network-agent/profiles/<id>/edit?back=<this page>`.
- Merging (`merged: true`) needs the model at stage `'monitoring'`. A merged model's third line
  reads "PR #482 merged · now a standard profile"; its devices' profile name drops " (draft)"
  ("RUCKUS ICX 8200-48PF"); its Profiles row becomes Standard with that name and no PR; a Customized
  copy stays Customized, without the draft note; its card's button reads "View profile".
- The notice: an info panel with the spec's two sentences for the count of models in scope, then
  "The pull requests contain only the profiles, never the walk data or anything that identifies
  you." One model: "1 device model had no profile, so we built a profile from an SNMP walk and
  opened a pull request to the New Relic profile repo. Until it merges, its draft profile is stored
  in your New Relic account." No model: no notice, and "Every device discovery found matched a
  profile. There's nothing to do here."
- Step 5: h2 "Unrecognized devices", lead "Nothing to do here: every device model with no profile
  gets one automatically, and nothing here blocks go live."; the notice; the list; primary
  "Continue".
- Demo: "Merge a draft profile's PR" merges the first monitoring, unmerged model in `DRAFT_MODELS`
  order; disabled when there is none.

## Review Focus

- A merge while the customer has a Customized copy of that draft → the copy stays "Customized ·
  your account", without the draft note; the standard name shows (Task 1).
- Merge pressed before any draft is monitoring → disabled; `mergeDraftPr` returns the same state
  (Tasks 1, 4).
- A narrower scan with only the PDU in scope → the singular notice and one card (Tasks 2–3).
- A reload after a merge → merged everywhere (Task 1).
- View draft → the editor → Back returns to step 5 (Task 4).

---
### Task 1: Merging a draft's PR, and what a merge changes

**Files:**
- Modify: `src/features/network-agent/logic/drafts.ts` (+ test), `logic/discovery.ts` (`profileNameOf`)
  (+ test), `logic/profiles.ts` (`profileRows`) (+ test), `data/networkAgentStore.test.ts` (a reload
  test)

**Interfaces:**
- Produces: `mergeDraftPr(s, modelId: DraftModelId)` (only at stage `'monitoring'` and unmerged; else
  the same state); `nextMergeable(s): DraftModelId | null`; `standardNameOf(modelId)` (the
  `draftName` without " (draft)"); `draftStages` gives the merged third line; `profileNameOf` and
  `profileRows` honour `merged` as in Decisions.

- [ ] **Step 1: Write the failing tests**: `merges a monitoring draft` (Ruckus monitoring → merged; a
  waiting LTE → same state); `nextMergeable` follows `DRAFT_MODELS` order and skips merged ones;
  `a merged draft's lines and names` (third line "PR #482 merged · now a standard profile";
  `profileNameOf` "RUCKUS ICX 8200-48PF"; its Profiles row Standard, no PR, `view-draft` → a Customize
  action); `a Customized copy stays Customized` (saved copy → after merge: customized, `draftNote`
  null); store: `a merge survives a reload`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): merge a draft profile's PR`.

### Task 2: The unrecognized models' cards

**Files:**
- Create: `src/features/network-agent/logic/unrecognized.ts` (+ `unrecognized.test.ts`)

**Interfaces:**
- Consumes: Task 1; `foundDevices`, `ACME_SITES` (site subnets), `draftStages`, `DRAFT_MODELS`
  (`sysObjectId`, `pr`), `formatCount`.
- Produces: `UnrecognizedCard { id; name; sysObjectId; devices: number; rangesText: string;
  lines: DraftStageLine[]; pr: number; merged: boolean; viewLabel: 'View draft' | 'View profile' }`;
  `unrecognizedCards(s): ReadonlyArray<UnrecognizedCard>` (memoized per state); `noticeText(count):
  { first: string; second: string } | null` (Decisions' texts; null for 0).

- [ ] **Step 1: Write the failing tests**: `three cards after the sample's discovery` (Ruckus first,
  "48 devices in 24 ranges: 10.64.18.128/26, 10.64.18.192/26, 10.64.19.0/26 and 21 more"; the PDU
  "40 devices in 10.10.16.0/21"); `the notice for 3, 1 and 0 models`; `a narrower scan` (targets
  `10.10.0.0/16` → only the PDU); `merged` (viewLabel "View profile").
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/unrecognized 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): describe the unrecognized device models`.

### Task 3: The unrecognized devices list

**Files:**
- Create: `src/features/network-agent/review/UnrecognizedList.tsx` (+ test)

**Interfaces:**
- Consumes: Task 2; `useNetworkAgent`, `useLocation`, `Button`.
- Produces: `UnrecognizedList()` — the notice panel (`role="note"`), then one `<section
  aria-label="<model name>">` card per model as in Decisions; View draft / View profile navigate to the
  editor with `back` set to the current path.

- [ ] **Step 1: Write the failing tests**: `shows the notice and three cards`; `the PR link goes
  nowhere`; `View draft opens the editor` (location `/network-agent/profiles/ruckus-icx-8200-48pf/edit?back=…`);
  `nothing to do with no model` (the no-model sentence).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/review/UnrecognizedList 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): list the unrecognized device models`.

### Task 4: Step 5 and the merge Demo control

**Files:**
- Create: `src/features/network-agent/setup/StepUnrecognized.tsx` (+ test)
- Modify: `setup/SetupPage.tsx` (`STEP_VIEWS.unrecognized`), `NetworkAgentDemoControls.tsx` (+ test)

**Interfaces:**
- Produces: `StepUnrecognized({ onContinue })` as in Decisions; the Demo button "Merge a draft
  profile's PR" (`updateState((s) => { const id = nextMergeable(s); return id ? mergeDraftPr(s, id) : s })`,
  disabled when `nextMergeable(s)` is null), after the existing buttons.

- [ ] **Step 1: Write the failing tests**: `step 5 shows the list and moves on` (inside `SetupPage` at
  `/network-agent/setup/unrecognized` → Continue → "Step 6 of 6"); `the merge control` (disabled until
  a draft is monitoring; click → the Ruckus card's third line says merged); `back from the editor
  returns to step 5`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): build step 5, Unrecognized devices`.

### Task 5: The list on the Profiles page (after phase 05b and this branch are merged)

**Files:**
- Modify: `src/features/network-agent/review/ProfilesPage.tsx` (+ test)

**Interfaces:**
- Produces: under the profiles table, h2 "Unrecognized devices" and `UnrecognizedList` (spec §11:
  the Profiles link holds "the step-5 unrecognized devices list, reused after setup").

- [ ] **Step 1: Write the failing test**: `the Profiles page lists the unrecognized models`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/review/ProfilesPage 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): show the unrecognized devices on the Profiles page`.

**Phase wrap-up (controller):** in the app: step 5 with the notice and three cards ticking through
their stages; View draft → the editor → back; the Demo merge → the card, step 3's line, the Devices
table's profile names and the Profiles row all show the merge; Continue → step 6.
