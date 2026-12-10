# Network Agent mocks, revision 2 — Index plan

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` (approved 2026-11-04),
which revises `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md`. Where the
revision is silent the original holds; where they disagree the revision wins. Mockups:
`docs/superpowers/specs/2026-11-04-network-agent-revision-mockups/` (reference only).
**Branch:** `network-agent-deployment` (this checkout), plus the worktrees named below.
**Progress:** `2026-11-04-network-agent-r2.progress.md` (read first when resuming).
**Kickoff prompt:** `2026-11-04-network-agent-r2-prompt.md` (the rules for every subagent).

Each phase gets its own plan, `2026-11-04-network-agent-r2-NN-<phase>.md` (≤ ~400 lines), written
after the phases it depends on are built, so it describes the code as it is. Every phase ends with
`npm test`, `npm run build`, a look at its screens in the running app, a commit and a progress
update.

## Phases

| # | Phase | Delivers | Depends on |
|---|---|---|---|
| 01 | Groundwork | Several setups behind the store's existing API (account of setups, picked setup, shared local profiles, every setup ticks); setup id and name; setup reducers (start new, pick, delete, rename); the fleet slice for one container per machine (roles by slot, join queue, raised flow); legacy saves load as the first setup | — |
| 02 | Notes layer | Shared notes module (own saved switch, untouched by Reset; `NotesSwitch`, note card yellow/blue, numbered pin, two-column layout that stacks on narrow screens); every note's text for the Network Agent and Network management | — (parallel with 01, worktree) |
| 03 | Setup navigation | Six steps (`exclude` replaces `unrecognized`); Back/Continue footer with the main action and the reason it's unavailable; Back on step 1 → Overview empty state with Resume setup; step 1 setup name and Copy gating; step 1 notes | 01, 02 |
| 04 | Steps 2 and 3 | Expected flow/syslog volumes, no ASA question or listener cards, exclusion rules in step 2, inventory of 10,214 with the three sample rules, going back to step 2 after discovery ("Discover the new ranges"), step 3 trims and finish banner; notes | 03 |
| 05 | Step 4 Exclude devices | Count line, rules with counts, device table (search, Show, select one by one or by range, Exclude N selected, Include, exceptions); excluded devices leave profiles and plan; notes | 04 |
| 06a | Polling and profiles (logic) | Devices tab and per-device choices removed ("Do this later" too); Ping/SNMP defaults and per-profile overrides; loads and the plan from them; Standard/Local profile rows (customized, drafts, greyed base rows, Reset to standard) | 05 |
| 06b | Step 5, Profiles, Flow, nav | Defaults panel and profiles table; step 5 and the Profiles page as one screen; the Flow page; nav Overview · Profiles · Flow (once flow is live); old Devices links redirect; notes | 06a |
| 07a | Orchestration logic | Sizing per role (~875 devices, ~1,700 records/s, ~1,700 messages/s per 1 vCPU / 1 GB machine), plan by role (Acme 12 + 8 + 2 + 1 = 23), roles given as machines join, one container per machine, addresses, shares, "How this was sized" text, the join queue | 06 |
| 07b | Step 6 screen | Provision table, sizing text, flow and syslog diagrams, the command, machine cards by role, main action, engineering note; Demo "Add a machine" and "Add every machine the plan needs" | 07a |
| 08a | Running the fleet | Failover takeover and replacement, rolling upgrade with the failover machine standing in, capacity alerts per role, Demo "Raise flow volume"; Overview machines table, diagrams, banners; round 1's collector placement removed; notes | 07b |
| 08b | Discovery after go live | Every 24 hours, Run discovery now with progress, the last-discovery line (Overview and summary), Ignore = exclusion, schedule choice removed; notes | 08a |
| 08c | Setup summary and Integrations | Setup summary sections (Name, Machines by role, What to monitor, Excluded devices, Profiles and polling, Flow, Deployment plan); new kinds of saved change; Integrations row text; notes | 08b |
| 09 | Several setups | Setup picker and Add a setup; one Integrations row per setup; catalog tile starts a new setup; a device and a machine belong to one setup (step 2 overlap flag, step 4 "Monitored by …"); Lab sample; notes | 08c |
| 10 | Network management | Tagging rule note; site names from SD-WAN tags (Named from, Suggested, entity ID), summary line, naming rule removed; notes | 02 (parallel, worktree) |
| 11 | Demo controls and polish | §10 audit of every control, Reset leaves the Notes switch, §4 audit (every listed note pinned), polish, full click-through | all |

After 11: the whole journey with both sample setups and notes on and off, the PR description, round
1's cleanup, then hand over for review (prompt step 7). No push, PR or merge until the user says go.

## Cross-phase decisions (mine, per §13)

- **Routes.** `/network-agent` is the Overview: the empty state ("Start setup", or "Resume setup"
  once a setup has started) or the fleet view. Steps are `/network-agent/setup/:step` with keys
  `install`, `monitor`, `discover`, `exclude`, `review`, `go-live`; a saved `unrecognized` step
  loads as `review`. `/network-agent/profiles` is step 5's screen, `/network-agent/flow` is new,
  `/network-agent/devices` redirects (`?tab=flow` → the Flow page, else the Overview). The setup
  summary, new-devices review and profile editor keep their routes.
- **One store, several setups.** The key `onboarding.networkAgent.v1` now holds an account:
  `{ setups, pickedId, nextSetupSeq, localProfiles }`. A round-1 save (one setup at the top level)
  loads as the account's first setup. `NetworkAgentState` stays the shape of one setup (gaining
  `id`, `name` and `fleet`), so `getState`, `updateState` and `useNetworkAgent` keep their names
  and act on the picked setup, seen with the account's shared local profiles in
  `profiles.customized`. New: `getAccount`, `updateAccount`, `useNetworkAgentAccount`, and
  `updateEverySetup`, which the ticker uses so every setup's simulation runs. Each setup records its
  own history. Reset clears the whole account.
- **What belongs where** (§7). Per setup: name, status and step, machines and roles, install,
  monitor (ranges, never scan, credentials, flow/syslog with volumes), discovery, exclusions,
  drafts, polling defaults and overrides, go live, upgrade, discovery after go live, recovery
  (with Support access), history. Account: the setups, which is picked, and the local profiles
  (customized standard profiles and changed drafts), so one made in a setup applies in all.
- **Setup names and ids.** `setup-1`, `setup-2`, … from `nextSetupSeq`, never reused. Default
  names by sequence: "Acme Retail – Production", "Acme Retail – Lab", then "Acme Retail – Setup N".
  A name is required and unique among the account's setups (case-insensitive).
- **Fleet.** `MachineRole = 'snmp' | 'flow' | 'syslog' | 'failover'`. `fleet.roles` lists, for each
  role, the names of its machines in slot order; `flow[0]` and `syslog[0]` hold the addresses
  (`10.20.0.21 UDP 9995`, `10.20.0.22 UDP 514`). Roles stick once given. The control plane fills
  missing slots in the order SNMP → flow → syslog → failover as machines join or the plan changes,
  and a surplus machine becomes a failover machine. Every machine is 1 vCPU / 1 GB.
- **Moving off round 1's collectors.** 07a builds the role model beside round 1's collector
  placement, 07b moves step 6 onto it, and 08a moves the Overview, recovery, upgrades and capacity
  onto it and deletes the collector sharing and its tests. Between 07b and 08a the Overview may
  still show round-1 collectors (a known interim state).
- **Notes.** One shared module, `src/components/notes/`, used by both features. Its switch is saved
  under its own key (`onboarding.notes.v1`), on by default, and no Reset touches it. Note text lives
  in `src/features/network-agent/notes/` and `src/features/network-management/notes.ts`, one entry
  per note, numbered per screen. Each screen phase pins the notes of the screens it builds; phase 11
  checks every row of §4's table.
- **Sample data.** The first discovery finds 10,214 devices: the 9,870 of round 1 (`dev-1` to
  `dev-9870`, unchanged except that the factory-named lab store's printers stop containing
  "printer") and 344 the sample rules exclude, numbered `dev-9885` to `dev-10228` after the
  scheduled event's `dev-9871`–`dev-9884`, so ids saved in round 1 keep their meaning: 38 HQ
  printers with "printer" in the hostname, 242 Axis Communications cameras (two in each store at
  hosts .61 and .62, two at the HQ) and 64 lab devices in `10.10.30.0/24`. The Lab setup monitors
  those 64.
- **Execution.** Plans use superpowers:writing-plans and run with
  superpowers:subagent-driven-development: one plan task per implementer subagent, a task review
  after each, a phase-end review (opus). Implementers and task reviewers run on sonnet unless a
  plan names opus for a task that needs judgment. The rules below are appended to every brief.
- **Parallel work.** 02 runs in `/Users/jkarnik/Code/onboarding-r2-notes` (branch
  `network-agent-r2-notes`) beside 01; 10 runs in `/Users/jkarnik/Code/onboarding-r2-nm` (branch
  `network-agent-r2-nm`) once 02 is merged, beside 03 onward. Each worktree gets its own
  `npm install`, merges `network-agent-deployment` in before it starts and is merged back at its
  end. Round 1's two old worktrees stay until the final cleanup. (2026-11-13: the worktrees still
  in use moved to `~/.superpowers/scratch/onboarding/network-agent-r2/worktrees/`, and the merged
  ones, round 1's two included, were removed; see the progress file.)

## Rules for every task and subagent brief

These are appended to every task brief (from the kickoff prompt):
- No single Write or Edit adds more than about 80 lines. Build long files in several edits: a
  skeleton first, then one section or task per edit.
- Never read a long file in one go. Read at most 200 lines per call, using offset/limit, or grep
  for what you need. For a spec, list its headings with `grep -n '^#'` first, then read only the
  sections the task needs.
- Never open `docs/reference/selector.html` (850 KB) or anything under `public/profile-editor/`
  with the Read tool. Work with them through `sed -n`, grep or a short node script.
- Keep command output short: pipe test and build output through `tail -n 40`.
- If a step times out, redo it in smaller pieces instead of retrying the same step.
- Never push, open a PR or merge.
- The repo's conventions hold: theme tokens and inline styles, the shared UI primitives in
  `src/components/ui/`, tests beside the code with `beforeEach(() => localStorage.clear())`, pure
  logic in `logic/` with unit tests, normalizers that never throw, comments in the style of the
  file being edited. The customer-facing text names neither Kentik nor kTranslate (notes about
  today's setup may name kTranslate).
