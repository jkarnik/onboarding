import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { applyLiveMonitor, listenersInForce, skipDiscovery, startDiscovery } from './discovery'
import { failMachine } from './failover'
import { fleetMachineRows } from './machineRows'
import { fillSampleMonitor, setFlow, setSyslog } from './monitor'
import { routing } from './routing'
import { startSetup } from './setup'
import { provisionHeader, roleNeeds } from './sizing'
import { agentIntegration } from './summary'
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

test.each(EDITS)('while live, %s, unsaved, leaves the roles and what they need as they were', (_name, edit) => {
  const before = running()
  const edited = edit(before)
  expect(edited.monitor).not.toEqual(before.monitor)
  expect(roleNeeds(edited)).toEqual(roleNeeds(before))
  expect(edited.fleet.roles).toEqual(before.fleet.roles)
})

test.each(EDITS)('while live, %s, unsaved, leaves the row, the diagrams, the machine rows and the plan as they were', (_name, edit) => {
  const before = running()
  const edited = edit(before)
  expect(agentIntegration(edited)).toEqual(agentIntegration(before))
  expect(routing(edited, 'flow')).toEqual(routing(before, 'flow'))
  expect(routing(edited, 'syslog')).toEqual(routing(before, 'syslog'))
  expect(fleetMachineRows(edited)).toEqual(fleetMachineRows(before))
  expect(provisionHeader(edited)).toBe(provisionHeader(before))
})

test('once saved, the row, the diagrams and the plan follow the answers', () => {
  const before = running()
  const saved = applyLiveMonitor(setFlow(before, false))
  expect(agentIntegration(saved)?.summary).toBe('9,870 devices · 3 machines · syslog')
  expect(routing(before, 'flow')).not.toBeNull()
  expect(routing(saved, 'flow')).toBeNull()
  expect(routing(saved, 'syslog')).not.toBeNull()
  expect(provisionHeader(saved)).toBe('Provision 15 machines · 1 vCPU / 1 GB each')
})

// With the first machine down and its work waiting, the row needs attention and names the listeners
// that are saved.
test('the row goes by the listeners saved, not by an unsaved edit', () => {
  const down = failMachine(running(4), 'nyc-netagent-01')
  expect(agentIntegration(down)).toMatchObject({
    status: 'attention', statusLabel: 'Needs attention',
    summary: '9,870 devices · 4 machines · flow + syslog',
  })

  const edited = setSyslog(setFlow(down, false), false)
  expect(agentIntegration(edited)).toEqual(agentIntegration(down))

  // Saved off, the row names no listener, and the failed machine's work still waits.
  const saved = applyLiveMonitor(edited)
  expect(agentIntegration(saved)).toMatchObject({
    status: 'attention', summary: '9,870 devices · 4 machines',
  })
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
  // Syslog off takes the syslog machines away from what the plan needs, once it is applied.
  expect([roleNeeds(ready).syslog, roleNeeds(typed).syslog, roleNeeds(applied).syslog]).toEqual([2, 2, 0])
  expect(agentIntegration(typed)?.summary).toBe('9,870 devices · flow + syslog')
  expect(agentIntegration(applied)?.summary).toBe('9,870 devices · flow')
})
