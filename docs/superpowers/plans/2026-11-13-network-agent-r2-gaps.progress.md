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

Plan written: 63 tasks in 11 phases (01: 9, 02: 6, 03: 6, 04: 5, 05: 4, 06: 8, 07: 9, 08: 4, 09: 4,
10: 4, 11: 4). Execution has not started: the user said to write the plan and not execute yet
(2026-11-13). When they say go: finish revision 2's remaining lanes first (its progress file), then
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
