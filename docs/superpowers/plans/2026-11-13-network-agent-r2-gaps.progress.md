# Network Agent revision 2 additions — progress

**Scratch folder:** `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/` (give it to every
subagent; worktrees go in its `worktrees/`). The project's last task stops anything using it and
deletes it, and also deletes the brainstorm folder
`~/.superpowers/scratch/onboarding/credentials-by-range/` once its mockup server is stopped.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` (the user asked for
the plan on 2026-11-13, after a point-by-point check of the doc against their messages).
**Builds on:** revision 2 (`2026-11-04-network-agent-r2.progress.md`). Its phases 06b, 08a, 08b T2,
08c and 09 are merged first; its phase 11 and end steps run after these additions.
**Index plan:** `2026-11-13-network-agent-r2-gaps-00-index.md`.

## Status

Plan written: 66 tasks in 11 phases (01: 10, 02: 6, 03: 6, 04: 5, 05: 6, 06: 8, 07: 9, 08: 4, 09: 4,
10: 4, 11: 4). Execution has not started: the user said to write the plan and not execute yet
(2026-11-13), and the offline count was added on 2026-11-16 (01 T10, 05 T5 and T6). When they say go: finish revision 2's remaining lanes first (its progress file), then
these phases in the index's order and lanes, then revision 2's phase 11 and end steps, then this
project's 11 T4 cleanup.

## Planning steps

- [x] Read the code and revision 2's unbuilt plans for the interfaces the additions touch
- [x] Index plan (7e6e41b)
- [x] Phase plans, one file each (listed in the index): 01–11
- [x] Self-review against the spec (coverage, placeholders, names, review focus); fixes applied

## Log

**2026-11-13** — progress file created; scratch folder made.

**2026-11-13** — index and phase plans 01–11 written and committed; self-review fixes applied
(missing notes for each device's credential, the company registry, Ping always on and images
waiting; the `cluster` tag; cluster machines in the rolling upgrade). Execution waits for the user.

**2026-11-16** — the user added the offline count (missed pings in a row before a device shows
offline, 3 by default, the customer's to change), ping once a minute, and kept step 5's SNMP
interval. Spec §9, §10–§14 and `ping-offline.html` updated; plans: index (constraint, state, review
focus 1, phases), 01 T10, 05 T5–T6, 07 T2 and T9, 08 T3–T4, 10 T2–T3, 11 T3. Still not executing.

**2026-12-09** — six of the user's changes from `docs/todo.md` (items 1, 2 and 12 to 15) went into
the designs: see the "Updated 2026-12-09" notes at the top of both specs. The 2026-11-30 removal of
the single flow and syslog address is in the design but not yet in the prototype. Neither has a
plan yet. The kickoff prompt (`2026-11-13-network-agent-r2-gaps-prompt.md`) now has them planned
first, as phases 12 onward, amending any unbuilt plan they touch, then the order above.

**2026-12-09, session 2 (user: go — run everything to the end, parallelize).** Kickoff:
`2026-11-13-network-agent-r2-gaps-prompt.md`. Tools for every subagent (standing instructions):
`~/.superpowers/scratch/onboarding/network-agent-r2-gaps/tools/` (`implementer.md`,
`task-reviewer.md`, `re-reviewer.md`, `phase-reviewer.md`, `planner.md`, `browser.md`, `drive.mjs`).
Test runs use `--minWorkers=1 --maxWorkers=2` (vitest 2.1.9 refuses `--maxWorkers=2` alone).
- Index amended for phases 12–16 (order, lanes, constraints, review focus 6–10, cross-phase
  decisions of 2026-12-09, the click path's new part). Rulings, all mine:
  - Ruling: 12 (an address per flow and syslog machine) runs in 08a's lane before 08a T7, and 15
    (devices more than one setup monitors) in 09's lane before 09 T12 — why: those lanes are
    finishing the very screens the changes touch, so nothing is built twice — cost if wrong: two
    lanes run a little longer before their merges.
  - Ruling: 13 (rules in step 4) and 14 (step 3 by model, drafted profiles) run in worktrees of
    their own beside revision 2's lanes and land, 13 then 14, after 09 and before 01 — why: they
    change built code no unbuilt plan rebuilds, and 01–05 build on them — cost if wrong: merge
    conflicts in StepExclude/StepMonitor when they land.
  - Ruling: 16 (secret managers) is a phase of its own after 10, adding its own state — why: it
    extends 03's editor, 02's and 06's commands, 07's alerts and 10's rule without rebuilding any
    of them, and runs alone — cost if wrong: a field 01 could have added.
  - Ruling: the clusters' 2026-12-09 changes (own flow, syslog, Never scan, IP exclusions, own
    screen, own trap address) amend plans 01, 03–07, 09–11 instead of a new phase — why: none of
    those phases has run — cost if wrong: none.
  - Ruling: addresses are per slot, `10.20.<r>.<h>` for the setup's and `10.<30+r>.<seq>.<h>` for a
    cluster's (h: traps 23, flow 31+i, syslog 41+i) — why: keeps revision 2's sample addresses and
    survives a cluster's removal — cost if wrong: address text in tests.
  - Ruling: todo item 10 (no version history) isn't in the designs yet, so the history stays — why:
    the kickoff scopes the run to the designs' notes of 2026-11-30 and 2026-12-09.
- Planners dispatched (opus): plan12, plan13, plan14, plan15, plan16 (new plans 12–16) and
  amendA1 (01, 03, 04, 05), amendA2 (06, 07, 09), amendA3 (02, 08, 10, 11).
