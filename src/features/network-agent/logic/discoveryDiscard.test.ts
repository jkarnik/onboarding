import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { SAMPLE_CREDENTIALS, SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import {
  applyLiveMonitor, discardLiveMonitor, liveMonitorAction, savedMonitor, skipDiscovery, startDiscovery,
} from './discovery'
import {
  addCredential, fillSampleMonitor, moveCredential, removeCredential, replaceCredential,
  setExtraFlowListener, setFlow, setFlowRate, setNeverScanText, setSyslog, setSyslogRate,
  setTargetsText,
} from './monitor'
import { startSetup } from './setup'
import { liveOver, running } from './testStates'

// Dropping an edit of step 2 once the first discovery is done: step 2's answers go back to the ones the
// discovery's snapshot keeps, which are the ones saved last (applyLiveMonitor). Only step 2 changes.
// The credentials are kept in the snapshot as ids and a fingerprint, so the ones that were added are
// dropped and the order comes back, but one edited in place or removed can't be put back.

beforeEach(() => localStorage.clear())

// The sample, live, with its ranges, both credentials and flow and syslog on.
const live = (): NetworkAgentState => liveOver()

const withRange = (s: NetworkAgentState, line: string): NetworkAgentState =>
  setTargetsText(s, `${s.monitor.targetsText}\n${line}`)

// A complete third credential, as the editor leaves it once its community string is typed.
const withThirdCredential = (s: NetworkAgentState): NetworkAgentState =>
  replaceCredential(addCredential(s, 'v2c'), {
    id: `cred-${s.monitor.nextCredentialSeq}`, version: 'v2c', community: 'a-third-community',
  })

test('with nothing to drop it gives the same state back', () => {
  const before = live()

  expect(discardLiveMonitor(before)).toBe(before)
  // Blank lines and spaces, an unfinished credential, and a credential built again are no change.
  const retyped = setTargetsText(before, '10.10.0.0/16\n\n  10.64.0.0/16  \n10.200.0.0/16\n')
  expect(discardLiveMonitor(retyped)).toBe(retyped)
  const blank = addCredential(before, 'v2c')
  expect(liveMonitorAction(blank)).toBe('none')
  expect(discardLiveMonitor(blank)).toBe(blank)
})

// Step 2 reads its ranges and its never-scan list as sets of lines, so the same lines in another order
// are no change: nothing is offered to save, and the same state comes back from a discard, which is what
// keeps the "Discard changes" button off the page (it shows when dropping the edit gives another state).
test('the same lines in another order are no change, so Discard changes stays hidden', () => {
  const before = liveOver(SAMPLE_TARGETS_TEXT, '10.64.60.0/24\n10.10.5.0/24')
  const reordered = setTargetsText(before, '10.200.0.0/16\n10.10.0.0/16\n10.64.0.0/16')
  const neverReordered = setNeverScanText(before, '10.10.5.0/24\n10.64.60.0/24')

  for (const edited of [reordered, neverReordered]) {
    expect(edited.monitor).not.toEqual(before.monitor)
    expect(liveMonitorAction(edited)).toBe('none')
    expect(discardLiveMonitor(edited)).toBe(edited)
  }
})

test('before the first discovery is done, and with no snapshot, there is nothing to drop', () => {
  const ready = fillSampleMonitor(startSetup(initialState()))
  expect(ready.discovery.snapshot).toBeNull()
  const typed = withRange(ready, '10.20.0.0/16')
  expect(discardLiveMonitor(typed)).toBe(typed)
  expect(savedMonitor(typed)).toBeNull()

  // A discovery that is running has a snapshot, but step 2 is not applied with a button yet: Start
  // discovery takes the edit in, so there is no edit to drop.
  const running = startDiscovery(ready)
  const edited = withRange(running, '10.20.0.0/16')
  expect(running.discovery.status).toBe('running')
  expect(discardLiveMonitor(edited)).toBe(edited)
  expect(savedMonitor(edited)).toBeNull()
})

// Once the first discovery is done, step 2 is applied with its button in setup too, so an edit made
// before go live can be dropped as one made after.
test('in setup once discovery is done, an edit is dropped back to the answers it ran on', () => {
  const discovered = skipDiscovery(startDiscovery(fillSampleMonitor(startSetup(initialState()))))
  expect(discovered.status).toBe('setup')
  const edited = setFlow(withRange(discovered, '10.20.0.0/16'), false)

  expect(savedMonitor(edited)).toEqual(discovered.monitor)
  expect(discardLiveMonitor(edited)).toEqual(discovered)
  expect(discardLiveMonitor(discovered)).toBe(discovered)
})

test.each([
  ['a range is added', (s: NetworkAgentState) => withRange(s, '10.20.0.0/16')],
  ['an address is added', (s: NetworkAgentState) => withRange(s, '192.168.50.9')],
  ['a range is taken out', (s: NetworkAgentState) => setTargetsText(s, '10.10.0.0/16\n10.64.0.0/16')],
  ['an address is never scanned', (s: NetworkAgentState) => setNeverScanText(s, '10.10.5.0/24')],
  ['flow is turned off', (s: NetworkAgentState) => setFlow(s, false)],
  ['syslog is turned off', (s: NetworkAgentState) => setSyslog(s, false)],
  ['the extra flow listener is turned on', (s: NetworkAgentState) => setExtraFlowListener(s, true)],
  ['the expected flow volume is changed', (s: NetworkAgentState) => setFlowRate(s, '20,000')],
  ['the expected syslog volume is changed', (s: NetworkAgentState) => setSyslogRate(s, '4,500')],
])('when %s, step 2 goes back to the saved answers and nothing else moves', (_change, change) => {
  const before = live()
  const edited = change(before)
  expect(liveMonitorAction(edited)).not.toBe('none')

  const dropped = discardLiveMonitor(edited)

  expect(dropped).toEqual(before)
  expect(liveMonitorAction(dropped)).toBe('none')
  // The edit is gone, the discovery and the rest of the state are the very objects they were.
  expect(dropped.discovery).toBe(edited.discovery)
  expect(dropped.golive).toBe(edited.golive)
})

test('turning flow off takes the extra flow listener with it, and dropping the edit brings it back', () => {
  const saved = applyLiveMonitor(setExtraFlowListener(live(), true))
  expect(saved.monitor).toMatchObject({ flow: true, extraFlowListener: true })

  const off = setFlow(saved, false)
  expect(off.monitor).toMatchObject({ flow: false, extraFlowListener: false })

  expect(discardLiveMonitor(off)).toEqual(saved)
})

test('a credential added since is dropped and the order comes back; the id counter does not', () => {
  const before = live()
  const edited = moveCredential(withThirdCredential(before), 'cred-2', -1)
  expect(edited.monitor.credentials.map(({ id }) => id)).toEqual(['cred-2', 'cred-1', 'cred-3'])
  expect(liveMonitorAction(edited)).toBe('save')

  const dropped = discardLiveMonitor(edited)

  expect(dropped.monitor.credentials).toEqual(SAMPLE_CREDENTIALS)
  // The counter never moves back, so the id of the credential that was dropped is not handed out twice.
  expect(dropped.monitor.nextCredentialSeq).toBe(edited.monitor.nextCredentialSeq)
  expect({ ...dropped.monitor, nextCredentialSeq: before.monitor.nextCredentialSeq }).toEqual(before.monitor)
  expect(liveMonitorAction(dropped)).toBe('none')
})

test('an unfinished credential row added with the edit goes with it', () => {
  const before = live()
  const edited = addCredential(withRange(before, '10.20.0.0/16'), 'v3')

  const dropped = discardLiveMonitor(edited)

  expect(dropped.monitor.credentials).toEqual(SAMPLE_CREDENTIALS)
  expect(dropped.monitor.targetsText).toBe(SAMPLE_TARGETS_TEXT)
})

test('a credential edited in place or removed cannot be put back, and it stays as it is', () => {
  const before = live()
  const rotated = replaceCredential(before, { id: 'cred-1', version: 'v2c', community: 'a-new-community' })
  const removed = removeCredential(before, 'cred-1')

  // The snapshot keeps only the ids and a fingerprint, so there is nothing to put back: the state is
  // the same one, and step 2 still has the change to save.
  for (const edited of [rotated, removed]) {
    expect(liveMonitorAction(edited)).toBe('save')
    expect(discardLiveMonitor(edited)).toBe(edited)
  }

  // The rest of the edit still goes, and the credential keeps what was typed into it.
  const both = withRange(rotated, '10.20.0.0/16')
  const dropped = discardLiveMonitor(both)
  expect(dropped.monitor.targetsText).toBe(SAMPLE_TARGETS_TEXT)
  expect(dropped.monitor.credentials).toEqual(rotated.monitor.credentials)
  expect(liveMonitorAction(dropped)).toBe('save')
})

test('a step 2 that cannot be saved can still be dropped', () => {
  const before = live()
  const cleared = setTargetsText(before, '')
  // Nothing is offered to save, but the answers are not the saved ones.
  expect(liveMonitorAction(cleared)).toBe('none')

  expect(discardLiveMonitor(cleared)).toEqual(before)
  // A line that can't be read is not a line the snapshot could hold, so it is an edit to drop.
  const broken = setTargetsText(before, `${SAMPLE_TARGETS_TEXT}\nbanana`)
  expect(liveMonitorAction(broken)).toBe('none')
  expect(discardLiveMonitor(broken)).toEqual(before)
  expect(discardLiveMonitor(setNeverScanText(before, 'banana'))).toEqual(before)
})

test('dropping an edit leaves a scan of added ranges, the devices and the plan as they are', () => {
  const scanning = applyLiveMonitor(withRange(live(), '10.20.0.0/16'))
  expect(scanning.discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16'], ticks: 0 })
  const edited = setSyslog(withRange(scanning, '192.168.50.0/24'), false)

  const dropped = discardLiveMonitor(edited)

  expect(dropped).toEqual(scanning)
  expect(dropped.discovery.extraScan).toBe(scanning.discovery.extraScan)
  expect(dropped.monitor.targetsText).toBe(`${SAMPLE_TARGETS_TEXT}\n10.20.0.0/16`)
})

test('dropping an edit twice does the same as dropping it once', () => {
  const edited = setFlow(withRange(live(), '10.20.0.0/16'), false)
  const once = discardLiveMonitor(edited)

  expect(discardLiveMonitor(once)).toBe(once)
})

test('the saved answers are what the snapshot keeps, laid over step 2', () => {
  const before = running()
  const edited = setNeverScanText(setSyslog(withRange(before, '10.20.0.0/16'), false), '10.10.5.0/24')
  const saved = savedMonitor(edited)

  expect(saved).toEqual(before.monitor)
  expect(savedMonitor(before)).toEqual(before.monitor)
  // What a snapshot cannot tell apart is taken from step 2 as it is: a snapshot made before the extra
  // flow listener was kept has no answer for it.
  const { snapshot } = edited.discovery
  if (snapshot === null) throw new Error('a live demo has a snapshot')
  const { extraFlowListener: _kept, ...older } = snapshot
  const oldSave = { ...edited, discovery: { ...edited.discovery, snapshot: older } }
  expect(savedMonitor(setExtraFlowListener(oldSave, true))).toEqual({
    ...before.monitor, extraFlowListener: true,
  })
  // With flow off there is no extra flow listener, whatever step 2 holds.
  const flowOff = { ...oldSave, discovery: { ...oldSave.discovery, snapshot: { ...older, flow: false } } }
  expect(savedMonitor(setExtraFlowListener(flowOff, true))?.extraFlowListener).toBe(false)
})

test('a volume that is not a number can be dropped too, and the saved one comes back', () => {
  const before = live()
  const typed = setSyslogRate(setFlowRate(before, '12.5'), '')
  // Nothing is offered to save, but the volumes are not the saved ones.
  expect(liveMonitorAction(typed)).toBe('none')

  expect(discardLiveMonitor(typed)).toEqual(before)
})

test('a snapshot made before the volumes were kept leaves them as step 2 has them', () => {
  const before = running()
  const { snapshot } = before.discovery
  if (snapshot === null) throw new Error('a live demo has a snapshot')
  const { flowRate: _flow, syslogRate: _syslog, ...older } = snapshot
  const oldSave = { ...before, discovery: { ...before.discovery, snapshot: older } }
  const edited = setSyslogRate(setFlowRate(oldSave, '20,000'), '4,500')

  expect(savedMonitor(edited)).toEqual(edited.monitor)
  expect(discardLiveMonitor(edited)).toBe(edited)
})
