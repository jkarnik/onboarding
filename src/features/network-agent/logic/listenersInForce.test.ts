import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { applyLiveMonitor, listenersInForce, skipDiscovery, startDiscovery } from './discovery'
import { listenerRows, machineRows } from './fleet'
import { capacityAlerts, problems } from './fleetAlerts'
import { placement } from './machines'
import { fillSampleMonitor, setExtraFlowListener, setFlow, setSyslog } from './monitor'
import { planHeader } from './planText'
import { failMachine, listenerNote } from './recovery'
import { startSetup } from './setup'
import { agentIntegration, listenersDown } from './summary'
import { running, settle, upgrading } from './testStates'

// Outside step 2, everything reads the listener answers in force: step 2's own until the first discovery
// is done, and the saved ones (the snapshot's) from then on, before go live too, because a toggle of
// step 2 that is not applied yet is not what the plan and the running listeners go by. These tests turn a
// listener on or off in step 2 and check that nothing outside step 2 follows until the change is applied
// (applyLiveMonitor).

// The edits of the listener answers that a live step 2 can hold unsaved, and the name of each.
const EDITS: Array<[string, (s: NetworkAgentState) => NetworkAgentState]> = [
  ['flow off', (s) => setFlow(s, false)],
  ['syslog off', (s) => setSyslog(s, false)],
  ['flow and syslog off', (s) => setSyslog(setFlow(s, false), false)],
  ['the extra flow listener on', (s) => setExtraFlowListener(s, true)],
]

// The sample before go live, with discovery done: it has a snapshot, and step 2's button applies an edit.
const discovered = (): NetworkAgentState =>
  skipDiscovery(startDiscovery(fillSampleMonitor(startSetup(initialState()))))

test('while the first discovery runs the answers in force are step 2\'s, even when a snapshot says otherwise', () => {
  const running = startDiscovery(fillSampleMonitor(startSetup(initialState())))
  const draft = setExtraFlowListener(setSyslog(running, false), true)
  expect(draft.discovery.snapshot).toMatchObject({ flow: true, syslog: true })
  expect(listenersInForce(draft)).toEqual({ flow: true, syslog: false, extraFlowListener: true })
  expect(listenersInForce(setFlow(draft, false))).toEqual({
    flow: false, syslog: false, extraFlowListener: false,
  })
})

test('once it is done they are the snapshot\'s before go live too, until an edit is applied', () => {
  const edited = setExtraFlowListener(setSyslog(discovered(), false), true)
  expect(edited.status).toBe('setup')
  expect(listenersInForce(edited)).toEqual({ flow: true, syslog: true, extraFlowListener: false })
  expect(listenersInForce(applyLiveMonitor(edited))).toEqual({
    flow: true, syslog: false, extraFlowListener: true,
  })
})

test('once live they are the snapshot\'s, whatever step 2 holds', () => {
  const live = running()
  expect(listenersInForce(live)).toEqual({ flow: true, syslog: true, extraFlowListener: false })
  const edited = setExtraFlowListener(setSyslog(live, false), true)
  expect(listenersInForce(edited)).toEqual({ flow: true, syslog: true, extraFlowListener: false })
  expect(listenersInForce(setFlow(edited, false))).toEqual(listenersInForce(live))
  // Saving takes the new answers.
  expect(listenersInForce(applyLiveMonitor(edited))).toEqual({
    flow: true, syslog: false, extraFlowListener: true,
  })
})

test('a live demo with no snapshot, and a snapshot with no extra answer, fall back to step 2', () => {
  const live = running()
  const noSnapshot = { ...live, discovery: { ...live.discovery, snapshot: null } }
  expect(listenersInForce(setSyslog(noSnapshot, false))).toMatchObject({ flow: true, syslog: false })
  // A snapshot made before the extra flow listener was kept has no answer for it: step 2's counts.
  const { snapshot } = live.discovery
  if (snapshot === null) throw new Error('a live demo has a snapshot')
  const { extraFlowListener: _kept, ...older } = snapshot
  const oldSave = { ...live, discovery: { ...live.discovery, snapshot: older } }
  expect(listenersInForce(setExtraFlowListener(oldSave, true))).toEqual({
    flow: true, syslog: true, extraFlowListener: true,
  })
  // With flow saved off there is no extra flow listener, whatever step 2 holds.
  const flowOff = { ...oldSave, discovery: { ...oldSave.discovery, snapshot: { ...older, flow: false } } }
  expect(listenersInForce(setExtraFlowListener(flowOff, true))).toMatchObject({
    flow: false, extraFlowListener: false,
  })
})

// The load the plan gives the first machine, which runs the listeners.
const firstLoad = (s: NetworkAgentState): number => placement(s).machines[0].loadPercent

test.each(EDITS)('while live, %s, unsaved, leaves the placement and the collectors as they were', (_name, edit) => {
  const before = running()
  const edited = edit(before)
  expect(edited.monitor).not.toEqual(before.monitor)
  expect(placement(edited)).toEqual(placement(before))
  expect(settle(edited).golive.collectors).toEqual(before.golive.collectors)
})

test.each(EDITS)('once %s is saved, the placement follows it', (_name, edit) => {
  const before = running()
  const saved = applyLiveMonitor(edit(before))
  expect(saved).not.toBe(before)
  expect(firstLoad(saved)).not.toBe(firstLoad(before))
})

// The second of three machines stops responding. Its collectors find room for one of them only, so
// the rest wait. With a listener off the first machine has room for one more, and that one starts.
test('a collector that waits is started by the save of a listener edit, and not by the edit', () => {
  const down = settle(failMachine(running(3), 'nyc-netagent-02'))
  const started = (s: NetworkAgentState): number => Object.keys(s.golive.collectors).length
  expect(started(down)).toBe(8)

  const edited = setFlow(down, false)
  expect(started(settle(edited))).toBe(8)
  expect(settle(edited).golive.collectors).toEqual(down.golive.collectors)
  // Turned back on, the edit is gone and nothing has started or stopped.
  expect(settle(setFlow(edited, true)).golive.collectors).toEqual(down.golive.collectors)

  expect(started(settle(applyLiveMonitor(edited)))).toBe(9)
})

test.each(EDITS)('while live, %s, unsaved, leaves the row, the listener rows and the plan as they were', (_name, edit) => {
  const before = running()
  const edited = edit(before)
  expect(agentIntegration(edited)).toEqual(agentIntegration(before))
  expect(listenerRows(edited)).toEqual(listenerRows(before))
  expect(machineRows(edited)).toEqual(machineRows(before))
  expect(planHeader(edited)).toBe(planHeader(before))
})

test('once saved, the row, the listener rows, the machine rows and the plan follow the answers', () => {
  const before = running()
  const saved = applyLiveMonitor(setFlow(before, false))
  expect(agentIntegration(saved)?.summary).toBe('9,870 devices · 3 machines · syslog')
  expect(listenerRows(saved).map(({ kind }) => kind)).toEqual(['syslog'])
  expect(planHeader(saved)).toBe(
    '9,870 devices · 12 SNMP collectors + syslog · needs ~12 vCPU on 3 machines',
  )
  // Flow took CPU, memory and network of the first machine. The other two are as they were.
  const [now, was] = [machineRows(saved), machineRows(before)]
  expect(now[0]).toMatchObject({ cpu: 55, memory: 62, networkIn: '1.9 MB/s', collectors: 3 })
  expect(was[0]).toMatchObject({ cpu: 70, memory: 73, networkIn: '2.3 MB/s', collectors: 3 })
  expect(now.slice(1)).toEqual(was.slice(1))
})

// The extra flow listener has no row of its own, but it takes room on the first machine.
test('once saved, the extra flow listener fills the first machine more, and has no row', () => {
  const before = running()
  const saved = applyLiveMonitor(setExtraFlowListener(before, true))
  expect([firstLoad(before), firstLoad(saved)]).toEqual([88, 100])
  expect(machineRows(before)[0]).toMatchObject({ cpu: 70, memory: 73 })
  expect(machineRows(saved)[0]).toMatchObject({ cpu: 80, memory: 84 })
  expect(listenerRows(saved)).toEqual(listenerRows(before))
})

// The first machine runs the listeners. With it down and its collectors covered by the others, the
// listeners are all that needs attention, and they are named by what is saved.
test('the row and the listener note go by the listeners saved, not by an unsaved edit', () => {
  const down = failMachine(running(4), 'nyc-netagent-01')
  expect(agentIntegration(down)).toMatchObject({
    status: 'attention', statusLabel: 'Needs attention',
    summary: '9,870 devices · 4 machines · flow + syslog',
  })
  expect(listenerNote(down)).toMatch(/^Your devices send flow and syslog to /)

  const edited = setSyslog(setFlow(down, false), false)
  expect(agentIntegration(edited)).toEqual(agentIntegration(down))
  expect(listenerNote(edited)).toBe(listenerNote(down))
  expect(listenersDown(edited)).toEqual(['flow', 'syslog'])

  // Saved off, no listener runs, so none is down.
  const saved = applyLiveMonitor(edited)
  expect(agentIntegration(saved)).toMatchObject({
    status: 'running', summary: '9,870 devices · 4 machines',
  })
  expect(listenerNote(saved)).toBeNull()
  expect(listenersDown(saved)).toEqual([])
})

// The words of the Overview's problems.
const texts = (s: NetworkAgentState): string[] => problems(s).map(({ text }) => text)

test('the problems about the listeners name the ones in force, not an unsaved edit', () => {
  const upgrade = upgrading(running(), 'nyc-netagent-01')
  expect(texts(upgrade)).toContain('Flow and syslog pause while nyc-netagent-01 upgrades.')
  const edited = setFlow(upgrade, false)
  expect(texts(edited)).toEqual(texts(upgrade))
  expect(texts(applyLiveMonitor(edited))).toContain('Syslog pauses while nyc-netagent-01 upgrades.')

  const down = failMachine(running(), 'nyc-netagent-01')
  expect(texts(down)).toContain('Flow and syslog stop while nyc-netagent-01 is offline.')
  expect(texts(setSyslog(down, false))).toEqual(texts(down))
  expect(texts(applyLiveMonitor(setSyslog(down, false)))).toContain(
    'Flow stops while nyc-netagent-01 is offline.',
  )
})

// Two machines hold 8 of the 12 collectors beside the listeners. The second is at 94%, and polling
// half as often would bring it to 56%. That is worked out over the shares the machines have now,
// which the listeners decide.
test('the capacity warnings go by the listeners in force, not an unsaved edit', () => {
  const two = running(2)
  const alerts = capacityAlerts(two)
  expect(alerts.map(({ machine }) => machine)).toEqual(['nyc-netagent-02'])
  const edited = setSyslog(setFlow(two, false), false)
  expect(capacityAlerts(edited)).toEqual(alerts)
  // Saved, the first machine has the room the listeners took, and is as full as the second.
  expect(capacityAlerts(applyLiveMonitor(edited)).map(({ machine }) => machine)).toEqual([
    'nyc-netagent-01', 'nyc-netagent-02',
  ])
})

// Before go live, once discovery is done, step 2's button applies an edit as Save changes does once live,
// and everything outside step 2 follows the edit when it is applied, not as it is typed.
test('before go live, everything outside step 2 follows step 2 once its edit is applied', () => {
  const ready = discovered()
  expect(ready.status).toBe('setup')
  const typed = setSyslog(ready, false)
  const applied = applyLiveMonitor(typed)
  expect(planHeader(ready)).toContain('SNMP collectors + flow + syslog ·')
  expect(planHeader(typed)).toBe(planHeader(ready))
  expect(planHeader(applied)).toContain('SNMP collectors + flow ·')
  expect(planHeader(applyLiveMonitor(setFlow(typed, false)))).toMatch(/SNMP collectors · needs/)
  // Syslog off gives the first machine room for a fourth collector, once it is applied.
  const firstHolds = (s: NetworkAgentState): number => placement(s).machines[0].collectorIds.length
  expect([firstHolds(ready), firstHolds(typed), firstHolds(applied)]).toEqual([3, 3, 4])
  expect(agentIntegration(typed)?.summary).toBe('9,870 devices · flow + syslog')
  expect(agentIntegration(applied)?.summary).toBe('9,870 devices · flow')
})
