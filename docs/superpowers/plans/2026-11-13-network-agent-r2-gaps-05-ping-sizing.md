# Revision 2 additions, phase 05: Ping in polling and sizing — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ping is always on; ping-only devices leave the SNMP machines for the plan's Ping only
machines (~8,750 a machine), which join, run, fail over, upgrade and fill up like any role.

**Architecture:** `logic/polling.ts` and `data/normalizePolling.ts` for the rule; `review/PollingDefaults.tsx`
and `review/ProfilesTable.tsx` for the controls; `logic/load.ts`, `logic/plan.ts`, `logic/sizing.ts`,
`logic/roles.ts` for the loads and the plan; revision 2's 08a modules (`logic/roleCapacity.ts`,
`logic/machineRows.ts`, `logic/failover.ts`) and `golive/RoleMachineCards.tsx` for running. Runs
in its own worktree after 01.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §9 (Step 5, Step 6).
**Index:** `2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under `src/features/network-agent/`.

---

### Task 1: Ping is always on

**Files:**
- Modify: `logic/polling.ts` (`setDefault`, `setOverride`, `pollingProblem`, `BOTH_OFF` goes),
  `data/normalizePolling.ts`, `review/PollingDefaults.tsx`, `review/ProfilesTable.tsx`,
  `notes/setupNotes.ts` (key `reviewPingAlways`, pinned to the Ping default)
- Test: `logic/polling.test.ts`, `data/normalizePolling.test.ts`, `review/PollingDefaults.test.tsx`

**Interfaces:**
- Produces: `PING_ALWAYS_ON = 'Ping is always on, since it decides whether a device is online or offline.'`;
  `setDefault(s, 'ping', { on: false, … })` and `setOverride` with Ping `'off'` leave Ping on (the
  interval still changes); SNMP can still be off, by default or per profile, which makes devices
  ping only. The behaviour note `reviewPingAlways`, title "Ping always on": *What happens:* "Ping
  can't be turned off, since it decides whether a device is online or offline; its interval still
  changes." *Backend:* "Every monitored device is pinged. SNMP can still be off by default or per
  profile, which makes devices ping only."

- [ ] **Step 1: Write the failing tests**

```ts
// logic/polling.test.ts
test('Ping can\'t be turned off, but its interval changes', () => {
  const s = setDefault(initialState(), 'ping', { on: false, seconds: 30 })
  expect(s.polling.defaults.ping).toEqual({ on: true, seconds: 30 })
  expect(setOverride(initialState(), 'ruckus-icx', 'ping', 'off').polling.overrides['ruckus-icx']?.ping).toBeUndefined()
})
// data/normalizePolling.test.ts
test('a save with Ping off loads with Ping on, keeping everything else', () => {
  const polling = { defaults: { ping: { on: false, seconds: 10 }, snmp: { on: true, seconds: 120 } },
    overrides: { 'ruckus-icx': { ping: 'off', snmp: 30 }, 'poly-vvx': { snmp: 'off' } } }
  const s = normalizeNetworkAgent({ polling }, initialState())
  expect(s.polling.defaults.ping).toEqual({ on: true, seconds: 10 })
  expect(s.polling.overrides).toEqual({ 'ruckus-icx': { snmp: 30 }, 'poly-vvx': { snmp: 'off' } })
})
// review/PollingDefaults.test.tsx
test('the defaults offer no way to turn Ping off, and say why', () => {
  render(<PollingDefaults />)
  expect(screen.queryByRole('switch', { name: /ping/i })).not.toBeInTheDocument()
  expect(screen.getByText(PING_ALWAYS_ON)).toBeInTheDocument()
})
```

- [ ] **Step 2: Run them** — FAIL. Check `setOverride`'s real signature first and adapt the call.
- [ ] **Step 3: Implement.** The Ping control keeps its interval choices and loses on/off; the
  profiles table's Ping column loses "Off". Replace revision 2's "at least one stays on" rule and its
  message wherever they're used (`grep -rn "BOTH_OFF" src/features/network-agent`).
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): Ping is always on"`

### Task 2: Ping-only devices leave the SNMP machines

**Files:**
- Modify: `logic/load.ts` (`buildLoads`), `logic/plan.ts` (the collector plan packs SNMP devices
  only), `logic/sizing.ts` (`PING_PER_MACHINE`, `pingOnlyCount`)
- Test: `logic/load.test.ts`, `logic/plan.test.ts`, `logic/sizing.test.ts`

**Interfaces:**
- Consumes: `s.review.pingOnly` (phase 01). Phase 04 runs beside this one, so its reducers and the
  devices that answer only ping aren't used here; phase 06 Task 1 adds those to the count.
- Produces: a device in `review.pingOnly` loads as `mode: 'ping'`;
  `PING_PER_MACHINE = Math.floor(COLLECTOR_LIMIT / PING_LOAD)` (8,750);
  `pingOnlyCount(s: NetworkAgentState): number` (monitored devices whose mode is `'ping'`);
  `collectorPlan(s).devices` counts SNMP devices only.

- [ ] **Step 1: Write the failing tests**

```ts
const done = () => skipDiscovery(startDiscovery(fillSampleMonitor(startSetup(initialState()))))
test('one machine pings about 8,750 devices', () => expect(PING_PER_MACHINE).toBe(8750))
test('devices moved to ping only leave the SNMP machines', () => {
  const s = done()
  const pdus = monitoredLoads(s).filter((l) => l.device.category === 'pdu').slice(0, 58).map((l) => l.device.id)
  const moved = { ...s, review: { ...s.review, pingOnly: pdus } }
  expect(collectorPlan(moved).devices).toBe(collectorPlan(s).devices - 58)
  expect(pingOnlyCount(moved)).toBe(58)
})
test('a profile with SNMP off makes its devices ping only too', () => {
  const s = done()
  const pdu = monitoredLoads(s).find((l) => l.device.category === 'pdu')!.device
  const off = setOverride(s, profileIdOf(pdu), 'snmp', 'off')
  expect(pingOnlyCount(off)).toBeGreaterThan(0)
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS; update revision 2 tests whose
  counts included ping-only devices on SNMP machines, with a comment saying why.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): ping-only devices leave the SNMP machines"`

### Task 3: The Ping only role in the plan

**Files:**
- Modify: `logic/sizing.ts` (`roleLoads`, `roleNeeds`, `totalNeeded`, `provisionRows`, `sizingText`),
  `logic/roles.ts` (`roleFill`, `settleRoles`), `logic/roleCapacity.ts` (`takesOne`)
- Test: `logic/sizing.test.ts`, `logic/roles.test.ts`, `logic/roleCapacity.test.ts`

**Interfaces:**
- Produces: `roleLoads(s).ping` (`pingOnlyCount`); `roleNeeds(s).ping = ceil(pingOnlyCount / PING_PER_MACHINE)`,
  `0` with none; failover counted when any role needs a machine; `totalNeeded` includes ping;
  `provisionRows` puts "Ping only" after "SNMP polling", e.g. load "600 devices", takes "~8,750",
  machines "1"; `sizingText` adds "A ping-only device is about a tenth of an SNMP one, so one machine
  pings about 8,750." when any device is ping only; `takesOne(s, 'ping') = PING_PER_MACHINE`.

- [ ] **Step 1: Write the failing tests**

```ts
const withPingOnly = (n: number) => {
  const s = skipDiscovery(startDiscovery(fillSampleMonitor(startSetup(initialState()))))
  const ids = monitoredLoads(s).filter((l) => l.device.category === 'pdu').slice(0, n).map((l) => l.device.id)
  return { ...s, review: { ...s.review, pingOnly: ids } }
}
test('ping-only devices need a Ping only machine, after SNMP polling', () => {
  const s = withPingOnly(58)
  expect(roleNeeds(s)).toMatchObject({ snmp: 12, ping: 1 })
  const rows = provisionRows(s)
  expect(rows.map((r) => r.label).slice(0, 2)).toEqual(['SNMP polling', 'Ping only'])
  expect(rows[1]).toMatchObject({ load: '58 devices', takes: '~8,750', machines: '1' })
})
test('no ping-only devices, no Ping only row', () => {
  const s = withPingOnly(0)
  expect(roleNeeds(s).ping).toBe(0)
  expect(provisionRows(s).some((r) => r.role === 'ping')).toBe(false)
})
test('the machine after the SNMP ones takes the ping role', () => {
  let s = withPingOnly(58)
  for (let i = 0; i < 13; i++) s = joinMachine(s)
  s = settleRoles(s)
  expect(s.fleet.roles.ping).toEqual([s.machines[12].name])
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.** (`joinMachine` may need a connected first
  machine and go-live state; build the fixture with `running` from `logic/testStates.ts` if so.)
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the plan's Ping only role"`

### Task 4: Ping only machines on the cards and while running

**Files:**
- Modify: `golive/RoleMachineCards.tsx`, `logic/containers.ts`, `logic/machineRows.ts`,
  `logic/failover.ts`, `logic/upgrade.ts` (only where a role list or `switch` leaves ping out)
- Test: `golive/RoleMachineCards.test.tsx`, `logic/machineRows.test.ts`, `logic/failover.test.ts`

**Interfaces:**
- Produces: a "Ping only · 0 of 1" group after SNMP polling's, its card's share "58 devices"; the
  container key `ping-0@<machine>`; the failover machine takes over a failed Ping only machine's
  container and slot as for any role; the rolling upgrade includes Ping only machines; the
  Overview's machines table shows the role "Ping only" with its devices; a capacity alert "Ping only
  is at 92% of what its 1 machine takes".

- [ ] **Step 1: Write the failing tests** — the card group and share in step 6; `fleetMachineRows`
  naming the role "Ping only" with "58 devices"; `failMachine` on the Ping only machine leaving
  the failover machine in `roles.ping`; `roleCapacityAlerts` with enough ping-only devices (raise
  `pingOnly` to 8,100 ids made up for the test) giving the alert text above.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them, `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40`; look at
  step 6 and the Overview with a ping-only device in the running app** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): Ping only machines run like any role"`
