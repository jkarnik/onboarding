# Network Agent mocks, revision 2: plan and build (prompt for a new session)

Start a new session with: "Read docs/superpowers/plans/2026-11-04-network-agent-r2-prompt.md and
follow it."

## Who you're working for

The user is a Networking PM at New Relic with no engineering background. They won't review plans or
code. Don't ask them anything or wait for their approval at any point; the one stop is the final
review before the PR (step 7 below). Make every technical call yourself, following the design, and
record those calls in the plans. Where the design is silent, choose what best serves its intent.
Keep your messages to the user short. If they send more notes for the screens, add them where they
say.

## What you're building

- **Repo and branch:** `/Users/jkarnik/Code/onboarding`, branch `network-agent-deployment`. Never
  work on `main`. The branch already implements the first round in full: clickable Network Agent
  mocks (React 18 + Vite + TypeScript, simulated data, Vitest + Testing Library). Last state: 150
  test files and 3,513 tests pass; type check and build are clean.
- **The authority:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md`, the
  approved revision (about 660 lines). It revises
  `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` (745 lines). Where the
  revision is silent, the original holds; where they disagree, the revision wins.
- **Mockups:** `docs/superpowers/specs/2026-11-04-network-agent-revision-mockups/`, for reference.
  The design wins over them on detail.
- **Round 1:** its plans are `docs/superpowers/plans/2026-10-31-network-agent-*.md`, its phase index
  is `2026-10-31-network-agent-00-index.md`, and its progress file is
  `2026-10-31-network-agent.progress.md` (read its last notes).

## Rules for you and every subagent (put them in every brief)

- No single Write or Edit adds more than about 80 lines. Build long files in several edits: a
  skeleton first, then one section or task per edit.
- Never read a long file in one go. Read at most 200 lines per call, using offset/limit, or grep
  for what you need. For each spec, first list its headings with `grep -n '^#'`, then read only the
  sections the current phase needs.
- Never open `docs/reference/selector.html` (850 KB) or anything under `public/profile-editor/` with
  the Read tool. Work with them through code: `sed -n` for line ranges, grep, or a short node script.
- Keep command output short: pipe test and build output through `tail -n 40`.
- Give each subagent exactly one plan task.
- If a step times out, redo it in smaller pieces instead of retrying the same step.
- Never push, open a PR or merge until the user says go (step 7).

## Order of work

1. **Progress file.** Start `docs/superpowers/plans/2026-11-04-network-agent-r2.progress.md`. After
   every completed task and phase, record what's done (with commit SHAs), what's in progress and
   what's next. When resuming, read it first.
2. **Phases.** Split revision 2 into phases and write an index plan,
   `docs/superpowers/plans/2026-11-04-network-agent-r2-00-index.md`, like round 1's. A suggested
   split, which you may change:
   - groundwork: the state shape for several setups and for one container per machine, done before
     the screens that depend on them;
   - the notes layer: the note component, the header switch, and each area's note text;
   - setup navigation: Back and Continue, the six steps, step 1's Copy gating and setup name;
   - step 2 (exclusion rules, flow and syslog volumes) and step 3's trims;
   - step 4, Exclude devices;
   - step 5 (defaults and overrides, Standard and Local profiles, drafts) and the Profiles page;
   - the orchestration model (roles, sizing, role assignment, failover) and step 6 (the plan by
     role, the diagrams, the command, machine cards, the engineering note);
   - the Overview (machines table, diagrams, failover and replacement, upgrades, capacity alerts,
     discovery every 24 hours and Run discovery now), the Flow page, navigation, the setup summary
     and the Integrations row;
   - several setups: the picker, the catalog tile, device and machine ownership, the Lab sample;
   - Network management: the tagging rule note, site names from SD-WAN tags;
   - Demo controls and sample data, then polish.
3. **Plan** each phase with superpowers:writing-plans: one plan file per phase, written in small
   edits, each at most about 400 lines, every task sized for one subagent dispatch.
4. **Build** each phase with superpowers:subagent-driven-development, without pausing between tasks
   or phases. Phases that don't touch the same files can run in parallel in separate git worktrees;
   be careful with merge conflicts.
5. **After each phase:** run `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40`,
   check the phase's screens in the running app (`npm run dev`, then
   http://localhost:5173/network-agent, driven with headless Chrome or the run skill), commit, and
   update the progress file.
6. **At the end:**
   - Click through the whole journey in the running app, with both sample setups and with notes on
     and off, and fix what breaks. Follow the additions' click path in
     `2026-11-13-network-agent-r2-gaps-00-index.md` as well (its "Click path" section: a simple pass
     and an advanced pass, at 1280 and 1366 pixels wide).
   - Update the PR description draft (`.superpowers/sdd/pr-description.md`, or a new one if it's
     gone) to cover revision 2. Write it for the repo's PR reviewers, plain and short, ending with
     the Claude Code attribution line.
   - Do round 1's cleanup with superpowers:finishing-a-development-branch, without pushing:
     - delete `.superpowers/sdd/2026-10-31-network-agent-10b-edit-setup`;
     - remove the worktrees `/Users/jkarnik/Code/onboarding-network-golive` and
       `/Users/jkarnik/Code/onboarding-network-management` (done 2026-11-13);
     - delete their merged side branches (`network-agent-golive`, `-recover`, `-recover-ui`,
       `-history-live`, `-summary-fix`, `-logic-fix`), checking first that each is merged.
   - Do revision 2's cleanup the same way, without pushing: remove the worktrees in
     `~/.superpowers/scratch/onboarding/network-agent-r2/worktrees/` once their branches are merged
     (the progress file's "Where things are now" lists them), delete those merged branches and the
     already-merged `network-agent-r2-*` branches of the worktrees removed on 2026-11-13, checking
     first that each is merged, and last delete `~/.superpowers/scratch/onboarding/network-agent-r2/`
     itself (its ledger backups and what was in `/tmp/na-r2`).
7. **Hand over for review, then stop.** Send the user a short message with the URL, the Demo
   controls to use, a click path through the revision's changes, and the known limits. Push the
   branch and open the PR to `main` only when they say go. Never merge it: merging updates the
   live mocks.
