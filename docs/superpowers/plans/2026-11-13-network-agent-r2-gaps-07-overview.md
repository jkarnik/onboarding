# Revision 2 additions, phase 07: Overview — status and alerts — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Overview says how many devices are online and offline, from ping, never offline for
the agent's own failures; it raises the alerts and problems for credentials, clusters, access lists
and traps; the Demo can cause each of them.

**Architecture:** `logic/deviceStatus.ts` (phase 04's file) and new `logic/credentialAlerts.ts`;
revision 2's 08a modules `logic/fleetAlerts.ts` (`problems`), `logic/failover.ts`
(`failureBanners`), `logic/roleCapacity.ts`; since 2026-12-09 also `logic/recovery.ts`,
`logic/roles.ts`, `logic/machineRows.ts`, 06's `logic/trapAddresses.ts`, and `types.ts` with
`data/normalizeFleet.ts` for one field (`FleetState.otherNetwork`); Overview components in
`overview/`; the Demo in `NetworkAgentDemoControls.tsx`; notes in `notes/liveNotes.ts`. Runs in this
checkout after 06. Model: opus for Tasks 3b and 3d.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §4 (Failover,
Discovery, polling and the Overview), §5, §6, §8, §9, §11, §14 item 11; revision 2's spec §5 rule 5
and §7. **Index:** `2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under
`src/features/network-agent/`.
Fixtures: `live()` is the sample, discovered, with every machine the plan needs connected and
monitoring started (revision 2's `running` in `logic/testStates.ts`, or the nearest it has: 08a's
`startedFleet()`). `dcLive()` (added in Task 3) is 06's `dcJoined()` (Data center keeping flow
4,000 and syslog 800, its machines in) with every machine the setup's plan needs then joined (the
Demo's Add every machine the plan needs, the failover machine included), monitoring started and
ticked until every container runs; `dcFlow(s)` is Data center's flow machines in slot order
(`clusterAddresses(s, 'data-center').flow`'s holders).

**Amended 2026-12-09:** a cluster can keep its flow and syslog on machines of its own, each at an
address of its own, with a trap address of its own (06). When such a machine fails, or the one
holding the cluster's trap address, the failover machine takes its place and the address with it,
and the banner says so (Task 3); it stands in only until the cluster has a machine again, which
takes the place and the address back (Task 3b, filling a gap of the first plan: a cluster's
machine can't come back as the failover machine). When the failover machine can't take the address,
as when the cluster is in another network (a new Demo control and `FleetState.otherNetwork`), the
banner says that machine's data isn't received until it's back or replaced (Tasks 3c, 3d, 8). The
Overview's capacity alerts cover a cluster's flow and syslog, and its Flow and syslog section and
Machines table show them by machine and by cluster (Tasks 5, 5b). The failover machine's address in
the access-list problem follows 06's `machineAddress` (Task 6), and the notes follow (Task 9). Spec
§4 Failover and Discovery, polling and the Overview, §6 (Failover), §11, §13's 2026-12-09 my calls,
§14 item 11; revision 2 §5 rule 5 and §7. Tasks 3, 5, 6, 8 and 9 amended; Tasks 3b, 3c, 3d and 5b
added; Tasks 1, 2, 4 and 7 unchanged. In every text of this plan, `${cluster}'s` and `${name}'s` are
`possessive(name)` (01 Task 8, `logic/clusters.ts`): "Data center's", but "West stores'" for a name
ending in s, as the spec writes "West stores' machine la-netagent-01 is down".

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

### Task 3: Failure banners: unknown status, and a cluster's machine (amended 2026-12-09)

**Files:**
- Modify: `logic/failover.ts` (`failureBanners`), `overview/RecoveryPanel.tsx`, `logic/testStates.ts`
  (`dcLive`, `dcFlow`)
- Test: `logic/failover.test.ts`, `overview/RecoveryPanel.test.tsx`

**Interfaces:**
- Consumes: 06's `clusterAddresses`, `addressOfMachine`, `trapAddressesHeld`, `placeClusters`, the
  cluster's command (06 Task 4); phase 12's banner wording.
- Produces: revision 2's banner gains, when the failed machine polled devices, " Their online or
  offline status was unknown until <failover> took over." (with a failover machine) or " Their online
  or offline status is unknown until a replacement joins." (without); a cluster machine's banner is
  `${cluster}'s machine ${name} is down. The failover machine is standing in. Bring ${name} back, or set up another machine for ${cluster}.`
  (clusters named together read "West and North's machine …", my call), with the cluster's command
  and Copy under it in the panel. Revision 2's Demo "Fail a machine" lists cluster machines too.
- From 2026-12-09: when the place it held holds addresses, "The failover machine is standing in"
  becomes "The failover machine is standing in and took over its <addresses>." with each address
  the place holds (06's `addressOfMachine` and `trapAddressesHeld` of the machine now there) as
  "<kind> address <ip>", kind "flow", "syslog" or "trap", joined as revision 2 joins lists:
  `Data center's machine nyc-netagent-05 is down. The failover machine is standing in and took over its flow address 10.30.1.31. Bring nyc-netagent-05 back, or set up another machine for Data center.`
  Without a free failover machine, a cluster machine's banner is phase 12's waiting banner ("…
  Its flow processing (1,333 records a second) and its flow address 10.30.1.31 wait for a
  replacement.") followed by " Bring <name> back, or set up another machine for <cluster>.", with
  the cluster's command under it.

- [ ] **Step 1: Write the failing tests** — the two status sentences on a failed no-cluster SNMP
  machine, with and without a failover machine; the cluster banner's text and its command
  (`-e NR_CLUSTERS=west`) for a failed West machine in `withClustersLive()` with a failover machine;
  in `dcLive()`, failing `dcFlow(s)[0]` gives the banner above with its own name and `-e
  NR_CLUSTERS=data-center` under it, and failing Data center's first SNMP polling machine gives
  "…standing in and took over its trap address 10.30.1.23. …"; with the failover machine failed
  first, failing `dcFlow(s)[0]` gives the waiting form, ending " Bring <name> back, or set up
  another machine for Data center.".
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/failover.test.ts src/features/network-agent/overview/RecoveryPanel.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** `dcLive()` first (the header says how). Machine names in the tests
  come from the state (`dcFlow`, `clusterMachines`), never typed.
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): failure banners say status was unknown, and name a cluster's machine and its address"`
  (ending with the `Co-Authored-By` line).

### Task 3b: The failover machine stands in for a cluster's machine until it has one again (added 2026-12-09)

**Files:**
- Modify: `logic/failover.ts` (`takeOver`), `logic/recovery.ts` (`joinReplacement`), `logic/roles.ts`
  (`settleRoles`)
- Test: `logic/failover.test.ts`, `logic/recovery.test.ts`, `logic/roles.test.ts`

**Interfaces:**
- Consumes: 06's `placeClusters`, `placesOf`, `clusterMachines`, `clusterAddresses`; 08a's `takeOver`,
  `takeWaitingWork`, `failMachine`, `startReplacement`, `joinReplacement`.
- Produces (my calls: spec §4 Failover says the failover machine "is standing in" until the customer
  brings the machine back or sets up another, and a cluster's machine never takes failover, so it
  can't come back as the failover machine the way revision 2's machines do): when a free failover
  machine takes over a cluster's place, of any role, the failed machine waits offline in no role,
  never in the failover list, and the takeover record stays while the failover machine stands in.
  When the failed machine comes back (its replacement joins under its name), it takes the place
  back in the same update, with the place's addresses; the failover machine goes back to the end of
  the failover list, free, and takes any work still waiting (revision 2's rule); the record goes,
  and revision 2's "Restored from your saved setup…" line shows. When another machine named for the
  cluster joins first, it takes the place instead, in the same update (settling gives a stand-in's
  place to a connected machine of its cluster with no role before anything else), and the failover
  machine goes back the same way; the failed machine, when it's back, takes whatever its cluster is
  short of then, or holds no role. A setup machine's takeover is revision 2's, unchanged.

- [ ] **Step 1: Write the failing tests**

```ts
test("a failed Data center flow machine's place and address go to the failover machine, and come back", () => {
  const s = dcLive(), [f0] = dcFlow(s), standIn = s.fleet.roles.failover[0]
  const failed = failMachine(s, f0)
  expect(clusterAddresses(failed, 'data-center').flow[0]).toMatchObject({ ip: '10.30.1.31', holder: standIn })
  expect(roleOf(failed, f0)).toBeNull()
  const back = joinReplacement(startReplacement(failed, f0))
  expect(clusterAddresses(back, 'data-center').flow[0].holder).toBe(f0)
  expect(back.fleet.roles.failover).toContain(standIn)
  expect(back.recovery.takeovers).toEqual([])
})
test('another machine for the cluster takes the place from the failover machine', () => {
  const s = dcLive(), [f0] = dcFlow(s), standIn = s.fleet.roles.failover[0]
  const joined = joinMachine(failMachine(s, f0), { clusters: ['data-center'] })
  expect(clusterAddresses(joined, 'data-center').flow[0].holder).toBe(joined.machines.at(-1)!.name)
  expect(joined.fleet.roles.failover).toContain(standIn)
  expect(roleOf(joinReplacement(startReplacement(joined, f0)), f0)).toBeNull()
})
test("a setup machine's takeover is revision 2's", () => {
  const s = dcLive(), first = addresses(s).flow[0].holder!, standIn = s.fleet.roles.failover[0]
  const back = joinReplacement(startReplacement(failMachine(s, first), first))
  expect(addresses(back).flow[0].holder).toBe(standIn)
  expect(back.fleet.roles.failover).toContain(first)
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/failover.test.ts src/features/network-agent/logic/recovery.test.ts src/features/network-agent/logic/roles.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** Read the comments of `failover.ts` and `recovery.ts` first; revision 2's
  tests of both must pass unchanged.
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the failover machine stands in for a cluster's machine until it has one again"`
  (ending with the `Co-Authored-By` line).

### Task 3c: A cluster in another network: the state and the Demo's reducer (added 2026-12-09)

**Files:**
- Modify: `types.ts` (`FleetState.otherNetwork`), `data/initialState.ts`, `data/normalizeFleet.ts`,
  `logic/failover.ts` (`canPutInOtherNetwork`, `putInOtherNetwork`)
- Test: `data/normalizeFleet.test.ts`, `logic/failover.test.ts`

**Interfaces:**
- Produces: `FleetState.otherNetwork: string[]`, the ids of the clusters the Demo has put in another
  network than the failover machine; `[]` in a new setup and in older saves; a saved list keeps its
  strings once each, in order, and anything else loads as `[]` (my call: one field added here, as
  09 adds `removedClusters`, since only this phase reads it). `canPutInOtherNetwork(s, clusterId):
  boolean` (the cluster is in force, keeps flow or syslog, and isn't in the list yet);
  `putInOtherNetwork(s, clusterId): NetworkAgentState` (adds it, else gives back `s` itself).
  Revision 2's Reset clears it with the rest.

- [ ] **Step 1: Write the failing tests** — a save without `otherNetwork`, or with `[1, 'x', 'x']`,
  loads as `[]` and `['x']`; `putInOtherNetwork(dcLive(), 'data-center')` adds it once, and gives
  `s` back for `west` in `withClustersLive()` (it keeps neither) and for an unknown id.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/data/normalizeFleet.test.ts src/features/network-agent/logic/failover.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the Demo can put a cluster in another network"`
  (ending with the `Co-Authored-By` line).

### Task 3d: What the failover machine can't take from another network (added 2026-12-09)

**Files:**
- Modify: `logic/failover.ts` (`takeWaitingWork`, `takeOver`, the banners), `logic/trapAddresses.ts`
  (`clusterTrapAddress`)
- Test: `logic/failover.test.ts`, `logic/trapAddresses.test.ts`

**Interfaces:**
- Consumes: Task 3c's `otherNetwork`, `putInOtherNetwork`; Task 3b's stand-in; 06's `placeClusters`,
  `clusterAddresses`, `clusterTrapAddress`, the cluster's command.
- Produces (spec §4 Failover and §14 item 11, my calls): a flow or syslog place of a cluster in
  another network is never taken over: the failed machine keeps it, its work waits until it's back
  or replaced, and the failover machine stays free for any other machine. The cluster's SNMP
  polling places are taken over as before, but a stand-in at its first SNMP polling place doesn't
  take its trap address: `clusterTrapAddress` keeps the failed machine as the holder, not live, until
  the place is handed back (Task 3b). The banners, each with the cluster's command under it:
  - a flow or syslog machine: `${cluster}'s machine ${name} is down, and the failover machine can't take over its ${kind} address ${ip}, which is in another network. ${Kind} sent to ${ip} isn't received until ${name} is back or replaced. Bring ${name} back, or set up another machine for ${cluster}.`
    (`kind` "flow" or "syslog", `Kind` "Flow" or "Syslog");
  - the trap address's holder: `${cluster}'s machine ${name} is down. The failover machine is standing in, but can't take over its trap address ${ip}, which is in another network. Traps sent to ${ip} aren't received until ${name} is back or replaced. Bring ${name} back, or set up another machine for ${cluster}.`
  Replace machine works as for any failed machine, and the replacement takes its place back.

- [ ] **Step 1: Write the failing tests**

```ts
test("a Data center flow machine in another network keeps its place, and its flow isn't received", () => {
  const s = putInOtherNetwork(dcLive(), 'data-center'), [f0] = dcFlow(s), standIn = s.fleet.roles.failover[0]
  const failed = failMachine(s, f0)
  expect(failed.recovery.takeovers).toEqual([])
  expect(clusterAddresses(failed, 'data-center').flow[0]).toMatchObject({ ip: '10.30.1.31', holder: f0, live: false })
  expect(failureBanners(failed)).toEqual([`Data center's machine ${f0} is down, and the failover machine can't take over its flow address 10.30.1.31, which is in another network. Flow sent to 10.30.1.31 isn't received until ${f0} is back or replaced. Bring ${f0} back, or set up another machine for Data center.`])
  const other = addresses(failed).flow[0].holder!
  expect(failMachine(failed, other).recovery.takeovers.map((t) => t.by)).toEqual([standIn])
})
test('its trap address stays with the failed machine while the failover machine polls for it', () => {
  const s = putInOtherNetwork(dcLive(), 'data-center'), first = clusterMachines(s, 'data-center')[0]
  const failed = failMachine(s, first)
  expect(clusterTrapAddress(failed, 'data-center')).toMatchObject({ ip: '10.30.1.23', holder: first, live: false })
  expect(failureBanners(failed)[0]).toContain("but can't take over its trap address 10.30.1.23, which is in another network. Traps sent to 10.30.1.23 aren't received until")
})
```

- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/failover.test.ts src/features/network-agent/logic/trapAddresses.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): a cluster's addresses the failover machine can't take, and the alert"`
  (ending with the `Co-Authored-By` line).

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

### Task 5: Clusters on the Overview: capacity, waiting, commands (amended 2026-12-09)

**Files:**
- Modify: `logic/roleCapacity.ts` (per cluster group, and a cluster's flow and syslog),
  `logic/fleetAlerts.ts` (waiting), `overview/CapacityAlerts.tsx`, `overview/FleetMachinesTable.tsx`
  (each machine's clusters), the Overview's "Add a machine" command (each cluster's command too),
  `NetworkAgentDemoControls.tsx`
- Test: `logic/roleCapacity.test.ts`, `logic/fleetAlerts.test.ts`, `overview/CapacityAlerts.test.tsx`

**Interfaces:**
- Consumes: `clusterGroups`, `clusterPlans`, `clusterRoleFill`, `placesOf`, `placeClusters`,
  `keptVolume`, `CAPACITY_ALERT_AT` (90), `s.fleet.grownClusters`; 08a's `takesOne`.
- Produces: a cluster group's capacity alert at 90%: one cluster, `${name} is at ${pct}% of what its ${n} machine(s) take`,
  with Add a machine giving the cluster's command; a shared group, `${a} and ${b} need more than this machine takes. Set up another machine for one of them.`;
  the problem `${name} is waiting for its machine` (agent or machine issue, `clusters: [id]`, so its
  command shows) while monitoring has started and the cluster has devices but no connected machine;
  `growSmallClusters(s)` (the Demo "Grow the small store clusters": puts every small cluster in
  `fleet.grownClusters`, whose devices then load four times as much).
- From 2026-12-09 (spec §4, Discovery, polling and the Overview; revision 2 §7's capacity alerts per
  role, my wording): a cluster that keeps flow or syslog has a capacity alert for each, by 08a's
  rule (its kept volume over its places of the kind at one core each, at 90% or more, or whenever
  it has fewer machines than it needs): `${name}'s flow is at ${pct}% of what its ${n} machine(s) take`,
  or `${name}'s flow has no machines yet` at 100% with none (syslog alike), its Add a machine giving
  the cluster's command, and machines named as phase 12 names those over what one takes. The
  setup's own Flow and Syslog alerts count only the setup's places, so their load is the setup's
  share (05) over its own machines. The Machines table's Cluster column names the cluster of every
  machine named for one, its flow and syslog machines too, and on a failover machine standing in
  the cluster whose place it holds (`placeClusters`).

- [ ] **Step 1: Write the failing tests** — waiting problem for North in `withClustersLive()` after
  the start; none once a North machine joins; with West and North sharing one machine and
  `growSmallClusters`, the shared alert text; the Machines table lists "West" on West's machine.
  For `dcLive()` built with only 2 of Data center's flow machines and none for its syslog: "Data
  center's flow is at 100% of what its 2 machines take" and "Data center's syslog has no machines
  yet", each with Add a machine giving `-e NR_CLUSTERS=data-center`; none in `dcLive()` itself;
  after `raiseFlowVolume(dcLive())`, "Flow is at 150% of what its 5 machines take" (15,000 over the
  setup's 5); the Machines table says "Data center" on `dcFlow(s)[0]`'s row, and on the failover
  machine's once `dcFlow(s)[0]` has failed.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/roleCapacity.test.ts src/features/network-agent/logic/fleetAlerts.test.ts src/features/network-agent/overview/CapacityAlerts.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** (With only part of Data center's machines joined, the Demo's Add every
  machine the plan needs counts the missing ones too; the setup machines it adds past its plan wait
  as failover machines, which changes nothing here.)
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): clusters' capacity alerts, waiting problem and commands on the Overview"`
  (ending with the `Co-Authored-By` line).

### Task 5b: The Overview's flow and syslog by cluster and by machine (added 2026-12-09)

**Files:**
- Modify: `overview/FleetOverview.tsx` (the Flow and syslog section), `logic/machineRows.ts` (the
  role and share of a cluster's flow and syslog machines, and the trap addresses)
- Test: `overview/FleetOverview.test.tsx`, `logic/machineRows.test.ts`

**Interfaces:**
- Consumes: 06's `ClusterDiagrams` (without its trap lines), `addressOfMachine`, `trapAddressesHeld`,
  `machineShare`; 08a's `fleetMachineRows` and its role cell; phase 12's row wording ("Flow · holds
  10.20.0.31 UDP 9995").
- Produces (spec §4, Discovery, polling and the Overview; revision 2 §7, the Overview's flow and
  syslog with each machine's live share): the Overview's "Flow and syslog" section draws, after the
  setup's two diagrams, 06's `ClusterDiagrams`, so each cluster that keeps flow or syslog shows its
  machines with their addresses and live shares; the section shows whenever the setup or a cluster
  has flow or syslog. A cluster's flow or syslog machine's row reads in phase 12's form with its
  cluster's address ("Flow · holds 10.30.1.31 UDP 9995") and its cluster's live share ("1,333
  records a second"). A machine holding a trap address says so in its role cell the same way:
  "SNMP polling · holds 10.20.0.23 UDP 162", and a cluster's "SNMP polling · holds 10.30.1.23 UDP
  162", so the Overview shows where each address went after a failover.

- [ ] **Step 1: Write the failing tests** — the Overview of `dcLive()` shows "How Data center's flow
  reaches New Relic · 4,000 records a second" after the setup's flow diagram; `dcFlow(s)[0]`'s row
  reads "Flow · holds 10.30.1.31 UDP 9995" with "1,333 records a second"; Data center's first SNMP
  polling machine's row ends "holds 10.30.1.23 UDP 162"; once it has failed, the failover machine's
  row says it holds `10.30.1.23`.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/overview/FleetOverview.test.tsx src/features/network-agent/logic/machineRows.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** The section's layout follows 08a's; check it with notes on at 1280 px.
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the Overview's flow and syslog by cluster, and the addresses each machine holds"`
  (ending with the `Co-Authored-By` line).

### Task 6: Devices that refuse the failover machine (amended 2026-12-09)

**Files:**
- Modify: `logic/fleetAlerts.ts`, `NetworkAgentDemoControls.tsx`
- Test: `logic/fleetAlerts.test.ts`, `NetworkAgentDemoControls.test.tsx`

**Interfaces:**
- Consumes: `machineAddress` (phase 06, `logic/allowList.ts`: `10.21.<r>.<n>` since 2026-12-09, so
  it never matches a flow, syslog or trap address), `deviceCluster`, `s.devices.refuseFailover`.
- Produces: per cluster (or "devices in no cluster"), a device or network problem
  `${n} devices in ${where} don't accept SNMP from the failover machine (${address}). Add it to their access lists, or they go unpolled while it stands in.`;
  while the failover machine stands in for their machine, those devices aren't polled (their status
  still comes from ping); `refuseFailoverSample(s)` (the Demo "Make some devices refuse the failover
  machine": the first 12 monitored devices of the first cluster, or of the setup with no clusters).

- [ ] **Step 1: Write the failing tests** — the problem's text for `withClustersLive()` with a
  failover machine and the Demo applied (`12 devices in West don't accept SNMP from the failover
  machine (10.21.0.<n>)…`, n the failover machine's place in `s.machines` from 1); no problem
  without a failover machine.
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

### Task 8: The Demo's device events, and a cluster in another network (amended 2026-12-09)

**Files:**
- Modify: `NetworkAgentDemoControls.tsx`, `logic/deviceStatus.ts` (the Demo reducers)
- Test: `NetworkAgentDemoControls.test.tsx`

**Interfaces:**
- Consumes: Task 3c's `canPutInOtherNetwork`, `putInOtherNetwork`; `clustersInForce`.
- Produces: `takeDevicesOffline(s)` ("Take some devices offline": the 32 monitored devices of the
  first store site go into `devices.offline`); `stopSnmpOnDevices(s)` ("Stop SNMP on a device that
  still answers ping": three monitored SNMP devices of the head office go into `devices.snmpStopped`);
  each button off once applied, and Reset clears them with the rest. From 2026-12-09: **Put a
  cluster in another network**, with a "Cluster" choice listing the clusters `canPutInOtherNetwork`
  allows, in step 2's order, and off when there's none; after it, failing one of that cluster's
  flow or syslog machines, or the one holding its trap address, shows Task 3d's banner (my call on
  the wording; the spec leaves the Demo's set and wording to the builder).

- [ ] **Step 1: Write the failing tests** — after each button, the devices line and problems show
  32 offline, then 3 "online but stopped answering SNMP"; in `dcLive()` the new control offers
  "Data center", puts it in `fleet.otherNetwork`, and is off afterwards; in `withClustersLive()`
  (no cluster keeps flow or syslog) it's off.
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/NetworkAgentDemoControls.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the Demo takes devices offline, stops SNMP on some, and moves a cluster to another network"`
  (ending with the `Co-Authored-By` line).

### Task 9: The Overview's notes, the online or offline note first (amended 2026-12-09)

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
  - `liveClusters`, behaviour, "Clusters" (its text amended 2026-12-09, spec §4 Failover and §14
    item 11). *What happens:* "Capacity is per cluster, for its SNMP polling and for the flow and
    syslog it keeps, and a cluster without a machine waits. A failed cluster machine's work goes to
    the failover machine with an alert, its flow, syslog or trap address with it, until the
    cluster has a machine again. When the failover machine can't take an address, as from another
    network, the alert says that machine's data isn't received until it's back or replaced."
    *Backend:* "Bringing a machine back or setting up another is the customer's job." *Open
    question:* "How does the failover machine take over a cluster's address when the cluster is in
    another region or network?"
  - `liveTraps`, behaviour, "Traps". *What happens:* "Every trap is counted with its device. Traps
    from devices that aren't monitored are listed in New devices." *Backend:* "The SNMP polling
    machines receive traps." *Open question:* "How is each trap tied to its device's entity?"
  - `liveAccessLists`, behaviour, "Access lists". *What happens:* "Devices that won't answer a
    machine that may poll them are shown before it matters." *Open question:* "How does the setup
    learn which devices won't answer a machine before that machine has to poll them?"

- [ ] **Step 1: Write the failing test** — with notes on, the Overview (traps on, a cluster, the
  Demo events applied) shows the six titles, `liveDeviceStatus` first in reading order; for
  `dcLive()` the "Clusters" note's text names the failover machine taking a cluster's address.
- [ ] **Step 2: Run it:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/overview/FleetOverview.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Add the texts and pins.**
- [ ] **Step 4: Run it, then `npx vitest run --minWorkers=1 --maxWorkers=2 2>&1 | tail -n 40` and
  `npm run build 2>&1 | tail -n 20`; look at the Overview at 1280 and 1366 pixels, notes on and
  off, for `live()` and for `dcLive()` with a Data center flow machine failed (the banner, Data
  center's diagrams, the Machines table's Cluster column), then with Data center in another network**
  — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the Overview's notes for status, credentials, clusters, traps and access lists"`
  (ending with the `Co-Authored-By` line).

## Requests (2026-12-09)

- Index: add `FleetState.otherNetwork: string[]` (Task 3c) to the State list, beside 09's
  `removedClusters`; and, under Roles and addresses, that a failover machine standing in for a
  cluster's machine holds the place only until the cluster has a machine again (Task 3b), since a
  cluster's machine can't come back as the failover machine.
- 11 (amendA3): the click path's "a Data center flow machine failed with the failover machine
  taking its address" is Task 3's banner and Task 5b's rows; the advanced pass can add "Put a
  cluster in another network" and the failure banner of Task 3d.

**Self-check against the spec (2026-12-09):** §4 Failover (a cluster's address moving, the alert
when it can't: Tasks 3, 3b, 3d; the Demo: 3c, 8); §4 Discovery, polling and the Overview (capacity
per cluster for flow and syslog, the Machines table: 5; flow and syslog per machine and per
cluster: 5b); §6 Failover (the trap address moves with its place: 3, 3d, 5b); §11's "Clusters" note
(9); §14 item 11 (3d, 9).
