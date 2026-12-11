# Revision 2 additions, phase 04: Discovery and step 4 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Discovery finds a device only when one of its allowed credentials answers (its cluster's
own list, or the setup's) and skips a cluster's own Never scan as well as the setup's; a cluster's
own IP exclusions take its devices out; step 4 shows each device's credential and cluster, lists the
542 devices that answer only ping, and lets the customer move devices to ping only and back.

**Architecture:** `logic/discovery.ts` (snapshot and scope), a new `logic/pingResponders.ts`, a new
`logic/deviceStatus.ts` (whether a device answers ping; phase 07 extends it), `logic/excludeRows.ts`
and `logic/exclusions.ts`; the screen is `setup/ExcludeTable.tsx` inside `setup/StepExclude.tsx`.
Runs in its own worktree after 01. Model: opus for Task 1 (discovery's live-editing code is subtle).

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §4 (Discovery), §5,
§9 (Step 4). **Index:** `2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under
`src/features/network-agent/`.

**Amended 2026-12-09:** discovery skips a cluster's own Never scan ranges as well as the setup's,
and a cluster's own IP exclusions take its devices out of monitoring, which step 4 shows and counts
(spec §4 What a cluster is and Discovery; revision 2 §6 step 2 and step 4 as phase 13 builds them).
The snapshot's clusters now come from 01 Task 8b, so Task 1 no longer touches `types.ts`, and the
clusters outside step 2 are read in force (`clustersInForce`, 01 Task 8c). Since 03 is built beside
this phase, every test builds clusters with 01's fixtures (`testCluster`, `withCluster`,
`changeCluster`), never 03's reducers. Requests met here: phase 14's list by model has no row for
the devices that answer only ping (Task 2); phase 15's Lab finds none of them and counts a device
monitored with ping only (Tasks 2 and 4b); phase 13's and 11's step 4 wording for a cluster's IP
exclusions (Task 3b). Tasks 1 and 2 change; Tasks 1b, 3b and 4b are new. Order: 1, 1b, 2, 3, 3b, 4,
4b, 5, one after another (3b, 4 and 4b all change `logic/exclusions.ts`).

**Sample values used in the tests** (checked against the inventory): Data center is
`10.10.0.0/20` and `10.10.16.0/21`, 2,280 devices; its Never scan `10.10.8.61-10.10.8.110` holds DC01's
50 UPS units, from `TX-DAL-DC01-UPS1` (`10.10.8.61`); its IP exclusion `10.10.19.0/27` holds 32 of
DC02's PDUs, from `NJ-SEC-DC02-PDU278` (`10.10.19.0`). Step 2's IP exclusion `10.10.30.0/24` takes 64.

**Decisions (2026-12-09, mine):**
- A cluster's IP exclusions come after every rule of `review.rules` and before "monitored", and the
  customer's own choices (Exclude, Include) come before both, as they do before the rules: a device
  a rule takes is the rule's, and Include makes an exception of a device a cluster takes, as of one
  a rule takes.
- Step 4 words a cluster's exclusion as phase 13 asked: "Excluded in step 2: 10.10.19.0/27 (Data
  center)", and "Also excluded" names the entry after its cluster ("Data center's 10.10.19.0/27").
  Phase 11's example left the name out; the name says where the exclusion is edited, on the
  cluster's own screen.
- A cluster's lists are part of step 2's answers, so after the first discovery they take effect when
  step 2 is saved, as its ranges do; the setup's IP exclusions are rules and apply at once, as
  revision 2 has them.

---

### Task 1: Discovery with each device's allowed credentials (amended 2026-12-09)

**Controller's ruling (2026-12-10, from 01 Tasks 8c and 9):** until Save, a device's Answered to and the
credential it accepts come from the last discovery's answers, so a credential edited in place (its
community string, say) shows as waiting for Save and moves nothing; the snapshot keeps its
`credentialsFingerprint`, never the secrets. Test it: edit a credential's secret in place after the
first discovery, and step 4's Answered to is unchanged until Save.

**Files:**
- Modify: `logic/discovery.ts` (`snapshotOfStep2`'s fingerprint, the scope and its cache, `sameScan`,
  `sameAnswers`, and `scopeRuns` and `addedRanges` for clusters' ranges)
- Test: `logic/discovery.test.ts`

**Interfaces:**
- Consumes: `answeredTo`, `allowedCredentials` (`logic/deviceCredentials.ts`), `clusterOfAddress`;
  `SnapshotCluster` and `DiscoverySnapshot.clusters`, which `snapshotOfStep2` fills (01 Task 8b);
  `testCluster`, `withCluster`, `changeCluster` (01 Task 4).
- Produces: the snapshot's clusters (`credentialIds` `null` for the setup's credentials; absent in
  older saves, read as none) covered by `credentialsFingerprint` like the setup's list, their own
  complete credentials folded into it; the scope keeps a device only when the snapshot's
  allowed credentials for it, looked up by id in step 2 as it stands, include one it accepts (the
  scope's cache keys on all it reads: the snapshot's texts and clusters, and those credentials). A
  cluster's ranges are scanned with the main list's. After the first discovery, a cluster's widened
  or added ranges make step 2's button "Discover the new ranges", and changed credentials make it
  save, as revision 2's live editing does for the setup's (phase 09 covers the rest of editing later).

- [ ] **Step 1: Write the failing tests**

```ts
const sample = () => fillSampleMonitor(startSetup(initialState()))
test('revision 2\'s sample still finds its 10,214 devices', () => {
  expect(snapshotDevices(snapshotOfStep2(sample()))).toHaveLength(10214)
})
test('a device that accepts none of its credentials isn\'t found', () => {
  const s = sample()
  const v2cOnly = { ...s, monitor: { ...s.monitor, credentials: [SAMPLE_CREDENTIALS[0]] } }
  const found = snapshotDevices(snapshotOfStep2(v2cOnly))
  expect(found.some((d) => d.hostname === 'NY-NYC-HQ01-RTR1')).toBe(false)
  expect(found.some((d) => d.hostname === 'TX-DAL-DC01-SW1')).toBe(false)
  expect(found.some((d) => d.ip.startsWith('10.64.'))).toBe(true)
})
const own: SnmpCredential = { id: 'data-center-cred-1', version: 'v3', user: 'dc-poller', authProtocol: 'SHA',
  authPassphrase: 'dc-auth-2026', privProtocol: 'AES', privPassphrase: 'dc-priv-2026' }
test('a cluster\'s devices are found with its own list, and only with it', () => {
  const dc = (credential: SnmpCredential) => withCluster(sample(), testCluster('data-center', 'Data center',
    '10.10.0.0/20\n10.10.16.0/21', { credentials: 'own', ownCredentials: [credential], nextCredentialSeq: 2 }))
  expect(snapshotDevices(snapshotOfStep2(dc(own))).filter((d) => d.ip.startsWith('10.10.1')).length).toBeGreaterThan(0)
  expect(snapshotDevices(snapshotOfStep2(dc({ ...own, user: 'someone-else' }))).some((d) => d.hostname === 'TX-DAL-DC01-SW1')).toBe(false)
})
test('editing a cluster after discovery calls for another scan', () => {
  const done = skipDiscovery(startDiscovery(withCluster(sample(), testCluster('west', 'West', '10.220.0.0/22'))))
  // widened outside the main list: new addresses, so a scan (amended 2026-12-10, Task 1's review: inside
  // ranges already scanned, widening is a save, as spec §4 leaves monitored devices where they are)
  expect(liveMonitorAction(changeCluster(done, 'west', { targetsText: '10.220.0.0/21' }))).toBe('discover')
  expect(liveMonitorAction(changeCluster(done, 'west', { credentials: 'own', ownCredentials: [own] }))).toBe('save')
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/discovery.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** Read the comments of `logic/discovery.ts` ("Live editing of step 2")
  first; clusters join the snapshot the way the setup's credentials do. A cluster is matched by id
  between two snapshots; one added or removed is a difference.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): discovery finds devices with their own allowed credentials"`

### Task 1b: A cluster's Never scan, and its answers that scan nothing (added 2026-12-09)

**Files:**
- Modify: `logic/discovery.ts` (the scope, `scopeRuns`, `addedRanges`, `sameScan`, `sameAnswers`,
  `takeUnscanned`); `logic/discoverySplit.ts` (phase 14's `discoverySplitLine`, its count of ranges)
- Test: `logic/discovery.test.ts`, `logic/discoverySplit.test.ts`

**Interfaces:**
- Consumes: Task 1; `SnapshotCluster.neverScanText`, `excludeText`, `flow`, `flowRate`, `syslog`,
  `syslogRate` (01 Task 8b); `discoverySplitLine` (14 Task 2); 01 Task 4's fixtures.
- Produces: the scope leaves out a device on the setup's Never scan list wherever it is, and one on
  its cluster's own Never scan (spec §4: discovery "skips the cluster's Never scan ranges and the
  setup's"); a cluster's Never scan covers only its own ranges, so an entry of it outside them
  changes nothing. `scopeRuns` (what a snapshot scans) is the main list's and the clusters' ranges,
  each cluster's less its own Never scan, all less the setup's; so taking an entry off a cluster's
  Never scan after the first discovery scans it (`addedRanges` names it by that entry, as it does
  the setup's), and adding one is a change to save. `sameScan` compares each cluster's Never scan as
  lines; `sameAnswers` also its IP exclusions as lines and its flow and syslog answers, the volumes
  compared as `sameVolume` does; `takeUnscanned` takes those into the snapshot in force, as it takes
  the setup's flow and syslog, since they scan nothing. `discoverySplitLine` counts a cluster's
  lines with the main list's, except a cluster line inside a range of the main list: that's one
  range already.

- [ ] **Step 1: Write the failing tests**

```ts
const dataCenter = (more: Partial<Cluster> = {}) =>
  testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21', more)
const found = (s: NetworkAgentState) => snapshotDevices(snapshotOfStep2(s))   // as Task 1 left the call
test('discovery skips a cluster\'s Never scan, only inside its own ranges, and the setup\'s everywhere', () => {
  const ups = (s: NetworkAgentState) => found(s).filter((d) => d.hostname.startsWith('TX-DAL-DC01-UPS')).length
  expect(found(withCluster(sample(), dataCenter()))).toHaveLength(10214)
  const skipped = withCluster(sample(), dataCenter({ neverScanText: '10.10.8.61-10.10.8.110\n10.64.1.0/24' }))
  expect([found(skipped).length, ups(skipped)]).toEqual([10214 - 50, ups(sample()) - 50])
  expect(found(setNeverScanText(withCluster(sample(), dataCenter()), '10.10.8.61-10.10.8.110'))).toHaveLength(10214 - 50)
})
test('after the first discovery, a cluster\'s Never scan taken off is scanned, and added is saved', () => {
  const done = skipDiscovery(startDiscovery(withCluster(sample(), dataCenter({ neverScanText: '10.10.8.61-10.10.8.110' }))))
  expect(liveMonitorAction(changeCluster(done, 'data-center', { neverScanText: '' }))).toBe('discover')
  expect(liveMonitorAction(changeCluster(done, 'data-center', { neverScanText: '10.10.8.0/24' }))).toBe('save')
})
test('a cluster\'s IP exclusions, flow and syslog are changes to save, never a scan', () => {
  const done = skipDiscovery(startDiscovery(withCluster(sample(), dataCenter())))
  expect(liveMonitorAction(changeCluster(done, 'data-center', { excludeText: '10.10.19.0/27' }))).toBe('save')
  expect(liveMonitorAction(changeCluster(done, 'data-center', { flow: true, flowRate: '4,000' }))).toBe('save')
  expect(liveMonitorAction(changeCluster(done, 'data-center', { flowRate: '4,000' }))).toBe('none')
})
test('while the first discovery runs, a cluster\'s flow answer is taken in, a changed Never scan isn\'t', () => {
  const running = startDiscovery(withCluster(sample(), dataCenter()))
  const taken = takeUnscannedAnswers(changeCluster(running, 'data-center', { flow: true, flowRate: '4,000' }))
  expect(taken.discovery.snapshot?.clusters?.[0]).toMatchObject({ flow: true, flowRate: '4,000' })
  const rescan = takeUnscannedAnswers(changeCluster(running, 'data-center', { neverScanText: '10.10.8.0/24' }))
  expect(rescan.discovery.snapshot).toBe(running.discovery.snapshot)
})
// logic/discoverySplit.test.ts (14's fixtures)
test('a cluster\'s ranges count as ranges, except inside the main list\'s', () => {
  expect(discoverySplitLine(startDiscovery(withCluster(sampleReady(), dataCenter())))).toMatch(/^Discovering 3 ranges/)
  const outside = withCluster(sampleReady(), testCluster('dr', 'DR site', '10.220.0.0/22'))
  expect(discoverySplitLine(startDiscovery(outside))).toMatch(/^Discovering 4 ranges/)
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/discovery.test.ts src/features/network-agent/logic/discoverySplit.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement**, keeping the comments of "Live editing of step 2" true: say where a
  cluster's lists and answers go. A cluster's Never scan entries are clipped to its own ranges
  before they're taken off (`intersectRuns`).
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): discovery skips a cluster's Never scan, and takes its other answers in"`

### Task 2: The devices that answer only ping (amended 2026-12-09)

**Files:**
- Create: `logic/pingResponders.ts`
- Modify: `logic/discovery.ts` (`responding` and `discoveryView` read the records; `PING_ONLY_DEVICES` goes)
- Test: `logic/pingResponders.test.ts` (create), `logic/discovery.test.ts`

**Interfaces:**
- Consumes: `LAB_TARGETS_TEXT` (`data/sampleData.ts`, phase 15); `modelRows` (`logic/modelRows.ts`,
  phase 14) in the test.
- Produces: `export interface PingResponder { id: string; ip: string; siteId: string }`;
  `PING_RESPONDERS: ReadonlyArray<Readonly<PingResponder>>` (542, `dev-10229` to `dev-10770` in
  address order); `pingRespondersFound(s: NetworkAgentState): ReadonlyArray<Readonly<PingResponder>>`
  (those inside the snapshot's scope as Task 1b leaves it, so a cluster's Never scan skips them too,
  found as discovery advances, like `foundDevices`). They are records of their own and never join
  `foundDevices`, so phase 14's list by model, built from `foundDevices`, has no row for these
  devices with no model (phase 14's request). None is inside the Lab setup's ranges
  (`LAB_TARGETS_TEXT`: `10.10.30.0/24` and `10.10.24.9-10.10.24.12`), so the Lab still finds its 68
  devices and no more (phase 15's request). No import cycle (the feature has none today):
  `discovery.ts` reads the records, so `pingResponders.ts` builds them without importing it, and
  `pingRespondersFound` sits in `discovery.ts` beside `foundDevices`.

- [ ] **Step 1: Write the failing tests**

```ts
test('542 devices answer ping but not SNMP, numbered in address order', () => {
  expect(PING_RESPONDERS).toHaveLength(542)
  expect([PING_RESPONDERS[0].id, PING_RESPONDERS[541].id]).toEqual(['dev-10229', 'dev-10770'])
  const addresses = PING_RESPONDERS.map((r) => ipToNumber(r.ip)!)
  expect(addresses).toEqual([...addresses].sort((a, b) => a - b))
})
test('each is at a free address inside the sample\'s ranges', () => {
  const taken = new Set(buildInventory().map((d) => d.ip))
  const { entries } = parseTargets(SAMPLE_TARGETS_TEXT)
  for (const r of PING_RESPONDERS) {
    expect(taken.has(r.ip)).toBe(false)
    expect(inTargets(entries, ipToNumber(r.ip)!)).toBe(true)
  }
  expect(new Set(PING_RESPONDERS.map((r) => r.ip)).size).toBe(542)
})
test('discovery counts them once done', () => {
  const done = skipDiscovery(startDiscovery(fillSampleMonitor(startSetup(initialState()))))
  expect(pingRespondersFound(done)).toHaveLength(542)
  expect(discoveryView(done).responding).toBe(10214 + 542)
})
test('none is in the Lab setup\'s ranges, and none joins the devices found or the list by model', () => {
  const lab = parseTargets(LAB_TARGETS_TEXT).entries
  expect(PING_RESPONDERS.filter((r) => inTargets(lab, ipToNumber(r.ip)!))).toEqual([])
  const done = skipDiscovery(startDiscovery(fillSampleMonitor(startSetup(initialState()))))
  const ids = new Set(PING_RESPONDERS.map((r) => r.id))
  expect(foundDevices(done).some((d) => ids.has(d.id))).toBe(false)
  expect(modelRows(done).reduce((n, row) => n + row.devices.length, 0)).toBe(10214)
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/pingResponders.test.ts src/features/network-agent/logic/discovery.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement**; spread them over the sites' free addresses deterministically (no
  randomness), the HQ and data centers included, outside `LAB_TARGETS_TEXT`'s ranges; the comment
  over the list says why (the Lab's counts stay as phase 15 set them).
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the 542 devices that answer only ping"`

### Task 3: Step 4's rows: Answered to, the cluster and the new statuses

**Files:**
- Create: `logic/deviceStatus.ts` (`answersPing` only, for now)
- Modify: `logic/excludeRows.ts` (`ExcludeRow`, `excludeRows`, `ExcludeShow`, `excludeShowCounts`)
- Test: `logic/deviceStatus.test.ts` (create), `logic/excludeRows.test.ts`

**Interfaces:**
- Consumes: `answeredTo`, `answeredToLabel`, `deviceCluster`; `pingRespondersFound`; `exclusionOf`;
  `profilePolling` (SNMP off for the device's profile); `s.review.pingOnly`.
- Produces: `NO_PING_HOSTNAMES = ['TX-DAL-DC01-FW1', 'TX-DAL-DC01-FW2']`;
  `answersPing(device: { id: string; hostname: string }, s: NetworkAgentState): boolean` (false for
  those two, and for devices in `s.devices.offline` or `s.devices.pingBlocked`);
  `ExcludeRow` gains `answeredTo: string | null`, `cluster: string | null` (the cluster's name),
  `answersPing: boolean`, `kind: 'snmp' | 'ping-responder'`, and `status` gains
  `'ping-you' | 'ping-profile' | 'ping-added' | 'not-monitored'`, with `statusText` in order of
  precedence: revision 2's excluded texts; "Ping only · moved by you"; "Ping only · its profile has
  SNMP off"; "Ping only · added by you" (a device that answers only ping, chosen; my call); "Not
  monitored" (one that answers only ping, not chosen); else "SNMP and ping". `ExcludeShow` gains
  `'ping-only'` ("Answer only ping"), the devices that answer only ping.

- [ ] **Step 1: Write the failing tests**

```ts
const done = () => skipDiscovery(startDiscovery(fillSampleMonitor(startSetup(initialState()))))
const row = (s: NetworkAgentState, hostname: string) => excludeRows(s, '', 'all').find((r) => r.hostname === hostname)!
test('a device shows the credential it answered to, never the community string', () => {
  expect(row(done(), 'NY-NYC-HQ01-RTR1')).toMatchObject({ answeredTo: 'SNMPv3 user nr-poller', statusText: 'SNMP and ping', cluster: null })
  expect(JSON.stringify(excludeRows(done(), '', 'all'))).not.toContain('acme-ro-7Rq2')
})
test('moved by the customer, or by its profile', () => {
  const s = done(), rtr = row(s, 'NY-NYC-HQ01-RTR1')
  const moved = { ...s, review: { ...s.review, pingOnly: [rtr.id] } }
  expect(row(moved, 'NY-NYC-HQ01-RTR1').statusText).toBe('Ping only · moved by you')
})
test('a device that answers only ping is listed, not monitored until chosen', () => {
  const s = done()
  const responders = excludeRows(s, '', 'ping-only')
  expect(responders).toHaveLength(542)
  expect(responders[0]).toMatchObject({ kind: 'ping-responder', answeredTo: null, statusText: 'Not monitored' })
  const added = { ...s, review: { ...s.review, pingOnly: [responders[0].id] } }
  expect(excludeRows(added, '', 'ping-only')[0].statusText).toBe('Ping only · added by you')
})
test('an excluded device stays excluded, ping only or not', () => {
  const s = done(), rtr = row(s, 'NY-NYC-HQ01-RTR1')
  const both = excludeDevices({ ...s, review: { ...s.review, pingOnly: [rtr.id] } }, [rtr.id])
  expect(row(both, 'NY-NYC-HQ01-RTR1').statusText).toBe('Excluded by you')
})
test('the two data center firewalls don\'t answer ping', () => {
  expect(row(done(), 'TX-DAL-DC01-FW1').answersPing).toBe(false)
  expect(row(done(), 'TX-DAL-DC01-SW1').answersPing).toBe(true)
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement**; a responder row's hostname is its IP.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 4 rows show each device's credential, cluster and ping only"`

### Task 3b: A cluster's IP exclusions (added 2026-12-09)

**Files:**
- Modify: `logic/exclusions.ts` (`DeviceExclusion`, `exclusionOf`, the matching behind
  `excludeCounts`, `includeDevice`, `alsoExcludedLine`), `logic/excludeRows.ts` (the status text),
  `logic/deviceRows.ts` (`excludedByOf`, which the compiler asks for)
- Test: `logic/exclusions.test.ts`, `logic/excludeRows.test.ts`, `logic/deviceRows.test.ts`

**Interfaces:**
- Consumes: `clustersInForce`, `clusterOfAddress`, `possessive` (01 Tasks 8 and 8c); phase 13's
  `alsoExcludedLine` (its Task 1, joining "A and B", "A, B and C", and "Also excluded: devices in …"
  before discovery is done) and step 4's words for a range rule's device (its Task 10, "Excluded in
  step 2: 10.10.30.0/24"); `oncePerState`; 01 Task 4's fixtures.
- Produces: `DeviceExclusion` gains `Readonly<{ kind: 'cluster'; cluster: Cluster; entry: string }>`:
  a device whose address is on its cluster's IP exclusions, the clusters in force, `entry` the first
  of those lines (as typed) that holds it. `exclusionOf` asks it before the rules (Ruling 13 of
  2026-12-10: included → excluded by you → the cluster's lines → the rules → monitored); the matching behind `excludeCounts` counts such devices as excluded,
  `rulePreviews` gives them to no rule, and `previewNewRule` leaves them out (they aren't open).
  Each cluster's lines are read once per state. `includeDevice` makes an exception of a device its
  cluster takes, as of one a rule takes. Step 4's table reads
  `` `Excluded in step 2: ${entry} (${cluster.name})` `` with Include, the row's status `'rule'`, as 13
  keeps it for a range rule (phase 13's request); the Devices page's Excluded by reads
  `` `Range ${entry} (${cluster.name})` ``. `alsoExcludedLine` counts these devices with those of step
  2's IP exclusions and names each cluster's lines after the setup's, as
  `` `${possessive(cluster.name)} ${entry}` ``, clusters in step 2's order (phases 13's and 11's
  requests). A cluster's Never scan devices are never found, so they're in neither.

- [ ] **Step 1: Write the failing tests**

```ts
const filled = () => fillSampleMonitor(startSetup(initialState()))   // step 2's IP exclusion 10.10.30.0/24 (13)
const dataCenter = (excludeText = '10.10.19.0/27') =>
  testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21', { excludeText })
const discoveredWith = (c: Cluster) => skipDiscovery(startDiscovery(withCluster(filled(), c)))
const pdu = () => buildInventory().find((d) => d.hostname === 'NJ-SEC-DC02-PDU278')!
// logic/exclusions.test.ts
test('a cluster\'s IP exclusions take its devices out, and step 4\'s line counts them', () => {
  const s = discoveredWith(dataCenter())
  expect(exclusionOf(s, pdu())).toEqual({ kind: 'cluster', cluster: clustersInForce(s)[0], entry: '10.10.19.0/27' })
  expect(excludeCounts(s)).toEqual({ found: 10214, monitored: 10214 - 96, excluded: 96 })
  expect(alsoExcludedLine(s)).toBe("Also excluded: 96 devices in 10.10.30.0/24 and Data center's 10.10.19.0/27, set in step 2.")
  expect(alsoExcludedLine(withCluster(filled(), dataCenter())))
    .toBe("Also excluded: devices in 10.10.30.0/24 and Data center's 10.10.19.0/27, set in step 2.")
})
test('they cover only the cluster\'s ranges', () => {
  const s = discoveredWith(dataCenter('10.64.1.0/24'))
  expect(excludeCounts(s).excluded).toBe(64)
  expect(alsoExcludedLine(s)).toBe("Also excluded: 64 devices in 10.10.30.0/24 and Data center's 10.64.1.0/24, set in step 2.")
})
test('Include makes an exception of a device its cluster takes', () => {
  const s = includeDevice(discoveredWith(dataCenter()), pdu().id)
  expect([exclusionOf(s, pdu()).kind, s.review.included.includes(pdu().id)]).toEqual(['monitored', true])
})
test('after the first discovery, a cluster\'s exclusions apply once step 2 is saved', () => {
  const edited = changeCluster(discoveredWith(dataCenter('')), 'data-center', { excludeText: '10.10.19.0/27' })
  expect(exclusionOf(edited, pdu()).kind).toBe('monitored')
  expect(exclusionOf(applyLiveMonitor(edited), pdu()).kind).toBe('cluster')
})
// logic/excludeRows.test.ts and logic/deviceRows.test.ts
test('step 4 and the Devices page say which cluster\'s IP exclusion took a device', () => {
  const s = discoveredWith(dataCenter())
  expect(excludeRows(s, 'NJ-SEC-DC02-PDU278', 'all')[0])
    .toMatchObject({ status: 'rule', statusText: 'Excluded in step 2: 10.10.19.0/27 (Data center)' })
  expect(deviceRows(s, 'NJ-SEC-DC02-PDU278', 'all')[0].excludedBy).toBe('Range 10.10.19.0/27 (Data center)')
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/exclusions.test.ts src/features/network-agent/logic/excludeRows.test.ts src/features/network-agent/logic/deviceRows.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** Keep `exclusionOf` the one place that says who excludes a device, and say
  in its comment where a cluster's IP exclusions come and why; a device not found yet is tried on the
  spot, as for the rules. Every `switch` over `DeviceExclusion` the build flags gets the new kind.
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): a cluster's IP exclusions take its devices out, and step 4 says so"`

### Task 4: Step 4's ping-only actions and count line

**Files:**
- Modify: `logic/exclusions.ts` (reducers), `setup/ExcludeTable.tsx`, `setup/StepExclude.tsx` (count line)
- Test: `logic/exclusions.test.ts`, `setup/ExcludeTable.test.tsx`, `setup/StepExclude.test.tsx`

**Interfaces:**
- Produces: `moveToPingOnly(s, ids: readonly string[]): NetworkAgentState` (adds to `review.pingOnly`,
  responders included, once each); `snmpAgain(s, id: string): NetworkAgentState`; the table's
  **Ping only N selected** beside **Exclude N selected**, **SNMP again** on "moved by you" rows only,
  **Monitor with ping only** on "Not monitored" rows; a Cluster column only when the setup has
  clusters; the Answered to column; "Doesn't answer ping" under the IP of a device that doesn't; the
  count line "Discovery found 10,756 devices · 10,214 answer SNMP · 542 answer ping only", and under
  it revision 2's monitored and excluded counts, plus "· N ping only" when any.

- [ ] **Step 1: Write the failing tests**

```ts
// logic/exclusions.test.ts
test('moving to ping only and back', () => {
  const s = moveToPingOnly(initialState(), ['dev-1', 'dev-1', 'dev-10229'])
  expect(s.review.pingOnly).toEqual(['dev-1', 'dev-10229'])
  expect(snmpAgain(s, 'dev-1').review.pingOnly).toEqual(['dev-10229'])
})
// setup/ExcludeTable.test.tsx — after the sample's discovery
test('selected devices move to ping only, and SNMP again moves one back', async () => {
  render(<ExcludeTable />)
  const rtr = screen.getByText('NY-NYC-HQ01-RTR1').closest('tr')!
  await userEvent.click(within(rtr).getByRole('checkbox'))
  await userEvent.click(screen.getByRole('button', { name: 'Ping only 1 selected' }))
  expect(within(rtr).getByText('Ping only · moved by you')).toBeInTheDocument()
  await userEvent.click(within(rtr).getByRole('button', { name: 'SNMP again' }))
  expect(within(rtr).getByText('SNMP and ping')).toBeInTheDocument()
})
// setup/StepExclude.test.tsx
test('the count line names the devices that answer only ping', () => {
  render(<StepExclude onBack={() => {}} onContinue={() => {}} />)
  expect(screen.getByText('Discovery found 10,756 devices · 10,214 answer SNMP · 542 answer ping only')).toBeInTheDocument()
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement**; keep the table inside revision 2's width
  rules with notes on (a second line in a cell rather than a new column where it's tight).
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 4 moves devices to ping only and back"`

### Task 4b: Devices monitored with ping only, in the devices more than one setup monitors (added 2026-12-09)

**Files:**
- Modify: `logic/exclusions.ts` (`monitoredPingResponders`), `logic/sharedDevices.ts` (phase 15: a
  setup's monitored ids)
- Test: `logic/exclusions.test.ts`, `logic/sharedDevices.test.ts`

**Interfaces:**
- Consumes: `moveToPingOnly` (Task 4); `pingRespondersFound`, `PING_RESPONDERS` (Task 2);
  `exclusionOf`; phase 15's `alsoMonitoredBy`, `liveOver`, `accountOf`.
- Produces: `monitoredPingResponders(s): ReadonlyArray<Readonly<PingResponder>>`, memoized per
  state: the devices that answer only ping found, chosen in `review.pingOnly` and monitored as far
  as exclusions go (`exclusionOf` on `{ id, ip, hostname: ip, vendor: '' }`, as step 4's row reads
  one), in found order. Phase 15's monitored ids of a setup add them after its inventory devices, so
  a device that answers only ping that two setups monitor shows "Also monitored by …" in both
  (phase 15's request). An inventory device moved to ping only was already counted (it stays found
  and monitored).

- [ ] **Step 1: Write the failing tests**

```ts
const inDc = () => PING_RESPONDERS.find((r) => inTargets(parseTargets('10.10.0.0/20').entries, ipToNumber(r.ip)!))!
// logic/exclusions.test.ts
test('the devices that answer only ping a setup monitors are the chosen ones no exclusion takes', () => {
  const s = moveToPingOnly(liveOver(), [inDc().id])
  expect(monitoredPingResponders(s).map((r) => r.id)).toEqual([inDc().id])
  expect(monitoredPingResponders(liveOver())).toEqual([])
})
// logic/sharedDevices.test.ts
test('a device that answers only ping, monitored with ping only by two setups, shows in both', () => {
  const production = moveToPingOnly(liveOver(), [inDc().id])
  const other = { ...liveOver('10.10.0.0/20'), id: 'setup-2', name: 'Acme Retail – Lab' }
  expect(alsoMonitoredBy(accountOf(production, other), production.id).has(inDc().id)).toBe(false)
  const both = accountOf(production, moveToPingOnly(other, [inDc().id]))
  expect(alsoMonitoredBy(both, production.id).get(inDc().id)).toBe('Acme Retail – Lab')
  expect(alsoMonitoredBy(both, 'setup-2').get(inDc().id)).toBe(production.name)
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/exclusions.test.ts src/features/network-agent/logic/sharedDevices.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement**; the comment in `sharedDevices.ts` says why the devices that answer only
  ping join a setup's monitored ids.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): a device monitored with ping only counts among the devices more than one setup monitors"`

### Task 5: Step 4's notes

**Files:**
- Modify: `notes/setupNotes.ts` (keys `excludeAnsweredTo`, `excludePingOnly`, `excludeCredentialScope`, `excludePingResponders`),
  `setup/ExcludeTable.tsx`, `setup/StepExclude.tsx` (pins)
- Test: `setup/StepExclude.test.tsx`

**Interfaces:**
- Produces, as behaviour notes unless marked (the text to use):
  - `excludeAnsweredTo`, title "Answered to". *What happens:* "The credential each device answered
    to in discovery, by its place in its list; a community string is never shown. From now on the
    device is polled with only that one." *Backend:* "Discovery tries a device's allowed credentials
    in order, its cluster's own list or the setup's, and records the first that answers."
  - `excludePingOnly`, title "Ping only". *What happens:* "A device moved to ping only is pinged
    instead of polled over SNMP. Its online or offline status and round-trip time keep coming, and
    it stays the same entity, with its history. SNMP again moves it back." *Backend:* "Ping-only
    devices run on the plan's Ping only machines, about 8,750 a machine." *Open question:* "Can the
    ping-only work be merged into the SNMP poller?"
  - `excludeCredentialScope`, an engineering note, title "Each device's credential". *Today:* "New
    Relic's discovery accepts the first credential that passes and writes the device with it into
    the agent's device list, which polling reads." *Must get right:* "No credential is ever tried
    outside the devices it's meant for: a cluster's own list only on its devices, and the setup's
    list never on a cluster with its own."
  - `excludePingResponders`, title "Devices that answer only ping". *What happens:* "Discovery
    found these answering ping but not SNMP. They aren't monitored until chosen, since many could be
    servers or printers." *Backend:* "Each gets one device entity, the one it keeps if it later
    answers SNMP."

- [ ] **Step 1: Write the failing test** — with notes on, step 4 shows the four titles.
- [ ] **Step 2: Run it** — FAIL. **Step 3: Add the texts and pins.**
- [ ] **Step 4: Run it, `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40`, and look at
  step 4 at 1280 and 1366 pixels with notes on and off** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 4's notes for credentials and ping only"`

## Requests (added 2026-12-09)

- **06:** 06 Task 1's count of "the chosen devices that answer only ping" is
  `monitoredPingResponders` (Task 4b), so step 6, step 4 and the shared devices agree. A device a
  cluster's IP exclusions take isn't monitored (`exclusionOf`), so no plan counts it.
- **11:** in the advanced pass, step 4 reads "Also excluded: 96 devices in 10.10.30.0/24 and Data
  center's 10.10.19.0/27, set in step 2." and DC02's 32 PDUs "Excluded in step 2: 10.10.19.0/27 (Data
  center)". Data center's Never scan keeps DC01's 50 UPS units from being found, so the advanced
  sample finds 10,164 devices that answer SNMP and monitors 82 fewer than the simple one (9,788 with
  13's two rules); 11's counts and click path say so, or 11 picks lists that leave 9,870.
- **14 and 15:** Task 1b changes 14's `discoverySplitLine` (a cluster's ranges counted) and Task 4b
  15's `logic/sharedDevices.ts` (devices monitored with ping only).
- **The index:** `DeviceExclusion` gains its `cluster` kind, before the rules (Ruling 13); step 4's words for it
  are "Excluded in step 2: <entry> (<cluster name>)" and, in "Also excluded", "<cluster>'s <entry>".
