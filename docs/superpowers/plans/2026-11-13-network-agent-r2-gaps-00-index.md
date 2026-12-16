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

## Click path

The route through the additions that a presenter follows, and that revision 2's final click-through
walks in the running app (`/network-agent`). It is two passes, each from the Demo's Reset and each in
the order of the clicks. The simple pass covers every screen a simple setup has, then a second setup,
the Lab. The advanced pass adds what only an advanced setup has: clusters, the company's registry and
an SNMPv3 credential kept in a secret manager. Names of buttons and labels, and the counts, are the
app's as of 2026-12-16; where the app shows something else at the click-through, the app wins and the
difference goes in the progress file.

The click-through runs both passes at 1280 and 1366 pixels wide, with notes on and off; the path
doesn't repeat that for each step. Notes numbered on a screen ("note 5") are the ones with notes on.
Each pass starts the same way: Demo controls ▸, "Reset demo to empty", then "Reset" in the
confirmation. The panel stays open after a Reset, so close it with Demo controls before going on. A
Demo button that is off has nothing to do yet and turns on when its moment comes. The counts are for
the route as written: another pick, such as moving other devices to ping only, gives other counts.

### Simple pass

#### Step 1, Install

1. Click "Start setup". "Simple (recommended)" is picked. With no region picked, the firewall box
   says "Choose a data region to see the exact firewall rules.", the command box says "Choose a data
   region to see the command." and Continue is off ("Choose a data region first"). The Demo's
   "Connect the agent now" is off too, with the same reason under it.
2. Pick "EU" in Data region: the firewall rules appear for the EU endpoints (metric-api.eu.newrelic.com,
   insights-collector.eu01.nr-data.net, log-api.eu.newrelic.com and network-agent.service.eu.newrelic.com),
   then "Outbound TCP 443 to Docker Hub", "Outbound UDP 161 and ICMP echo (ping) to the devices" and
   "Inbound UDP 162 from the devices (traps)", with "Copy rules". The command appears and ends in
   `newrelic/network-agent:latest`.
3. Type `http://proxy.acme.com:3128` in "Send data through a proxy (optional)": each 443 rule now reads
   "through the proxy (http://proxy.acme.com:3128)" and the command gains
   `-e HTTPS_PROXY=http://proxy.acme.com:3128`.
4. With notes on, note 5, "Config from the control plane", is blue, the engineering note on the
   command. It says the agent already has a hook for the control plane (`-config_provider=new_relic`,
   a check every 20 minutes by default) and what the control plane must answer.
5. Demo: "Connect the agent now". The machine card reads "nyc-netagent-01 · 1 vCPU / 1 GB · Docker 26.1
   · Connected" with its preflight checks. When the checks end, Continue turns on. Click "Continue".

#### Step 2, What to monitor

1. Demo: "Fill in Acme Retail's ranges and credentials". Step 2 shows three ranges (10.10.0.0/16,
   10.64.0.0/16, 10.200.0.0/16), "Never scan (optional)" holding 10.10.30.0/24, and "196,352 IPs to
   scan · Discovery ≈1 h 30 min" with "Never scan skips 256 IPs". Both credentials (an SNMPv2c community
   and the SNMPv3 user nr-poller) say "Kept in New Relic". Flow and syslog are on ("Yes", 12,000 records
   and 3,000 messages a second). There is no "Exclude IP ranges" box and no question about traps: they
   are always received. A simple setup has no Clusters section and no "In your secret manager" choice
   on its credentials.
2. Click "Start discovery".

#### Step 3, Discover

1. While it runs: "Discovering 3 ranges · split across 4 containers to finish faster", a time left (about
   1 h 25 min early on), and the devices found so far by model, a count that rises as the scan runs.
2. Demo: "Skip discovery to the end". The banner reads "Discovery finished: 10,698 devices found ·
   10,156 answer SNMP · 542 answer ping only. 3 device models are getting profiles drafted
   automatically", with "Continue to Exclude devices". Under it 10.200.0.0/16 "didn't answer from
   nyc-netagent-01. It looks like a separate network. Install an agent inside it." with the command.
3. The table "Model / Profile / Devices" (headed "Found 10,156 devices") lists the three models with no
   profile first, each "No profile · drafting one from an SNMP walk": RUCKUS ICX 8200-48PF (48
   devices), Northlink LTE-200 (30) and Voltrix PDU-24 (40). Then two rows "Identity not resolved ·
   sysObjectID 0.0" and "Identity not resolved · sysObjectID 1.3.6.1.4.1.8072.3.2.10", each "No profile
   can be built · 3 devices". Expand both: each says "We couldn't identify these devices, so we can't
   build a profile for them. Send the snmpwalk output to your Account Executive along with the device
   Vendor, Model, and MIBs for help creating a profile." and lists its devices with "View snmpwalk
   output": NJ-SEC-DC02-ENV1 to ENV3 (10.10.19.200 to .202, data center 2) under 0.0 and
   NY-NYC-HQ01-APPL1 to APPL3 (10.10.27.200 to .202, the HQ's Linux appliances) under the Net-SNMP
   one. Click "View snmpwalk output" on ENV1: a window shows its sysDescr (empty), sysObjectID 0.0,
   sysName and two ifDescr lines. Close it with "✕".
4. Expand "Poly VVX 450": three devices and "+ 5,027 more" (5,030 in all).
5. Expand RUCKUS ICX 8200-48PF: three devices, "+ 45 more" and "View drafted profile". Click it.
6. "Drafted profile: RUCKUS ICX 8200-48PF" reads "From an SNMP walk of FL-TPA-STR173-SW2
   (10.64.21.14)", "Found in the walk: 9 MIBs · 110 metrics · 31 tags", "In use now · Local · 48 devices
   polled with it" and the pull request "Raised automatically · public profile library · #482 · In
   review", with Drafted, In use and Pull request raised ticked and Merged not yet. There is "View
   pull request" and no "Edit in profile builder": a simple setup has none. Click "← Back to Discover".
7. Click "Continue to Exclude devices" in the finish banner.

#### Step 4, Exclude devices

1. The counts read "Discovery found 10,698 devices · 10,156 answer SNMP · 542 answer ping only" and
   "10,150 to monitor · 548 excluded": the 542 that answer only ping and the 6 devices step 3 couldn't
   identify all read Excluded. There is no "Also excluded" line: step 2's exclusion is now in Never scan.
2. Demo: "Add Acme Retail's exclusion rules" adds "Hostname contains printer · removes 38 devices" and
   "MAC vendor Axis Communications · removes 242 devices": "9,870 to monitor · 828 excluded".
3. On the printer rule click "Edit", change the text to `label` and "Save": it removes 0 devices
   and 9,908 are monitored (790 excluded). Click "Remove" on it, then add it back: Rule type "Hostname
   contains", `printer`, "Add rule". It comes back after the Axis rule, removing 38, with 9,870 again.
4. The table has the columns Hostname, IP, Vendor, Model, Answered to and Status, and Status is
   "Monitored" or "Excluded". Show "Monitored by more than one agent (2)": NJ-SEC-DC02-RTR1 and
   NJ-SEC-DC02-RTR2 (10.10.16.1 and 10.10.16.2, Cisco ASR 1001-X) read "Monitored" in amber, and the
   line above the rules says "2 devices are also monitored by another agent · their data is sent once
   by each". "Also monitored by an agent outside your setups" shows only when the pointer rests on the
   status.
5. The "Answered to" column names the credential each device answered to: "SNMPv3 user nr-poller"
   on the HQ routers, "SNMPv2c community 1" on the HQ PDUs.
6. Ping only on some PDUs: type `10.10.24.141-10.10.24.160` in "Select by range" and press "Select"
   ("Selected 20 monitored devices in 10.10.24.141-10.10.24.160", NY-NYC-HQ01-PDU1 to PDU20, Raritan
   PX3-5190R), then "Ping only 20 selected". The counts read "9,870 to monitor · 828 excluded · 20 ping
   only".
7. Show "Answer only ping (542)": each row reads "Answers ping, not SNMP", status "Excluded", with
   "Monitor with ping only". Press it on the first row: status "Monitored" with "Don't monitor" ("Ping
   only · added by you" shows on hover). The counts read "9,871 to monitor · 827 excluded · 21 ping
   only". The other 541 can be ticked a page of 50 at a time and moved with "Ping only N selected"; the
   sample's 10,412 monitored and a Ping only row of 600 (all 542, plus 58 PDUs) are pinned by tests,
   not clicked.
8. Show "Excluded (827)" and type `APPL` in "Search devices": NY-NYC-HQ01-APPL1 to APPL3 (10.10.27.200
   to .202) read "Excluded" with no button, and so do NJ-SEC-DC02-ENV1 to ENV3 (search `ENV`): the
   devices step 3 couldn't identify can't be monitored or included. A device a rule removed, such as
   printer-hq-01, reads "Excluded" with "Include". Why each is excluded shows on hover. Clear the search
   and set Show back to "All".
9. Click "Continue".

#### Step 5, Review and customize

1. Under "How every device is monitored", Ping says "Ping is always on, since it decides whether a
   device is online or offline." (no switch). "A device is offline after" 3 missed pings, with "About
   3 min with Ping every 1 min. One answered ping brings it back online." Pick 5 missed pings: the
   hint follows, "About 5 min with Ping every 1 min. One answered ping brings it back online." Put it
   back to 3.
2. In the profile table the three drafts are type "Local", "drafted for you from an SNMP walk · proposed
   to New Relic's library", each with "View drafted profile". Open one and come back with "← Back to
   Review and customize". A simple setup has no "Customize" on any profile.
3. Click "Continue".

#### Step 6, Go live

1. "Provision 24 machines · 1 vCPU / 1 GB each": SNMP polling 9,850 devices on 12 machines, Ping only 21
   devices (about 8,750 to a machine) on 1, Flow 12,000 records a second on 8, Syslog 3,000 messages a
   second on 2, Failover on 1.
2. Demo: "Add every machine the plan needs" (about a minute) until "Machines · 24 of 24 connected":
   `-01` to `-12` poll SNMP, `-13` is Ping only, `-14` to `-21` take flow, `-22` and `-23` syslog and
   `-24` is the failover machine (all `nyc-netagent-NN`). `-01`'s card reads "Also holds the trap
   address".
3. The flow card reads "8 machines · ~1,500 records a second each" with "10.20.0.31 to 10.20.0.38 UDP
   9995", and under it each machine at its own address, with Copy (10.20.0.31 on `-14`, 10.20.0.32 on
   `-15`, and so on). The syslog card has 10.20.0.41 and 10.20.0.42 UDP 514 (`-22`, `-23`). The diagrams
   above them draw the same machines. With notes on, the engineering note "An address per flow and
   syslog machine" sits on these cards: what kTranslate customers do today, what the plan does, and
   what is still open.
4. The trap address reads "10.20.0.23 UDP 162" on `nyc-netagent-01`, with "Copy 10.20.0.23". "Addresses
   your devices must allow" lists "All devices" with 10.21.0.1 to 10.21.0.24 and "Copy addresses for
   all devices".
5. Click "Start monitoring (9,871 devices)". Each machine reads "Starting…" and, after a few seconds,
   "Running · first data received", and the page says "Monitoring has started. Machines that join later
   start on their own." with "Go to the network dashboard" and "Back to setup summary".

#### The Overview and the Profiles page

1. Open Network Agent, Overview. The devices line reads "9,871 devices · 9,871 online · 0 offline ·
   online or offline comes from ping, offline after 3 missed pings in a row", then "Traps · 0 today,
   each tied to its device". Two problems are there from the start: "6 devices in 10.64.21.0/26 aren't
   answering polls." and "TX-DAL-DC01-FW1 and TX-DAL-DC01-FW2 don't answer ping, so their status comes
   from their SNMP data until you allow ping from your machines." with "See them". In the machine
   table `nyc-netagent-01`'s role reads "SNMP polling · holds 10.20.0.23 UDP 162".
2. Demo: "Take some devices offline". The line reads "9,839 online · 32 offline" and the problem
   "32 devices are offline: they missed 3 pings in a row." has "See them". Open Profiles, set "A device
   is offline after" to 5 missed pings (it applies at once), and back on the Overview the line and the
   problem say 5. Set it back to 3.
3. Demo: "Stop SNMP on a device that still answers ping": "1 device is online but stopped answering
   SNMP, so its metrics stopped." Demo: "Change a credential on the devices": "NY-NYC-HQ01-SW1 stopped
   answering to SNMPv3 user nr-poller. It answers to SNMPv2c community 1, which polling now uses." and
   "NY-NYC-HQ01-UPS1 no longer answers to any of the setup's credentials." with "Edit credentials" (the
   same sentence is also listed again as a "Device or network issue" below).
   Demo: "Send traps": "Traps · 1,204 today, each tied to its device · 4 devices sent traps but aren't
   monitored · Review".
4. Demo: pick `nyc-netagent-14` in "Machine to fail" and press "Fail". The alert reads "nyc-netagent-14
   stopped responding. nyc-netagent-24 took over its flow processing (1,500 records a second) and its
   flow address 10.20.0.31, restored from your saved setup (version 9, saved today). No re-discovery
   needed." The failover machine takes the address, so no device is re-pointed. Press "Replace
   machine": "Replacing nyc-netagent-14. Run this command on the new machine: it joins as the new
   failover machine." with the command, and a few seconds later the alert reads "Restored from your
   saved setup (version 9, saved today). No re-discovery needed." The machine put back takes the
   failover role, so the next failure is covered by it and not by `-24`.
5. Pick `nyc-netagent-03`, a polling machine, and "Fail". The alert reads "nyc-netagent-03 stopped
   responding. nyc-netagent-14 took over its SNMP polling (860 devices), restored from your saved setup
   (version 10, saved today). No re-discovery needed." and "Their online or offline status was unknown
   until nyc-netagent-14 took over": the devices line never shows them offline.
   To see the unknown count itself, fail `-03` while `-24` still stands in for `-14` (skip the first
   "Replace machine"): the line reads "8,979 online · 32 offline · 860 unknown", the 860 never counted
   offline, and the alert "Its SNMP polling (860 devices) waits for a replacement" stays until
   "Replace machine".
6. Demo: "Raise flow volume" (flow 12,000 to 15,000 records a second). The alert reads "Flow is at 94%
   of what its 8 machines take", names the machines over what one takes, and says "Point some of their
   devices at the machine you add, once it connects." with an "Add a machine" button that shows the
   command ("Run this command on the new machine: it joins and takes on part of the flow processing.").
   The Demo panel has its own "Add a machine" too: press that one. `nyc-netagent-25` joins at 10.20.0.39
   UDP 9995, the flow card reads "9 machines · ~1,667 records a second each" and the alert goes.
7. Profiles: the table's draft rows have "View drafted profile". Open the RUCKUS ICX 8200-48PF one
   ("← Back to profiles" returns). Demo: "Merge a draft profile's PR": the screen now reads "In use now ·
   Standard", the pull request "#482 · Merged" and "Merged: this profile is Standard now, and its local
   copy was removed."
8. Overview, "Edit setup" opens "Setup summary" ("Setup type: Simple", "Switch to advanced", the
   machines by role with their addresses, "What to monitor" with "Never scan: 10.10.30.0/24" and
   "Traps: on", "Excluded devices" (the same count as step 4, with the ping-only and unidentified
   parts named), "Polling: Ping every 1 min · offline after 3 missed pings in a row · SNMP every 1
   min"). The Overview's "Saved setup" lists the versions, newest first ("Version N · what changed ·
   when"), view-only.

#### A second setup, the Lab

1. Integrations, "+ Add integration", then the "Network Agent" tile under Agent Based Integrations.
   It opens step 1 of a new setup. Pick a region, press the Demo's "Connect the agent now", then
   "Continue".
2. Demo: "Fill in Acme Retail's ranges and credentials". Step 2 now has the Lab's two ranges,
   10.10.30.0/24 and 10.10.24.9-10.10.24.12 (4 IPs, "260 IPs to scan · Discovery ≈1 min"), flow and
   syslog off ("No"), and two amber lines, "10.10.30.0/24 overlaps Acme Retail – Production. Devices
   both setups monitor will show 'Monitored by more than one agent'." and the same for the second
   range. "Start discovery" stays on: the overlap warns, it doesn't block. Press it.
3. Discovery ends in under a minute: "Discovery finished: 68 devices found". "Continue to Exclude
   devices": "Discovery found 68 devices · 68 answer SNMP · 0 answer ping only", "68 to monitor · 0
   excluded" and "4 devices are also monitored by another agent". Show "Monitored by more than one agent
   (4)": NY-NYC-HQ01-SW1 to SW4 (10.10.24.9 to 10.10.24.12) read "Monitored" in amber, and "Also
   monitored by Acme Retail – Production" shows on hover.
4. Pick "Acme Retail – Production" in the Setup list at the top and open its Overview. The section
   "Devices more than one agent monitors" says "6 devices are also monitored by another agent · their
   data is sent once by each" with "See them" ("Hide them" once open). The table (Device, IP, Also
   monitored by) lists NY-NYC-HQ01-SW1 to SW4 as "Acme Retail – Lab" and NJ-SEC-DC02-RTR1 and RTR2 as
   "An agent outside your setups".
5. Pick "Acme Retail – Lab" in the Setup list and press "Resume setup" (it opens step 4). "Continue"
   twice reaches step 6: "Provision 2 machines · 1 vCPU / 1 GB each" (SNMP polling 68 devices on 1,
   Failover on 1), the trap address "10.20.1.23 UDP 162" on `lab-netagent-01` (whose card reads "Also
   holds the trap address") and "Start monitoring (68 devices)".

### Advanced pass

The pass starts from the Demo's Reset (or with every setup deleted), so its setup is `setup-1`, and it
is switched to advanced in step 1 before step 2's fill: the fill reads the setup's mode, and a fill on
a simple setup gives none of the four clusters.

#### Step 1, Install

1. Click "Start setup", then pick "Advanced". Step 1 gains "Where machines get the agent's images".
   Pick "Simple (recommended)": it is allowed, since nothing advanced is in use yet. Pick "Advanced"
   again.
2. Pick "US". Pick "Your company's registry" and type `artifactory.acme.com/netops-mirror` in Registry
   address. "Copy this image, version 2.4.0, into your registry first" lists "Network Agent 2.4.0" with
   "Copy the list", and the command ends in `artifactory.acme.com/netops-mirror/network-agent:2.4.0`. In
   the firewall rules "Outbound TCP 443 to Docker Hub" gives way to "Outbound TCP 443 to
   artifactory.acme.com".
3. Demo: "Connect the agent now", then "Continue".

#### Step 2, What to monitor

1. Demo: "Fill in Acme Retail's ranges and credentials". The three ranges now read "196,270 IPs to scan"
   with "Never scan skips 256 IPs": the line counts only the setup's own Never scan list
   (10.10.30.0/24), and the total also leaves out Data center's own Never scan. Credential 1, the
   SNMPv2c community, says "Kept in New Relic". Credential 2, the SNMPv3 user, shows "AWS Secrets
   Manager · snmp/acme-retail-v3" with the choice "Kept in New Relic" or "In your secret manager"
   (picked), the manager list (AWS Secrets Manager, Azure Key Vault, GCP Secret Manager) and "Secret
   name", and the line "Every machine's install command now includes this cloud's access settings, to
   fill in on the machine." Flow and syslog are on (traps need no question). "Clusters (optional)" lists
   four lines: "Data center ·
   10.10.0.0/20 + 1 more · own credentials, flow and syslog", "Stores · 10.64.0.0/19 · own credentials",
   "Stores north · 10.64.60.0/25 · the setup's credentials" and "Stores south · 10.64.60.128/25 · the
   setup's credentials".
2. Open Data center from the Clusters list with its "Edit": the "What to monitor › Edit cluster" screen
   holds its two ranges (10.10.0.0/20, 10.10.16.0/21), Never scan `10.10.8.61-10.10.8.110` and
   `10.10.19.0/27` ("Never scan skips 82 IPs"; there is no IP exclusion box), its own credentials (user
   `dc-poller`, "Kept in New Relic"), flow on its own machines at 4,000 records a second and syslog at
   800 messages a second ("Part of the setup's expected volume, not added to it"). "Save cluster"
   returns to the list, and "Cancel" does too. "+ Add cluster" opens the same screen empty, with "Save
   cluster" off until the cluster has a name ("Enter a name.").
3. Open Data center again and set its flow to `13,000`: "Clusters keep 13,000 flow records a second,
   more than the 12,000 expected in all." shows on the screen and, once saved, under the list. Set it
   back to `4,000`: the message goes.
4. Open Stores north and change its range to `10.64.10.0/25`: "Overlaps Stores (10.64.0.0/19). Clusters
   can't overlap." On the list the line carries the message, step 2 says "Clusters can't overlap. Fix
   the cluster marked in Clusters." and "Start discovery" is off. Put the range back to `10.64.60.0/25`.
5. Click "Back" to step 1. Pick "Simple (recommended)": it is refused, and the line under the choices
   reads "Remove the 4 clusters and the company registry first. Keep every SNMPv3 credential in New
   Relic first." Nothing changes.
6. Step 1 now shows the command with `-e AWS_ACCESS_KEY_ID=$YOUR_AWS_ACCESS_KEY_ID`,
   `-e AWS_SECRET_ACCESS_KEY=$YOUR_AWS_SECRET_ACCESS_KEY` and `-e AWS_REGION=$YOUR_AWS_REGION`, the rule
   "Outbound TCP 443 to secretsmanager.<your AWS region>.amazonaws.com (AWS Secrets Manager)" and the
   inbound rules for traps, flow and syslog (UDP 162, 9995, 514). The machine installed earlier is
   listed: "Run the install command again on nyc-netagent-01. It was installed before the command had
   your secret manager's access settings." with "Copy the command". Click "Continue", then "Start
   discovery".

#### Steps 3 to 5

1. Demo: "Skip discovery to the end": "Discovery finished: 10,616 devices found · 10,074 answer SNMP ·
   542 answer ping only". Data center's Never scan keeps 82 devices from being scanned, so 10,074 answer
   SNMP here and not 10,156. Step 3 lists the same two "Identity not resolved" rows as the simple pass.
   Click "Continue to Exclude devices".
2. Step 4: "10,068 to monitor · 548 excluded". Demo: "Add Acme Retail's exclusion rules": "9,788 to
   monitor · 828 excluded" (printer first, then Axis). There is no "Also excluded" line. The table has
   a "Cluster" column ("–" for the HQ devices) and its "Answered to" reads "SNMPv3 secret
   snmp/acme-retail-v3".
3. Step 5 as in the simple pass, except that the standard profiles have "Customize" and every profile a
   "Ping" and an "SNMP" list ("Default"); the three drafts have "View drafted profile" and "Edit". Click
   "Customize" on "Poly VVX phones": the SNMP profile editor opens, headed "Poly VVX 450 · walk from
   TX-DAL-STR405-PH1 (10.64.0.3)", with "Save to your account". Save it with no change: the profile's
   metric count and the plan's machines stay as they were. Open a draft's "View drafted profile" (from
   step 3 or step 5): here the screen has "Edit in profile builder" beside "View pull request".

#### Step 6, Go live

1. "Provision 26 machines": SNMP polling for Data center 2,198 devices on 3, Stores 6,718 on 8, Stores
   north 116 on 1, Stores south 116 on 1, devices in no cluster 640 on 1; Flow for Data center 4,000
   records a second on 3 and for other devices 8,000 on 5; Syslog for Data center 800 messages a second
   on 1 and for other devices 2,200 on 2; Failover 1.
2. The commands: "Run this on each machine for devices in no cluster", then "Machines for clusters"
   with one command for each cluster (`-e NR_CLUSTERS=data-center`, `stores`, `stores-north`,
   `stores-south`, each with the AWS placeholders) and, under the two small clusters, "Small enough to
   share a machine with another small cluster: name them together in one command, like -e
   NR_CLUSTERS=stores-north,stores-south." (under Stores south it names stores-south first)
3. The machine list has a row for each: "SNMP polling · Data center · 0 of 3", "Flow · Data center · 0 of
   3" and "Syslog · Data center · 0 of 1", the flow and syslog ones with "Point Data center's devices
   here" over their cards, next to the setup's own rows.
4. Demo: "Connect a cluster's machine", with Data center picked in Cluster, seven times. The first
   three join as its SNMP polling machines (`-02` to `-04`, "For Data center"); `-02` holds Data
   center's trap address ("Also holds Data center's trap address" on its card), "Point Data center's
   SNMP traps here (UDP 162)": "10.30.1.23 UDP 162 on nyc-netagent-02". The next three are its flow
   machines (`-05` to `-07`, 1,333 records a second, 10.30.1.31 to 10.30.1.33 UDP 9995) and the seventh its syslog machine (`-08`, 800 messages a second,
   10.30.1.41 UDP 514).
5. Pick Stores, press the button once (`-09`), then pick "Stores north + Stores south" and press it once
   (`-10`, "For Stores north and Stores south"). The list header reads "… connected · Stores north and
   Stores south share a machine" and their plan row reads "1, shared".
6. Demo: "Add every machine the plan needs". It ends at "Machines · 25 of 26 connected": one machine
   serves both small clusters, and the plan still says 26. The setup's own machines are `-01` (traps
   10.20.0.23), flow `-11` to `-15` at 10.20.0.31 to 10.20.0.35, syslog `-16` and `-17` at 10.20.0.41
   and 10.20.0.42, the failover machine `-18` and Stores' other seven polling machines `-19` to `-25`.
   Click "Start monitoring (9,788 devices)".

#### The Overview

1. The Machines table names each machine's cluster under its name ("nyc-netagent-02 / Data center")
   and each role's address (`-02` holds 10.30.1.23 UDP 162, `-05` to `-07` hold 10.30.1.31 to .33, `-08`
   holds 10.30.1.41). The "Flow and syslog" section draws the setup's flow and syslog and then "How
   Data center's flow reaches New Relic" and its syslog. The alert from step 1 is still listed ("Run
   the install command again on nyc-netagent-01."), next to the two problems every Overview starts
   with (6 devices in 10.64.21.0/26 not answering polls; TX-DAL-DC01-FW1 and FW2 not answering ping).
   Demo: "Run the command again on the listed machines" clears the alert.
2. Demo: "Grow the small store clusters": "Stores north and Stores south need more than this machine
   takes. Set up another machine for one of them." with "Add a machine".
3. Demo: pick `nyc-netagent-05`, one of Data center's flow machines, in "Machine to fail" and press
   "Fail". The alert reads "Data center's machine nyc-netagent-05 is down. The failover machine is
   standing in and took over its flow address 10.30.1.31. Bring nyc-netagent-05 back, or set up another
   machine for Data center." with Data center's command (`-e NR_CLUSTERS=data-center`) and "Replace
   machine". Press "Replace machine": "Replacing nyc-netagent-05. Run this command on the new machine"
   with the command, and a few seconds later "Restored from your saved setup (version 7, saved 2 days
   ago). No re-discovery needed."
4. Demo: "Make some devices refuse the failover machine": "12 devices in Data center don't accept SNMP
   from the failover machine (10.21.0.18). Add it to their access lists, or they go unpolled while it
   stands in." with "See them".
5. Demo: "Release a version that isn't in the company's registry yet": "Version 2.4.1 is available. Copy
   its image into artifactory.acme.com/netops-mirror, then start the upgrade." and "nyc-netagent-18
   stands in for each machine while it upgrades." with "Copy the list" and "Upgrade all" (about ten
   seconds after the release; the walk didn't catch the waiting state before them). Press "Upgrade all"
   ("Upgrading to 2.4.1…"), then Demo: "Make a machine fail to get an image": "nyc-netagent-01 can't get
   Network Agent 2.4.1 from your registry. Check that the image is there and that this machine can
   sign in to the registry." with "Try again".
6. Demo: "A machine can't read a secret": the alert "nyc-netagent-01 can't read snmp/acme-retail-v3 from
   AWS Secrets Manager." says "48 of its devices answer to none of their other credentials: SNMP polling
   has stopped for them, and ping still shows whether they're online.", with "Edit credentials", and
   the problem list gains "Agent or machine issue" with the same headline.

#### After go live

1. Overview, "Edit setup", then "Edit" on What to monitor opens step 2 on the live setup. "+ Add cluster":
   name `Warehouse`, range `10.10.100.0/24`, "Save cluster". The list has its line and the buttons
   "Save changes" ("Applies at once, with no restarts. Adds the cluster Warehouse.") and "Discard
   changes". "Discard changes" shows only while there is something it would undo, and "Save changes" is
   off, with its reason, while any credential is unfinished (try "+ Add SNMPv3 user" with no user name,
   then remove that unfinished credential). Press "Save changes": the summary lists "To add a machine
   for Warehouse, run this command on it." and the plan stays at 26 machines.
2. Open step 2 again and "Remove" Warehouse before any machine joins for it: it goes at once, and
   Discard doesn't bring it back. (A cluster whose machines have joined can be removed too, but its
   machines stay set up for it, which is in the hand-over's known limits.)
3. On the summary, "Setup type: Advanced" has "Switch to simple", off, with the reason under it (the
   line reads "Remove the 4 clusters and the company registry first. Keep every SNMPv3 credential in
   New Relic first."). The pass doesn't try to clear it: machines joined for the four clusters stay
   set up for them, which is in the hand-over's known limits. The switch back was walked in the
   pass's steps 1 (allowed) and 2 (refused).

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
