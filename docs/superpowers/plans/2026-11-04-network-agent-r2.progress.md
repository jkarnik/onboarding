# Network Agent revision 2 — progress

Kickoff prompt: `docs/superpowers/plans/2026-11-04-network-agent-r2-prompt.md`.
Spec: `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` (revises
`2026-10-30-network-agent-deployment-design.md`). Index plan:
`docs/superpowers/plans/2026-11-04-network-agent-r2-00-index.md`.

Branch `network-agent-deployment`. Starting point 6ea2ca4 ("Agent 2.0"): 150 test files /
3,513 tests, type check and build clean.

## Where things are now (2026-11-13, read this first)

**Scratch folder:** `~/.superpowers/scratch/onboarding/network-agent-r2/`. The worktrees no longer
sit next to the repo in `~/Code` (the user's ask; the global CLAUDE.md now says so).
- **The 6 worktrees with unmerged work** were moved with `git worktree move` into
  `~/.superpowers/scratch/onboarding/network-agent-r2/worktrees/`, named as the branch table at the
  end of the log names them:

  | Old folder | Now `…/network-agent-r2/worktrees/` | Branch |
  |---|---|---|
  | `~/Code/onboarding-r2-poll` | `poll` | `network-agent-r2-poll` |
  | `~/Code/onboarding-r2-nm` | `nm` | `network-agent-r2-fleet` |
  | `~/Code/onboarding-r2-disc` | `disc` | `network-agent-r2-summary-t3` |
  | `~/Code/onboarding-r2-polish` | `polish` | `network-agent-r2-summary-t1` |
  | `~/Code/onboarding-r2-notes` | `notes` | `network-agent-r2-setups` |
  | `~/Code/onboarding-r2-nav` | `nav` | `network-agent-r2-setups-t11` |

- **The 11 worktrees whose branches were already merged were removed** (their branches are kept):
  `onboarding-network-golive`, `onboarding-network-management`, and `onboarding-r2-` `ex`,
  `golive`, `golive-t3`, `notes-t4` (its branch is inside `-setups`), `notes-t5`, `orch`, `poll2`,
  `review` and `steps23`. Their SDD ledgers, briefs, reports and review diffs are kept in
  `…/network-agent-r2/ledgers/<old folder name>/sdd/`.
- **New worktrees** for the remaining work go in `…/network-agent-r2/worktrees/`, and each is
  removed once its branch is merged.
- **Tools:** `/tmp/na-r2/` was moved to `…/network-agent-r2/tmp-na-r2/`. macOS had already
  cleared most of it: only `task-reviewer.md` survives of the tools "How to resume" lists, and
  `make-brief.sh`, `implementer.md`, `re-reviewer.md`, `phase-reviewer.md`, `driver.mjs`,
  `takeover.md` and `review-reply.md` are gone. Use the SDD skill's own scripts and prompt
  templates (`sdd-workspace`, `task-brief`, `review-package`, `implementer-prompt.md`,
  `task-reviewer-prompt.md`, `re-review-prompt.md`) instead.
- **Processes stopped:** the dev servers of the golive worktree (:5175) and the NM worktree
  (:5174), and the headless Chrome on :9222 that used `/tmp/na-r2/chrome-profile`. Start them
  again from the new folders when they're needed.
- The status tables and log below name the old folders as they were at the time; read them with
  the table above.

## Status (2026-11-05, ~15:10)

| Phase | Plan | State | Where | Notes |
|---|---|---|---|---|
| 01 groundwork | 1d8aefc | **done** | main | |
| 02 notes | f5c3051 | **done** | main | |
| 03 navigation | c86d329 | **done** (phase review "ready"); T8 (live Back → summary) running | `onboarding-r2-notes-t5` (branch `-nav2`) | merge T8 into main |
| 04 steps 2–3 | 11a6fa9 | T1–T4 done; T5 running (opus) | `onboarding-r2-steps23` | T7 (step 2 fixes), T6, phase end |
| 05 exclude | 20d2909 | T1–T3 done; T4 running | `onboarding-r2-ex` (has 04 T1–T4) | T5, phase end |
| 06a polling and profiles | 20d2909 | T1 running | `onboarding-r2-poll` | T2–T4 |
| 06b review screens | 20d2909 | plan written (4 tasks) | — | after 06a |
| 07a orchestration | 7a2d0fc | **merged into main (0f4e528)**; fixes T7 running, T8 next | `onboarding-r2-orch` | merge the fixes again |
| 07b step 6 screen | a1304ef | T1–T3 done; T4 running | `onboarding-r2-golive` (has main) | T5 (missing slots) after 07a T7 |
| 08a running fleet | 6279376 | T1 running (opus); T3 done, review running | `onboarding-r2-nm` (`-fleet`), `onboarding-r2-nav` (`-fleet-t3`) | T2, T4, T5; T6–T13 in main |
| 08b discovery after go live | 20d2909 | T1, T1b done; T3 fix round running | `onboarding-r2-disc` (`-disc2`) | T2 after 08a |
| 08c summary and Integrations | 669094b | plan written (7 tasks) | — | after 05, 06a, 08a, 08b |
| 09 several setups | 88ee4b4 | T1, T2 done | `onboarding-r2-notes` (`-setups`) | T3 after 07a; T4–T12 later |
| 10 Network management | 41aa156 | **done** | main | |
| 11 Demo and polish | 20c23d0 | **in progress**: T3, T4, T5, T6, T1 pieces i–ii (controls 1–17), T2 (all 63 note keys) and T7's C2, C4, C6, C9, C11, L7a–c and U1 done; not started, per the user (2026-12-13): T1 piece iii, 2b, Task 8, C12, the phase end, landing and the end steps | `~/.superpowers/scratch/onboarding/network-agent-r2/worktrees/r11` (branch `network-agent-r2-polish`, 6615097, with 16 landed and the additions' 11 T1 merged in); ledger `.superpowers/sdd/2026-11-04-network-agent-r2-11-demo-polish/` | lands after the additions' 11 |

Main branch `network-agent-deployment` at 0f4e528: last full run 170 files / 4,098 tests, tsc and
build clean. Every lane's ledger: `<worktree>/.superpowers/sdd/<plan>/progress.md`; lanes whose brief
lives in main (03 T8, 07b, 08a, 08b, 09) keep their ledger in main's `.superpowers/sdd/`.

## How to resume

Read each ledger's last lines. A task whose last line is "dispatched" or "review dispatched" may be
running; after a reload, check the tree (`git status`, `git log`) and resume the agent by id with
SendMessage (ids are in the ledger), or re-dispatch from its brief. Since 2026-11-13: each lane's
ledger is in its worktree under `~/.superpowers/scratch/onboarding/network-agent-r2/worktrees/<name>/.superpowers/sdd/`;
agents stopped before then worked in the old folders, so re-dispatch them fresh from their briefs
instead of resuming them by id. The tools once in `/tmp/na-r2/` (`make-brief.sh`, `implementer.md`,
`task-reviewer.md`, `re-reviewer.md`, `phase-reviewer.md`, `driver.mjs`, headless Chrome on port
9222) are mostly gone; use the SDD skill's scripts and templates. Dev servers: main on :5180, from
the repo; start a worktree's from its new folder.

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
| `onboarding-r2-ex` | `network-agent-r2-ex` (from c92d44b) | 05 T1–T5 | main |
| `onboarding-r2-golive` | `network-agent-r2-golive` (from 8bd1b01 = 07a T1–T4) | 07b T1, T3 now; T2 after 07a T5; T4 after 07a T6 + main | main |
Notes T3 was split into 3a/3b/3c after an API timeout (ledger ruling). Plans written ahead and not
yet committed (main tree): 05, 06a, 06b, 08b; the index now splits 06 into 06a/06b and 08c keeps
only the summary and Integrations. Next lane to open: 07a (orchestration) in a worktree branched
from `network-agent-r2-steps23` once 04 T1 is reviewed. Implementers read `/tmp/na-r2/implementer.md` (standing instructions).

**2026-12-10** — run from the additions' kickoff (`2026-11-13-network-agent-r2-gaps-prompt.md`; its progress file tracks the lanes). Landed in `network-agent-deployment`: 06b (62ba21a); 08a with the additions' phase 12 (6b8a0ac: Tasks 1–13, phase review and its fix wave, the deployment branch merged in first at 10b45cd, suite 172 / 4,084); 08b Task 2 (7b3f2f4), with one test after it (5c48fac: with no machine rows the Discovery note is the Overview's second card). Next: 08c merges the deployment branch in (its ledger's merge-main-brief.md) and lands; then 09 with the additions' phase 15 (15 Tasks 7–8, 09 Task 12, phase end).

**2026-12-10, later** — 08c landed (513ab73: the deployment branch merged in at fd32078, "collecting flow" for "the flow listener", its phase review's minors, the Overview's discovery pin moved off the line's end; merge review clean). Worktrees `disc`, `polish`, `poll` and `nm` removed, their branches deleted. Next: 09 with the additions' phase 15 in `notes` (15 Task 7 merges the deployment branch, then 15 Task 8, 09 Task 12, phase end).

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
  From the 02 phase review: notes in a page's header (e.g. the setup picker) go inside the page's
  `NotesLayout` — wrap the title row too — or they're numbered 1 again and their card drops into
  the header; don't wrap a flex or grid child whose size depends on being the item (wrap the row,
  or note the control `inline`); a control at a block's top right is better noted `inline` (the
  corner pin covers that corner); pass the note constants, not objects built in render; tests that
  check note numbers render inside a `NotesLayout`; tests not about notes scope their queries or
  call `setNotesOn(false)` (notes are on by default and their text can match). Cards are found by
  label (`Note N: Title`), pins by `role="img"` name `Note N`.

**2026-11-05, session reloaded mid-run.** Five agents were cut off: 03 T5 (main, partial work kept),
07a T4 (orch, partial work kept), and three read-only reviews (04 T3, the 02 phase review, 10 T4).
All five were resumed by id with SendMessage.

**2026-11-05 ~13:40.** Merged into main: 03 T1–T4 (a6107a3), 04 T1/T3 (c64f344), 02 notes (c92d44b).
Main: 165 files / 3,952 tests, tsc clean. Lanes now: main (03 T6), steps23 (04 T2…, main merged in
at 0cc9f5f), ex (new worktree `onboarding-r2-ex`, branch `network-agent-r2-ex`, from c92d44b: 05
T1…), orch (07a T5, then T6), nm (phase review, then merge). The 02 phase review is still running.

**2026-11-05 ~14:40.** Merged into main: 10 Network management (acc82cd, after its phase-review fixes
and a browser width check at 1190–1440 px), 02's phase-review fixes (8ebb3fe; NM tests now find cards
by the `note` role). Lanes reused: the merged NM and nav worktrees now carry 08a's logic lanes, the
merged disc worktree carries 08b Task 3. Plan 08a written and committed (6279376).

**2026-11-05 ~15:10.** All plans written (08a 6279376, 08c 669094b, 09 88ee4b4, 11 20c23d0). 07a merged
into main ahead of its phase-review fixes (ruled: step 6 and the Overview wait on it; no screen read
it yet). Estimate given to the user: about 9–10 more hours (critical path: 08a's Overview tasks on
main, then 08c, 09, 11 and the end steps).

**Paused 2026-11-05 ~15:45 at the user's request.** Eight agents were stopped. To resume, send each
stopped implementer "continue where you stopped" by its id (SendMessage keeps its context and its
partial work in the tree); re-dispatch the two stopped reviewers fresh from their dispatch text in
the ledgers. Trees with partial, uncommitted work:
| Lane (worktree) | Task | Agent | Partial work |
|---|---|---|---|
| `onboarding-r2-poll` | 06a T2 polling defaults | a87a4149ad7f8f343 | 8 modified, 4 new |
| `onboarding-r2-orch` | 07a T7 live figures | aa6fe205d41f4102f | 9 modified |
| `onboarding-r2-golive` | 07b T4 step 6 rebuilt | a76e959ecc8366467 | 5 modified |
| `onboarding-r2-nm` (`-fleet`) | 08a T1 fix round (version on takeover, joiner takes waiting work) | a7eaf1093848af9b2 | 2 modified |
| `onboarding-r2-notes` (`-setups`) | 09 T3 machine names and tokens (about to run the suite and commit) | a152c97d069222809 | 9 modified |
| `onboarding-r2-steps23` | 04 T5b 07a's tests apply step 2 edits | a67d985876f49bddc | none yet (also fix the `complementary` card lookups the merge broke) |
Stopped reviews (re-dispatch): 04 T5 (review-659570c..baff658.diff), 05 T4 (review-f73c49a..82d3065.diff).
Done just before the pause: 03 T8 merged (main fcc3bf4: 170 files / 4,100 tests); 08b T3 complete
(754b1e8); 09 T4 complete (be33cfa); 08a T3 complete (d5e0423); 06a T1 reviewed ✅ (carries below).
Merges waiting: `-fleet-t3` → `-fleet` (after 08a T1's fix), `-setups-t4` → `-setups` (after 09 T3),
`-disc2` → main (after the exclude lane merges, since it carries 05 T1–T2).

**Resumed 2026-11-05 (user: continue).** The six stopped implementers were resumed by id
(06a T2, 07a T7, 07b T4, 08a T1's fix round, 09 T3, 04 T5b, the last with the note-role test fixes
added); the reviews of 04 T5 and 05 T4 were re-dispatched fresh.

**Moved to a new window 2026-11-05 ~20:30** (the old window hit a token limit; every agent had
stopped by 20:07, so none could be resumed by id). Re-dispatched fresh: reviews of 04 T5, 07a T7,
08a T1 and 09 T3 (its fix 0bc2785 included); 05 T5 and T6, 07a T8 and 08a T2 from their briefs
(nothing had been written); takeovers that keep the partial work of 04 T5b (2 commits + 1 test),
06a T2 (~26 files) and 07b T4 (16 files) — opus for the last two. Reviewers now write the full
review to `task-N-review.md` beside the brief and reply in under 15 lines
(`/tmp/na-r2/review-reply.md`); takeovers follow `/tmp/na-r2/takeover.md`. Agent ids are in each
lane's ledger.

**2026-11-05 21:00 — lanes widened** (user: "nothing else to parallelize?"). Tasks whose inputs are
already built now run early on side branches: 04 T6, 06a T3 ∥ T4, 06b T1, 08c T6, 09 T5 and T8, 11 T5.
Done since the move: 04 T5b (8f245e1), 06a T2 (4a81b20), 07a T7 (reviewed clean), 08a T1 (reviewed clean),
09 T3 (reviewed clean; T4 merged in at 954b5f3). Lanes now:
| Worktree | Branch | Running | Then |
|---|---|---|---|
| steps23 | -steps23 | reviews of 04 T5, T5b | fixes; T7 (step 2 fixes); merge T6; phase end |
| notes-t5 | -steps23-t6 | 04 T6 | merge into -steps23 |
| ex | -ex | 05 T5 | merge T6; phase end; into main; then -disc2 into main |
| golive-t3 | -ex-t6 | 05 T6 | merge into -ex |
| poll | -poll | review of 06a T2; 06a T3 | merge T4; phase end |
| poll2 (new) | -poll-t4 | 06a T4 | merge into -poll |
| review (new) | -review-t1 | 06b T1 | 06b T2 after 06a T4, then T3; T4 last |
| orch | -orch | 07a T8 | review; merge into main again |
| golive | -golive | 07b T4 (takeover) | review; T5 after 07a's merge; phase end |
| nm | -fleet | 08a T2 | T4, T5; then T6–T13 in main |
| disc | -summary-t6 | 08c T6 | merge into main (after -disc2) |
| notes | -setups | — | 09 T6, T7, T9–T12 after 05, 06a, 07a, 08c |
| nav, notes-t4 | -setups-t5, -setups-t8 | 09 T5, T8 | merge into -setups |
| polish (new) | -polish-t5 | 11 T5 | merge into main |

Ruling (~21:30): four agents hit API stream timeouts (08a T2, the 04 T5 review, 08c T6, 06a T4), each early in its run; each was resumed by message. No more lanes are added for now: a lane gets only its next task when it frees up — why: the timeouts may come from load — cost if wrong: some wall-clock time.

**Paused ~21:20 by the network:** every running agent stopped on "API Error: 418 Your IP has been
blocked! Ensure you are connected to the VPN." (four earlier "stream idle timeout" errors were likely
the same cause). Each keeps its context and its partial work in its tree: once the VPN is back,
resume each by name with SendMessage ("the API was blocked; continue where you stopped"):
`r07b-t4` (07b T4 takeover: build passed, final checks), `r04-t6`, `r04-t5-rereview1`, `r08c-t6`,
`r06a-t3`, `r06a-t4`, `r05-t6-review`, `r11-t5` (its before-review notes.ts fix), `r06b-t1`.
Controller actions waiting: send `r08a-t2` back with the ruling in 08a's ledger (the roll stalls on a
covered failure), then review it; dispatch reviews of 05 T5 (82d3065..3573d5c) and 07a T8
(d8623c5..b00ae42); 04 T7 after 04 T5's re-review; 05 T7 (table width) after 05 T5–T6 merge.
Done since the lane table: 04 T5b, 06a T2, 09 T5 and T8 (both merged into -setups: 88cf9ac).
Implementers now run the full suite with `--maxWorkers=3` (the machine reached load ~200 on 14 cores).
If the agents can't be resumed (for example after a reload), re-dispatch each from its brief with
`/tmp/na-r2/takeover.md`.

**Resumed 21:57 (user: "Try again?").** The nine stopped agents were resumed by name; 08a T2 was sent back with the stall ruling; reviews of 05 T5 and 07a T8 dispatched.

**22:13.** Merged into main: 07a Tasks 7–8 (b4338e2; phase 07a done) and 11 Task 5 (74825d9);
main 170 files / 4112 tests, tsc clean. Reviewed clean since the resume: 05 T5 and T6 (merged in the
exclude branch, 9114e66), 07a T8, 11 T5. In flight: 04 T5 re-review 2, 04 T6, 05 T7 (table width),
06a T3 and T4, 06b T1 review, 07b T4 review (opus), 08a T2 fix (stalled roll), 08c T6 review.
Next: main into the golive branch, then 07b T5 (brief written); 04 T7 (brief written) after 04 T5 closes.

**22:58.** Phase 04 tasks all done (T5 after two comment rounds; T6 and T7 reviewed clean; T6 merged:
b32a090; 168 files / 4120 tests; build clean) → phase review running (opus, with a browser pass). 05: T5–T7
done (T7 = the table fits with notes on), T7 in review, then phase end. 06a: T1–T3 done, T4 in fix round 1
(a merged draft's Customize must make a resettable customized row); the poll branch holds 06a + 06b T1
(ba21ffd; 167 / 3963). 06b: T1 done, T2 running. 07b: T4 done; T5 running (finishes the merge of main,
live figures, provision table width). 08a: T1–T3 done; main merged into the fleet branch (6a23cfd; one
settling rule; 173 / 4181); T4 running. 08c T6 and 09 T5/T8 merged (main 79d3e09; setups 88cf9ac).

**23:56** — five agents hit API stream timeouts at once (06b T3, the 06b T2 review, the 05 and 06a phase reviews, 04 T8); all five resumed by message.

**01:10 — VPN block again** ("418 Your IP has been blocked! Ensure you are connected to the VPN").
Phase 05 merged into main (f61b668, no conflicts; suite running). 07b's tasks done (T5 reviewed clean) →
its phase review next. Agents to resume by name once the VPN is back ("the API was blocked; continue
where you stopped"): r04-t8 (phase 04's held-scan fix; it was writing the failing tests), and any of
r06b-t3, r06a-phase-review, r08a-t4-review, r08a-t5, r06b-t2 (fix round 1 on branch
network-agent-r2-review-t2fix) that stopped. Then: 04 T9 (merge main into the steps branch), 07b phase
review, -disc2 into main.

**02:13 — resumed (user: "try now").** Six agents resumed by name; main green again (d627089: 04 T5b's note-role test fix cherry-picked); 07b phase review dispatched.
Load: ~290 on 14 cores with three full suites at once; implementers now cap at --maxWorkers=2.

**14:32 — connection drops (ECONNRESET at the gateway) stopped five agents; resumed by name (user: "try again"):** r06a-merge (its full suite was green: 175 / 4251), r08c-t3, r08a-t5-review, r07b-t6, r06b-t3.

**14:35.** Phase 06a merged into main (fast-forward to f4dcc6b; 175 files / 4251 tests; build clean).
Phase 05 and 08b Task 3 were merged before it. Phase 04 is reviewed: its merge task (T9, opus) merges main
into the steps branch, then main takes it. 07b: phase review found the start taking step 2's draft →
Task 6 fix running, then 07b merges (after 04). 06b: T1–T2 done; T3 running. 08a: T1–T5 done (T5 in
review). 08c: T6 merged; T3 running. 09: T1–T5, T8 done (setups branch).

**15:22 — VPN block again (418).** Resume by name once it's back: r08a-t6 (stopped writing its component test skeleton) and any of r04-t9 (merge main into the steps branch), r07b-t6 (the start fix), r06b-t3-review, r08c-t3-review that stop.

**2026-11-09 20:38 — resumed after the VPN block (user: "Continue").** /tmp/na-r2/task-reviewer.md had been cleared from /tmp; rebuilt from the skill's task-reviewer template (171 lines, slots filled as before). Five agents resumed by name: r04-t9 (mid-merge), r07b-t6, r08a-t6, r06b-t3-review, r08c-t3-review. Dev servers 5174/5175/5180 and Chrome 9222 still up.
Ruling: merges into main go one at a time, each branch taking main just before it lands: 04 (T9 running) → 07b (after its Task 6, a merge of main that applies step 2 edits in 8 of its tests) → 06b T1–T3 → 08c T3 → 09 → 08a (then 08a T7–T13 on main) — why: each landing moves main, and a branch merged in parallel would need main again — cost if wrong: idle merge time. 09's merge of main runs now on its own branch (its next tasks need 06a).

**20:52.** Phase 04 merged into main (490495b; its merge task 8030f6b: suite 173 / 4267, build OK). Merged so far: 01, 02, 03, 04, 05, 06a, 07a, 10, 08b T3, 08c T6, 11 T5. Next into main: 07b (after its Task 6 round 2 and a merge of main), then 06b T1–T3, 08c T3–T4, 09, 08a.

**21:38.** Phase 07b merged into main (fast-forward to 5700901; suite 174 / 4269; build clean). In main now: 01–05, 06a, 06b T1–T3, 07a, 07b, 10, 08b T3, 08c T6, 11 T5. Running: 08a's second merge of main (then T7, T9 in parallel, T8 after), 06b T4 (on main), 08c T5 (history) and T1 (summary sections, on main), 09 T10 (with its merge of main) and T11.

**2026-11-09 21:53 — user: "complete these tasks. Don't start any new ones."** Finishing only what is in flight: 08a's second merge of main, 06b T4, 08c T1 (then their reviews and any fix rounds), and the reviews of 08c T5, 09 T10, 09 T11 (and their fix rounds). No new task, merge task or lane starts; next steps are listed at the end for the next session.

**2026-11-09, stopped at the user's request with nothing in flight.** In main (fc51861): 01–05, 06a,
06b T1–T3, 07a, 07b, 10, 08b T3, 08c T6, 11 T5. Done and reviewed on branches, not yet in main:
| Branch (worktree, now in `~/.superpowers/scratch/onboarding/network-agent-r2/worktrees/`) | Head | Done | Next |
|---|---|---|---|
| network-agent-r2-poll (poll) | 7d446da | 06b T4 (Flow page, nav, old links) | 06b phase review, then into main |
| network-agent-r2-fleet (nm) | b558677 | 08a T1–T6, main merged in | T7 ∥ T9, then T8, T10–T13, phase end |
| network-agent-r2-summary-t3 (disc) | e3e1494 | 08c T3–T5 (+ main) | merge with -summary-t1; T2, T7, phase end |
| network-agent-r2-summary-t1 (polish) | 9d143ff | 08c T1 (summary sections) | as above |
| network-agent-r2-setups (notes) | d590555 | 09 T1–T5, T8–T10 (+ main) | merge -setups-t11; follow-ups (ownership everywhere, step 4's subscription, the flag's sentence); T6, T7, T12, phase end |
| network-agent-r2-setups-t11 (nav) | aca2049 | 09 T11 | merge into -setups |
Still to do: 08b T2; 11 T1–T4, T6, T7; the end steps (click-through, PR description, cleanup, hand-over).
Merge order into main: 06b → 08a → 08b T2 → 08c → 09 → 11. Each lane's ledger holds its rulings, carries and minors.

**2026-12-09 — resumed from `2026-11-13-network-agent-r2-gaps-prompt.md`** (user: go, run to the
end). Tools: `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/tools/`. In flight: 06b phase
review (opus, `r06b-phase`); 08a T13 first (`r08a-t13`; then the additions' phase 12 in this lane,
then T7–T12 as amended); 08c merged -summary-t1 into -summary-t3 (3f08a01), T2 running (`r08c-t2`);
09 merged -setups-t11 into -setups (a7650d5), T6 running (`r09-t6`; then T7, the additions' phase
15, T12 as amended, the phase end). Merge order into main unchanged: 06b → 08a → 08b T2 → 08c → 09.
**2026-12-09.** Phase 06b merged into main (62ba21a; its phase review: ready, one Important ruled moot and carried to the additions' 05 T1; suite 173 / 4281, build clean). 08a T13 done (c350e80). 08c T2 and T7 done (cbf4c70, 1679746) → 08c phase review. 09 T6 and T7 done (8840a6e, 1fd723d) → waits for the additions' plan 15.
**2026-12-10 ~18:50.** Phase 09, with the additions' phase 15 built in its lane, merged into network-agent-deployment (a264ae8). Its phase review asked for a fit fix wave: one title row on the Overview, Profiles and the Flow page; step 4's Show field that holds its longest choice; the Flow page with one setup; the shared line's "· See them". The wave and a search-field trim are 82bd15f..8872c34, and the scoped re-review addressed every finding. The merge had no conflicts, and its src equals the lane's head; suite 183 / 4,344 at the lane. Left for revision 2: phase 11 (Demo and polish, 7 tasks), after the additions' phases 01–11 and 16. Carries to phase 11:
- At 1280 with notes on, the Overview's controls group is 580 px in a 583 px column. With classic 15 px scrollbars the picker's pin would drop under it (09's re-review, inferred). The click-through checks it with scrollbars shown.
- A Lab set up by hand (Add a setup → Fill in → step 6 → live) has an empty Flow page, since flow isn't live for it; the seeded account's Lab shows it. The click path uses the seeded Lab, or the hand-over names it a known limit.
- Profiles with notes on has seven cards with two setups. At 1280, cards 3 to 6 sit 400 to 720 px below their elements, because `placeNotes.ts` stacks a crowded rail (the additions' 05 merge review). Phase 11 decides whether the page reads well that way.
- Step 4 with notes on (the additions' 04 T5): at 1280 the cards for Notes 2 to 6 sit 300 to 450 px below their pins, because Note 1's card is long; the same crowded-rail stacking as the line above, so phase 11 decides both together.
- Step 4's table with clusters and notes on (the additions' 04 phase end): at 1280 and 1366 the Lab's hostnames (lab_router_01 and the like) and the APC model SMT1500RM2U break mid-word, because the seven columns' minimum widths come to 623 px in 581; without clusters, or with notes off, every value reads whole. Phase 11 decides the table's layout with seven columns and notes on.

**2026-12-15 — delivered (user: do the polish phase's tasks only if they're more than minor UI fixes; short of credits, deliver the project).**
- Ruling: the polish phase's remaining items (T1 piece iii, Task 2b, Task 8, C12 and the click-through's layout checks) are minor UI or presenter-note fixes, none a workflow change, so they go to `docs/ui-todos.md` instead of being built; the two phase-11 lanes land without their phase-end reviews, and the browser click-through is left to the user's review — why: the user is short of credits and asked to deliver rather than spend them on minor UI fixes; every task had its review and the full suite passes — cost if wrong: a cross-task slip found in the user's review instead of here.
- Landed: the additions' 11 (6cdda37; one import conflict in logic/monitor.test.ts, settled as r11 settled it at 9b19418), then revision 2's phase 11 (6e90284, clean). network-agent-deployment: 236 files / 6,162 tests, tsc and build clean. PR description draft updated (`.superpowers/sdd/pr-description.md`); the click path's four deferred text slips fixed in the additions' index (Save changes after an unfinished credential, the refusal's two sentences, the scan's moving figures, the small clusters' order).
- Cleanup done: worktrees a11 and r11 removed; 33 merged branches deleted (round 1's six side branches and every `network-agent-r2-*`); `.superpowers/sdd/2026-10-31-network-agent-10b-edit-setup` and the scratch folders `network-agent-r2/`, `network-agent-r2-gaps/` and `credentials-by-range/` deleted after their mockup servers were stopped (the additions' 11 T4). Both projects are done; the hand-over went to the user, who reviews before anything is pushed.

**2026-12-15, later (user: fix every Mac item in `docs/ui-todos.md` and review them, ignore the Windows ones; then walk the whole journey in the browser, fix what breaks, and do a final review).**
- Seven Mac fixes by one agent, one commit each (4386b08..ee4c8d1); the doc keeps only what's left (35d5c72).
- Ruling: the fixes share the final review instead of a reviewer each — why: the user asked that minor fixes not get an agent and a reviewer apiece — cost if wrong: none found.
- Browser walk of both click-path passes at 1280 and 1366 px, notes on and off, with Mac scrollbars: every step works as written; fixed a missing page icon (41e905a, a60de78) and a click path typo (0e359d7).
- Final review (opus) of b4976f5..a60de78, standing in for the two phase-11 reviews skipped earlier: ready, nothing Critical or Important. Its three minors, three nits and the walk's two layout leftovers fixed in e839288..508009c.
- Ruling: "kTranslate" in step 1's registry check line stands, under the image list exception — why: it names the same images as the list — cost if wrong: one line's wording.
- network-agent-deployment at 508009c: 239 files / 6,196 tests, tsc and build clean. PR description draft updated. Scratch folder `network-agent-ui-todos/` deleted at the end.

**2026-12-16 (user: review of the built mocks, eight changes. Answers: remove Exclude IP ranges; v2c rows say "Kept in New Relic"; always receive traps; carry on in this session. The unidentified devices' message given word for word).**
- Batch A, one agent (sonnet), five changes: step 1 names Docker Hub and the Network Agent image only (9849d4c); the Never scan line counts only the setup's own list (c5045ec); every credential row says where it's kept (e9b7ce4); step 4's Vendor and Model columns, status Monitored or Excluded (0f87159); Customize on every standard profile (a284135).
- The designs take the review: the "Updated 2026-12-15" notes in both specs (de0626a).
- Batch B, one agent (sonnet) with helpers for the test re-pins, four changes: Exclude IP ranges removed, the sample's ranges moved into Never scan (5d103e9); traps always received (aa7dd58); six devices discovery can't identify, in two groups, with snmpwalk output and the Account Executive message (b960cfb); unchosen ping-only devices read Excluded (ae06de6). It ran 2 h 18 min and grew to about 910K tokens; next time, one agent per bigger change.
- Ruling: step 4's count line includes the 542 unchosen ping-only devices (828 excluded in the sample) — why: it matches the Excluded filter and the user's Monitored-or-Excluded rule — cost if wrong: step 4's count line and the summary's.
- Final review (opus) of 9849d4c..ae06de6: two Critical (Customize then Save multiplied a profile's load, through the one shared Ruckus walk; saves from before lost their IP exclusions), one Important (the summary's Excluded count differed from step 4's), three Minor ("images" plural; Add on a trap sender on Never scan; Customize only in advanced setups).
- Click path walk (sonnet) at 1280 px, notes on, both passes and the Lab: the section rewritten to match the app (2ad8fd0, 6145cff). Of its nine finds, four went to the fix round, two are by design (reasons on hover in step 4), one didn't reproduce (step 4's range caption) and four small ones are in docs/ui-todos.md.
- Fixes (sonnet, worktree final-fixes, merged at 0a30be8): Customize keeps the profile's own count on Save and in the editor (0b05c86, 17b6b2e); saved-state key v2, so old saves start fresh (04a8d1d); the summary counts as step 4 does and names the ping-only and unidentified parts (cb684af); "image" singular (47e57af); Add off for a sender on Never scan (db9432e); a test for the range caption (a1240b8); "this device" in the one-device snmpwalk window (148f593).
- Ruling: a device with no working credential stays listed twice (its credential alert and a Problems device issue), so the fix 4917802 was reverted (0c4c40d) — why: the r2 gaps design lists it under Problems too, and the user did not object — cost if wrong: one change in fleetAlerts.ts.
- Ruling: Customize stays in advanced setups only — why: the design says so, and the user's ask was about device types — cost if wrong: one condition in ProfilesTable.tsx.
- The code at 0a30be8: 241 files / 6,186 tests, tsc and build clean. PR description draft, docs/ui-todos.md and the click path updated. Scratch folders network-agent-review-changes/ and review-2026-12-16/ deleted at the end.
