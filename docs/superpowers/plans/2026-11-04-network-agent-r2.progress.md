# Network Agent revision 2 — progress

Kickoff prompt: `docs/superpowers/plans/2026-11-04-network-agent-r2-prompt.md`.
Spec: `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` (revises
`2026-10-30-network-agent-deployment-design.md`). Index plan:
`docs/superpowers/plans/2026-11-04-network-agent-r2-00-index.md`.

Branch `network-agent-deployment`. Starting point 6ea2ca4 ("Agent 2.0"): 150 test files /
3,513 tests, type check and build clean.

## Status

| Phase | Plan | Built | Commit(s) | Notes |
|---|---|---|---|---|
| 00 index | 1d8aefc | — | — | 14 phases; cross-phase decisions |
| 01 groundwork | 1d8aefc | paused (T1–T2 done) | T1 b929253, T2 77bfcf0 | main tree; SDD ledger `.superpowers/sdd/2026-11-04-network-agent-r2-01-groundwork/progress.md` |
| 02 notes | f5c3051 | paused (T1–T2 done) | T1 d1f47f7, T2 50eef2c–5f2ddd8 | worktree `/Users/jkarnik/Code/onboarding-r2-notes` (branch `network-agent-r2-notes`); its ledger is in that worktree's `.superpowers/sdd/` |
| 03 navigation | c86d329 | — | | plan written |
| 04 steps 2–3 | (uncommitted) | — | | plan written |
| 10 Network management | 41aa156 | paused (T1 done) | T1 b420dc5 | worktree `/Users/jkarnik/Code/onboarding-r2-nm` (branch `network-agent-r2-nm`, from 11a6fa9); Tasks 1–3 now, merge `network-agent-r2-notes` in before Task 4 |
| 07a orchestration | (uncommitted) | — | | plan written; will run in a worktree beside 05–06 once 04 is merged |

## In progress

- Phase 01 (groundwork): Task 1 built (b929253), in review. Each SDD ledger says where each task is.
- Phase 02 (notes): Task 1 complete (d1f47f7), Task 2 dispatched.
- Phase 10 (Network management) started early in its own worktree (user asked about more
  parallelism, 2026-11-05): Task 1 dispatched.
- Plans for 03, 04, 07a and 10 are written ahead (07a not committed yet). Later plans (05, 06,
  07b, 08a–c, 09, 11) are written once the code they build on exists.
- Estimate given to the user: ~75 tasks; ~11–13 hours with three lanes plus ~1 hour at the end.

## Next

- Merge 02 into the main branch after both finish; then 03 in the main tree and 10 (Network
  management) in a new worktree `/Users/jkarnik/Code/onboarding-r2-nm`.
- Tools: `/tmp/na-r2/make-brief.sh PLAN N` (run from the tree's root) builds a brief with the
  plan's constraints and the rules appended; `/tmp/na-r2/task-reviewer.md` holds the reviewer's
  instructions (dispatch gives BRIEF, REPORT, BASE, HEAD, DIFF); `/tmp/na-r2/driver.mjs` drives
  headless Chrome (copied from round 1). If /tmp was wiped, rebuild them from the skill's
  templates.
- Don't commit in a tree while its implementer is running (the commit lands in its review range).

## Log

**2026-11-04** — session started; progress file created. Index plan and plans 01–02 written
(1d8aefc, f5c3051). Notes worktree created from f5c3051 with its own npm install.

**Paused 2026-11-05 at the user's request.** Three implementers were stopped before writing
anything; all three trees are clean:
- 01 groundwork Task 3 (the account and its normalizer), main tree at 7a2d0fc.
- 02 notes Task 3 (the layout and the pinned element), notes worktree at d6af948.
- 10 Network management Task 2 (naming sites from their tags), NM worktree at b420dc5.
To resume: re-dispatch each of those three tasks fresh from its brief (each ledger says so, with
its BASE and carry-overs), then carry on task by task. Done so far: 01 T1–T2, 02 T1–T2, 10 T1, all
reviewed clean. Estimate given: ~75 tasks; ~11–13 hours with three to four lanes.
