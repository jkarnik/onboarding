# Network Agent r2 03 — Setup navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Setup has the revision's six steps, every step ends with Back and Continue (Continue
carrying the step's main action and saying why it's unavailable), Back on step 1 opens the Overview's
empty state with Resume setup, and step 1 has the setup name, remembers what was entered, shows the
connection panel only after Copy, and carries its two notes.

**Architecture:** `logic/setup.ts` gets the new step list; a shared `setup/StepFooter.tsx` is used by
every step view; `SetupPage` hands each view `onBack` and `onContinue`; the step that replaces
Unrecognized devices is a placeholder `StepExclude` until phase 05. Step 1's new inputs are saved in
the install slice. Notes come from phase 02 (`src/components/notes/`, `SETUP_NOTES`) and the setup
name from phase 01 (`renameSetup`, `setupNameProblem`, `useNetworkAgentAccount`).

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §6 (six steps, "On
every step", step 1), §4 (notes; step 1 rows), §10 ("Connect the agent now also shows step 1's
connection panel, as Copy does"). Index: cross-phase decisions (routes, step keys).

## Global Constraints

- §6: "Six steps: **1 Install · 2 What to monitor · 3 Discover · 4 Exclude devices · 5 Review and
  customize · 6 Go live**. The original step 5 (Unrecognized devices) is gone; step 4 is new."
- §6: "**Back** and **Continue** at the bottom of the step. Back on step 1 opens the Overview's empty
  state with **Resume setup**, instead of the Overview sending the customer straight back to the
  step." "Continue carries the step's main action where it has one ("Start discovery" in step 2,
  "Start monitoring…" in step 6) and is unavailable, with the reason beside it, until the step's
  requirements are met". "The step indicator stays clickable for steps already reached."
  "Everything entered is kept when going back and forward, and after a reload." "Screens outside
  setup keep the Back links they have".
- §6 step 1: the "**"Waiting for the agent to connect…"** panel, and the machine card and preflight
  checks that follow it, appear only once **Copy** has been pressed or a machine has connected …,
  whichever comes first. Having pressed Copy is remembered." "**Setup name**, at the top of the
  step, prefilled "Acme Retail – Production" for the first setup."
- §4 rows for step 1: Copy, and Waiting to connect / preflight (`SETUP_NOTES.installCopy`,
  `SETUP_NOTES.installConnect`). "A **Notes: On / Off** switch in the page header".
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **Steps and targets:** install "Install" "About 2 min"; monitor "What to monitor" "About 3 min";
  discover "Discover" "Up to 2 hours, in the background"; exclude "Exclude devices" "About 5 min";
  review "Review and customize" "About 10 min"; go-live "Go live" "About 2 min, plus about 2 min per
  extra machine". A saved `currentStep` of `unrecognized` loads as `review`.
- **Footer.** `StepFooter` is a row under a top border (`margin-top: 24px; padding-top: 16px`): a
  ghost "Back" on the left, then on the right the primary Continue button (label "Continue" unless
  the step gives its main action) with, beside it, either the reason it is unavailable or a note,
  muted at 13 px, then any extra buttons. A step with nothing after it and no main action shows no
  Continue.
- **Continue per step.** 1: reason, first that applies: the setup name problem; "The agent
  hasn't connected yet." (ruling: the panel already says "Waiting for the agent to connect…"); "The
  checks are still running.". 2 before go live: "Start discovery", reason
  `startDiscoveryProblem`. 2 after go live: round 1's live button moves into the footer — label
  "Discover it now" or "Save changes" while `liveMonitorAction` is not `none` (pressing applies and
  stays, as now; the note is `liveSaveLine`; "Discard changes" is an extra button), plain
  "Continue" to step 3 otherwise. 3: reason "Discovery is still running." while running, "Start
  discovery in step 2 first." before it starts. 4 and 5: always available (5 keeps "Do this later"
  as an extra button until phase 06). 6 before go live: `startLabel(s)` with the reason it can't
  start (as today); pressing starts monitoring and stays. 6 after go live: Back only.
- **Back.** Step N → step N − 1; step 1 → `/network-agent`. The Overview, for a setup that has
  started but isn't live, shows the empty state's pitch and step list with "Resume setup" (opens
  `setupPath(currentStep)`), instead of redirecting.
- **Step 1 inputs.** "Setup name" text field at the top (the setup's `name`, saved as typed with
  `renameSetup`; the problem from `setupNameProblem` shown under it). The Account and Data region
  choices are saved in the install slice (`account`, `region`; a saved value not in `ACCOUNTS` /
  `REGIONS` loads as the first one).
- **Copy gating.** `install.copied` (boolean, saved). `CopyButton` gains `onCopy?: () => void`,
  called on every press before the clipboard write (a refused clipboard still counts as pressed);
  `InstallCommand` passes it through. The waiting line, machine card, preflight list and the
  "All checks passed" line show when `install.copied || isAgentConnected(s)`. The connect countdown
  (`advanceInstall`) only counts once Copy has been pressed, so the agent connects about 6 s after
  Copy; the Demo's "Connect the agent now" still connects at once, which shows the panel.
- **Notes on setup pages.** `SetupPage`'s title row gets `NotesSwitch` on the right, and the step
  view is rendered inside `NotesLayout`. Step 1 pins `installCopy` on the Copy button (`Noted
  inline`; `InstallCommand` takes an optional `note` for this) and `installConnect` on the
  connection panel.

## Review Focus

- Back from step 3 to step 2 and forward again → the ranges, credentials and flow answers are as
  they were; a reload on any step keeps them (Tasks 2, 5).
- A setup started but not live, opened from the nav's Overview link → the empty state with Resume
  setup, never a redirect loop (Task 4).
- Copy pressed where the clipboard is refused (headless Chrome) → the panel still appears (Task 5).
- Step 2 after go live with an unsaved change → Continue reads "Save changes" (or "Discover it
  now"), pressing it saves and stays on step 2; Discard still works (Task 3).
- A saved round-1 demo on the Unrecognized devices step → opens on Review and customize (Task 1).

---

### Task 1: Six steps

**Files:**
- Modify: `src/features/network-agent/types.ts` (`SetupStepKey`), `logic/setup.ts` (`SETUP_STEPS`,
  `previousStep`), `data/normalize.ts` (`unrecognized` → `review`), `setup/SetupPage.tsx`
  (`STEP_VIEWS`), `setup/StepDiscover.tsx` (its banner button says "Continue to Exclude devices"),
  `logic/setupSummary.ts` (drop the Unrecognized devices link), `logic/profileEditor.ts` (drop the
  Unrecognized back path)
- Create: `src/features/network-agent/setup/StepExclude.tsx` (+ test): an "Exclude devices" heading,
  one muted line "Excluded devices drop out of the profiles and the plan. Nothing is required
  here.", and Continue
- Delete: `setup/StepUnrecognized.tsx` and its test (the Unrecognized list in Profiles stays until
  phase 06)
- Test: `logic/setup.test.ts`, `setup/SetupPage.test.tsx`, the store test, and any test naming the
  old step

**Interfaces:**
- Produces: `SetupStepKey = 'install' | 'monitor' | 'discover' | 'exclude' | 'review' |
  'go-live'`; `previousStep(key: SetupStepKey): SetupStepKey | null`.

- [ ] **Step 1: Write the failing tests:** `lists the six steps in order` (keys, labels and targets as
  Decisions); `previousStep goes one step back, and none from Install`; `a save on the Unrecognized
  devices step loads on Review and customize`; SetupPage `step 4 shows Exclude devices`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement**, then fix the tests that named `unrecognized` or counted the old order.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): six setup steps, with Exclude devices as step 4`.

### Task 2: The footer, Back, and the simple steps

**Files:**
- Create: `src/features/network-agent/setup/StepFooter.tsx` (+ test)
- Modify: `setup/SetupPage.tsx` (`StepProps` gains `onBack`), `setup/StepInstall.tsx`,
  `setup/StepDiscover.tsx`, `setup/StepExclude.tsx`, `setup/StepReview.tsx` (their own Continue
  buttons become the footer)
- Test: the four views' tests, `setup/SetupPage.test.tsx`

**Interfaces:**
- Produces: `StepFooter({ onBack, onContinue, continueLabel, reason, note, extra }: { onBack: () =>
  void; onContinue?: () => void; continueLabel?: string; reason?: string | null; note?: ReactNode;
  extra?: ReactNode })`; `StepProps { onBack: () => void; onContinue: () => void }`.

- [ ] **Step 1: Write the failing tests:** footer `Continue is off with the reason beside it`
  (reason "Waiting for the agent to connect." → the button is disabled and the text shows);
  `without onContinue there is no Continue`; SetupPage `Back opens the step before` (on discover →
  monitor) and `Back on step 1 opens the Overview` (path `/network-agent`); step 1 `Continue waits for
  the connection, then for the checks` (the two reasons in turn); step 3 `Continue waits for
  discovery`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): Back and Continue at the bottom of every step`.

### Task 3: Steps 2 and 6 carry their main action

**Files:**
- Modify: `src/features/network-agent/setup/StepMonitor.tsx` (`SaveChanges` folds into the footer),
  `setup/StepGoLive.tsx`
- Test: their tests

**Interfaces:**
- Consumes: Task 2's `StepFooter`; `startDiscoveryProblem`, `startDiscovery`, `liveMonitorAction`,
  `applyLiveMonitor`, `discardLiveMonitor`, `liveSaveLine`, `canStartMonitoring`,
  `startMonitoring`, `startLabel` (unchanged).

- [ ] **Step 1: Write the failing tests:** step 2 `Start discovery is the footer's Continue` (off with
  the problem beside it; pressing it starts discovery and opens step 3); `after go live a change is
  saved from the footer and the step stays` (label "Save changes", note the save line, Discard
  beside it; with nothing changed the label is "Continue" and it opens step 3); step 6 `Start
  monitoring is the footer's Continue` (label `startLabel`, off with its reason); `after go live
  step 6 has Back only`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** Keep the live button's focus handling: while a change can't be saved it
  is `aria-disabled` rather than `disabled`, so it can keep the focus Discard hands it; it is the
  same button element whatever its label, so focus stays put when the label changes.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): steps 2 and 6 start from the footer`.

### Task 4: Resume setup on the Overview

**Files:**
- Modify: `src/features/network-agent/overview/OverviewPage.tsx` (+ test)

**Interfaces:**
- Consumes: `setupPath`, `startSetup`, `SETUP_STEPS`.

- [ ] **Step 1: Write the failing tests:** `a started setup shows the empty state with Resume setup`
  (status setup on step 3: the pitch and the six steps, a "Resume setup" button, no "Start setup";
  pressing it opens `/network-agent/setup/discover`); replace `resumes the current step during
  setup` and `resumes at the first step when the saved step is not a step` with this behaviour (the
  second: Resume opens step 1).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview/OverviewPage.test.tsx 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** Resume uses `navigate`, not `replace`, so the browser's Back returns to
  the Overview.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the Overview offers Resume setup`.

### Task 5: Step 1 — the setup name, saved choices and Copy first

**Files:**
- Modify: `src/features/network-agent/types.ts` (`InstallState` gains `copied`, `account`, `region`),
  `data/initialState.ts`, `data/normalizeInstall.ts`, `logic/install.ts` (`markCopied`,
  `setInstallAccount`, `setInstallRegion`; `advanceInstall` counts only after Copy),
  `setup/StepInstall.tsx`, `setup/InstallCommand.tsx` (`onCopy`, `note`),
  `src/components/ui/CopyButton.tsx` (`onCopy`)
- Test: `logic/install.test.ts`, `setup/StepInstall.test.tsx`, `CopyButton.test.tsx`, the store test,
  `NetworkAgentRuntime.test.tsx` (its connect test presses Copy first, or marks it copied)

**Interfaces:**
- Consumes: phase 01's `renameSetup(s, name)`, `setupNameProblem(a, id, name)`,
  `useNetworkAgentAccount()`.
- Produces: `markCopied(s): NetworkAgentState` (same object when already copied);
  `setInstallAccount(s, account: string)`, `setInstallRegion(s, region: string)`.

- [ ] **Step 1: Write the failing tests:** `the setup name is prefilled and saved as typed`
  ("Acme Retail – Production"; typing → `getState().name`; clearing it → "Give the setup a name."
  under the field and Continue off with that reason); `account and region are kept after a reload`
  (replaces `the choice is not saved`); `nothing waits for the agent before Copy` (no waiting line,
  no card, no checks; after Copy → "Waiting for the agent to connect…"); `Copy is remembered`
  (after Copy and a remount, the waiting line shows); `a connected machine shows the panel without
  Copy` (`connectAgentNow`); `Copy counts even when the clipboard refuses`; install logic `the agent
  connects CONNECT_AFTER_TICKS ticks after Copy, not before` (ticks before Copy leave `waitTicks`
  at 0); normalizer `repairs copied, account and region`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent src/components/ui 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): step 1 names the setup and waits for Copy`.

### Task 6: Notes on the setup pages and step 1

**Files:**
- Modify: `src/features/network-agent/setup/SetupPage.tsx` (the switch in the title row; the step
  view inside `NotesLayout`), `setup/StepInstall.tsx`, `setup/InstallCommand.tsx`
- Test: `setup/SetupPage.test.tsx`, `setup/StepInstall.test.tsx`

**Interfaces:**
- Consumes: phase 02's `NotesSwitch`, `NotesLayout`, `Noted`, `SETUP_NOTES`, `setNotesOn`.

- [ ] **Step 1: Write the failing tests:** `setup pages have the Notes switch` (a "Notes: On" button
  in the title row); `step 1 pins its two notes` (after Copy: "Note 1" beside Copy and an aside
  "Note 1: Copy", "Note 2: Waiting to connect"); `before Copy only the Copy note shows` (the
  connection panel isn't there, so its note isn't either); `notes off hides both` (after
  `setNotesOn(false)`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS, then `npm run build 2>&1 | tail -n 40`.
- [ ] **Step 5: Commit** `feat(network-agent): notes on step 1`.

## Phase end

`npm test` and `npm run build` (each `| tail -n 40`). In the running app: Start setup → step 1 (name
prefilled, no panel) → Copy → waiting → connected and checks → Continue → step 2 → Back → step 1 →
Back → the Overview with Resume setup → Resume → step 2; notes on and off; a reload on step 2 keeps
what was typed. Commit; update the progress file.
