import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { FIRST_MACHINE } from '../data/sampleData'
import type { Machine, MonitorState, NetworkAgentState } from '../types'
import {
  advanceDiscovery, applyLiveMonitor, foundDevices, skipDiscovery, startDiscovery,
} from './discovery'
import { addExclusionRule, excludeDevices } from './exclusions'
import { failMachine, putInOtherNetwork } from './failover'
import { joinMachine } from './joining'
import { buildInventory } from './inventory'
import { setFlow, setSyslog, setTargetsText } from './monitor'
import { clusterMachines } from './places'
import { setOverride } from './polling'
import { REPLACEMENT_TOKEN, joinReplacement, startReplacement } from './recovery'
import { SETUP_STEPS, completeStep, startSetup } from './setup'
import {
  agentIntegration, listenerNames, listenersPart, needsAttention,
} from './summary'
import { formatCount } from './targets'
import {
  connectInRegion, dcFlow, dcLive, filledSample, fleetOf, live as pingingLive, running, savedAs,
  startedFleet,
} from './testStates'

beforeEach(() => localStorage.clear())

const NAME = 'Acme Retail – Production'

// A demo in setup with the agent connected (one machine) and the presenter's sample in step 2: flow
// and syslog on. It still stands at step 1.
const sampleReady = (): NetworkAgentState =>
  filledSample(connectInRegion(startSetup(initialState())))

// The same demo with the first `n` steps finished, so it stands at step n + 1.
const finished = (s: NetworkAgentState, n: number): NetworkAgentState =>
  SETUP_STEPS.slice(0, n).reduce((acc, { key }) => completeStep(acc, key), s)

// The same demo with discovery run to the end, so the 10,156 devices outside the lab (never scanned) are found, 9,870 of them monitored.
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

// The Acme setup live on the 23 machines its plan asks for: -01 to -12 SNMP polling, -13 to -20 flow,
// -21 and -22 syslog and -23 failover.
const acme = (monitor: Partial<MonitorState> = {}): NetworkAgentState =>
  live(savedAs(fleetOf(23), monitor))

test('the Acme row reads 9,870 devices · 23 machines · flow + syslog', () => {
  const s = acme()

  expect(s.machines).toHaveLength(23)
  expect(agentIntegration(s)).toMatchObject({
    status: 'running',
    summary: '9,870 devices · 23 machines · flow + syslog',
    deleteMessage:
      'This stops monitoring 9,870 devices and disconnects 23 machines. The saved setup and its history are deleted.',
  })
})

// The data part is the listeners that are on, in the answers in force. With neither on there is no data
// part and no dangling separator.
test.each([
  ['flow only', { syslog: false }, '9,870 devices · 23 machines · flow'],
  ['syslog only', { flow: false }, '9,870 devices · 23 machines · syslog'],
  ['neither', { flow: false, syslog: false }, '9,870 devices · 23 machines'],
])('%s', (_name, monitor, summary) => {
  expect(agentIntegration(acme(monitor))?.summary).toBe(summary)
})

test("step 2's own switches change nothing until they are saved, as the plan's do", () => {
  const edited = setSyslog(setFlow(acme(), false), false)

  expect(agentIntegration(edited)?.summary).toBe('9,870 devices · 23 machines · flow + syslog')
  expect(agentIntegration(applyLiveMonitor(edited))?.summary).toBe('9,870 devices · 23 machines')
})

// What the row says along the way, each part once there is something to say about it: the machine when
// the agent connects, the data once step 2 is answered, the devices as discovery finds them.
test('a setup in progress shows what it has so far', () => {
  const connected = connectInRegion(startSetup(initialState()))
  const sample = filledSample(connected)
  const midway = advanceDiscovery(advanceDiscovery(startDiscovery(sample)))
  const found = formatCount(foundDevices(midway).length)

  expect(agentIntegration(startSetup(initialState()))?.summary).toBe('')
  expect(agentIntegration(connected)?.summary).toBe('1 machine')
  expect(agentIntegration(sample)?.summary).toBe('1 machine · flow + syslog')
  expect(agentIntegration(midway)?.summary).toBe(`${found} devices · 1 machine · flow + syslog`)
  expect(agentIntegration(discovered())?.summary).toBe('9,870 devices · 1 machine · flow + syslog')
  // The joins of the plan's queue are counted as they come.
  expect(agentIntegration(joinMachine(discovered()))?.summary).toBe(
    '9,870 devices · 2 machines · flow + syslog',
  )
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
  // Of the 10,156 devices found the sample's rules remove 280, and the Polycom rule 5,030 more, which
  // leaves 4,840 monitored.
  const excluded = addExclusionRule(discovered(), 'mac-vendor', 'Polycom')

  expect(foundDevices(excluded)).toHaveLength(10156) // they are still found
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

// The devices that answer only ping and that the customer chose to monitor (monitoredPingResponders)
// are monitored too: live() has 542 of them, so its 9,870 rise to 10,412, which is the devices line of
// the Overview, the Integrations row and the number Delete says.
test('the devices that answer only ping and are monitored count too', () => {
  const s = pingingLive()

  expect(agentIntegration(s)).toMatchObject({
    summary: '10,412 devices · 24 machines · flow + syslog',
    deleteMessage:
      'This stops monitoring 10,412 devices and disconnects 24 machines. The saved setup and its history are deleted.',
  })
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

// The Acme fleet has 23 machines, the last of them the failover machine, and a failed machine's work
// waits only when no failover machine is free to take it.
const ONE = 'nyc-netagent-01'
const THIRTEEN = 'nyc-netagent-13'
const FOURTEEN = 'nyc-netagent-14'
const FAILOVER = 'nyc-netagent-23'

// Three machines poll SNMP, with no failover machine. When the second stops responding its work
// waits for a replacement.
test('a machine that stopped responding, with no failover machine, needs attention', () => {
  const s = failMachine(running(), 'nyc-netagent-02')
  expect(needsAttention(s)).toBe(true)
  expect(agentIntegration(s)).toMatchObject({ status: 'attention', statusLabel: 'Needs attention' })
  // The machine is still one of the setup's, so it still counts.
  expect(agentIntegration(s)?.summary).toBe('9,870 devices · 3 machines · flow + syslog')
})

// The failover machine takes over the work of -13, flow processing at 10.20.0.31: data goes on, so the
// row says Running.
test('one the failover machine took over does not', () => {
  const s = failMachine(startedFleet(), THIRTEEN)
  expect(s.fleet.roles.flow[0]).toBe(FAILOVER)
  expect(needsAttention(s)).toBe(false)
  expect(agentIntegration(s)).toMatchObject({ status: 'running', statusLabel: 'Running' })
})

// With the failover machine down, nothing is free to take the work of -13, and it waits.
test('the work of a machine waits with no failover machine free, and the row needs attention', () => {
  const noFailover = failMachine(startedFleet(), FAILOVER)
  expect(needsAttention(noFailover)).toBe(false) // it has no work to wait
  const s = failMachine(noFailover, THIRTEEN)
  expect(s.fleet.roles.flow[0]).toBe(THIRTEEN)
  expect(needsAttention(s)).toBe(true)
  expect(agentIntegration(s)).toMatchObject({ status: 'attention', statusLabel: 'Needs attention' })
})

// The failover machine takes one failure and is not free for the next: the second failure waits.
test('a second failure, once the failover machine has taken the first, needs attention', () => {
  const first = failMachine(startedFleet(), THIRTEEN)
  const second = failMachine(first, FOURTEEN)
  expect([first, second].map(needsAttention)).toEqual([false, true])
})

test('a replacement that is on its way needs attention, whether or not the failover machine took over', () => {
  const failed = failMachine(startedFleet(), THIRTEEN)
  const replacing = { name: THIRTEEN, token: REPLACEMENT_TOKEN, ticks: 0 }
  expect(needsAttention({ ...failed, recovery: { ...failed.recovery, replacing } })).toBe(true)
})

test('a failed name that no machine has needs no attention', () => {
  const s = running()
  expect(needsAttention({ ...s, recovery: { ...s.recovery, failed: ['nyc-netagent-07'] } })).toBe(false)
})

// No listener runs on the first machine: it polls SNMP, and its failure is judged as any other
// machine's, whatever listeners are on.
test.each([
  ['flow and syslog', {}],
  ['flow only', { syslog: false }],
  ['syslog only', { flow: false }],
  ['neither', { flow: false, syslog: false }],
])('the first machine down, with no failover machine, needs attention with %s on', (_on, monitor) => {
  const s = failMachine(running(4, monitor), ONE)
  expect(needsAttention(s)).toBe(true)
  expect(agentIntegration(s)).toMatchObject({ status: 'attention', statusLabel: 'Needs attention' })
})

test('the first machine down needs no attention when the failover machine takes over', () => {
  const s = failMachine(startedFleet(), ONE)
  expect(s.fleet.roles.snmp[0]).toBe(FAILOVER)
  expect(needsAttention(s)).toBe(false)
  expect(agentIntegration(s)).toMatchObject({ status: 'running', statusLabel: 'Running' })
})

test("the row is back to Running when a new machine takes the first one's place", () => {
  const failed = failMachine(running(4), 'nyc-netagent-01')
  const asked = startReplacement(failed, 'nyc-netagent-01')
  expect(needsAttention(asked)).toBe(true)
  expect(needsAttention(joinReplacement(asked))).toBe(false)
})

// With Data center in another network than the failover machine's (putInOtherNetwork), the failover
// machine stands in for the holder of its trap address but can't take the address over, so traps sent
// there aren't received: no work waits in a slot, yet the row needs attention until the replacement
// joins. In the failover machine's network it takes the address too, and data goes on. A flow machine
// there keeps its place, so its work waits though the failover machine is free.
test("a trap address the failover machine can't take needs attention until the replacement joins", () => {
  const s = dcLive(), [first] = clusterMachines(s, 'data-center')
  expect(needsAttention(failMachine(s, first))).toBe(false)

  const away = putInOtherNetwork(s, 'data-center')
  const failed = failMachine(away, first)
  expect(failed.recovery.takeovers).toMatchObject([{ failed: first, role: 'snmp' }])
  expect(needsAttention(failed)).toBe(true)
  expect(agentIntegration(failed)).toMatchObject({ status: 'attention', statusLabel: 'Needs attention' })
  const back = joinReplacement(startReplacement(failed, first))
  expect(needsAttention(back)).toBe(false)
  expect(agentIntegration(back)).toMatchObject({ status: 'running', statusLabel: 'Running' })

  expect(needsAttention(failMachine(away, dcFlow(away)[0]))).toBe(true)
})
