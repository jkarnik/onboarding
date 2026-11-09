import { beforeEach, expect, test } from 'vitest'
import type { DiscoverySnapshot, NetworkAgentState } from '../types'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from './discovery'
import { startMonitoring } from './golive'
import { liveSaveLine, recordVersions, setupHistory } from './history'
import { setFlow, setFlowRate, setSyslog, setSyslogRate, setTargetsText } from './monitor'
import { advance } from './simulation'
import { readyToStart, recorded, settleRecorded } from './testStates'
import type { Change } from './testStates'

// The expected flow and syslog volumes are a kind of change to the saved setup (the `volumes` step of
// history.ts): each time step 2 is saved after go live with another number for a listener that is on,
// the history adds "Expected flow: 12,000 → 15,000 records a second", from the volume the setup was
// saved with to the one it is saved with now, which are also the words of the line under step 2's button
// for that save. The tests run on the presenter's sample, whose step 2 expects 12,000 flow records and
// 3,000 syslog messages a second, and save step 2 as its button does (applyLiveMonitor), through the
// recorder as the store does.

beforeEach(() => localStorage.clear())

// What the versions say, oldest first.
const whats = (s: NetworkAgentState): string[] => setupHistory(s).map(({ what }) => what)

// The sample once monitoring has started, with its first versions. States are never changed, so the
// tests share it.
const live = recorded(readyToStart(), startMonitoring)
const before = setupHistory(live)

// Step 2 with the edits laid over its answers, in turn, and a save of it as its button makes one.
const edited = (s: NetworkAgentState, ...edits: Change[]): NetworkAgentState =>
  edits.reduce((step2, edit) => edit(step2), s)
const save = (...edits: Change[]): Change => (s) => applyLiveMonitor(edited(s, ...edits))

// The answers step 2 takes, as the customer gives them: the volumes, the listeners, and a range.
const flowRate = (text: string): Change => (s) => setFlowRate(s, text)
const syslogRate = (text: string): Change => (s) => setSyslogRate(s, text)
const flow = (on: boolean): Change => (s) => setFlow(s, on)
const syslog = (on: boolean): Change => (s) => setSyslog(s, on)
const addRange = (line: string): Change => (s) =>
  setTargetsText(s, `${s.monitor.targetsText}\n${line}`)

// The versions that changes added to the history of a state, oldest first.
const addedBy = (from: NetworkAgentState, ...changes: Change[]): string[] =>
  whats(recorded(from, ...changes)).slice(whats(from).length)

// The words of the versions the tests expect.
const FLOW_UP = 'Expected flow: 12,000 → 15,000 records a second'
const FLOW_MORE = 'Expected flow: 15,000 → 20,000 records a second'
const FLOW_BACK = 'Expected flow: 15,000 → 12,000 records a second'
const SYSLOG_UP = 'Expected syslog: 3,000 → 4,000 messages a second'

// What the line under step 2's button starts with, when pressing it would save something.
const APPLIES = 'Applies at once, with no restarts.'

test('a saved volume change adds a version', () => {
  const raised = recorded(live, save(flowRate('15,000')))

  expect(setupHistory(raised).slice(-1)).toEqual([{
    version: before.length + 1,
    what: 'Expected flow: 12,000 → 15,000 records a second',
    when: 'today',
  }])
  // The versions before it keep their numbers, texts and dates.
  expect(setupHistory(raised).slice(0, before.length)).toEqual(before)
  // Syslog counts messages, a number typed without its comma reads as the number it is, and each
  // listener has a version of its own.
  const both = recorded(raised, save(syslogRate('4000')))
  expect(whats(both).slice(before.length)).toEqual([
    'Expected flow: 12,000 → 15,000 records a second',
    'Expected syslog: 3,000 → 4,000 messages a second',
  ])
})

// A volume is a number that moves, so each time it moves is a version, from the volume the setup was
// saved with and not from the one monitoring started with (as the line under step 2's button says it).
test('a volume changed again is a version again, from the volume it was saved with', () => {
  const again = recorded(live, save(flowRate('15,000')), save(flowRate('20,000')))

  expect(whats(again).slice(before.length)).toEqual([FLOW_UP, FLOW_MORE])
  expect(setupHistory(again).slice(-2).map(({ version, when }) => [version, when])).toEqual([
    [before.length + 1, 'today'], [before.length + 2, 'today'],
  ])
  // Syslog has its own run of changes, between the same saves.
  const syslogToo = recorded(again, save(syslogRate('4,000')), save(syslogRate('5,000')))
  expect(whats(syslogToo).slice(before.length + 2)).toEqual([
    SYSLOG_UP, 'Expected syslog: 4,000 → 5,000 messages a second',
  ])
})

test('a volume typed over and saved once is one version, from the volume saved to the last', () => {
  const typedOver = save(flowRate('13,000'), flowRate('14,500'), flowRate('15000'))

  expect(addedBy(live, typedOver)).toEqual([FLOW_UP])
  // A volume typed over and put back before the save is none.
  const putBack = save(flowRate('13,000'), flowRate('12,000'), syslogRate('4,000'))
  expect(addedBy(live, putBack)).toEqual([SYSLOG_UP])
})

test('a volume put back is a version too, and so is changing it once more', () => {
  const back = recorded(live, save(flowRate('15,000')), save(flowRate('12,000')))

  expect(whats(back).slice(before.length)).toEqual([FLOW_UP, FLOW_BACK])
  expect(addedBy(back, save(flowRate('15,000')))).toEqual([FLOW_UP])
  // The log only grows: the versions before keep their numbers and texts.
  expect(setupHistory(back).slice(0, before.length)).toEqual(before)
})

test('both volumes saved together are two versions, flow first', () => {
  expect(addedBy(live, save(syslogRate('4,000'), flowRate('15,000')))).toEqual([FLOW_UP, SYSLOG_UP])
})

// The versions of one save go ranges first, then the listeners, then the volumes.
test('a volume is saved after the ranges and listeners of the same save', () => {
  const together = save(flowRate('15,000'), syslog(false), addRange('10.20.0.0/16'))

  expect(addedBy(live, together)).toEqual([
    "Added 10.20.0.0/16 to what's monitored", 'Stopped the syslog listener', FLOW_UP,
  ])
})

test('each volume version is saved under the step volumes and the key of its listener, today', () => {
  const both = recorded(live, save(flowRate('15,000')), save(syslogRate('4,000'), flowRate('20,000')))
  const entry = (key: string, what: string) => ({ step: 'volumes', key, what, today: true })

  expect(both.history.versions.slice(before.length)).toEqual([
    entry('flow-volume', FLOW_UP), entry('flow-volume', FLOW_MORE), entry('syslog-volume', SYSLOG_UP),
  ])
})

// A number in the box of a listener that is off sizes nothing, so the listener's own version is all a
// save tells of it. Turning one off does not take back the volume it was saved with, and once it is on
// again the volumes go on from the number it was turned on with.
test('a listener turned off or on tells its own version and no volume', () => {
  expect(addedBy(live, save(flow(false), flowRate('15,000')))).toEqual(['Stopped the flow listener'])
  expect(addedBy(live, save(flowRate('15,000')), save(flow(false)))).toEqual([
    FLOW_UP, 'Stopped the flow listener',
  ])
  const off = recorded(live, save(flow(false)))
  expect(addedBy(off, save(flow(true), flowRate('15,000')))).toEqual(['Started the flow listener'])
  const on = recorded(off, save(flow(true), flowRate('15,000')))
  expect(addedBy(on, save(flowRate('20,000')))).toEqual([FLOW_MORE])
})

// The volumes are compared with the ones the setup was saved with, not with the ones monitoring started
// with, so a setup that started with a listener off is told its volume once the listener is on.
test('a setup that started with flow off is told its volume once flow is on', () => {
  const quiet = recorded(skipDiscovery(startDiscovery(setFlow(readyToStart(), false))), startMonitoring)
  const on = recorded(quiet, save(flow(true)))

  expect(quiet.golive.baseline?.flow).toBe(false)
  expect(whats(on).slice(whats(quiet).length)).toEqual(['Started the flow listener'])
  expect(addedBy(on, save(flowRate('15,000')))).toEqual([FLOW_UP])
})

// An older save made its answers before the volumes were kept, and has none to compare. The first save
// that keeps them cannot tell a change, and the next one can.
function withoutVolumes(s: NetworkAgentState): NetworkAgentState {
  const { snapshot } = s.discovery
  const { baseline } = s.golive
  if (snapshot === null || baseline === null) throw new Error('monitoring has not started')
  const none = { flowRate: undefined, syslogRate: undefined }
  return {
    ...s,
    discovery: { ...s.discovery, snapshot: { ...snapshot, ...none } },
    golive: { ...s.golive, baseline: { ...baseline, ...none } },
  }
}

test('answers saved before the volumes were kept tell no change, and the next save is told', () => {
  const first = recorded(withoutVolumes(live), save(addRange('10.20.0.0/16'), flowRate('15,000')))

  expect(whats(first).slice(before.length)).toEqual(["Added 10.20.0.0/16 to what's monitored"])
  expect(first.discovery.snapshot?.flowRate).toBe('15,000')
  expect(addedBy(first, save(flowRate('20,000')))).toEqual([FLOW_MORE])
})

// The line under step 2's button previews the versions a save adds, so for a volume it names the change
// from the volume saved to the one typed, for a first change and for a repeat, and saving adds the same
// words.
test('the line under the button names the volume that saving adds, first change or repeat', () => {
  expect(liveSaveLine(edited(live, flowRate('15,000')))).toBe(`${APPLIES} ${FLOW_UP}.`)

  const saved = recorded(live, save(flowRate('15,000')))
  expect(liveSaveLine(edited(saved, flowRate('20,000')))).toBe(`${APPLIES} ${FLOW_MORE}.`)
  expect(addedBy(saved, save(flowRate('20,000')))).toEqual([FLOW_MORE])
  // With nothing typed over the saved volume there is no line.
  expect(liveSaveLine(saved)).toBeNull()
})

// Where step 2 can hold the cases of the table below, the line names the listener and the range, and no
// volume, as the versions do.
test('the line under the button names no volume where the version tells none', () => {
  const quiet = recorded(live, save(flow(false)))
  const range = addRange('10.20.0.0/16')

  expect(liveSaveLine(edited(quiet, flow(true), flowRate('15,000')))).toBe(
    `${APPLIES} Starts the flow listener.`,
  )
  expect(liveSaveLine(edited(live, flow(false), flowRate('15,000')))).toBe(
    `${APPLIES} Stops the flow listener.`,
  )
  // An older save has no volume to compare, and a number typed another way is the same number.
  const old = withoutVolumes(live)
  expect(liveSaveLine(edited(old, range, flowRate('15,000')))).toBe(`${APPLIES} Scans 10.20.0.0/16.`)
  expect(liveSaveLine(edited(live, range, flowRate('12000')))).toBe(`${APPLIES} Scans 10.20.0.0/16.`)
})

// The state with these answers in force in place of the saved ones, as a save of step 2 puts them or as
// an older or damaged save holds them.
function inForce(s: NetworkAgentState, answers: Partial<DiscoverySnapshot>): NetworkAgentState {
  const { snapshot } = s.discovery
  if (snapshot === null) throw new Error('no discovery has run')
  return { ...s, discovery: { ...s.discovery, snapshot: { ...snapshot, ...answers } } }
}

// The state with these answers as the ones monitoring started with.
function startedWith(s: NetworkAgentState, answers: Partial<DiscoverySnapshot>): NetworkAgentState {
  const { baseline } = s.golive
  if (baseline === null) throw new Error('monitoring has not started')
  return { ...s, golive: { ...s.golive, baseline: { ...baseline, ...answers } } }
}

type Kind = 'flow' | 'syslog'

// One listener's answers as the snapshot keeps them: whether it is on, and the volume as typed.
const answers = (kind: Kind, on: boolean, rate: string | undefined): Partial<DiscoverySnapshot> =>
  kind === 'flow' ? { flow: on, flowRate: rate } : { syslog: on, syslogRate: rate }

const isVolume = (what: string): boolean => what.startsWith('Expected')

// The volume versions that a change from the answers `was` to the answers `now` adds to the log.
function volumesTold(was: Partial<DiscoverySnapshot>, now: Partial<DiscoverySnapshot>): string[] {
  const [prev, next] = [inForce(live, was), inForce(live, now)]
  const added = recordVersions(prev, next).history.versions.slice(prev.history.versions.length)
  return added.map(({ what }) => what).filter(isVolume)
}

// The volume versions that a state with no log works out: step 2 is saved with the answers `now`, and
// monitoring started with the answers `was`.
function volumesWorkedOut(was: Partial<DiscoverySnapshot>, now: Partial<DiscoverySnapshot>): string[] {
  const worked = { ...startedWith(inForce(live, now), was), history: { versions: [] } }
  return whats(worked).filter(isVolume)
}

test('two readable volumes of a listener that is on in both are a version, for either listener', () => {
  const flowOn = (rate: string) => answers('flow', true, rate)
  const syslogOn = (rate: string) => answers('syslog', true, rate)

  expect(volumesTold(flowOn('12,000'), flowOn('15,000'))).toEqual([FLOW_UP])
  expect(volumesTold(syslogOn('3,000'), syslogOn('4,000'))).toEqual([SYSLOG_UP])
  expect(volumesWorkedOut(flowOn('12,000'), flowOn('15,000'))).toEqual([FLOW_UP])
  expect(volumesWorkedOut(syslogOn('3,000'), syslogOn('4,000'))).toEqual([SYSLOG_UP])
})

// The ways a change of the answers in force tells no volume, for either listener. A row is the case,
// and then, for the answers saved and for the ones put in force, whether the listener is on and its
// volume as typed.
const NO_VOLUME: ReadonlyArray<[string, boolean, string | undefined, boolean, string | undefined]> = [
  ['the listener off in the answers saved', false, '12,000', true, '15,000'],
  ['the listener off in the answers it saves', true, '12,000', false, '15,000'],
  ['a volume not kept in the answers saved (an older save)', true, undefined, true, '15,000'],
  ['a volume not kept in the answers it saves', true, '12,000', true, undefined],
  ['a volume that cannot be read in the answers saved', true, 'lots', true, '15,000'],
  ['a volume that cannot be read in the answers it saves', true, '12,000', true, 'lots'],
  ['the same number typed another way', true, '12,000', true, '12000'],
]

// Once live, a save tells them from the answers before it and after it; a setup with no log works them
// out from the answers monitoring started with and the ones now. Both leave a volume out in each case.
test.each(NO_VOLUME)('%s tells no volume', (_case, wasOn, was, nowOn, now) => {
  for (const kind of ['flow', 'syslog'] as const) {
    const [first, second] = [answers(kind, wasOn, was), answers(kind, nowOn, now)]
    expect(volumesTold(first, second)).toEqual([])
    expect(volumesWorkedOut(first, second)).toEqual([])
  }
})

// The scan of the range added with the volume ticks on after the save, and the ticks save nothing.
test('the ticks after a save add no volume version', () => {
  const saved = recorded(live, save(addRange('10.20.0.0/16'), flowRate('15,000')))
  const ticked = settleRecorded(saved)

  expect(ticked.discovery.extraScan?.ticks).toBeGreaterThan(0)
  expect(ticked.history.versions).toEqual(saved.history.versions)
  expect(whats(ticked).slice(before.length)).toEqual(["Added 10.20.0.0/16 to what's monitored", FLOW_UP])
  // Every tick goes through recordVersions, which hands the state back as it is when it saves nothing.
  const next = advance(live)
  expect(next).not.toBe(live)
  expect(recordVersions(live, next)).toBe(next)
})

test('a volume saved before monitoring starts is no version, and nor is it at go live', () => {
  const draft = readyToStart()
  const raised = recorded(draft, save(flowRate('15,000')))

  expect(raised.discovery.snapshot?.flowRate).toBe('15,000')
  expect(raised.history.versions).toEqual([])
  expect(whats(raised)).toEqual(whats(draft))
  expect(whats(recorded(raised, startMonitoring))).toEqual(before.map(({ what }) => what))
})

// With no log (an older save) the history is worked out from the state, which knows the answers
// monitoring started with and the ones saved now: one change, whatever saves came in between. A save
// goes on from there.
test('a setup with no log tells a volume as the difference from when monitoring started', () => {
  const raised = recorded(live, save(flowRate('15,000')), save(flowRate('20,000')))
  const worked = { ...raised, history: { versions: [] } }

  expect(whats(worked).slice(before.length)).toEqual([
    'Expected flow: 12,000 → 20,000 records a second',
  ])
  expect(addedBy(worked, save(flowRate('25,000')))).toEqual([
    'Expected flow: 20,000 → 25,000 records a second',
  ])
})
