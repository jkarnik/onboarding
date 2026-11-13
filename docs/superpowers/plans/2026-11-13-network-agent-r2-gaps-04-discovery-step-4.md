# Revision 2 additions, phase 04: Discovery and step 4 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Discovery finds a device only when one of its allowed credentials answers (its cluster's
own list, or the setup's), step 4 shows each device's credential and cluster, lists the 542 devices
that answer only ping, and lets the customer move devices to ping only and back.

**Architecture:** `logic/discovery.ts` (snapshot and scope), a new `logic/pingResponders.ts`, a new
`logic/deviceStatus.ts` (whether a device answers ping; phase 07 extends it), `logic/excludeRows.ts`
and `logic/exclusions.ts`; the screen is `setup/ExcludeTable.tsx` inside `setup/StepExclude.tsx`.
Runs in its own worktree after 01. Model: opus for Task 1 (discovery's live-editing code is subtle).

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §4 (Discovery), §5,
§9 (Step 4). **Index:** `2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under
`src/features/network-agent/`.

---

### Task 1: Discovery with each device's allowed credentials

**Files:**
- Modify: `types.ts` (`DiscoverySnapshot.clusters`), `data/normalizeDiscovery.ts`, `logic/discovery.ts`
  (`snapshotOfStep2`, the scope, `sameScan`)
- Test: `logic/discovery.test.ts`

**Interfaces:**
- Consumes: `answeredTo`, `allowedCredentials` (`logic/deviceCredentials.ts`), `clusterOfAddress`.
- Produces: `DiscoverySnapshot.clusters?: Array<{ id: string; targetsText: string; credentialIds: string[] | null }>`
  (`null` for the setup's credentials; absent in older saves, read as none), covered by
  `credentialsFingerprint` like the setup's list; the scope keeps a device only when the snapshot's
  allowed credentials for it, looked up by id in step 2 as it stands, include one it accepts. A
  cluster's ranges are scanned with the main list's. Changing a cluster's ranges or credentials
  after the first discovery makes the next snapshot differ, so revision 2's live editing offers to
  discover again (phase 09 covers the rest of editing later).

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
test('a cluster\'s devices are found with its own list, and only with it', () => {
  let s = setClusterTargets(addCluster(sample(), 'Data center'), 'data-center', '10.10.0.0/20\n10.10.16.0/21')
  s = setClusterCredentials(s, 'data-center', 'own')
  s = addClusterCredential(s, 'data-center', 'v3')
  const own = { id: 'data-center-cred-1', version: 'v3' as const, user: 'dc-poller', authProtocol: 'SHA' as const,
    authPassphrase: 'dc-auth-2026', privProtocol: 'AES' as const, privPassphrase: 'dc-priv-2026' }
  const withOwn = replaceClusterCredential(s, 'data-center', own)
  expect(snapshotDevices(snapshotOfStep2(withOwn)).filter((d) => d.ip.startsWith('10.10.1')).length).toBeGreaterThan(0)
  const wrong = replaceClusterCredential(s, 'data-center', { ...own, user: 'someone-else' })
  expect(snapshotDevices(snapshotOfStep2(wrong)).some((d) => d.hostname === 'TX-DAL-DC01-SW1')).toBe(false)
})
test('editing a cluster after discovery calls for another scan', () => {
  const done = skipDiscovery(startDiscovery(setClusterTargets(addCluster(sample(), 'West'), 'west', '10.64.0.0/22')))
  expect(liveMonitorAction(setClusterTargets(done, 'west', '10.64.0.0/21'))).toBe('discover')
})
```

- [ ] **Step 2: Run them:** `npx vitest run src/features/network-agent/logic/discovery.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** Read the comments of `logic/discovery.ts` ("Live editing of step 2")
  first; clusters join the snapshot the way the setup's credentials do.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): discovery finds devices with their own allowed credentials"`

### Task 2: The devices that answer only ping

**Files:**
- Create: `logic/pingResponders.ts`
- Modify: `logic/discovery.ts` (`responding` and `discoveryView` read the records; `PING_ONLY_DEVICES` goes)
- Test: `logic/pingResponders.test.ts` (create), `logic/discovery.test.ts`

**Interfaces:**
- Produces: `export interface PingResponder { id: string; ip: string; siteId: string }`;
  `PING_RESPONDERS: ReadonlyArray<Readonly<PingResponder>>` (542, `dev-10229` to `dev-10770` in
  address order); `pingRespondersFound(s: NetworkAgentState): ReadonlyArray<Readonly<PingResponder>>`
  (those inside the snapshot's scope, found as discovery advances, like `foundDevices`).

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
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement**; spread them over the sites' free
  addresses deterministically (no randomness), the HQ and data centers included.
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
