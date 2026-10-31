# Network Agent mocks — Progress

Index: `2026-10-31-network-agent-00-index.md` · Branch: `network-agent-deployment`
Baseline before work: 26 test files / 73 tests passing, build OK.

## Phases

| # | Phase | Plan file | Status | Last commit |
|---|---|---|---|---|
| 00 | Index plan | `2026-10-31-network-agent-00-index.md` | done | 72ec691 |
| 01 | Groundwork + Install | `2026-10-31-network-agent-01-groundwork.md` | done (10 tasks + final-review fix wave) | 37ed108 |
| 02 | Step 2 What to monitor | — | next | — |
| 03 | Step 3 Discover | — | todo | — |
| 04 | Step 4 Devices + Flow tabs | — | todo | — |
| 05 | Step 4 Profiles + editor | — | todo | — |
| 06 | Step 5 Unrecognized devices | — | todo | — |
| 07 | Step 6 Go live | — | todo | — |
| 08 | Step 7 Overview | — | todo | — |
| 09 | Step 8 Recover | — | todo | — |
| 10 | Integrations + editing later | — | todo | — |
| 11a | Network management: module + Tagging rules | `2026-10-31-network-agent-11a-network-management-tagging.md` | done, merged (6bc10fe) | e8562b5 |
| 11b | Network management: Sites & topology + wizard change | — | next (parallel, worktree) | — |
| — | Final click-through, push, PR | — | todo | — |

After phase 01 + 11a: 49 test files / 285 tests passing, build OK.

## Current phase

- Main checkout: plan phase 02. Its Task 1 rebuilds `networkAgentStore.ts` on `createPersistedStore`
  (now in `src/lib/` via the 11a merge) with a `normalize` hook; a later task does the nav polish.
- Worktree `/Users/jkarnik/Code/onboarding-network-management` (branch `network-management`): plan
  and build 11b; merge `network-agent-deployment` into it first, merge back when done.

## Notes for resuming

- Read this file, then the current phase's plan; its unchecked `- [ ]` steps are what's left.
- Each plan's SDD ledger lives in `.superpowers/sdd/<plan-name>/progress.md` (git-ignored) in the
  checkout that runs it. Deferred minors for the final triage: `.superpowers/sdd/network-agent-deferred.md`.
- Screen checks drive headless Chrome with `/tmp/na-run/driver.mjs` (dev server on :5173 main, :5174 worktree).

## Task log

- 01/T1–T10 — ed4b17b, adbda82, 17eac97, 816bf68, 6857dff, 1c692c2, c0216a3, 5453aa1, 5ef0aa9, 1e6d639 (each review clean)
- 01 final-review fix wave — 1941303, 3c5120a, dccfedb, 815e280, 37ed108 (re-review: all addressed)
- 11a/T1–T8 — 31ec102, ce7a40a, f01be4c, c8d6f06, 6baf259, 0586e8d, f841e15, e8562b5 (each review clean; final reviews clean)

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
