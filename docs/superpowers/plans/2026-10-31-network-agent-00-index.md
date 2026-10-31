# Network Agent mocks — Index plan

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` (approved, final)
**Branch:** `network-agent-deployment` (this checkout, no worktree)
**Progress:** `2026-10-31-network-agent.progress.md` (read first when resuming)

Each phase gets its own plan, `2026-10-31-network-agent-NN-<phase>.md` (≤ ~400 lines, split in
two if larger), written only after the previous phase is built. Every phase ends with `npm test`,
`npm run build`, a look at its screens in the running app, a commit and a progress update.

## Phases

| # | Phase | Delivers | Depends on |
|---|---|---|---|
| 01 | Groundwork + Install | `src/features/network-agent/` registered in `registry.ts`; "Network Agent" nav section (Overview, Devices, Profiles); localStorage mock store with reset; setup shell with `ProgressSteps` (6 steps, resumable); collapsible Demo controls; Overview empty state "Deploy the Network Agent"; step 1 Install (one `docker run`, simulated connect + preflight) | — |
| 02 | Step 2 What to monitor | Ranges/IPs (CIDR, start–end, single IP), "never scan" list, SNMP credentials, flow/syslog yes/no with listeners, Start discovery gating | 01 |
| 03 | Step 3 Discover | Deterministic Acme Retail inventory (9,870 devices), timed discovery (~1.5 h in ~30 s), per-range progress, separate-network flag, "skip discovery" control | 02 |
| 04 | Step 4 Devices + Flow tabs | Device table, select by range, Ping only / ignore / polling, exclusion rules, Flow tab (37 flow, 120 syslog senders, listener `10.20.0.15`), "Do this later"; reused at Devices | 03 |
| 05 | Step 4 Profiles + editor | 31 profiles, Ruckus ICX customization, profile editor page built from `selector.html` per §5 step 4 (data split to a JSON fixture, lazy loaded), Save to your account | 04 |
| 06 | Step 5 Unrecognized devices | 3 models (PR #482–#484), walk → draft → PR states, "drafts live in your account" notice, "merge a draft's PR" control | 05 |
| 07 | Step 6 Go live | Collector plan (12 SNMP + flow + syslog), 3 machines + 1 for failover, start now 2,280 devices, add machine + rebalance | 03–06 |
| 08 | Step 7 Overview | Fleet view, health, scheduled discovery (14 new devices), upgrade offer, their controls | 07 |
| 09 | Step 8 Recover | Fail a machine, failover or one-command replace, view-only setup history | 08 |
| 10 | Integrations + editing later | Integrations row (status, Resume/Edit/Delete), single catalog tile, setup summary editing (live, adds a version) | 01–09 |
| 11 | Network management | Tagging rules, Sites & topology, "run the topology job" control; Mist/Meraki wizard loses its Tagging step | 01 |

After 11: click through the §1 journey once, fix what breaks, push, open a PR to `main` (no merge).

## Cross-phase decisions (mine, per §13)

- **Routes.** `/network-agent` (Overview: empty state, resume or fleet view),
  `/network-agent/setup/:step` (`install`, `monitor`, `discover`, `review`, `unrecognized`,
  `go-live`), `/network-agent/devices`, `/network-agent/profiles`,
  `/network-agent/profiles/:profileId/edit`, `/network-management/tagging-rules`,
  `/network-management/sites`.
- **Modules.** Network management is its own feature module, `src/features/network-management/`,
  because it is shared across sources (§6). Network Agent code stays in
  `src/features/network-agent/`.
- **State.** One versioned localStorage key per module, behind a store module that mirrors
  `integrationsStore.ts`. Pure logic (validation, capacity, packing) lives in `logic/` with unit
  tests. No randomness: sample data comes from seeded, index-based generators.
- **Time.** Simulations advance on short `setInterval` timers driven from the store, so a refresh
  resumes them; Demo controls jump them to the end.
- **Order.** Phases 01–10 run in order. Phase 11 only needs 01's registry and Demo controls, so it
  runs in parallel (user-approved) in the worktree `/Users/jkarnik/Code/onboarding-network-management`
  on branch `network-management`, split into 11a (module + Tagging rules) and 11b (Sites &
  topology + wizard change). Before 11a registers its module, `network-agent-deployment` is merged
  into it; after each part, it is merged back. It stays off shared primitives and other features.
- **Execution.** Plans are written with superpowers:writing-plans and run with
  superpowers:subagent-driven-development (fallback: superpowers:executing-plans), one task per
  subagent, no pauses between tasks.

## Rules for every task and subagent brief

- No single Write or Edit adds more than ~80 lines; build long files skeleton-first.
- Read at most 200 lines per call (offset/limit) or grep. Spec: `grep -n '^#'` first.
- Never open `docs/reference/selector.html` with Read; use `sed -n`, grep or node.
  Layout: 7–597 CSS, 600–640 markup, 641–655 script start + schema, 656–30347 `OID_DATA`,
  30348–31005 editor JS.
- Pipe test/build output through `tail -n 40`. If a step times out, redo it smaller.
