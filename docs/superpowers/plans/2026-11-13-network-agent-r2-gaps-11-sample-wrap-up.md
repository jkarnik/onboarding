# Revision 2 additions, phase 11: Sample and wrap-up — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Acme Retail's sample shows everything in both setups: its fill gives an advanced setup
four clusters, the counts hold, the click path is written down for revision 2's final click-through,
and the project's scratch folders are cleaned up at the very end.

**Architecture:** `logic/monitor.ts` (`fillSampleMonitor`) and `data/sampleData.ts`; one test file
for the sample's numbers; the index plan and revision 2's kickoff prompt for the click path. Runs in
this checkout after 10; Task 4 runs last, after revision 2's end steps.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §12. **Index:**
`2026-11-13-network-agent-r2-gaps-00-index.md` (Fixed sample facts). Paths are under
`src/features/network-agent/` unless they start with `docs/` or `~`.

**Amended 2026-12-09:** the design changes of 2026-11-30 and 2026-12-09 (both specs' "Updated"
notes; additions spec §4 and §12, revision 2 spec §6, §7, §9 and §10). Task 1's fill gives Data
center its own flow (4,000 records a second) and syslog (800 messages a second), a Never scan range
and an IP exclusion inside its ranges, and every cluster its `seq`; step 2's fill keeps only the IP
exclusion in both setups (phase 13). Task 2 pins the sample's numbers in both setups with these:
the IP exclusion first and step 4's Demo control for the two rules, Data center's lists, flow
5 + 3 and syslog 2 + 1 machines, the machine count, each machine's address, and the Lab's 68
devices and the 2 devices polled from outside (phase 15). Task 3 folds the index's "Click path,
the part from 2026-12-09" into the click path it writes. Task 4 is unchanged.
The picks were checked against `buildInventory()` on 2026-12-09:
`10.10.8.61-10.10.8.110` holds exactly DC01's 50 UPS units (Vertiv Liebert GXT5-3000,
`TX-DAL-DC01-UPS1` to `-UPS50`) and `10.10.19.0/27` exactly 32 of DC02's Raritan PX3 PDUs
(`NJ-SEC-DC02-PDU278` to `-PDU309`). Neither has a free address, a flow or syslog sender, a draft
model's device, a scheduled discovery's device (those start at `10.10.19.93`) or one of the first
58 PDUs (the ones moved to ping only, up to `10.10.8.148`).
**From phase 16 (runs before 11):** keep the fill's secret mark (16 Task 4: Acme's SNMPv3 credential
kept in AWS Secrets Manager as `snmp/acme-retail-v3` in an advanced setup), and take the cut-off
machine's name and device count for the click path from the running app once clusters exist.
**From the 06 amendment:** read the trap addresses through `trapAddress` and `clusterTrapAddress`, not a
`TRAP_ADDRESS` constant; Data center's addresses are `10.30.1.23` (traps), `10.30.1.31`–`.33` (flow)
and `10.30.1.41` (syslog).
**From the 04 amendment:** step 4's line names where a cluster's exclusion is edited: "Also excluded: 96
devices in 10.10.30.0/24 and Data center's 10.10.19.0/27, set in step 2."

---

### Task 1: The fill gives an advanced setup Acme's four clusters (amended 2026-12-09)

**Files:**
- Modify: `data/sampleData.ts` (`SAMPLE_CLUSTERS`, and `DATA_CENTER_NEVER_SCAN`,
  `DATA_CENTER_EXCLUDE`), `logic/monitor.ts` (`fillSampleMonitor`)
- Test: `logic/monitor.test.ts`

**Interfaces:**
- Consumes (added 2026-12-09): the `Cluster` fields `seq`, `neverScanText`, `excludeText`, `flow`,
  `flowRate`, `syslog`, `syslogRate` and `MonitorState.nextClusterSeq` (phase 01, amended);
  `keptVolume` and `keptVolumeProblem` (`logic/clusters.ts`) and `volumeLeft` (`logic/sizing.ts`,
  where 01 Task 8c puts it); the fill as phases 13 and 16 leave it: step 2's IP exclusion only
  (`SAMPLE_IP_EXCLUSION`, `10.10.30.0/24`; the two rules come from step 4's Demo control "Add Acme
  Retail's exclusion rules", `addSampleExclusionRules` in `logic/exclusions.ts`), and, in an
  advanced setup, `nr-poller` kept in AWS Secrets Manager as `snmp/acme-retail-v3`. This task
  keeps both as they are.
- Produces: `DATA_CENTER_NEVER_SCAN = '10.10.8.61-10.10.8.110'` (DC01's 50 UPS units) and
  `DATA_CENTER_EXCLUDE = '10.10.19.0/27'` (32 of DC02's PDUs), each with a comment saying which
  devices it holds and why (a scan has rebooted those UPS cards before; facilities polls those PDUs
  with its own tool). `SAMPLE_CLUSTERS: readonly Cluster[]`, in this order (every cluster also has
  the fields of 2026-12-09, given after its `nextCredentialSeq`):
  `{ id: 'data-center', name: 'Data center', targetsText: '10.10.0.0/20\n10.10.16.0/21', credentials: 'own', ownCredentials: [{ id: 'data-center-cred-1', version: 'v3', user: 'dc-poller', authProtocol: 'SHA-256', authPassphrase: 'Acme-dc-auth-2026', privProtocol: 'AES-256', privPassphrase: 'Acme-dc-priv-2026' }], nextCredentialSeq: 2, seq: 1, neverScanText: DATA_CENTER_NEVER_SCAN, excludeText: DATA_CENTER_EXCLUDE, flow: true, flowRate: '4,000', syslog: true, syslogRate: '800' }`;
  `{ id: 'stores', name: 'Stores', targetsText: '10.64.0.0/19', credentials: 'own', ownCredentials: [{ id: 'stores-cred-1', version: 'v2c', community: 'stores-ro-4Lp9' }], nextCredentialSeq: 2, seq: 2, neverScanText: '', excludeText: '', flow: false, flowRate: '', syslog: false, syslogRate: '' }`;
  `{ id: 'stores-north', name: 'Stores north', targetsText: '10.64.60.0/25', credentials: 'setup', ownCredentials: [], nextCredentialSeq: 1, seq: 3, neverScanText: '', excludeText: '', flow: false, flowRate: '', syslog: false, syslogRate: '' }`;
  `{ id: 'stores-south', name: 'Stores south', targetsText: '10.64.60.128/25', credentials: 'setup', ownCredentials: [], nextCredentialSeq: 1, seq: 4, neverScanText: '', excludeText: '', flow: false, flowRate: '', syslog: false, syslogRate: '' }`.
  `fillSampleMonitor` turns traps on in both setups and, in an advanced one, also fills copies of
  `SAMPLE_CLUSTERS`, with `monitor.nextClusterSeq` past them (5; it never moves back, as the
  credential counter doesn't); in a simple one it fills revision 2's sample as phase 13 leaves it,
  the IP exclusion only. Data center's flow and syslog leave the setup's machines 8,000 records
  and 2,200 messages a second.

- [ ] **Step 1: Write the failing tests**

```ts
test('the fill turns traps on, and gives an advanced setup the four clusters', () => {
  const simple = fillSampleMonitor(startSetup(initialState()))
  expect([simple.monitor.traps, simple.monitor.clusters]).toEqual([true, []])
  const advanced = fillSampleMonitor(startSetup({ ...initialState(), mode: 'advanced' }))
  expect(advanced.monitor.clusters.map((c) => c.name)).toEqual(['Data center', 'Stores', 'Stores north', 'Stores south'])
  expect(clusterOverlaps(advanced.monitor.clusters)).toEqual([])
  expect(startDiscoveryProblem(advanced)).toBeNull()
})
// Added 2026-12-09
const filledAdvanced = () => fillSampleMonitor(startSetup({ ...initialState(), mode: 'advanced' }))
test('each cluster gets its seq, and the counter goes past them', () => {
  const s = filledAdvanced()
  expect([s.monitor.clusters.map((c) => c.seq), s.monitor.nextClusterSeq]).toEqual([[1, 2, 3, 4], 5])
})
test('Data center keeps its own flow, syslog, Never scan and IP exclusion; the others none', () => {
  const s = filledAdvanced()
  const [dc, ...rest] = s.monitor.clusters
  expect(dc).toMatchObject({ neverScanText: '10.10.8.61-10.10.8.110', excludeText: '10.10.19.0/27' })
  expect([keptVolume(dc, 'flow'), keptVolume(dc, 'syslog')]).toEqual([4000, 800])
  expect([volumeLeft(s, 'flow'), volumeLeft(s, 'syslog'), keptVolumeProblem(s)]).toEqual([8000, 2200, null])
  for (const c of rest) expect(c).toMatchObject({ neverScanText: '', excludeText: '', flow: false, syslog: false })
})
test("Data center's lists hold real devices, inside its ranges", () => {
  const within = (text: string) => buildInventory().filter((d) => inTargets(parseTargets(text).entries, ipToNumber(d.ip)!))
  expect(within(DATA_CENTER_NEVER_SCAN).map((d) => d.hostname))
    .toEqual(Array.from({ length: 50 }, (_, i) => `TX-DAL-DC01-UPS${i + 1}`))
  const pdus = within(DATA_CENTER_EXCLUDE)
  expect([pdus.length, pdus[0].hostname, pdus[31].hostname]).toEqual([32, 'NJ-SEC-DC02-PDU278', 'NJ-SEC-DC02-PDU309'])
  expect(pdus.every((d) => d.category === 'pdu' && d.profileId === 'raritan-px3')).toBe(true)
})
test('the simple fill takes no cluster seq', () => {
  const s = fillSampleMonitor(startSetup(initialState()))
  expect(s.monitor.nextClusterSeq).toBe(1)
})
```

  (`startDiscoveryProblem` stays null in the advanced fill, so neither the overlap check nor
  `keptVolumeProblem` objects; the IP-exclusion-only check is phase 13's own test of the fill, so
  this task only keeps it passing.)
- [ ] **Step 2: Run it:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/monitor.test.ts 2>&1 | tail -n 40` — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run it and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the sample's four clusters and traps, Data center's own flow, syslog and lists"`
  with the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` line.

### Task 2: The sample's numbers in both setups (amended 2026-12-09)

**Files:**
- Create: `logic/sampleAdditions.test.ts`
- Modify: whatever a failing case points at, when it's one file

**Interfaces:**
- Consumes (added 2026-12-09): `addSampleExclusionRules` (phase 13, `logic/exclusions.ts`),
  the Demo's "Add Acme Retail's exclusion rules", run on the real fill (not 13's test helper
  `filledSample`, which keeps the old three rules); phase 12's `addressIp` and `addresses`, and
  06's cluster addresses on top of them; 06's plan rows; phase 15's Lab sample
  (`LAB_TARGETS_TEXT`, with HQ01's core switches NY-NYC-HQ01-SW1 to -SW4 at `10.10.24.9`–`.12`)
  and the 2 devices polled from outside (`POLLED_OUTSIDE_IDS`: NJ-SEC-DC02-RTR1 and -RTR2 at
  `10.10.16.1` and `.2`, inside Data center's ranges), both in `data/sampleData.ts`, and
  `alsoMonitoredBy` (`logic/sharedDevices.ts`).
- Produces one test file pinning, after the sample's discovery:
  - simple (amended 2026-12-09): with the fill alone (the IP exclusion only), 10,150 monitored and
    64 excluded; after step 4's "Add Acme Retail's exclusion rules" (printer 38, Axis Communications
    242), 9,870 monitored, 344 excluded and revision 2's 23 machines: 12 SNMP polling, flow 8 on
    `10.20.0.31`–`.38` (`-13` to `-20`), syslog 2 on `10.20.0.41`–`.42` (`-21`, `-22`), 1
    failover; after monitoring all 542 devices that answer only ping and moving 58 PDUs to ping
    only, 10,412 monitored and a Ping only row of 600 devices on 1 machine (24 machines);
  - advanced (amended 2026-12-09), after the same Demo control: discovery finds 10,164 devices
    that answer SNMP, since Data center's Never scan keeps its 50 UPS units from being scanned;
    376 excluded (the 344, and Data center's 32 PDUs); 9,788 monitored: Data center 2,198 (2,280
    in its ranges), Stores 6,718, Stores north 116 and Stores south 116 (check the split, 232
    between them), 640 in no cluster. The plan: SNMP polling 14 machines (1 for the 640 in no
    cluster, 3 for Data center, 8 for Stores, 1 each for Stores north and Stores south); flow
    8,000 records a second on 5 machines for the setup and 4,000 on 3 for Data center; syslog
    2,200 on 2 and 800 on 1 for Data center; 1 failover: 26 machines, and still 26 once one machine has
    joined for Stores north and Stores south together (06's ruling P12, after spec §4's "the plan
    counts one machine for each cluster": their row reads "1, shared"). As its
    machines connect: the setup's flow on `10.20.0.31`–`.35`, syslog `10.20.0.41`–`.42`, traps
    `10.20.0.23`; Data center's flow on `10.30.1.31`–`.33`, syslog `10.30.1.41`, traps
    `10.30.1.23 UDP 162` once its first SNMP polling machine connects. Each cluster's machines at
    least `ceil(load / COLLECTOR_LIMIT)`; Stores north and Stores south on one shared machine once
    one joins for both; every device answering to its cluster's own list where it has one
    (`answeredTo`); none of Data center's 82 is one of the Lab's 4 shared switches or of the 2
    devices polled from outside (true of 15's picks: DC02's two routers stay monitored, inside
    Data center, with their warning);
  - both: `TX-DAL-DC01-FW1` and `-FW2` don't answer ping; the trap address `10.20.0.23 UDP 162` once
    its machine connects; the 2 devices polled from outside show "Also monitored by an agent
    outside your setups" in step 4 and on the Overview from the start;
  - the Lab (added 2026-12-09), filled as a second setup beside a simple Production: its
    Integrations row reads "68 devices · 2 machines" (its 64 lab devices and 4 of Production's
    core switches); those 4 show "Also monitored by Acme Retail – Production" in the Lab's step 4
    and "Also monitored by Acme Retail – Lab" in Production's; Production still monitors 9,870 and
    needs 23 machines, since each setup counts and sizes for a device it shares; Production's
    Overview lists the devices more than one agent monitors, the 4 and the 2.

  The numbers above were worked out on 2026-12-09 from `buildInventory()` and the sizing rule
  (875 devices, 1,700 records or messages a second a machine). If the code gives another, find
  why before pinning it, and tell the controller.

- [ ] **Step 1: Write the tests** with the numbers above (compute any the spec leaves open, then pin them).
- [ ] **Step 2: Run them** — fix what fails in the file it names.
- [ ] **Step 3: `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 4: Commit** — `git commit -m "test(network-agent): the sample's numbers with the additions"`

### Task 3: The click path for revision 2's final click-through (amended 2026-12-09)

**Files:**
- Modify: `docs/superpowers/plans/2026-11-13-network-agent-r2-gaps-00-index.md` (a "Click path"
  section, which takes the place of its "Click path, the part from 2026-12-09"),
  `docs/superpowers/plans/2026-11-04-network-agent-r2-prompt.md` (its click-through step points to it)

**Interfaces:**
- Produces the click path, in two passes, each in the order the presenter clicks (amended
  2026-12-09: the index's part from 2026-12-09 folded in, with step 1's new engineering note):
  - **Simple:** step 1 with no region picked, then EU, the firewall rules, a proxy, and the
    command's blue note on the control plane's hook (notes on); step 2's fill (traps on), with only
    the IP exclusion and the line pointing to step 4; discovery, with step 3's split line, the
    devices by model, a model expanded ("+ N more"), View drafted profile on a model with no
    profile, the drafted profile screen (pull request #482 in review, no Edit in profile builder)
    and Back to step 3, then the finish banner to step 4; in step 4 the Demo's "Add Acme Retail's
    exclusion rules" (printer 38, Axis Communications 242), one rule edited and removed and added
    back, the line for step 2's 64, the 2 devices "Also monitored by an agent outside your setups",
    then Answered to, Ping only on some PDUs, the 542 that answer only ping, Monitor with ping only;
    step 5's Ping always on and the offline count, set to 5 and back to 3 (the hint follows it), and
    a draft's row to the drafted profile screen and back; step 6's Ping only row, the flow and
    syslog cards and diagrams with each machine at its own address and the engineering note, the
    trap address, the addresses to allow; the Overview's devices line, then the Demo's "Take some
    devices offline" (the line and the problem name 3 missed pings; 5 after changing the count on
    the Profiles page), "Stop SNMP on a device that still answers ping", "Change a credential on
    the devices", "Send traps", Fail a machine `-13` (its devices unknown, never offline, until
    `-23` takes over `10.20.0.31`), Raise flow volume (the alert names the machines over what one
    takes), Add a machine (`-24` at `10.20.0.39`); the Profiles page's draft row, then "Merge a
    draft profile's PR" and the screen saying which happened; the summary and the history; a second
    setup, Lab, filled: step 2's overlap warning with Start discovery on, step 4's 4 core switches
    "Also monitored by Acme Retail – Production", and Production's Overview listing the devices
    more than one agent monitors.
  - **Advanced:** a new setup switched to advanced; step 1's company registry; step 2's fill with
    the four clusters, its SNMPv3 credential "In your secret manager" (AWS Secrets Manager ·
    snmp/acme-retail-v3) and the line about the commands; Data center opened on its Add cluster
    screen (its own credentials, Never scan `10.10.8.61-10.10.8.110`, IP exclusion
    `10.10.19.0/27`, flow 4,000 and syslog 800), Save cluster and its line in the Clusters list;
    clusters' flow raised above the setup's and the message, then fixed; an overlap shown and
    fixed; back in step 1, the command with the AWS placeholders, the secret manager's firewall
    rule, and the machine installed earlier listed to run its command again; the drafted profile
    screen with Edit in profile builder; step 6's rows and commands per cluster, Flow · Data center
    and Syslog · Data center rows and cards, "Connect a cluster's machine" for each and once for
    Stores north and Stores south together, "Point Data center's devices here" and its trap address
    `10.30.1.23`; the Overview's cluster alerts, "Grow the small store clusters", "Fail a cluster's
    machine" (once on a Data center flow machine, the failover machine taking its address),
    "Make some devices refuse the failover machine", "Release a version that isn't in the
    company's registry yet", "Make a machine fail to get an image", "A machine can't read a secret"
    and its alert; after go live, a cluster added and one removed; Switch to simple refused, then
    allowed once nothing advanced is in use.

- [ ] **Step 1: Write the section** in the index, in place of "Click path, the part from
  2026-12-09" (each of its items is in the passes above), and add to the prompt's click-through
  bullet "and the additions' click path in `2026-11-13-network-agent-r2-gaps-00-index.md`".
- [ ] **Step 2: Walk it once in the running app** and note anything that breaks in the progress file.
- [ ] **Step 3: Commit** — `git commit -m "docs(network-agent): the additions' click path"`

### Task 4: The project's cleanup (last, after revision 2's end steps)

**Files:**
- Modify: `docs/superpowers/plans/2026-11-13-network-agent-r2-gaps.progress.md`
- Delete: `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/` and
  `~/.superpowers/scratch/onboarding/credentials-by-range/`

- [ ] **Step 1: Stop what uses them:** the brainstorm mockup server
  (`bash ~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.0/skills/brainstorming/scripts/stop-server.sh <session dir>`
  for each session under `credentials-by-range/.superpowers/brainstorm/`), any dev server or browser
  started from a worktree there (`ps -axo pid,command | grep network-agent-r2-gaps`).
- [ ] **Step 2: Keep what's worth keeping:** the mockups are already in
  `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-mockups/`; check that no worktree under
  `network-agent-r2-gaps/worktrees/` is left (`git worktree list`) and that each phase's branch is merged.
- [ ] **Step 3: Delete the two folders, and nothing else.**
- [ ] **Step 4: Mark the project done in the progress file and commit** — `git commit -m "docs(network-agent): r2 additions done, scratch folders removed"`

## Requests (added 2026-12-09)

- **To phase 04 (amended):** step 4's line for step 2's IP exclusions (13's `alsoExcludedLine`)
  also counts a cluster's, in 13's form for several ranges: "Also excluded: 96 devices in
  10.10.30.0/24 and 10.10.19.0/27, set in step 2." in the advanced sample. Phase 13 writes the
  line before clusters exist (it lands before 01), so the cluster's part falls to the phase that
  applies a cluster's IP exclusions. Likewise the setup summary's "IP exclusions: …" line (13)
  counts only the setup's; a cluster's are on its own line (phase 08 Task 3).
- Phases 13 and 15 already give what this plan needs: 13's control is offered in any setup, and
  15's picks (HQ01's SW1–SW4, DC02's RTR1–RTR2) are none of Data center's 82.
