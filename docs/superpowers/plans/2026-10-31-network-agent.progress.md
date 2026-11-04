# Network Agent mocks — Progress

Index: `2026-10-31-network-agent-00-index.md` · Branch: `network-agent-deployment`
Baseline before work: 26 test files / 73 tests passing, build OK.

## Phases

| # | Phase | Plan file | Status | Last commit |
|---|---|---|---|---|
| 00 | Index plan | `2026-10-31-network-agent-00-index.md` | done | 72ec691 |
| 01 | Groundwork + Install | `2026-10-31-network-agent-01-groundwork.md` | done (10 tasks + final-review fix wave) | 37ed108 |
| 02a | Store hardening, nav polish, step 2 logic | `2026-10-31-network-agent-02a-monitor-logic.md` | done (8 tasks + fix wave) | c8b841a |
| 02b | Step 2 screen | `2026-10-31-network-agent-02b-monitor-screen.md` | done (5 tasks + fix wave) | 6668dcc |
| 03a | Discovery data and simulation | `2026-10-31-network-agent-03a-discovery-logic.md` | done (6 tasks + fix wave) | 0dad00e |
| 03b | Step 3 Discover screen | `2026-10-31-network-agent-03b-discover-screen.md` | done (6 tasks + fix wave) | 69c55b5 |
| 04a | Step 4 logic: device choices, exclusions, flow | `2026-10-31-network-agent-04a-review-logic.md` | done (4 tasks + fix wave) | 150d80d |
| 04b | Step 4 screens + Devices page | `2026-10-31-network-agent-04b-review-screens.md` | done (7 tasks + fix wave) | 515004b |
| 05a | Profile editor (the selector, hosted) | `2026-10-31-network-agent-05a-profile-editor.md` | done (5 tasks + fix wave) | b8c34ce |
| 05b | Profiles tab and Customized profiles | `2026-10-31-network-agent-05b-profiles-tab.md` | done (4 tasks + fix wave 747c68e..812e1c2; re-review clean; checked in the app) | 812e1c2 |
| 06 | Step 5 Unrecognized devices + PR merge | `2026-10-31-network-agent-06-unrecognized-devices.md` | done (T1–T4 + fix wave in a worktree, merged at 720314b; main-side fixes 9a6e890..b9d90a0; Task 5 1ee5740; checked in the app) | 1ee5740 |
| 07a | Step 6 logic: collector plan, machines, starting | `2026-10-31-network-agent-07a-plan-logic.md` | done (7 tasks + fix wave 8a1cfca..ed9f73f, re-reviews clean); merged into main at 59d3699 and 4a0fadb; step 6 re-checked in the app | ed9f73f |
| 07b | Step 6 screen + Demo "Add a machine" | `2026-10-31-network-agent-07b-golive-screen.md` | done (4 tasks + fix wave 39f2bdf, c073137; re-review clean; checked in the app) | c073137 |
| 08a | Step 7 logic: fleet rows, problems, capacity, rolling upgrades | `2026-10-31-network-agent-08a-fleet-logic.md` | done: 5 tasks + a 5-fix wave (sticky two-pass placement, upgrade sentences, UPGRADE_TICKS 10, a joining machine is up to date), re-review clean; merged into main at 7fe1d62 | 7fe1d62 |
| 08b | Scheduled discovery: 14 new devices, Add / Ignore, Linkwave AX3000 draft | `2026-10-31-network-agent-08b-scheduled-discovery.md` | done (4 tasks + fix wave in a worktree, re-review clean); merged into main at ea8fbb4 | ffc4d17 |
| 08c | Step 7 screens: the live Overview, new-devices page, Demo buttons | `2026-10-31-network-agent-08c-overview-screens.md` | done: 6 tasks + a 3-fix wave (new-devices rows stay, the banner stays during the roll, chip contrast, shared table header), re-review clean, screen-checked; merged into main at 70b3182 | 70b3182 |
| 09 | Step 8 Recover: failed machines, replacement, history, Support | `2026-10-31-network-agent-09-recover.md` | done: 7 tasks + a 7-fix wave (the history only grows once live; the fleet while a machine is down; the upgrade passes over failed machines; Replace machine focus and token; Fail once, Action column), both fix-wave re-reviews clean; merged into main at dda2d51 | dda2d51 |
| 10a | Integrations row + single catalog tile | `2026-10-31-network-agent-10a-integrations-row.md` | done, merged (4b1bc2c) | 7e6d553 |
| 10b | Editing the setup later: summary, live step 2, versions | `2026-10-31-network-agent-10b-edit-setup.md` | done: 5 tasks (live step-2 edits with no restarts, the live button, the setup summary, its page behind Edit, a version per live edit) + a 5-fix pass after two final reviews (a way back and Discard on live step 2, the summary announces saves and links out of the wizard, the listener answers in force outside step 2, small history/placement fixes), re-review clean | c0dacf1 |
| 11a | Network management: module + Tagging rules | `2026-10-31-network-agent-11a-network-management-tagging.md` | done, merged (6bc10fe) | e8562b5 |
| 11b | Network management: Sites & topology | `2026-10-31-network-agent-11b-sites-topology.md` | done, merged (e849646) | e9841d6 |
| 11c | Wizard change + Network management polish + saved-state checks | `2026-10-31-network-agent-11c-wizard-and-polish.md` | done, merged (7e14c15) | 060a0e4 |
| — | Final click-through, push, PR | — | todo | — |

After 01, 02a, 02b and all of phase 11: 69 test files / 697 tests passing, build OK.
After 03a and 03b: 80 test files / 1,005 tests passing, build OK.
After 04a: 90 test files / 1,340 tests passing, build OK.
After 04b (and 05a T1–T2): 98 test files / 1,449 tests passing, build OK.
After the 10a merge (05a built, 05b T1–T2): 105 test files / 1,616 tests passing, build OK.
After 05b T4 (cdcce2e): 108 test files / 1,670 tests passing, build OK.
After the 06 merge and its test fix (9a6e890): 112 test files / 1,779 tests passing, build OK.
After the 07a merge (59d3699): 118 test files / 2,051 tests passing, tsc and build OK.
After 07b and the 08b merge (ea8fbb4): 124 test files / 2,280 tests passing, tsc and build OK.
After the 07a fix-wave merge (4a0fadb): 124 test files / 2,341 tests passing, tsc and build OK.
After the 08a merge (af1506c): 128 test files / 2,440 tests passing, tsc and build OK.

## Current phase

**Paused and resumed 2026-11-03 at the user's request.** The stopped work was restored from its stashes
and re-dispatched; the steps below are the queue from here:
- `paused: 07a fix 5 in progress …` (golive worktree) — re-dispatch 07a fix 5, then 07a's fix-wave
  re-review, then merge `network-agent-golive` into main and apply its two MachineCards carries
  (`machineLoadText(machine, state.monitor)`; the test's 'Flow and syslog listeners').
- `paused: 07b fix 2 in progress …` ×2 (main) — re-dispatch 07b fix 2, then 07b's fix-wave re-review.
- 08b's fix-wave re-review (read-only) — re-dispatch, then merge `network-agent-scheduled` into main
  (combine `logic/testStates.ts` with main's).
- Then: 08a Tasks 3–5 (golive worktree), 08c (main), 09, 10b, the final click-through, push, PR.
Ledgers: `.superpowers/sdd/<plan>/progress.md` in each checkout; deferred items:
`.superpowers/sdd/network-agent-deferred.md` (main).


- Phase 11 (Network management + wizard change) is finished and merged; the worktree is idle.
- Phase 03a (discovery data and simulation) is done: plan 6925943, tasks 3b744b1..d79de22, fix
  wave e2d19b1..0dad00e, every review and re-review clean.
- Phase 03b (the step 3 Discover screen) is done: plan 004d893 (+ 90cde55), tasks 39f0090..40e30ca,
  fix wave 7b12c36..69c55b5, every review and re-review clean; checked in the app at full speed.
- Phase 04a (step 4 logic) is done: plan fd54170, tasks ba9bbd9..1f020ec, fix wave 6e615d1..150d80d,
  every review and re-review clean.
- Phase 04b (step 4 screens + Devices page) is done: plan 5f41f3b, tasks 53c95b5..c9cf7b1, fix
  wave 3fa00a5..515004b, every review and re-review clean; checked in the app.
- Phase 10a (Integrations row + single catalog tile) was built in the worktree and merged (4b1bc2c).
- Phase 05a (the profile editor) is done: tasks 8e2278c..c2767d3, fix wave 0a3cf18..b8c34ce.
- Main checkout: phase 05b Tasks 3–4 (Tasks 1–2 done: a57e6d6, 1392d11). Ledgers in `.superpowers/sdd/<plan>/progress.md`.
- Worktree `/Users/jkarnik/Code/onboarding-network-management`, branch `network-agent-unrecognized`
  (from 4b1bc2c): phase 06 Tasks 1–4; its Task 5 runs on the main branch after merging.

## Notes for resuming

- Read this file, then the current phase's SDD ledger (below); plan checkboxes aren't ticked —
  the phases table, the task log and the ledgers say what's done.
- Each plan's SDD ledger lives in `.superpowers/sdd/<plan-name>/progress.md` (git-ignored) in the
  checkout that runs it. Deferred minors for the final triage: `.superpowers/sdd/network-agent-deferred.md`.
- Screen checks drive headless Chrome with `/tmp/na-run/driver.mjs` (dev server on :5173 main, :5174 worktree).

## Task log

- 01/T1–T10 — ed4b17b, adbda82, 17eac97, 816bf68, 6857dff, 1c692c2, c0216a3, 5453aa1, 5ef0aa9, 1e6d639 (each review clean)
- 01 final-review fix wave — 1941303, 3c5120a, dccfedb, 815e280, 37ed108 (re-review: all addressed)
- 11a/T1–T8 — 31ec102, ce7a40a, f01be4c, c8d6f06, 6baf259, 0586e8d, f841e15, e8562b5 (each review clean; final reviews clean)
- 02a/T1–T8 — 5fd0295, 8a48e2d, b88c950, ed18179, 1cfec52, bdb0cf0, c747363, a57858e; fix wave 0b72f93..c8b841a
- 11b/T1–T7 — d4e9a2a, 59ae1db, 0248e00, e2cb64f, 3633e64, 92b2d48, b34a1b3; fix wave 8ecc6a8..e9841d6
- 02b/T1–T5 — 8cae802, 6f5a98f, 57b0e8f, 2b9b52c, 6aa4e46; fix wave 8ea759c..6668dcc
- 11c/T1–T5 — 13958c2, f590b11, af19969, 500b9a8, 060a0e4 (final reviews clean)
- 03a/T1–T6 — 3b744b1, 06668b1, 3c4dd2c, 659b90f, b65c286, d79de22; fix wave e2d19b1..0dad00e (re-reviews clean)
- 03b/T1–T6 — 39f0090, 8991464, 41ba8c4, 7542bcc, 00980c2, 40e30ca; fix wave 7b12c36..69c55b5 (re-reviews clean)
- 04a/T1–T4 — ba9bbd9, 33b1411, 4e21d56, 1f020ec; fix wave 6e615d1..150d80d (re-reviews clean)
- 04b/T1–T7 — 53c95b5, c8a8251, 0fdf89d, 164fa1a, 5088610, ef3cb18, c9cf7b1; fix wave 3fa00a5..515004b
- 05a/T1–T5 — 8e2278c, da1f6ec, a9a60b1, 25067ee, c2767d3; fix wave 0a3cf18, a0151a3, b8c34ce
- 10a/T1–T4 — b7f7c24, a077c2d, 7f31e1f, aeab8bc+b9582b7; fix wave 29bd0b1, 7e6d553; merged 4b1bc2c

## Rulings so far (decisions made without the user, with what each costs if wrong)

- Subagent commits keep their own model's co-author trailer — cosmetic if wrong.
- Reviews overlap the next task's build; never two builders in one checkout — small follow-ups if wrong.
- Phase 11 runs in parallel in a worktree (user-approved), split into 11a and 11b.
- A corrupt saved setup step is treated as "Install" — one extra line if wrong.
- Phase 01 fix wave: error boundary keeps Demo controls reachable; dropped "(US)"; button states derive from reducers; `/network-agent/setup` goes to the Overview.
- Saved-state `normalize` hook and removing page-level step repair move to phase 02 Task 1 — a corrupt save shows the error fallback until then.
- Nav highlight during setup and showing reached steps as done: one phase 02 task.
- The agent auto-connects 6 s after Start setup; pacing re-checked in the final click-through.
- Generic `createPersistedStore` was duplicated during 11a; phase 02 Task 1 switches the Network Agent store to it.
- Tagging codes are stored uppercase and matched case-insensitively.
- 11b adds Network management's demo reset and saved-state checks, plus a polish task: the rule modal no longer jumps while typing, and non-matching devices are named above the preview.
- Shared Modal keyboard issues (focus trap, Escape) stay deferred to the final triage.
- Saved-state value lists are exhaustive over their types; normalizers repair field by field.
- Targets accept en/em dashes in start–end ranges; never-scan covering everything gets its own message; an unfinished credential beside a complete one doesn't block discovery (discovery uses complete ones).
- Step 1's preflight keeps the spec's port list (162, 514, 9995).
- Every Acme Retail site has a subnet; Network management's sample device IPs sit inside their stores' subnets.
- Sites: renamed sites stop counting as "need a name" (summary adds "N renamed"); the naming editor folds into a summary row; sites needing a name are listed first.
- Step 2: only secrets are masked; "SNMPv2c" spelled one way; yes/no answers use a quiet selected look so Start discovery is the only solid blue button; every page opens at the top.
- Wizard: three steps (Connect, Select scope, Review); its success screen links to Tagging rules; old saved tagging rules are kept but ignored.
- A bad saved topology is replaced whole; the tagging modal's last ~9 px shift is a known limitation for the final polish.
- Discovery: a second Start with step 2 unchanged keeps the running discovery; a changed scan
  (ranges, never-scan, credentials) restarts it and sends a setup past step 3 back to it; a
  flow/syslog change only updates the snapshot — cost if wrong: a rescan or a step jump.
- The finished banner says the new device types "are getting" profiles until their drafts are
  monitoring, then the spec's "got profiles automatically" — one wording branch if wrong.
- Step 3 leads to step 4 only through the finished banner, so go live always follows discovery.
- Drafting stages not started yet say what will happen ("Pull an SNMP walk…"); no PR number
  shows before the PR exists — three strings if wrong.
- Headless screen checks run Chrome with timer throttling off, so the demo's pace is judged as a
  presenter sees it.
- Step 4: exclusion previews are additive; range rules take a CIDR or one IP (selection also takes
  start–end); the Flow list ignores SNMP choices; the store keeps working in memory if the browser's
  storage is full — each a line or two if wrong.
- Step 4: selecting by range opens the page with the selection; the footer is sticky; tab panels stay
  mounted and `?tab=` opens a tab (the editor's back link reopens Profiles) — a few lines each if wrong.
- Phase 10 splits into 10a (row, tile, delete — done) and 10b (the setup summary behind Edit, after
  07–09); a profile with a non-60 s interval counts as Customized (spec §4).
- The editor re-applies "Hide deprecated" and the search after a redraw (the selector dropped them —
  one of the spec's rules to keep); custom metrics = metrics the start doesn't collect.

**2026-11-03, later:** 08a merged into main at 7fe1d62 (138 files / 2,703 tests). The setup history
becomes a saved log that only grows once live (09 ruling, from its final review: the spec's "each
saved change adds a version"). Two agents stopped on the account's daily usage limit and were
restarted.

**Paused 2026-11-03 at the user's request.** Three agents were stopped:
- 10b Task 1 fix round 2, the placement rule that keeps running collectors in place during live edits. Its partial work is in the stash "paused: 10b T1 fix round 2 …" on main.
- The merge of main into `network-agent-recover`. All conflicts are resolved in the tree, but nothing is staged or committed, so the worktree is still mid-merge.
- The 08c fix-wave re-review, which had produced no verdicts yet.
To resume: pop the stash, finish the recover merge, and re-run the 08c re-review. Each workspace's ledger says how.

**Paused 2026-11-04 at the user's request.** 10b Tasks 4 (c8e4021, on main) and 5 (926bd64, on
`network-agent-history-live` in the golive worktree) are built. Their two task reviews were stopped
mid-way. Both are read-only, so the trees are clean. On resume: finish the two reviews, merge
`network-agent-history-live` into main, then run 10b's phase-end review, one fix pass (the
deferred list's "final fix pass" items), the full click-through and the PR.

**2026-11-04 — all phases built.** main line `network-agent-deployment` at c0dacf1: 150 test files /
3,513 tests, type check and build clean. The full journey was clicked through in Chrome with no console
errors (setup → go live → new devices → rolling upgrade → fail and replace a machine → Integrations →
Edit → setup summary → live edits → history). Known limits are listed in the PR description. Waiting
for the user's review before pushing and opening the PR (not to be merged: merging updates the live
mocks).

**2026-11-04 — revision 2 (review feedback), paused at the user's request.** The user reviewed the
mocks and asked for changes; the PR is on hold until they're built and reviewed. Brainstorming is
done and every part was agreed in chat. The design is drafted (not yet committed or approved) at
`docs/superpowers/specs/2026-11-04-network-agent-revision-design.md`; the agreed mockups are in
`.superpowers/brainstorm/81347-1793793510/content/`. In progress: the builder check (a fresh reviewer
reads the design as the builder would). It was stopped when the user paused. **Next:** re-run the
builder check (brainstorming skill's `builder-check-prompt.md`). Settle the minor questions in the
doc, and bring any questions only the user can answer in one message. Then hand the doc over for
approval with the list of my calls. After approval: superpowers:writing-plans for the phases, then build.
**2026-11-04 — revision 2: builder check done** ("nothing important left"; its three small points
settled in the doc as my calls). The design doc is with the user for approval. **Next:** on approval,
commit the doc, then superpowers:writing-plans for the phases, then build.
**2026-11-04 — revision 2 design approved by the user.** Spec:
`docs/superpowers/specs/2026-11-04-network-agent-revision-design.md`, with its mockups in
`docs/superpowers/specs/2026-11-04-network-agent-revision-mockups/`. A new session plans and builds
it from `docs/superpowers/plans/2026-11-04-network-agent-r2-prompt.md`, tracking progress in
`docs/superpowers/plans/2026-11-04-network-agent-r2.progress.md`. The round-1 PR stays on hold until
revision 2 is built and the user has reviewed it.
