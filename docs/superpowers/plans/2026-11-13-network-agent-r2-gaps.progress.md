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
