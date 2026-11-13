Continue the Network Agent mocks build in /Users/jkarnik/Code/onboarding, on branch network-agent-deployment. The plans are written and I've said go: run them to the end, then hand over for my review.

Read these first, in order:
1. docs/superpowers/plans/2026-11-04-network-agent-r2.progress.md: revision 2's state. Its "Where things are now" section at the top says where the worktrees moved and which helper tools are gone; its last branch table says what's left.
2. docs/superpowers/plans/2026-11-04-network-agent-r2-prompt.md: revision 2's kickoff prompt, with the rules for every subagent and the end steps.
3. docs/superpowers/plans/2026-11-13-network-agent-r2-gaps.progress.md and docs/superpowers/plans/2026-11-13-network-agent-r2-gaps-00-index.md: the additions, with their order, lanes, global constraints, cross-phase decisions, drift check and rules for every brief.

The work, in this order (the gaps index's "When this runs"):
1. Finish revision 2, as its progress file's last branch table lists, including the merges between lanes it names: the 06b phase review; 08a T7–T13 and its phase end; 08b T2; 08c T2, T7 and its phase end; 09 T6, T7, T12, its follow-ups and its phase end. Merge into network-agent-deployment in the order 06b → 08a → 08b T2 → 08c → 09. Plans: docs/superpowers/plans/2026-11-04-network-agent-r2-*.md. Worktrees: ~/.superpowers/scratch/onboarding/network-agent-r2/worktrees/.
2. The additions, phases 01 to 11 except 11 T4 (docs/superpowers/plans/2026-11-13-network-agent-r2-gaps-NN-*.md), in the index's order and lanes, each phase starting with the drift check. Worktrees: ~/.superpowers/scratch/onboarding/network-agent-r2-gaps/worktrees/.
3. Revision 2's phase 11 and its end steps: the click-through (with the additions' click path in the gaps index), the PR description draft, and the cleanup of both projects' merged worktrees and branches.
4. Last, the additions' 11 T4: delete the two scratch folders it names.

How to run it:
- Use superpowers:subagent-driven-development: one plan task per subagent (Mode A in the global CLAUDE.md), a task review after each, and a phase-end review on opus. Pick models as the skill says, and use opus where a plan names it.
- After every task, update that project's progress file (commit SHAs, what's next) so a reload can resume from it.
- Run the lanes the plans mark as parallel at the same time, never two implementers in one worktree.
- Files that aren't committed go in the project's scratch folder, never /tmp.
- If agents stop on API errors, dropped connections or a VPN block (HTTP 418), resume them by name with SendMessage once it's back. Never redo finished work.
- I'm a product manager: make every technical call yourself and record it as a ruling in the ledger. Don't ask me to review plans, code or technical choices. Stop only for what the subagent-driven-development skill names (destructive, security-sensitive, outward-facing, or a plan broken beyond a guess).
- Never push, open a PR or merge, and never work on git main. Commit messages end with "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>".

When everything is done, send me a short hand-over (the app's URL, the Demo controls to use, a click path through the changes, known limits) and stop. I review before anything is pushed.
