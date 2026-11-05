# Network Agent revision 2 — progress

Kickoff prompt: `docs/superpowers/plans/2026-11-04-network-agent-r2-prompt.md`.
Spec: `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` (revises
`2026-10-30-network-agent-deployment-design.md`). Index plan:
`docs/superpowers/plans/2026-11-04-network-agent-r2-00-index.md`.

Branch `network-agent-deployment`. Starting point 6ea2ca4 ("Agent 2.0"): 150 test files /
3,513 tests, type check and build clean.

## Status (2026-11-05, after the session reload)

| Phase | Plan | State | Where | Notes |
|---|---|---|---|---|
| 01 groundwork | 1d8aefc | **done**, phase review "ready" | main (b929253..1d11b58) | |
| 02 notes | f5c3051 | all tasks done; phase review running | worktree `onboarding-r2-notes` (head 72ff9d8) | merge into main after 03 T5 |
| 03 navigation | c86d329 | T1–T4 done and merged (a6107a3); T5 running in main; T6 after 02 merges | main | ledger copied to main's `.superpowers/sdd/…-03-navigation/` |
| 04 steps 2–3 | 11a6fa9 | T1 done; T3 built (5ca17f8), review running; T2, T4–T6 after 02/03 in main | worktree `onboarding-r2-steps23` | |
| 05 exclude | 20d2909 | plan written | — | after 04 |
| 06a / 06b | 20d2909 | plans written | — | after 05 |
| 07a orchestration | 7a2d0fc | T1–T3 done; T4 running | worktree `onboarding-r2-orch` (from 04 T1) | |
| 07b step 6 screen | a1304ef | plan written | — | after 07a and 06b |
| 08a, 08c, 09, 11 | — | not written | — | write from the code once their inputs land |
| 08b discovery after go live | 20d2909 | T1, T1b done and merged (bc7bd82) | main | T2 after 08a, T3 after 05 |
| 10 Network management | 41aa156 | T1–T3 done; T4 built (91c6a41), review running; app check passed | worktree `onboarding-r2-nm` | then phase review and merge |

Main branch `network-agent-deployment` at 19db879 (+ 03 T5 uncommitted work): last full run 157
files / 3,815 tests, tsc clean. Every lane's ledger: `<worktree>/.superpowers/sdd/<plan>/progress.md`.

## How to resume

Read each ledger's last lines. A task whose last line is "dispatched" or "review dispatched" may be
running; after a reload, check the tree (`git status`, `git log`) and resume the agent by id with
SendMessage (ids are in the ledger), or re-dispatch from its brief. Tools in `/tmp/na-r2/`:
`make-brief.sh`, `implementer.md`, `task-reviewer.md`, `re-reviewer.md`, `phase-reviewer.md`,
`driver.mjs` (headless Chrome on port 9222). Dev servers: main on :5180, NM worktree on :5174.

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
  `Noted` — never a word inside a sentence or a `<p>`, and never anything inside a table cell (on a
  narrow layout the card goes under its element, inside the cell); pin a table's note on its
  caption, heading or the line above it; don't re-sort noted blocks in place; unmount hidden noted
  blocks.

**2026-11-05, session reloaded mid-run.** Five agents were cut off: 03 T5 (main, partial work kept),
07a T4 (orch, partial work kept), and three read-only reviews (04 T3, the 02 phase review, 10 T4).
All five were resumed by id with SendMessage.
