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
| 01 groundwork | 1d8aefc | **done** (phase review: ready) | b929253..1d11b58 | main tree; SDD ledger `.superpowers/sdd/2026-11-04-network-agent-r2-01-groundwork/progress.md` |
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

**Resumed 2026-11-05** (user: run every conflict-free task in parallel; token use is no concern).
Lanes, each a git worktree with its own SDD ledger under `.superpowers/sdd/<plan>/progress.md`:
| Worktree | Branch | Work | Merges into |
|---|---|---|---|
| `onboarding` (main) | `network-agent-deployment` | 01 T3–T5 | — |
| `onboarding-r2-notes` | `network-agent-r2-notes` | 02 T3, then phase end | main, after 01 |
| `onboarding-r2-notes-t4` | `network-agent-r2-notes-t4` | 02 T4 (setup note text) | `network-agent-r2-notes` |
| `onboarding-r2-notes-t5` | `network-agent-r2-notes-t5` | 02 T5 (live and NM note text) | `network-agent-r2-notes` |
| `onboarding-r2-nm` | `network-agent-r2-nm` | 10 T2–T3; T4 after the notes branch is merged in | main |
| `onboarding-r2-nav` | `network-agent-r2-nav` | 03 T1–T4 | main; 03 T5–T6 then run in main after 01 and 02 |
| `onboarding-r2-steps23` | `network-agent-r2-steps23` | 04 T1, T3 (logic and data) | main; 04 T2, T4–T6 after 02 and 03 |
| `onboarding-r2-disc` | `network-agent-r2-disc` | 08b T1, T1b — **merged into main at bc7bd82** | T2 (after 08a) and T3 (after 05) run in main |
| `onboarding-r2-orch` | `network-agent-r2-orch` (from c12a68c = 04 T1) | 07a T1–T6 | main, after 04 |
Notes T3 was split into 3a/3b/3c after an API timeout (ledger ruling). Plans written ahead and not
yet committed (main tree): 05, 06a, 06b, 08b; the index now splits 06 into 06a/06b and 08c keeps
only the summary and Integrations. Next lane to open: 07a (orchestration) in a worktree branched
from `network-agent-r2-steps23` once 04 T1 is reviewed. Implementers read `/tmp/na-r2/implementer.md` (standing instructions).

## Carry-forwards (from phase reviews; put each into the named plan when it is written)

- **03 Task 5:** `NetworkAgentRuntime.test.tsx` "ticks every setup, not only the picked one"
  connects both setups without Copy and will fail once install counts only after Copy — mark both
  copied, keep its point. Also fix the stale `normalizeNetworkAgent` comment in `data/normalize.ts`
  (the store now runs `normalizeAccount`). Step 1's footer reason duplicates the panel's
  "Waiting for the agent to connect…" — reword the reason.
- **09 (several setups), before a second setup ticks:** memoize each setup's view by the stored
  setup object (reuse while `profiles.customized === localProfiles`) so the picked view survives
  other setups' changes; repair names in two passes (keep typed names first, then generate) so a
  typed name is never replaced by a generated one; reword the store comment on fresh states
  (`fn` must build on the view); a test that a tick in an unpicked live setup records history in
  that setup; Integrations' per-row Delete uses `deleteSetup` (today it calls
  `resetNetworkAgent`); export a store `updateSetup(id, fn)`; the first machine of each setup is
  `machineName(s, 1)` (install.ts names every setup's first machine `nyc-netagent-01`) — move
  `machineName`/`namePrefix` into `logic/setupNames.ts` first (joining.ts imports install.ts, so
  install.ts can't import joining.ts).
- **08c (summary and history):** one "joined" history version per machine (22 for one queue) —
  group them; volumes are a new kind of change (versions); SavedSetup wording done in 08b T1b.
- **11 (polish):** ~35 comments still number Review and customize as step 4; step 2's footer wraps
  to three rows at 640 px with a pending live change; React Router future-flag warnings across
  MemoryRouter tests.
- **Screen rules for every brief that pins notes:** wrap blocks, buttons or headings with
  `Noted` — never a word inside a sentence or a `<p>`; don't re-sort noted blocks in place;
  unmount hidden noted blocks.
