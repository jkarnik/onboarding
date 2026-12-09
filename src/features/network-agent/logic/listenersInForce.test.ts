import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { applyLiveMonitor, listenersInForce, skipDiscovery, startDiscovery } from './discovery'
import { failMachine } from './failover'
import { listenerRows, machineRows } from './fleet'
import { capacityAlerts } from './fleetAlerts'
import { placement } from './machines'
import { fillSampleMonitor, setFlow, setSyslog } from './monitor'
import { startSetup } from './setup'
import { provisionHeader } from './sizing'
import { agentIntegration, listenersDown } from './summary'
import { running } from './testStates'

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
]

// The sample before go live, with discovery done: it has a snapshot, and step 2's button applies an edit.
const discovered = (): NetworkAgentState =>
  skipDiscovery(startDiscovery(fillSampleMonitor(startSetup(initialState()))))

test('while the first discovery runs the answers in force are step 2\'s, even when a snapshot says otherwise', () => {
  const running = startDiscovery(fillSampleMonitor(startSetup(initialState())))
  const draft = setSyslog(running, false)
  expect(draft.discovery.snapshot).toMatchObject({ flow: true, syslog: true })
  expect(listenersInForce(draft)).toEqual({ flow: true, syslog: false })
  expect(listenersInForce(setFlow(draft, false))).toEqual({ flow: false, syslog: false })
})

test('once it is done they are the snapshot\'s before go live too, until an edit is applied', () => {
  const edited = setSyslog(discovered(), false)
  expect(edited.status).toBe('setup')
  expect(listenersInForce(edited)).toEqual({ flow: true, syslog: true })
  expect(listenersInForce(applyLiveMonitor(edited))).toEqual({ flow: true, syslog: false })
})

test('once live they are the snapshot\'s, whatever step 2 holds', () => {
  const live = running()
  expect(listenersInForce(live)).toEqual({ flow: true, syslog: true })
  const edited = setSyslog(live, false)
  expect(listenersInForce(edited)).toEqual({ flow: true, syslog: true })
  expect(listenersInForce(setFlow(edited, false))).toEqual(listenersInForce(live))
  // Saving takes the new answers.
  expect(listenersInForce(applyLiveMonitor(edited))).toEqual({ flow: true, syslog: false })
})

test('a live demo with no snapshot falls back to step 2', () => {
  const live = running()
  const noSnapshot = { ...live, discovery: { ...live.discovery, snapshot: null } }
  expect(listenersInForce(setSyslog(noSnapshot, false))).toMatchObject({ flow: true, syslog: false })
})

test.each(EDITS)('while live, %s, unsaved, leaves the placement as it was', (_name, edit) => {
  const before = running()
  const edited = edit(before)
  expect(edited.monitor).not.toEqual(before.monitor)
  expect(placement(edited)).toEqual(placement(before))
})

test.each(EDITS)('while live, %s, unsaved, leaves the row, the listener rows and the plan as they were', (_name, edit) => {
  const before = running()
  const edited = edit(before)
  expect(agentIntegration(edited)).toEqual(agentIntegration(before))
  expect(listenerRows(edited)).toEqual(listenerRows(before))
  expect(machineRows(edited)).toEqual(machineRows(before))
  expect(provisionHeader(edited)).toBe(provisionHeader(before))
})

test('once saved, the row, the listener rows, the machine rows and the plan follow the answers', () => {
  const before = running()
  const saved = applyLiveMonitor(setFlow(before, false))
  expect(agentIntegration(saved)?.summary).toBe('9,870 devices · 3 machines · syslog')
  expect(listenerRows(saved).map(({ kind }) => kind)).toEqual(['syslog'])
  expect(provisionHeader(saved)).toBe('Provision 15 machines · 1 vCPU / 1 GB each')
  // Flow took CPU, memory and network of the first machine, so with it off the first machine has room
  // for a fourth collector, which the sharing gives it.
  const [now, was] = [machineRows(saved), machineRows(before)]
  expect(was[0]).toMatchObject({ cpu: 70, memory: 73, networkIn: '2.3 MB/s', collectors: 3 })
  expect(now[0]).toMatchObject({ cpu: 70, memory: 79, networkIn: '2.6 MB/s', collectors: 4 })
})

// The first machine runs the listeners. With it down and its collectors covered by the others, the
// listeners are all that needs attention, and they are named by what is saved.
test('the row goes by the listeners saved, not by an unsaved edit', () => {
  const down = failMachine(running(4), 'nyc-netagent-01')
  expect(agentIntegration(down)).toMatchObject({
    status: 'attention', statusLabel: 'Needs attention',
    summary: '9,870 devices · 4 machines · flow + syslog',
  })
  expect(listenersDown(down)).toEqual(['flow', 'syslog'])

  const edited = setSyslog(setFlow(down, false), false)
  expect(agentIntegration(edited)).toEqual(agentIntegration(down))
  expect(listenersDown(edited)).toEqual(['flow', 'syslog'])

  // Saved off, no listener runs, so none is down.
  const saved = applyLiveMonitor(edited)
  expect(agentIntegration(saved)).toMatchObject({
    status: 'running', summary: '9,870 devices · 4 machines',
  })
  expect(listenersDown(saved)).toEqual([])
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
  expect(provisionHeader(ready)).toBe('Provision 23 machines · 1 vCPU / 1 GB each')
  expect(provisionHeader(typed)).toBe(provisionHeader(ready))
  expect(provisionHeader(applied)).toBe('Provision 21 machines · 1 vCPU / 1 GB each')
  expect(provisionHeader(applyLiveMonitor(setFlow(typed, false)))).toBe(
    'Provision 13 machines · 1 vCPU / 1 GB each',
  )
  // Syslog off gives the first machine room for a fourth collector, once it is applied.
  const firstHolds = (s: NetworkAgentState): number => placement(s).machines[0].collectorIds.length
  expect([firstHolds(ready), firstHolds(typed), firstHolds(applied)]).toEqual([3, 3, 4])
  expect(agentIntegration(typed)?.summary).toBe('9,870 devices · flow + syslog')
  expect(agentIntegration(applied)?.summary).toBe('9,870 devices · flow')
})
