import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { applyLiveMonitor, liveMonitorAction } from './discovery'
import { startMonitoring } from './golive'
import { liveSaveLine, setupHistory } from './history'
import {
  fillSampleMonitor, replaceCredential, setExtraFlowListener, setFlow, setNeverScanText, setSyslog,
  setTargetsText,
} from './monitor'
import { startSetup } from './setup'
import type { Change } from './testStates'
import { liveOver, readyToStart, recorded } from './testStates'

// The line under step 2's button once monitoring has started, which says what pressing it will do
// (liveSaveLine in history.ts): that it applies at once, and then what changes, worded as the setup
// history words the versions that saving adds, with the verbs in the present tense.

beforeEach(() => localStorage.clear())

const APPLIES = 'Applies at once, with no restarts.'

// The sample, live. Its step 2 is what is saved, so the edits below are what the button would save.
const live = (): NetworkAgentState => liveOver()

// The edits step 2 offers, as the customer makes them.
const addRange = (line: string): Change => (s) =>
  setTargetsText(s, `${s.monitor.targetsText}\n${line}`)
const dropRange = (line: string): Change => (s) =>
  setTargetsText(s, s.monitor.targetsText.split('\n').filter((each) => each.trim() !== line).join('\n'))
const neverScan = (text: string): Change => (s) => setNeverScanText(s, text)
const rotate: Change = (s) =>
  replaceCredential(s, { id: 'cred-1', version: 'v2c', community: 'rotated-ro-9Zx4' })

// The line for step 2 after these edits.
const lineAfter = (...edits: Change[]): string | null =>
  liveSaveLine(edits.reduce((step2, edit) => edit(step2), live()))

test('with nothing to save there is no line', () => {
  expect(liveSaveLine(live())).toBeNull()
  // Blank lines and spaces are no change, and a step 2 that cannot be saved has no button to explain.
  expect(lineAfter(neverScan('\n  \n'))).toBeNull()
  expect(lineAfter(dropRange('10.10.0.0/16'), dropRange('10.64.0.0/16'), dropRange('10.200.0.0/16')))
    .toBeNull()
})

test('before monitoring starts there is no line', () => {
  const ready = fillSampleMonitor(startSetup(initialState()))

  expect(liveSaveLine(setTargetsText(ready, `${SAMPLE_TARGETS_TEXT}\n10.20.0.0/16`))).toBeNull()
})

test('a range added is scanned', () => {
  expect(lineAfter(addRange('10.20.0.0/16'))).toBe(`${APPLIES} Scans 10.20.0.0/16.`)
})

test('a range removed stops being monitored', () => {
  expect(lineAfter(dropRange('10.200.0.0/16'))).toBe(`${APPLIES} Stops monitoring 10.200.0.0/16.`)
})

test('syslog turned off stops its listener', () => {
  expect(lineAfter((s) => setSyslog(s, false))).toBe(`${APPLIES} Stops the syslog listener.`)
})

test('changes are joined with a semicolon, and only the first starts with a capital', () => {
  expect(lineAfter(addRange('10.20.0.0/16'), (s) => setSyslog(s, false))).toBe(
    `${APPLIES} Scans 10.20.0.0/16; stops the syslog listener.`,
  )
  // In the order the history gives them: ranges, then listeners, then credentials, then never-scan.
  expect(lineAfter(neverScan('10.64.60.0/24'), rotate, (s) => setFlow(s, false), dropRange('10.10.0.0/16')))
    .toBe(
      `${APPLIES} Stops monitoring 10.10.0.0/16; stops the flow listener; changes the SNMP credentials; ` +
      'and 1 more.',
    )
})

test.each<[string, Change[], string]>([
  ['flow turned off', [(s) => setFlow(s, false)], 'Stops the flow listener.'],
  ['the extra flow listener turned on', [(s) => setExtraFlowListener(s, true)],
    'Starts the Cisco ASA, NBAR and Palo Alto flow listener.'],
  ['a credential changed', [rotate], 'Changes the SNMP credentials.'],
  ['an address never scanned', [neverScan('10.10.5.0/24')], 'Stops scanning 10.10.5.0/24.'],
  // Taken off the never-scan list, an entry is scanned again.
  ['an entry taken off the never-scan list',
    [(s) => applyLiveMonitor(neverScan('10.10.5.0/24')(s)), neverScan('')], 'Starts scanning 10.10.5.0/24.'],
])('%s', (_what, edits, words) => {
  expect(lineAfter(...edits)).toBe(`${APPLIES} ${words}`)
})

test('an address that a range scans already is added, and not scanned', () => {
  // It brings nothing new to scan (the button reads Save changes), so the line must not say it scans.
  expect(lineAfter(addRange('10.10.5.20'))).toBe(`${APPLIES} Adds 10.10.5.20 to what's monitored.`)
  // Beside one that is new, each is worded by what saving does to it.
  expect(lineAfter(addRange('10.10.5.20'), addRange('10.20.0.0/16'))).toBe(
    `${APPLIES} Adds 10.10.5.20 to what's monitored; scans 10.20.0.0/16.`,
  )
})

test('no more than three changes are named, and the rest are counted', () => {
  const edits: Change[] = [
    addRange('10.20.0.0/16'), dropRange('10.200.0.0/16'), (s) => setFlow(s, false),
    (s) => setSyslog(s, false), rotate,
  ]
  const three = 'Scans 10.20.0.0/16; stops monitoring 10.200.0.0/16; stops the flow listener'

  expect(lineAfter(...edits.slice(0, 3))).toBe(`${APPLIES} ${three}.`)
  expect(lineAfter(...edits.slice(0, 4))).toBe(`${APPLIES} ${three}; and 1 more.`)
  expect(lineAfter(...edits)).toBe(`${APPLIES} ${three}; and 2 more.`)
})

test('it says what pressing saves against what is saved, and not against what monitoring started with', () => {
  const syslogOff = applyLiveMonitor(setSyslog(live(), false))

  // Monitoring started with syslog on, so the history has "Stopped the syslog listener" for this save,
  // and turning it back on is a change to save in its own right.
  expect(liveSaveLine(syslogOff)).toBeNull()
  expect(liveSaveLine(setSyslog(syslogOff, true))).toBe(`${APPLIES} Starts the syslog listener.`)
})

test('the ranges in another order are no change, so there is nothing to save', () => {
  // Step 2 reads the ranges as a whole, for the addresses they hold, so their order is no change.
  const reordered = setTargetsText(live(), '10.200.0.0/16\n10.10.0.0/16\n10.64.0.0/16')

  expect(liveMonitorAction(reordered)).toBe('none')
})

// The versions saving adds, in the words the history gives them.
const versionsAfter = (before: NetworkAgentState, edited: NetworkAgentState): string[] => {
  const log = (s: NetworkAgentState) => setupHistory(s).map(({ what }) => what)
  return log(recorded(edited, applyLiveMonitor)).slice(log(before).length)
}

test.each<[string, Change[]]>([
  ['a range added, a range removed and flow off',
    [addRange('10.20.0.0/16'), dropRange('10.200.0.0/16'), (s) => setFlow(s, false)]],
  ['syslog off, credentials changed and an address never scanned',
    [(s) => setSyslog(s, false), rotate, neverScan('10.64.60.0/24')]],
  ['the extra flow listener and a range removed',
    [(s) => setExtraFlowListener(s, true), dropRange('10.64.0.0/16')]],
])('the words agree with the versions that saving adds: %s', (_what, edits) => {
  const before = recorded(readyToStart(), startMonitoring)
  const edited = edits.reduce((step2, edit) => edit(step2), before)
  const line = liveSaveLine(edited) as string

  // The line's changes, one by one, turned back into the past tense the versions are worded in.
  const past = line
    .slice(APPLIES.length + 1, -1)
    .split('; ')
    .map((words) => words.charAt(0).toUpperCase() + words.slice(1))
    .map((words) => words.replace(/^Scans (.*)$/, "Added $1 to what's monitored"))
    .map((words) => words.replace(/^Adds /, 'Added ').replace(/^Stops /, 'Stopped '))
    .map((words) => words.replace(/^Starts /, 'Started ').replace(/^Changes /, 'Changed '))
  expect(past).toEqual(versionsAfter(before, edited))
})
