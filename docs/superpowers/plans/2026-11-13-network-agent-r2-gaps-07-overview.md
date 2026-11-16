# Revision 2 additions, phase 07: Overview — status and alerts — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Overview says how many devices are online and offline, from ping, never offline for
the agent's own failures; it raises the alerts and problems for credentials, clusters, access lists
and traps; the Demo can cause each of them.

**Architecture:** `logic/deviceStatus.ts` (phase 04's file) and new `logic/credentialAlerts.ts`;
revision 2's 08a modules `logic/fleetAlerts.ts` (`problems`), `logic/failover.ts`
(`failureBanners`), `logic/roleCapacity.ts`; Overview components in `overview/`; the Demo in
`NetworkAgentDemoControls.tsx`; notes in `notes/liveNotes.ts`. Runs in this checkout after 06.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §4 (Failover,
Discovery, polling and the Overview), §5, §6, §8, §9. **Index:**
`2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under `src/features/network-agent/`.
Fixtures: `live()` is the sample, discovered, with every machine the plan needs connected and
monitoring started (revision 2's `running` in `logic/testStates.ts`, or the nearest it has).

---

### Task 1: Each device's online or offline status

**Files:**
- Modify: `logic/deviceStatus.ts`
- Test: `logic/deviceStatus.test.ts`

**Interfaces:**
- Consumes: `answersPing` (phase 04); `s.devices` (phase 01); the failed machines and takeovers of
  `s.recovery` (revision 2's 08a); which machine polls a device (`clusterShares` and revision 2's
  shares).
- Produces: `export type DeviceStatus = 'online' | 'offline' | 'unknown'`;
  `deviceStatus(deviceId: string, s: NetworkAgentState): DeviceStatus` (unknown while the machine
  that polls it has failed and no machine has taken its work over; else offline when it stopped
  answering ping and doesn't answer SNMP; else online); `deviceStatusCounts(s): { monitored: number; online: number; offline: number; unknown: number }`
  (the monitored devices, ping-only ones included).

- [ ] **Step 1: Write the failing tests**

```ts
test('a device that stops answering ping is offline', () => {
  const s = live(), id = monitoredLoads(s)[0].device.id
  expect(deviceStatus(id, s)).toBe('online')
  expect(deviceStatus(id, { ...s, devices: { ...s.devices, offline: [id] } })).toBe('offline')
})
test('a device that blocks ping but answers SNMP is never offline', () => {
  const s = live(), fw = buildInventory().find((d) => d.hostname === 'TX-DAL-DC01-FW1')!
  expect(deviceStatus(fw.id, s)).toBe('online')
  const id = monitoredLoads(s)[1].device.id
  expect(deviceStatus(id, { ...s, devices: { ...s.devices, pingBlocked: [id] } })).toBe('online')
})
test('a failed machine\'s devices are unknown, never offline, until its work is taken over', () => {
  const noFailover = live({ failover: false })
  const name = noFailover.fleet.roles.snmp[0]
  const failed = failMachine(noFailover, name)
  const polled = devicesPolledBy(failed, name)
  expect(polled.length).toBeGreaterThan(0)
  expect(polled.every((id) => deviceStatus(id, failed) === 'unknown')).toBe(true)
  expect(deviceStatusCounts(failed).offline).toBe(0)
})
test('the counts add up', () => {
  const s = live(), c = deviceStatusCounts(s)
  expect(c.online + c.offline + c.unknown).toBe(c.monitored)
})
```

  (`live({ failover: false })` is the same state without a failover machine; `devicesPolledBy` is
  whatever revision 2 calls the devices a machine's container takes; add either to
  `logic/testStates.ts` if missing.)
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): online or offline from ping, unknown during a failure"`

### Task 2: The devices line, and the devices' problems

**Files:**
- Create: `overview/DevicesLine.tsx`
- Modify: `logic/fleetAlerts.ts` (`Problem` gains `devices?: readonly string[]` and
  `clusters?: readonly string[]`; `problems`), `overview/ProblemList.tsx` (**See them** lists a
  problem's devices inline; a problem with clusters shows their command), `overview/FleetOverview.tsx`
- Test: `overview/DevicesLine.test.tsx` (create), `logic/fleetAlerts.test.ts`, `overview/ProblemList.test.tsx`

**Interfaces:**
- Consumes: `missedPingsWords` and `PollingState.offlineAfter` (01 T10).
- Produces: the line "10,412 devices · 10,380 online · 32 offline · online or offline comes from
  ping, offline after 3 missed pings in a row" (counts from `deviceStatusCounts`; "· N unknown"
  before the last part when any; the count is `missedPingsWords(s.polling.offlineAfter)`) at the
  top of the Overview; device problems: `${n} devices are offline: they missed ${count} pings in a row.`
  ("1 device is offline: it missed …" for one device, and "a ping" in place of "1 pings in a row"
  for a count of 1);
  `${n} devices are online but stopped answering SNMP, so their metrics stopped.`;
  for devices that don't answer ping, one: "TX-DAL-DC01-FW1 doesn't answer ping, so its status comes
  from its SNMP data until you allow ping from your machines.", or for several "TX-DAL-DC01-FW1 and
  TX-DAL-DC01-FW2 don't answer ping, so their status comes from their SNMP data until you allow ping
  from your machines." (names joined as revision 2 joins lists; "1 device is" for one).

- [ ] **Step 1: Write the failing tests** — the line's text for `live()` with 32 devices offline; the
  three problems' texts and their device lists; **See them** shows the 32 hostnames in the list;
  with `setOfflineAfter(…, 5)`, the line ends "offline after 5 missed pings in a row" and the
  problem reads "32 devices are offline: they missed 5 pings in a row."; with a count of 1, "they
  missed a ping."
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the Overview's devices line and their problems"`

### Task 3: Failure banners: unknown status, and a cluster's machine

**Files:**
- Modify: `logic/failover.ts` (`failureBanners`), `overview/RecoveryPanel.tsx`
- Test: `logic/failover.test.ts`, `overview/RecoveryPanel.test.tsx`

**Interfaces:**
- Produces: revision 2's banner gains, when the failed machine polled devices, " Their online or
  offline status was unknown until <failover> took over." (with a failover machine) or " Their online
  or offline status is unknown until a replacement joins." (without); a cluster machine's banner is
  `${cluster}'s machine ${name} is down. The failover machine is standing in. Bring ${name} back, or set up another machine for ${cluster}.`
  (clusters named together read "West and North's machine …", my call), with the cluster's command
  and Copy under it in the panel. Revision 2's Demo "Fail a machine" lists cluster machines too.

- [ ] **Step 1: Write the failing tests** — the two status sentences on a failed no-cluster SNMP
  machine, with and without a failover machine; the cluster banner's text and its command
  (`-e NR_CLUSTERS=west`) for a failed West machine in `withClustersLive()` with a failover machine.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): failure banners say status was unknown, and name a cluster's machine"`

### Task 4: Credential alerts, and the Demo's credential change

**Files:**
- Create: `logic/credentialAlerts.ts`, `overview/CredentialAlerts.tsx`
- Modify: `logic/fleetAlerts.ts` (a problem for each device that answers none), `overview/FleetOverview.tsx`
  (the alerts stack), `NetworkAgentDemoControls.tsx`
- Test: `logic/credentialAlerts.test.ts` (create), `overview/CredentialAlerts.test.tsx` (create),
  `NetworkAgentDemoControls.test.tsx`

**Interfaces:**
- Consumes: `answeredTo`, `answeredToLabel` (phase 01); `s.devices.credentialChanged`.
- Produces: `export interface CredentialAlert { deviceId: string; text: string; switched: boolean }`;
  `credentialAlerts(s): CredentialAlert[]`, one per changed device:
  switched, `${host} stopped answering to ${before}. It answers to ${after}, which polling now uses.`;
  none, `${host} no longer answers to any of ${owner} credentials.` (owner "the setup's", or the
  cluster's name with "'s"), with a link to the credentials through the setup summary's edit link
  for What to monitor; the none device is also a device problem with the same text.
  `changeDeviceCredentials(s): NetworkAgentState` (the Demo: `NY-NYC-HQ01-SW1` → `'switched'`,
  `NY-NYC-HQ01-UPS1` → `'none'`); the Demo button "Change a credential on the devices".

- [ ] **Step 1: Write the failing tests**

```ts
test('one device switches credential and one answers none, each with its alert', () => {
  const s = changeDeviceCredentials(live())
  expect(credentialAlerts(s).map((a) => a.text)).toEqual([
    'NY-NYC-HQ01-SW1 stopped answering to SNMPv3 user nr-poller. It answers to SNMPv2c community 1, which polling now uses.',
    "NY-NYC-HQ01-UPS1 no longer answers to any of the setup's credentials.",
  ])
  expect(problems(s).some((p) => p.text === "NY-NYC-HQ01-UPS1 no longer answers to any of the setup's credentials.")).toBe(true)
})
test('the device that answers none stays online from ping', () => {
  const s = changeDeviceCredentials(live())
  const ups = buildInventory().find((d) => d.hostname === 'NY-NYC-HQ01-UPS1')!
  expect(deviceStatus(ups.id, s)).toBe('online')
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement**; the alerts sit in the Overview's alerts
  stack after the recovery panel.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): alerts when a device's credential stops working"`

### Task 5: Clusters on the Overview: capacity, waiting, commands

**Files:**
- Modify: `logic/roleCapacity.ts` (per cluster group), `logic/fleetAlerts.ts` (waiting),
  `overview/CapacityAlerts.tsx`, `overview/FleetMachinesTable.tsx` (each SNMP machine's clusters),
  the Overview's "Add a machine" command (each cluster's command too), `NetworkAgentDemoControls.tsx`
- Test: `logic/roleCapacity.test.ts`, `logic/fleetAlerts.test.ts`, `overview/CapacityAlerts.test.tsx`

**Interfaces:**
- Consumes: `clusterGroups`, `clusterPlans`, `CAPACITY_ALERT_AT` (90), `s.fleet.grownClusters`.
- Produces: a cluster group's capacity alert at 90%: one cluster, `${name} is at ${pct}% of what its ${n} machine(s) take`,
  with Add a machine giving the cluster's command; a shared group, `${a} and ${b} need more than this machine takes. Set up another machine for one of them.`;
  the problem `${name} is waiting for its machine` (agent or machine issue, `clusters: [id]`, so its
  command shows) while monitoring has started and the cluster has devices but no connected machine;
  `growSmallClusters(s)` (the Demo "Grow the small store clusters": puts every small cluster in
  `fleet.grownClusters`, whose devices then load four times as much).

- [ ] **Step 1: Write the failing tests** — waiting problem for North in `withClustersLive()` after
  the start; none once a North machine joins; with West and North sharing one machine and
  `growSmallClusters`, the shared alert text; the Machines table lists "West" on West's machine.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): clusters' capacity alerts, waiting problem and commands on the Overview"`

### Task 6: Devices that refuse the failover machine

**Files:**
- Modify: `logic/fleetAlerts.ts`, `NetworkAgentDemoControls.tsx`
- Test: `logic/fleetAlerts.test.ts`, `NetworkAgentDemoControls.test.tsx`

**Interfaces:**
- Consumes: `machineAddress` (phase 06), `deviceCluster`, `s.devices.refuseFailover`.
- Produces: per cluster (or "devices in no cluster"), a device or network problem
  `${n} devices in ${where} don't accept SNMP from the failover machine (${address}). Add it to their access lists, or they go unpolled while it stands in.`;
  while the failover machine stands in for their machine, those devices aren't polled (their status
  still comes from ping); `refuseFailoverSample(s)` (the Demo "Make some devices refuse the failover
  machine": the first 12 monitored devices of the first cluster, or of the setup with no clusters).

- [ ] **Step 1: Write the failing tests** — the problem's text for `withClustersLive()` with a
  failover machine and the Demo applied (`12 devices in West don't accept SNMP from the failover
  machine (10.20.1.<n>)…`); no problem without a failover machine.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): devices that won't answer the failover machine"`

### Task 7: Traps on the Overview, and senders in New devices

**Files:**
- Create: `overview/TrapsLine.tsx`
- Modify: `overview/FleetOverview.tsx`, `overview/NewDevicesPage.tsx`, `NetworkAgentDemoControls.tsx`,
  `logic/monitor.ts` (adding a sender's address to step 2's list)
- Test: `overview/TrapsLine.test.tsx` (create), `overview/NewDevicesPage.test.tsx`, `NetworkAgentDemoControls.test.tsx`

**Interfaces:**
- Consumes: `trapsInForce`, `s.devices.traps`.
- Produces: with traps in force and monitoring started, the line
  `Traps · ${today} today, each tied to its device · ${n} devices sent traps but aren't monitored · Review`
  (the last part only when any; Review opens New devices); New devices lists each unknown sender by
  address, marked "Sent traps", with **Add** (puts the address in step 2's main list as a live edit,
  and the row then says "Added to What to monitor; the next discovery checks it.") and **Ignore**
  (drops it); `sendTraps(s)` (the Demo "Send traps": `today` + 1,204, and three senders
  `10.66.1.10`, `10.66.1.11`, `10.66.1.12`, outside the sample's ranges, my call). A sender that
  another setup monitors isn't listed.

- [ ] **Step 1: Write the failing tests** — the line after `sendTraps(live-with-traps)`: "Traps · 1,204
  today, each tied to its device · 3 devices sent traps but aren't monitored · Review"; New devices
  shows the three marked "Sent traps"; Add puts `10.66.1.10` in `monitor.targetsText`; Ignore drops
  one; no line with traps off.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): traps on the Overview, and their unknown senders"`

### Task 8: The Demo's device events

**Files:**
- Modify: `NetworkAgentDemoControls.tsx`, `logic/deviceStatus.ts` (the Demo reducers)
- Test: `NetworkAgentDemoControls.test.tsx`

**Interfaces:**
- Produces: `takeDevicesOffline(s)` ("Take some devices offline": the 32 monitored devices of the
  first store site go into `devices.offline`); `stopSnmpOnDevices(s)` ("Stop SNMP on a device that
  still answers ping": three monitored SNMP devices of the head office go into `devices.snmpStopped`);
  each button off once applied, and Reset clears them with the rest.

- [ ] **Step 1: Write the failing tests** — after each button, the devices line and problems show
  32 offline, then 3 "online but stopped answering SNMP".
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the Demo takes devices offline and stops SNMP on some"`

### Task 9: The Overview's notes, the online or offline note first

**Files:**
- Modify: `notes/liveNotes.ts` (keys `liveDeviceStatus`, `liveDevicesLine`, `liveCredentialAlerts`,
  `liveClusters`, `liveTraps`, `liveAccessLists`), the components above (pins)
- Test: `overview/FleetOverview.test.tsx`

**Interfaces:**
- Produces (the text to use):
  - `liveDeviceStatus`, engineering, "Online or offline comes from ping, not the metrics stream",
    beside the devices line. *Today:* "Online or offline is judged from the metrics stream, so a
    changed credential, an SNMP timeout or an agent outage looks like the device went down. A
    ping-only device is a container type of its own and creates an entity of its own, and it's
    pinged once a second." *New:* "A device is online while it answers ping, and offline after the
    customer's number of missed pings in a row, 3 unless they change it. Ping goes out once a minute
    by default. SNMP data stopping while ping answers is a polling problem, not an outage. A
    ping-only device is the device's one entity, as when SNMP polls it." *Why:* "Parity with the
    API-based integrations, such as Meraki's, which take each device's status from the vendor's API.
    The count is the customer's because ping isn't fully reliable: devices and firewalls drop or
    rate-limit pings, so one lost ping mustn't mark a device offline." *Must get right:* "No
    ping-only device ever creates an entity of its own. Moving a device to ping only, or back, keeps
    its entity and its history. An outage of the agent's own machines never marks devices offline.
    A device that blocks ping is flagged, never shown offline. Only misses in a row count, the first
    answered ping brings a device back online, and a changed count applies from the next ping."
    *Open questions:* "Can the ping-only work be merged into the SNMP poller? What counts as one
    missed ping, and how are round-trip time and packet loss measured at one ping a minute? How does
    a device that has only ever answered ping get its one entity?"
  - `liveDevicesLine`, behaviour, "Devices". *What happens:* "The counts come from ping: a device is
    offline after the setup's number of missed pings in a row. Devices of a machine that has failed
    show as unknown until another machine takes over." *Backend:* "Each device's status is reported
    with its entity."
  - `liveCredentialAlerts`, behaviour, "Credential alerts". *What happens:* "When a device stops
    answering to its credential, polling carries on with another of its allowed credentials if one
    works, and an alert says so. If none works, polling stops and ping still says whether it's
    online." *Backend:* "Only the device's allowed list is tried, never another cluster's."
  - `liveClusters`, behaviour, "Clusters". *What happens:* "Capacity is per cluster, a cluster
    without a machine waits, and a failed cluster machine's work goes to the failover machine with an
    alert." *Backend:* "Bringing a machine back or setting up another is the customer's job."
  - `liveTraps`, behaviour, "Traps". *What happens:* "Every trap is counted with its device. Traps
    from devices that aren't monitored are listed in New devices." *Backend:* "The SNMP polling
    machines receive traps." *Open question:* "How is each trap tied to its device's entity?"
  - `liveAccessLists`, behaviour, "Access lists". *What happens:* "Devices that won't answer a
    machine that may poll them are shown before it matters." *Open question:* "How does the setup
    learn which devices won't answer a machine before that machine has to poll them?"

- [ ] **Step 1: Write the failing test** — with notes on, the Overview (traps on, a cluster, the
  Demo events applied) shows the six titles, `liveDeviceStatus` first in reading order.
- [ ] **Step 2: Run it** — FAIL. **Step 3: Add the texts and pins.**
- [ ] **Step 4: Run it, `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40`; look at the
  Overview at 1280 and 1366 pixels, notes on and off** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the Overview's notes for status, credentials, clusters, traps and access lists"`
