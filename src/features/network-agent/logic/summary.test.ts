import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { FIRST_MACHINE } from '../data/sampleData'
import type { Machine, NetworkAgentState } from '../types'
import {
  advanceDiscovery, applyLiveMonitor, foundDevices, skipDiscovery, startDiscovery,
} from './discovery'
import { addExclusionRule, excludeDevices } from './exclusions'
import { failMachine } from './failover'
import { connectAgentNow } from './install'
import { buildInventory } from './inventory'
import { uncoveredFailures } from './machines'
import { fillSampleMonitor, setFlow, setSyslog, setTargetsText } from './monitor'
import { setOverride } from './polling'
import { REPLACEMENT_TOKEN, joinReplacement, startReplacement } from './recovery'
import { SETUP_STEPS, completeStep, startSetup } from './setup'
import {
  agentIntegration, listenerNames, listenersDown, listenersPart, needsAttention,
} from './summary'
import { formatCount } from './targets'
import { running } from './testStates'

beforeEach(() => localStorage.clear())

const NAME = 'Network Agent – Acme Retail Production'

// A demo in setup with the agent connected (one machine) and the presenter's sample in step 2: flow
// and syslog on. It still stands at step 1.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with the first `n` steps finished, so it stands at step n + 1.
const finished = (s: NetworkAgentState, n: number): NetworkAgentState =>
  SETUP_STEPS.slice(0, n).reduce((acc, { key }) => completeStep(acc, key), s)

// The same demo with discovery run to the end, so all 10,214 devices are found, 9,870 of them monitored.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// A demo that has gone live. Going live is the last step, so setup stays at it.
const live = (s: NetworkAgentState): NetworkAgentState => ({ ...s, status: 'live', currentStep: 'go-live' })

// What Delete says while a setup is in progress, with one machine connected.
const SETUP_DELETE =
  'This stops the setup in progress and disconnects 1 machine. The saved setup and its history are deleted.'

test('nothing while empty', () => {
  expect(agentIntegration(initialState())).toBeNull()
})

test('setting up at step 2', () => {
  const atStep2 = finished(sampleReady(), 1)

  expect(atStep2.currentStep).toBe('monitor')
  expect(agentIntegration(atStep2)).toEqual({
    name: NAME,
    status: 'setup',
    statusLabel: 'Setting up · step 2 of 6',
    summary: '1 machine · flow + syslog',
    resumeStep: 'monitor',
    deleteMessage: SETUP_DELETE,
  })
})

test('before the agent connects there is nothing to say about machines, devices or listeners', () => {
  const atStep1 = startSetup(initialState())

  expect(agentIntegration(atStep1)).toEqual({
    name: NAME,
    status: 'setup',
    statusLabel: 'Setting up · step 1 of 6',
    summary: '',
    resumeStep: 'install',
    deleteMessage: 'This stops the setup in progress. The saved setup and its history are deleted.',
  })
})

test('after discovery', () => {
  const atStep4 = finished(discovered(), 3)

  expect(atStep4.currentStep).toBe('exclude')
  expect(agentIntegration(atStep4)).toEqual({
    name: NAME,
    status: 'setup',
    statusLabel: 'Setting up · step 4 of 6',
    summary: '9,870 devices · 1 machine · flow + syslog',
    resumeStep: 'exclude',
    deleteMessage: SETUP_DELETE, // still a setup in progress, so it does not claim to stop monitoring
  })
})

test('running', () => {
  expect(agentIntegration(live(discovered()))).toEqual({
    name: NAME,
    status: 'running',
    statusLabel: 'Running',
    summary: '9,870 devices · 1 machine · flow + syslog',
    resumeStep: null,
    deleteMessage:
      'This stops monitoring 9,870 devices and disconnects 1 machine. The saved setup and its history are deleted.',
  })
})

test('several machines are counted, and Delete says so, as the spec does', () => {
  const machine = (name: string): Machine => ({ ...FIRST_MACHINE, name })
  const machines = [FIRST_MACHINE, machine('nyc-netagent-02'), machine('nyc-netagent-03')]

  expect(agentIntegration({ ...live(discovered()), machines })).toMatchObject({
    summary: '9,870 devices · 3 machines · flow + syslog',
    deleteMessage:
      'This stops monitoring 9,870 devices and disconnects 3 machines. The saved setup and its history are deleted.',
  })
  expect(agentIntegration({ ...finished(discovered(), 3), machines })?.deleteMessage).toBe(
    'This stops the setup in progress and disconnects 3 machines. The saved setup and its history are deleted.',
  )
})

test('listeners off', () => {
  // Each change to step 2 is applied, as its button applies it once discovery is done.
  const summaryOf = (s: NetworkAgentState) => agentIntegration(applyLiveMonitor(s))?.summary

  expect(summaryOf(setFlow(discovered(), false))).toBe('9,870 devices · 1 machine · syslog')
  expect(summaryOf(setSyslog(discovered(), false))).toBe('9,870 devices · 1 machine · flow')
  // With both off there is no listener part, and no dangling separator.
  expect(summaryOf(setSyslog(setFlow(discovered(), false), false))).toBe('9,870 devices · 1 machine')
})

test('the listeners that are on are named in one place, for every screen that says them', () => {
  // The Go live screen builds its own sentences from these names, so they are shared.
  expect(listenerNames({ flow: true, syslog: true })).toEqual(['flow', 'syslog'])
  expect(listenerNames({ flow: true, syslog: false })).toEqual(['flow'])
  expect(listenerNames({ flow: false, syslog: true })).toEqual(['syslog'])
  expect(listenerNames({ flow: false, syslog: false })).toEqual([])
  expect(listenersPart({ flow: true, syslog: true })).toBe('flow + syslog')
  expect(listenersPart({ flow: false, syslog: true })).toBe('syslog')
  expect(listenersPart({ flow: false, syslog: false })).toBeNull()
})

test('while discovery runs, the devices found so far are counted', () => {
  const running = advanceDiscovery(advanceDiscovery(startDiscovery(sampleReady())))
  const found = foundDevices(running).length

  expect(found).toBeGreaterThan(0)
  expect(found).toBeLessThan(9870)
  expect(agentIntegration(running)?.summary).toBe(`${formatCount(found)} devices · 1 machine · flow + syslog`)
})

test('one device reads "1 device"', () => {
  const [first] = buildInventory()
  const done = skipDiscovery(startDiscovery(setTargetsText(sampleReady(), first.ip)))

  expect(foundDevices(done)).toHaveLength(1) // the fixture holds what it says
  expect(agentIntegration(live(done))).toMatchObject({
    summary: '1 device · 1 machine · flow + syslog',
    deleteMessage:
      'This stops monitoring 1 device and disconnects 1 machine. The saved setup and its history are deleted.',
  })
})

test('devices a rule excludes are found but not monitored, so they are not counted', () => {
  // Of the 10,214 devices found the sample's rules remove 344, and the Polycom rule 5,030 more, which
  // leaves 4,840 monitored.
  const excluded = addExclusionRule(discovered(), 'mac-vendor', 'Polycom')

  expect(foundDevices(excluded)).toHaveLength(10214) // they are still found
  expect(agentIntegration(finished(excluded, 3))?.summary).toBe('4,840 devices · 1 machine · flow + syslog')
  expect(agentIntegration(live(excluded))).toMatchObject({
    summary: '4,840 devices · 1 machine · flow + syslog',
    deleteMessage:
      'This stops monitoring 4,840 devices and disconnects 1 machine. The saved setup and its history are deleted.',
  })
})

test('devices the customer excluded are found but not monitored, so they are not counted', () => {
  const found = discovered()
  const ids = foundDevices(found).slice(0, 10).map((device) => device.id)

  const excluded = excludeDevices(found, ids)
  expect(agentIntegration(excluded)?.summary).toBe('9,860 devices · 1 machine · flow + syslog')
  expect(agentIntegration(live(excluded))?.deleteMessage).toBe(
    'This stops monitoring 9,860 devices and disconnects 1 machine. The saved setup and its history are deleted.',
  )
})

test('devices that are only pinged are monitored, so they are counted', () => {
  // The Poly phones, 5,030 of the 9,870 devices, with SNMP off for their profile: Ping only is still
  // monitoring, so all 9,870 count.
  const phones = setOverride(discovered(), 'poly-vvx', 'snmp', 'off')
  expect(agentIntegration(phones)?.summary).toBe('9,870 devices · 1 machine · flow + syslog')
  expect(agentIntegration(live(phones))?.deleteMessage).toBe(
    'This stops monitoring 9,870 devices and disconnects 1 machine. The saved setup and its history are deleted.',
  )
})

test("a machine that is offline is still one of the setup's machines", () => {
  const offline: Machine = { ...FIRST_MACHINE, name: 'nyc-netagent-02', status: 'offline' }

  expect(agentIntegration({ ...live(discovered()), machines: [FIRST_MACHINE, offline] })).toMatchObject({
    summary: '9,870 devices · 2 machines · flow + syslog',
    deleteMessage:
      'This stops monitoring 9,870 devices and disconnects 2 machines. The saved setup and its history are deleted.',
  })
  // Even when the only machine is the one that is offline.
  const lone = { ...live(discovered()), machines: [{ ...FIRST_MACHINE, status: 'offline' as const }] }
  expect(agentIntegration(lone)?.summary).toBe('9,870 devices · 1 machine · flow + syslog')
})

test('nothing needs attention while no machine has stopped responding', () => {
  for (const s of [initialState(), sampleReady(), live(discovered()), running(), running(4)]) {
    expect(needsAttention(s)).toBe(false)
  }
})

// Three machines hold 3 / 5 / 4. When the second stops responding the first is full and the third
// has room for one of its five, so four collectors wait: the failure is not covered.
test('a machine that stopped responding, with no room for its collectors, needs attention', () => {
  const s = failMachine(running(), 'nyc-netagent-02')
  expect(needsAttention(s)).toBe(true)
  expect(agentIntegration(s)).toMatchObject({ status: 'attention', statusLabel: 'Needs attention' })
  // The machine is still one of the setup's, so it still counts.
  expect(agentIntegration(s)?.summary).toBe('9,870 devices · 3 machines · flow + syslog')
})

// A fourth machine has room for the second one's collectors: the failure is covered and data goes
// on, so the row says Running.
test('one whose collectors all found room does not', () => {
  const s = failMachine(running(4), 'nyc-netagent-02')
  expect(needsAttention(s)).toBe(false)
  expect(agentIntegration(s)).toMatchObject({ status: 'running', statusLabel: 'Running' })
})

// Whether a failure is covered is worked out from where the collectors run, so it changes with the
// machines: the second and then the third of four stop responding and the six collectors of the
// two find room for two only.
test('it follows where the collectors run: a second failure uncovers the first', () => {
  const first = failMachine(running(4), 'nyc-netagent-02')
  const second = failMachine(first, 'nyc-netagent-03')
  expect([first, second].map(needsAttention)).toEqual([false, true])
})

test('a replacement that is on its way needs attention, whether or not the failure was covered', () => {
  const failed = failMachine(running(4), 'nyc-netagent-02')
  const replacing = { name: 'nyc-netagent-02', token: REPLACEMENT_TOKEN, ticks: 0 }
  expect(needsAttention({ ...failed, recovery: { ...failed.recovery, replacing } })).toBe(true)
})

test('a failed name that no machine has needs no attention', () => {
  const s = running()
  expect(needsAttention({ ...s, recovery: { ...s.recovery, failed: ['nyc-netagent-07'] } })).toBe(false)
})

// Four machines share the collectors 3 / 3 / 3 / 3, and the others have room for the three of the
// first, so its failure is covered. But the first machine runs the flow and syslog listeners, and
// devices keep sending to its address: the customer has to give the new machine that IP or point
// the DNS name at it, as the listener note says.
test.each([
  ['flow and syslog', {}],
  ['flow only', { syslog: false }],
  ['syslog only', { flow: false }],
])('the first machine down needs attention while %s is on, though its collectors found room', (
  _on, monitor,
) => {
  const s = failMachine(running(4, monitor), 'nyc-netagent-01')
  expect(uncoveredFailures(s)).toEqual([])
  expect(needsAttention(s)).toBe(true)
  expect(agentIntegration(s)).toMatchObject({ status: 'attention', statusLabel: 'Needs attention' })
})

test('the first machine down needs no attention with neither listener on and its collectors covered', () => {
  const s = failMachine(running(4, { flow: false, syslog: false }), 'nyc-netagent-01')
  expect(s.recovery.failed).toEqual(['nyc-netagent-01'])
  expect(needsAttention(s)).toBe(false)
  expect(agentIntegration(s)).toMatchObject({ status: 'running', statusLabel: 'Running' })
})

// The listeners are the first machine's, so another machine down leaves them alone.
test('another machine down, with its collectors covered, needs no attention while a listener is on', () => {
  expect(needsAttention(failMachine(running(4, { syslog: false }), 'nyc-netagent-04'))).toBe(false)
})

test('the first machine down with no room for its collectors needs attention, whatever is on', () => {
  const s = failMachine(running(3, { flow: false, syslog: false }), 'nyc-netagent-01')
  expect(uncoveredFailures(s)).toEqual(['nyc-netagent-01'])
  expect(needsAttention(s)).toBe(true)
})

test("the row is back to Running when a new machine takes the first one's place", () => {
  const failed = failMachine(running(4), 'nyc-netagent-01')
  const asked = startReplacement(failed, 'nyc-netagent-01')
  expect(needsAttention(asked)).toBe(true)
  expect(needsAttention(joinReplacement(asked))).toBe(false)
})

// The listeners that are down are the ones step 2 has on, while the first machine, which runs them,
// has stopped responding: the same names the listener note says, in the order of listenerNames.
test('listenersDown: the listeners that are on, while the first machine is down', () => {
  const [one, two] = ['nyc-netagent-01', 'nyc-netagent-02']
  expect(listenersDown(failMachine(running(), one))).toEqual(['flow', 'syslog'])
  expect(listenersDown(failMachine(running(3, { syslog: false }), one))).toEqual(['flow'])
  expect(listenersDown(failMachine(running(3, { flow: false }), one))).toEqual(['syslog'])
  expect(listenersDown(failMachine(running(3, { flow: false, syslog: false }), one))).toEqual([])
  // None while the first machine responds, whichever other machine is down, and none without one.
  expect(listenersDown(running())).toEqual([])
  expect(listenersDown(failMachine(running(), two))).toEqual([])
  expect(listenersDown(initialState())).toEqual([])
})
