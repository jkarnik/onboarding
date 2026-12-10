# Network Agent mocks, revision 2 additions — Index plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add clusters with their own credentials and machines, each device's remembered credential,
SNMP traps, ping only with online or offline from ping, step 1's region, firewall rules, proxy and
company registry, devices' access lists, and the simple and advanced setups to the revision 2 mocks.
Since 2026-12-09 (phases 12–16, and amendments to 01–11): an address of its own for each flow and
syslog machine, rules by MAC vendor or hostname made only in step 4, step 3's devices by model with
discovery split among containers and a screen for each drafted profile, a device monitored by more
than one setup with a warning, SNMPv3 credentials read from the customer's secret manager, step 1's
note on the agent's control-plane hook, and clusters that keep their own flow, syslog, Never scan
list and IP exclusions, added on a screen of their own.

**Architecture:** The same layers revision 2 uses: state in `types.ts` with a normalizer per slice
(`data/normalize*.ts`), pure logic in `logic/` (memoized per state with `oncePerState`), screens in
`setup/`, `golive/`, `overview/` and `review/`, note text in `notes/`, the Demo in
`NetworkAgentDemoControls.tsx`. Phase 01 adds every new state field at once, so later phases in
parallel worktrees don't collide in `types.ts`.

**Tech Stack:** React 18, Vite, TypeScript, Vitest with Testing Library, as the repo has them.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` ("the spec"), which adds
to `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` ("revision 2"). Where the
spec is silent, revision 2 holds; where they disagree, the spec wins. Mockups (reference only):
`docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-mockups/`. The "Updated 2026-11-30" and
"Updated 2026-12-09" notes at the top of both specs list the later design changes, which phases 12–16
and the amendments of 2026-12-09 build; the wireframes they cite are in
`docs/network-agent-onboarding/wireframes/` (the `.svg` files read as text). Where a mockup predates
those notes, the notes and the sections they name win.
**Branch:** `network-agent-deployment`. **Progress:** `2026-11-13-network-agent-r2-gaps.progress.md`
(read first when resuming). **Scratch folder:** `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/`.

## When this runs

1. Revision 2's remaining lanes are merged first, in its order: 06b → 08a → 08b T2 → 08c → 09
   (`2026-11-04-network-agent-r2.progress.md`, "Where things are now" and the last branch table).
   Two of the new phases run inside those lanes, because the screens they change are being finished
   there (my call, 2026-12-09): **12** on 08a's branch (`network-agent-r2-fleet`, worktree `nm`)
   after 08a Task 13 and before Task 7, so 08a's Overview tasks build on an address per machine;
   **15** on 09's branch (`network-agent-r2-setups`, worktree `notes`) after 09 Tasks 6–7 and before
   Task 12, so the Lab sample is built on devices more than one setup monitors. They merge with
   their lane. Their ledgers are their lane's (main's `.superpowers/sdd/` for 08a and 09). 15's
   Tasks 1–6 run at once; its Task 7 merges `network-agent-deployment` in once 08a, 08b T2 and 08c
   have landed there, its Task 8 (the Overview's list) follows, and 09 Task 12 follows that.
2. Beside those lanes, **13** and **14** run in worktrees of their own, branched from
   `network-agent-deployment`, as soon as their plans are written. Each merges
   `network-agent-deployment` in once 09 has landed, and lands before 01: 13, then 14.
3. Then 01 to 11 and 16, in the order and lanes below, except 11's Task 4.
4. Then revision 2's phase 11 (its Demo and notes audits cover these additions too) and its end
   steps (click-through, PR description, cleanup, hand-over).
5. Last, 11's Task 4: this project's cleanup.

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
  a cluster does only its clusters' work (see "A cluster's machines do only its work" below), never
  ping only or failover.
- **Addresses** (changed 2026-12-09, from revision 2's change of 2026-11-30): no address is shared.
  Each flow and syslog machine receives on its own address and nothing is forwarded between
  machines; the customer points each device at one of its role's machines. An address belongs to
  its slot, so the failover machine takes over a failed machine's address and no device is
  re-pointed; a machine added for growth gets the next slot's address. Every address is
  `10.20.<r>.<h>` for the setup's machines and `10.<30 + r>.<seq>.<h>` for a cluster's (`r` = the
  setup's number − 1, `seq` = the cluster's `seq`), with `h` = 23 for the trap address, 31 + i for
  flow slot i and 41 + i for syslog slot i (i from 0). Past a kind's tenth slot the setup's go on in a
  block per kind, `10.22.<r>.<i − 9>` for flow and `10.23.<r>.<i − 9>` for syslog; a cluster's at
  flow slot i ≥ 10 at `10.<30 + r>.<100 + seq>.<i − 9>` and syslog at `10.<30 + r>.<200 + seq>.<i − 9>`. No two ever match for any plan the mock
  can size below 264 machines of a kind (ruled 2026-12-09 after 12 T2's review). Ports: flow UDP 9995, syslog UDP 514, traps UDP 162.
  Acme as a simple setup: flow `10.20.0.31`–`.38` on `-13`–`-20` (the raised ninth `10.20.0.39`),
  syslog `10.20.0.41`–`.42` on `-21`–`-22`, traps `10.20.0.23`. A cluster that keeps flow or syslog
  has its own trap address; Data center's are `10.30.1.23` (traps), `10.30.1.31`–`.33` (flow) and
  `10.30.1.41` (syslog).
- **A device can be monitored by more than one setup** (revision 2 §7, 2026-11-23). Nothing blocks
  it: each setup monitors, counts and sizes for it, and it shows "Also monitored by <setup name>", or
  "Also monitored by an agent outside your setups". A machine still belongs to one setup.
- **Exclusions** (revision 2 §6, 2026-11-30): step 2 keeps only exclusions by IP (Never scan and
  Exclude IP ranges); rules by MAC vendor or hostname are made only in step 4, in simple and
  advanced alike. A cluster's own Never scan list and IP exclusions cover only its ranges and add to
  the setup's, which cover every range.
- **Discovery** splits the ranges among several containers on the connected machines while it runs,
  and they stop when it ends: the one exception to one container per machine (revision 2 §5 rule 1).
- **Secret managers** (revision 2 §6 step 2): advanced only. An SNMPv3 credential is "Kept in New
  Relic" (preselected) or "In your secret manager" (AWS Secrets Manager, Azure Key Vault or GCP
  Secret Manager); community strings are always kept in New Relic; one secret manager per setup;
  its access settings join every install command as placeholders filled in on the machine, except
  Azure's vault name and GCP's project ID, which come from step 2.
- **A cluster's machines do only its work:** its SNMP polling, its traps, and the flow and syslog it
  keeps on its own machines; they take their roles in the order SNMP polling, flow, syslog, never
  failover. Several clusters may share a machine for SNMP polling only.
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
6. **A flow machine fails** (Fail a machine `-13`): the failover machine `-23` takes over
   `10.20.0.31` and its share, no device is re-pointed, and the banner adds "…and its flow address
   10.20.0.31"; a machine added for growth (`-24` after Raise flow volume) gets `10.20.0.39`. Tests
   in 12.
7. **A save from before 2026-11-30** (rules of every kind made in step 2) loads with every rule
   kept: step 2 shows its IP exclusions, step 4 its MAC vendor and hostname rules. Test in 13.
8. **A device two setups monitor** is polled, counted and sized by both, shows "Also monitored by …"
   in each setup's step 4 and on each Overview, and is excluded or included in one setup without
   changing the other. Tests in 15.
9. **A credential in a secret manager** keeps no user name or passphrase in New Relic; the list shows
   "AWS Secrets Manager · snmp/acme-retail-v3"; every install command, clusters' included, carries
   the cloud's settings as placeholders; a simple setup never shows the choice, and switching back
   to simple is refused while one is in use. Tests in 16.
10. **A cluster's own flow or syslog**: its volumes come out of the setup's totals and are never
    counted twice; clusters' volumes adding up to more than the setup's keep Start discovery off with
    a message; its machines receive at the cluster's addresses, with a trap address of its own. Tests
    in 03, 05 and 06.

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
| 11 | Sample and wrap-up | Acme's four clusters and their fill, the sample's ping and credential facts, counts in both setups; the project's cleanup | 10, 16 |
| 12 | An address per flow and syslog machine | Revision 2's change of 2026-11-30 on the code already built: each flow and syslog machine's own address in the routing logic, step 6's diagrams, cards and plan rows, step 2's line, the takeover and the Overview's rows; the address moving to the failover machine; the notes | 08a T1–T6, T13 (runs in 08a's lane, before 08a T7) |
| 13 | Exclusion rules in step 4 | Step 2 keeps only IP exclusions, with its line pointing to step 4; step 4's rules by MAC vendor or hostname with Add rule, edit and remove, and the line for step 2's; the fill and the new "Add Acme Retail's exclusion rules"; the notes | revision 2 in main (own worktree; lands after 09) |
| 14 | Step 3 by model, and drafted profiles | Discovery split among containers and its progress line; the devices found by model, the finish banner; the drafted profile screen with its pull request, opened from step 3, step 5 and Profiles; the notes | revision 2 in main (own worktree; lands after 13) |
| 15 | Devices more than one setup monitors | Revision 2 §7 of 2026-11-23 on 09's built Tasks 9–11: both setups monitor a shared device, step 2's warning, step 4's "Also monitored by …", the Overview's list, devices an agent outside the setups polls, the notes | 09 T6–T7 (runs in 09's lane, before 09 T12) |
| 16 | SNMPv3 credentials in a secret manager | The choice per SNMPv3 credential (advanced), the list's "where it is" line, the cloud's settings in every command, machines that must run their command again, the firewall rule, the alert when a machine can't read the secret and its Demo control, the fill, summary and history, the switch-back rule, the notes | 10 |
**Amended on 2026-12-09** (each plan's header says what changed): 01 (cluster fields `seq`,
`neverScanText`, `excludeText`, flow and syslog of its own), 02 (step 1's engineering note on the
command), 03 (Add cluster on a screen of its own, its Never scan, IP exclusions, flow and syslog),
04 (discovery skips a cluster's Never scan, its IP exclusions apply), 05 (the setup's flow and
syslog machines sized for what clusters don't keep), 06 (flow and syslog rows, machines, cards and
addresses per cluster, a cluster's trap address, sharing for SNMP only), 07 (a cluster's address
that can't move to the failover machine; flow and syslog by machine), 08 (summary and history of a
cluster's new fields), 09 (a cluster's flow or syslog moved onto or off its machines after go
live), 10 (a cluster's new parts, and the drafted profile screen's Edit, hidden in simple), 11 (Data
center's flow, syslog, Never scan range and IP exclusion; the new sample facts; the click path).
Revision 2's 08a Tasks 7–9 and 09 Task 12 are amended too (their plans say how).

**Order and lanes** (my calls). 01 runs alone in this checkout. Then 02, 03, 04 and 05 run in four
worktrees at once, since they change different files; their only shared file is
`notes/setupNotes.ts`, where each adds its own entries (merge conflicts there are kept-both). 08
runs beside 06 and 07 in a worktree. 09, 10 and 11 run in this checkout, one after another.
Since 2026-12-09: 12 runs in 08a's lane and 15 in 09's (see When this runs); 13 and 14 run in
worktrees `p13` and `p14` beside revision 2's lanes and land, 13 then 14, after 09 and before 01;
16 runs in this checkout after 10 and before 11. Inside a phase, tasks the plan marks
"parallel with" run at the same time in side worktrees branched from the lane, merged back in
order. Every lane caps its test runs at `--minWorkers=1 --maxWorkers=2`.
Worktrees go in `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/worktrees/` (the global
CLAUDE.md), each with its own `npm install`; each merges `network-agent-deployment` in before it
starts and is merged back, and removed, when its phase ends.

## Cross-phase decisions (mine, per the spec's §15; binding for every phase)

**State**, all added in 01:
- `type SetupMode = 'simple' | 'advanced'`; `NetworkAgentState.mode`. A new setup is `'simple'`. A save
  without `mode` loads as `'advanced'`, so nothing a customer set up before disappears.
- `type DataRegion = 'US' | 'US FedRAMP' | 'EU' | 'JP'`; `DATA_REGIONS` in that order
  (`data/sampleData.ts`, replacing `REGIONS`); `InstallState.region: DataRegion | null`, `null`
  until picked. A saved region that's one of the four is kept; anything else loads as `null`,
  except in a save with machines, which loads as `'US'` (before there were four, the regions were US
  and EU with US the default; ruled at 01 Task 2's review, built in 01 Task 3).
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
- Data center also keeps its flow and syslog on its own machines: 4,000 of the 12,000 flow records
  and 800 of the 3,000 syslog messages a second, so the setup's machines take 8,000 and 2,200. Flow
  needs 5 + 3 machines and syslog 2 + 1. It has a Never scan range and an IP exclusion inside its
  ranges, which 11's plan picks (each with real sample devices, so the counts show).

## Cross-phase decisions added on 2026-12-09 (binding for every phase, the amended ones included)

**State, cluster fields** (added in 01 T4, amended):
- `Cluster.seq: number`: 1, 2, 3… in the order the setup's clusters were added, never reused;
  `MonitorState.nextClusterSeq: number`, default `1`. A saved cluster without a valid one gets the
  next free number in list order. It only builds the cluster's addresses.
- `Cluster.neverScanText: string` and `Cluster.excludeText: string`: the cluster's own Never scan
  and Exclude IP ranges, one CIDR, dash range or IP per line, as the setup's boxes take them;
  default `''`. They cover only the cluster's ranges and add to the setup's.
- `Cluster.flow: boolean`, `Cluster.flowRate: string`, `Cluster.syslog: boolean`,
  `Cluster.syslogRate: string`: whether the cluster keeps its flow or syslog on machines of its own,
  and its expected volume as typed, as `MonitorState` has them; default `false`, `''`. A kind the
  setup doesn't collect is never kept by a cluster, whatever is saved.
- Helpers (01 T8–T8c, amended): in `logic/clusters.ts`, `keptVolume(c: Cluster, kind: DataKind): number`
  (0 unless kept with a whole number above 0), `keptVolumeProblem(s): string | null` (the message
  when the clusters' volumes of a kind add up to more than the setup's) and `possessive(name)`; in
  `logic/sizing.ts` (not clusters.ts, which would make an import cycle), `volumeLeft(s, kind): number`
  (the setup's volume less the clusters' kept volumes, never below 0). `clustersInForce(s)` and
  `credentialsInForce(s)` read clusters and credentials as last saved once the first discovery is
  done; `SnapshotCluster` and `DiscoverySnapshot.clusters` keep each cluster in the snapshot, with its
  `seq` (01 T8b, T9; a snapshot cluster without a valid seq is dropped on load, so fixtures give one);
  after the first discovery, removing a credential, a cluster or a cluster's own credential acts at
  once, and Discard doesn't bring it back (01's phase end ruling);
  `DeviceExclusion` gains a cluster kind (04 T3b).

**Roles and addresses:**
- A cluster's flow and syslog machines are in `FleetState.roles.flow` and `.syslog` like the
  setup's; a machine's `clusters` say whose they are. Slots are counted per group (the setup's
  machines, or one cluster's), in the order the machines took the role, and each slot's address
  follows the Addresses constraint. No new role or state for them.
- `logic/routing.ts` (12): `AddressInfo` gains `kind` and `slot`; `addressIp(s, kind, slot,
  cluster = null)` builds the IP by the Addresses rule (`kind` `'flow' | 'syslog' | 'traps'`; the
  slot is ignored for traps); `addresses(s)` returns `{ flow: AddressInfo[]; syslog: AddressInfo[] }`,
  one per slot of the setup's machines, in slot order. 06 adds the setup's trap address and each
  cluster's addresses on top of these, never a second rule.
- The setup's trap address is held by its first SNMP polling machine in no cluster, else by the
  first SNMP polling machine of a cluster; a cluster's by its first SNMP polling machine (06).
- While the failover machine stands in for a cluster's machine, its place stays that cluster's until
  the cluster has a machine again; a cluster's machine its plan doesn't need holds no role (07, 06).
- Machines' own IPs (for the addresses devices must allow, 06 T7) are `10.21.<r>.<n>`, apart from
  the receiving addresses.
- `FleetState.otherNetwork` (07 T3c) marks a cluster whose network the failover machine can't reach;
  `removedClusters` records what a removed cluster kept (09 T2). Each phase's plan gives the shape.

**Names the other phases use** (each phase's plan pins the rest of its own):
- 13: the Demo control "Add Acme Retail's exclusion rules" (step 4); step 2's line "Rules by MAC
  vendor or hostname come in step 4, once devices are found."; step 4's "Also excluded: 64 devices
  in 10.10.30.0/24, set in step 2."
- 14: the progress line "Discovering 3 ranges · split across 4 containers to finish faster" for
  Acme; the drafted profile screen, whose Edit in profile builder 10 hides in simple.
- 15: "Also monitored by <setup name>" and "Also monitored by an agent outside your setups"; the
  Lab setup monitors 4 of Production's core switches (68 devices in all).
- 16: the fill marks Acme's SNMPv3 credential `nr-poller` as kept in AWS Secrets Manager as
  `snmp/acme-retail-v3` in an advanced setup; while a credential is kept in a secret manager, 16 adds
  "the secret manager" to 10's switch-back list of what to remove first.

## Click path, the part from 2026-12-09 (11 T3 folds it into the click path it writes)

- **Simple pass:** step 2 with only IP exclusions and the line pointing to step 4; step 3's split
  line, the devices by model, a model expanded ("+ N more"), View drafted profile on a model with no
  profile, the drafted profile screen (pull request #482 in review, no Edit in profile builder) and
  Back to step 3, the finish banner to step 4; in step 4 the Demo's "Add Acme Retail's exclusion
  rules" (printer 38, Axis Communications 242), one rule edited and removed and added back, the line
  for step 2's 64, and the 2 devices "Also monitored by an agent outside your setups"; step 5's draft
  row to the drafted profile screen and back; step 6's flow and syslog cards and diagrams, each
  machine at its own address, and the engineering note; on the Overview, Fail a machine `-13` (`-23`
  takes `10.20.0.31`), Raise flow volume (the alert names the machines over what one takes), Add a
  machine (`-24` at `10.20.0.39`); the Profiles page's draft row, then "Merge a draft profile's PR"
  and the screen saying which happened; a second setup, Lab, filled: step 2's overlap warning with
  Start discovery on, step 4's 4 core switches "Also monitored by Acme Retail – Production", and
  Production's Overview listing the devices more than one agent monitors.
- **Advanced pass:** the fill's SNMPv3 credential "In your secret manager" (AWS Secrets Manager ·
  snmp/acme-retail-v3), the line about the commands, step 1's command with the AWS placeholders and
  the secret manager's firewall rule, a machine installed earlier listed to run its command again;
  step 2's Add cluster screen for Data center (its own credentials, Never scan, IP exclusion, flow
  4,000 and syslog 800), Save cluster and its line in the Clusters list, then clusters' flow above
  the setup's and the message, fixed; step 6's Flow · Data center and Syslog · Data center rows and
  cards, "Point Data center's devices here", its trap address `10.30.1.23`; the drafted profile
  screen with Edit in profile builder; on the Overview, "A machine can't read a secret" and its
  alert, and a Data center flow machine failed with the failover machine taking its address.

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
- From phase 13 on, a test that needs the full sample (step 2's fill and step 4's two rules) builds it
  with 13's `filledSample` helper, never `fillSampleMonitor` alone (added 2026-12-09).
