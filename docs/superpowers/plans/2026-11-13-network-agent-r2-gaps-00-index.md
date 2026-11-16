# Network Agent mocks, revision 2 additions — Index plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add clusters with their own credentials and machines, each device's remembered credential,
SNMP traps, ping only with online or offline from ping, step 1's region, firewall rules, proxy and
company registry, devices' access lists, and the simple and advanced setups to the revision 2 mocks.

**Architecture:** The same layers revision 2 uses: state in `types.ts` with a normalizer per slice
(`data/normalize*.ts`), pure logic in `logic/` (memoized per state with `oncePerState`), screens in
`setup/`, `golive/`, `overview/` and `review/`, note text in `notes/`, the Demo in
`NetworkAgentDemoControls.tsx`. Phase 01 adds every new state field at once, so later phases in
parallel worktrees don't collide in `types.ts`.

**Tech Stack:** React 18, Vite, TypeScript, Vitest with Testing Library, as the repo has them.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` ("the spec"), which adds
to `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` ("revision 2"). Where the
spec is silent, revision 2 holds; where they disagree, the spec wins. Mockups (reference only):
`docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-mockups/`.
**Branch:** `network-agent-deployment`. **Progress:** `2026-11-13-network-agent-r2-gaps.progress.md`
(read first when resuming). **Scratch folder:** `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/`.

## When this runs

1. Revision 2's remaining lanes are merged first, in its order: 06b → 08a → 08b T2 → 08c → 09
   (`2026-11-04-network-agent-r2.progress.md`, "Where things are now" and the last branch table).
2. Then these phases, 01 to 11, in the order and lanes below, except 11's Task 4.
3. Then revision 2's phase 11 (its Demo and notes audits cover these additions too) and its end
   steps (click-through, PR description, cleanup, hand-over).
4. Last, 11's Task 4: this project's cleanup.

**Drift check.** These plans were written on 2026-11-13, before step 1 was done, from the code then
and from revision 2's plans for what wasn't built yet. Before each phase, the controller's pre-flight
scan checks every path, name and signature the phase uses against the merged code, and rules on
any drift in the ledger (the spec is the authority; a renamed file or function is followed, not
recreated).

## Global Constraints

- Notes follow revision 2 §4: *What happens*, *Backend*, and an *Open question* where needed;
  behaviour notes yellow, engineering notes blue with *Today* and *Must get right*. Notes state the
  need, never alternative engineering designs.
- Tables and screens fit with notes on at 1280 and 1366 pixels wide (revision 2's width rules).
- Every machine is 1 vCPU / 1 GB. One machine takes ~875 SNMP devices, ~8,750 ping-only devices,
  ~1,700 flow records a second or ~1,700 syslog messages a second, at 85% fill. Capacity alerts at 90%.
- Roles are given in the order SNMP polling, ping only, flow, syslog, failover. A machine set up for
  a cluster only polls its clusters: never ping only, flow, syslog or failover.
- Addresses: flow `10.20.0.21 UDP 9995`, syslog `10.20.0.22 UDP 514`, traps `10.20.0.23 UDP 162`.
- Data regions, in this order: US, US FedRAMP, EU, JP. None is preselected.
- The cluster parameter is `-e NR_CLUSTERS=<id>` or `-e NR_CLUSTERS=<id>,<id>`; the proxy line is
  `-e HTTPS_PROXY=<address>`; a company registry pins the version the machines run, never `latest`.
  Versions follow the mock's constants (`AGENT_VERSION` 2.4.0 at install, `UPGRADE_VERSION` 2.4.1 for
  the upgrade, in `logic/upgrade.ts`); the spec's 2.4.1 and 2.5.0 come from its mockups and only
  illustrate (spec §12).
- Online or offline comes from ping. A device that still answers SNMP is never shown offline, and
  devices are never shown offline because one of the agent's own machines failed.
- A device is offline after the setup's number of missed pings in a row: one number for the whole
  setup, 1 to 10, 3 by default, in simple and advanced alike. Ping goes out once a minute by default.
- A ping-only device is the device's one entity; nothing in the mock or its notes gives it another.
- Every automatic recovery (failover, a credential switch) keeps monitoring going and raises an alert.
- A simple setup shows no clusters, no company registry, no profile customizing and no polling
  overrides per profile, not even folded away. Everything else is in both.
- Exact copy in quotes in the spec is used verbatim; wording the spec leaves to the builder follows
  the nearby revision 2 screens.
- No push, PR or merge; never work on git `main`. Commits end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Each phase ends with `npm test` and `npm run build` (which type-checks) clean, a look at its
  screens in the running app, a commit and a progress update.

## Review Focus

1. **A save from before these additions** (no `mode`, region `'US'`, a profile with Ping off, no
   clusters, traps, ping-only lists, device events, `ping` role or offline count) loads as an
   advanced setup with its region kept, Ping on everywhere, the offline count at 3 and every new
   field at its default. Tests in 01 T1, 01 T4, 01 T5, 01 T10 and 05 T1.
2. **Clusters typed as single IPs or dash ranges** (`10.20.0.5`, `10.20.0.5-10.20.0.9`) overlap a
   CIDR cluster that covers them, and each other, exactly as CIDRs do. Test in 01 T7.
3. **Switching back to simple while something advanced is in use** is refused with the list of what
   to remove first; a Local profile made in another setup doesn't count. Test in 10 T1.
4. **SNMP off for every device with traps on:** step 2's traps question is off with its message,
   step 6 shows no trap address, and turning SNMP back on brings traps back with the answer kept.
   Tests in 03 T1 and 06 T6.
5. **A machine fails:** its devices show as unknown, never offline, until the failover machine has
   taken over, or, without one, until the replacement joins. Test in 07 T1.

## Phases

Each phase has its own plan, `2026-11-13-network-agent-r2-gaps-NN-<phase>.md`.

| # | Phase | Delivers | Depends on |
|---|---|---|---|
| 01 | Groundwork | Every new state field with its normalizer: setup mode, data region, proxy, registry, clusters, machines' clusters, traps, ping only, device events, the `ping` role, registry upgrades, the offline count; cluster helpers (ids, overlap, which cluster); each device's allowed and answered credential | revision 2 merged |
| 02 | Step 1 | Simple or advanced choice (the cards), four regions with none picked and no command until one is, the region locked once a machine connects, firewall rules per region, proxy, company registry with images, pinned version and its check; notes | 01 |
| 03 | Step 2 | Traps question (off when nothing is polled over SNMP), Clusters section (cards, ids, ranges, the setup's or its own credentials), overlap and Start discovery's reasons; notes | 01 |
| 04 | Discovery and step 4 | Discovery with each cluster's credentials, Answered to, the 542 devices that answer only ping, Ping only / SNMP again / Monitor with ping only, the new statuses; notes | 01 |
| 05 | Ping in polling and sizing | Ping always on, ping-only devices out of the SNMP machines, the Ping only role (~8,750 a machine) in the plan and the cards, the offline count in step 5 | 01 |
| 06 | Step 6 with clusters | Plan rows per cluster, cluster machines and their roles, devices shared and split among a cluster's machines, a command per cluster, cards by role and cluster, the trap address, the addresses to allow; Demo "Connect a cluster's machine"; notes | 04, 05 |
| 07 | Overview: status and alerts | Online or offline from ping, its problems and flags, unknown during failover, credential alerts, cluster alerts, the access-list problem, the Traps line and "Sent traps"; their Demo controls; notes, the online or offline note first | 06 |
| 08 | Registry upgrades, summary, history | Upgrades waiting for images, the image alert, their Demo controls; summary sections for the new settings; history for them | 02, 03 |
| 09 | Editing after go live | Clusters added, widened or removed, a machine whose clusters are gone, credentials edited, devices moved to ping only after go live | 06, 07, 08 |
| 10 | Simple and advanced | The choice's behaviour, what simple hides on every screen, switching both ways, Local profiles read-only in simple; notes | 02–09 |
| 11 | Sample and wrap-up | Acme's four clusters and their fill, the sample's ping and credential facts, counts in both setups; the project's cleanup | 10 |

**Order and lanes** (my calls). 01 runs alone in this checkout. Then 02, 03, 04 and 05 run in four
worktrees at once, since they change different files; their only shared file is
`notes/setupNotes.ts`, where each adds its own entries (merge conflicts there are kept-both). 08
runs beside 06 and 07 in a worktree. 09, 10 and 11 run in this checkout, one after another.
Worktrees go in `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/worktrees/` (the global
CLAUDE.md), each with its own `npm install`; each merges `network-agent-deployment` in before it
starts and is merged back, and removed, when its phase ends.

## Cross-phase decisions (mine, per the spec's §15; binding for every phase)

**State**, all added in 01:
- `type SetupMode = 'simple' | 'advanced'`; `NetworkAgentState.mode`. A new setup is `'simple'`. A save
  without `mode` loads as `'advanced'`, so nothing a customer set up before disappears.
- `type DataRegion = 'US' | 'US FedRAMP' | 'EU' | 'JP'`; `DATA_REGIONS` in that order
  (`data/sampleData.ts`, replacing `REGIONS`); `InstallState.region: DataRegion | null`, `null`
  until picked. A saved region that's one of the four is kept; anything else loads as `null`.
  `regionLocked(s)` (`logic/install.ts`) is true once `s.machines.length > 0`, failed or not.
- `InstallState.proxy: string`, `''` for none, trimmed where it's used.
- `interface ImageRegistry { source: 'new-relic' | 'company'; address: string }`;
  `InstallState.registry`, default `{ source: 'new-relic', address: '' }`.
- `interface Cluster { id: string; name: string; targetsText: string; credentials: 'setup' | 'own';
  ownCredentials: SnmpCredential[]; nextCredentialSeq: number }`; `MonitorState.clusters`, default
  `[]`. Own credential ids are `` `${cluster.id}-cred-${n}` ``.
- `Machine.clusters: string[]`: the cluster ids of the machine's `NR_CLUSTERS`, `[]` for none.
- `MonitorState.traps: boolean`, default `false`.
- `ReviewState.pingOnly: string[]`: device ids the customer moved to ping only, or chose to monitor
  with ping only among those that answer ping but not SNMP. Default `[]`.
- `interface DeviceEventsState { offline: string[]; snmpStopped: string[]; pingBlocked: string[];
  credentialChanged: Record<string, 'switched' | 'none'>; refuseFailover: string[];
  traps: { today: number; unknownSenders: string[] } }`: what the Demo has made happen to devices.
  `NetworkAgentState.devices`, default empty lists, `{}` and `{ today: 0, unknownSenders: [] }`.
- `MachineRole = 'snmp' | 'ping' | 'flow' | 'syslog' | 'failover'`, `MACHINE_ROLES` in that order;
  `FleetState.roles.ping`, default `[]`; `ROLE_LABELS.ping = 'Ping only'`; container keys
  `ping-<slot>@<machine>`.
- `FleetState.grownClusters: string[]`: clusters the Demo's "Grow the small store clusters" has
  grown; their devices load four times as much, so their shared machine's capacity alert shows.
- `UpgradeState.imagesFound: number` (how many of the upgrade's two images are in the company's
  registry, 0 to 2; always 2 with New Relic's) and `UpgradeState.pullFailed: string | null` (the
  machine that can't get an image).
- `type MissedPings = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10`; `PollingState.offlineAfter:
  MissedPings`, how many missed pings in a row make a device offline, default `3`. A saved value
  that isn't one of them, or none, loads as `3`. In `logic/polling.ts`, beside revision 2's interval
  choices: `MISSED_PINGS_CHOICES` (1 to 10, built from a members record as `PING_CHOICES` is),
  `isMissedPings(v: unknown): v is MissedPings`, and `missedPingsWords(n)`: `1 missed ping`,
  `3 missed pings`.

**Helpers**, added in 01 (`logic/clusters.ts`, `logic/deviceCredentials.ts`):
- `clusterIdFor(name: string, taken: readonly string[]): string`: lowercase, every run of other
  characters a single hyphen, no hyphen at either end ("West stores" → `west-stores`); `-2`, `-3`…
  when taken; `cluster` when nothing is left.
- `clusterOverlaps(clusters: readonly Cluster[]): ClusterOverlap[]`, with
  `interface ClusterOverlap { clusterId: string; otherName: string; otherEntry: string }`: one per
  later cluster that overlaps an earlier one, naming the earlier one's first overlapping entry as
  typed. `overlapMessage(o)` is `` `Overlaps ${o.otherName} (${o.otherEntry}). Clusters can't overlap.` ``
- `clusterOfAddress(address: number, clusters: readonly Cluster[]): Cluster | null` and
  `deviceCluster(device: Device, s: NetworkAgentState): Cluster | null`.
- `allowedCredentials(device, s): { list: SnmpCredential[]; cluster: Cluster | null }`: the
  cluster's own complete credentials when it has its own, else the setup's complete ones, in order.
- `acceptsCredential(device: Device, c: SnmpCredential): boolean`: the sample's rule, below.
- `answeredTo(device, s): AnsweredTo | null`, with
  `interface AnsweredTo { credentialId: string; position: number; cluster: Cluster | null }`: the
  first allowed credential the device accepts, after any Demo change; `null` when none.
- `answeredToLabel(a: AnsweredTo, c: SnmpCredential): string`: `SNMPv3 user <user>` or
  `SNMPv2c community <position>`, after `<cluster name> · ` for a cluster's own list. A community
  string is never shown.

**Ping only.** A monitored device is ping only when it's in `review.pingOnly` or its profile has
SNMP off. Ping-only devices load the Ping only machines (`PING_PER_MACHINE =
Math.floor(COLLECTOR_LIMIT / PING_LOAD)`, 8,750) and nothing on the SNMP machines; ping beside SNMP
still adds nothing. In a cluster they count on the cluster's machines at `PING_LOAD` (spec §9).

**The sample's credential rule** (`acceptsCredential`). HQ01's routers, firewalls and switches
accept the SNMPv3 user `nr-poller`. HQ01's other devices, the lab and every store accept the SNMPv2c
community `acme-ro-7Rq2`. DC01 and DC02 accept the SNMPv3 users `nr-poller` and `dc-poller`. Stores
also accept the community `stores-ro-4Lp9`. A v2c credential matches by community string, a v3 one
by user name. So a simple setup with revision 2's two credentials still finds every device, and
Acme's clusters answer to their own lists.

**Fixed sample facts.**
- The 542 devices that answer ping but not SNMP are `dev-10229` to `dev-10770`, numbered in address
  order, each at a free address inside revision 2's sample ranges, with no hostname, vendor or model.
- `TX-DAL-DC01-FW1` and `TX-DAL-DC01-FW2` don't answer ping.
- The Demo's credential change makes `NY-NYC-HQ01-SW1` answer only the community (it switches) and
  `NY-NYC-HQ01-UPS1` answer nothing.
- Acme's clusters (phase 11): **Data center** `10.10.0.0/20` and `10.10.16.0/21`, its own SNMPv3
  user `dc-poller`, 2,280 devices; **Stores** `10.64.0.0/19`, its own community `stores-ro-4Lp9`,
  6,718 devices; **Stores north** `10.64.60.0/25` and **Stores south** `10.64.60.128/25`, the
  setup's credentials, 232 devices between them, sharing one machine. The head office and the lab
  are in no cluster.

## Rules for every task and subagent brief

Appended to every task brief, as in revision 2:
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
- Files you create that aren't committed (notes, logs, screenshots, backups) go in the scratch
  folder `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/`, never `/tmp`.
- The repo's conventions hold: theme tokens and inline styles, the shared UI primitives in
  `src/components/ui/`, tests beside the code with `beforeEach(() => localStorage.clear())`, pure
  logic in `logic/` with unit tests, normalizers that never throw, comments in the style of the
  file being edited. The customer-facing text names neither Kentik nor kTranslate (notes about
  today's setup may name kTranslate).
- Every task's requirements include the Global Constraints and Cross-phase decisions above.
