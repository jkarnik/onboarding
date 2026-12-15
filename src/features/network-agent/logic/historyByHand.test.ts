import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { startRoles } from './containers'
import { foundDevices, pingRespondersFound } from './discovery'
import {
  addExclusionRule, dontMonitor, excludeDevices, exclusionOf, includeDevice, moveToPingOnly,
  removeExclusionRule, snmpAgain,
} from './exclusions'
import { recordVersions, setupHistory } from './history'
import { ignoreScheduled, triggerScheduledDiscovery } from './scheduled'
import { advance } from './simulation'
import { DC_IDS, idsOf, readyToStart, recorded } from './testStates'

// What the customer decides about single devices in step 4 is a version of the setup history (the
// `byHand` step of history.ts): the devices they exclude by hand ("Excluded 2 devices by hand") and
// the devices they include, which are monitored again ("Monitored NY-NYC-HQ01-RTR1 again"). One press
// is one version that counts only its own devices. The tests run on the presenter's sample, with the
// devices found by its discovery, and use the reducers of step 4 (excludeDevices, includeDevice).

beforeEach(() => localStorage.clear())

// What the versions say, oldest first.
const whats = (s: NetworkAgentState): string[] => setupHistory(s).map(({ what }) => what)

// The newest version.
function newest(s: NetworkAgentState) {
  const history = setupHistory(s)
  return history[history.length - 1]
}

// The devices found that nothing excludes, and the ones a rule excludes, in the order found.
const monitoredIn = (s: NetworkAgentState) =>
  foundDevices(s).filter((device) => exclusionOf(s, device).kind === 'monitored')
const ruledIn = (s: NetworkAgentState) =>
  foundDevices(s).filter((device) => exclusionOf(s, device).kind === 'rule')

// A device as the versions name it: by its hostname, as step 4's table does.
const hostnameOf = (s: NetworkAgentState, id: string): string => {
  const device = foundDevices(s).find((found) => found.id === id)
  if (device === undefined) throw new Error(`No device found has the id ${id}`)
  return device.hostname
}

// The sample up to the press of Start monitoring: a draft, which saves nothing. And the same once
// monitoring has started, with every change recorded as the store records it. States are never
// changed, so the tests share these.
const draft = readyToStart()
const live = recorded(draft, startRoles)
const before = setupHistory(live)

test('excluding devices by hand adds a version', () => {
  const [a, b, c] = idsOf(monitoredIn(live))
  const two = recorded(live, (s) => excludeDevices(s, [a, b]))

  expect(newest(two)).toEqual({
    version: before.length + 1, what: 'Excluded 2 devices by hand', when: 'today',
  })
  // The versions before it keep their numbers, texts and dates, and it is saved in the log under its
  // step and its key.
  expect(setupHistory(two).slice(0, before.length)).toEqual(before)
  expect(two.history.versions[two.history.versions.length - 1]).toEqual({
    step: 'byHand', key: 'excluded', what: 'Excluded 2 devices by hand', today: true,
  })

  // The next press is a version that counts only its own devices, and says so in the singular: b is
  // out already, so only c is new.
  const three = recorded(two, (s) => excludeDevices(s, [b, c]))
  expect(whats(three).slice(before.length)).toEqual([
    'Excluded 2 devices by hand', 'Excluded 1 device by hand',
  ])
  // Excluding devices that are out already changes nothing, so nothing is saved.
  expect(recorded(three, (s) => excludeDevices(s, [a, b, c]))).toBe(three)
})

test('a device a rule excludes is excluded by hand when the customer excludes it', () => {
  const [ruled] = ruledIn(live)
  const hand = recorded(live, (s) => excludeDevices(s, [ruled.id]))

  expect(whats(hand).slice(before.length)).toEqual(['Excluded 1 device by hand'])
})

test('monitoring a device again adds a version', () => {
  const [a, b] = idsOf(monitoredIn(live))
  const excluded = recorded(live, (s) => excludeDevices(s, [a, b]))
  const again = recorded(excluded, (s) => includeDevice(s, a))

  // The device is named as step 4's table names it, and the version that excluded it stays.
  expect(newest(again)).toEqual({
    version: before.length + 2, what: `Monitored ${hostnameOf(live, a)} again`, when: 'today',
  })
  expect(whats(again).slice(before.length)).toEqual([
    'Excluded 2 devices by hand', `Monitored ${hostnameOf(live, a)} again`,
  ])
  // The last device taken back empties the list, and is a version as well.
  const last = recorded(again, (s) => includeDevice(s, b))
  expect(last.review.excluded).toEqual([])
  expect(newest(last).what).toBe(`Monitored ${hostnameOf(live, b)} again`)
  // A device that nothing excludes is monitored already, so including it saves nothing.
  expect(recorded(last, (s) => includeDevice(s, a))).toBe(last)
})

test('including a device a rule excludes is a version, and so is excluding it again', () => {
  const [ruled] = ruledIn(live)
  const name = `Monitored ${ruled.hostname} again`
  const exception = recorded(live, (s) => includeDevice(s, ruled.id))

  expect(newest(exception)).toEqual({ version: before.length + 1, what: name, when: 'today' })
  // Excluding the exception is an exclusion by hand, and the device is not monitored again.
  const out = recorded(exception, (s) => excludeDevices(s, [ruled.id]))
  expect(whats(out).slice(before.length)).toEqual([name, 'Excluded 1 device by hand'])
})

test('a device taken back that a rule excludes too is one press and one version', () => {
  const [ruled] = ruledIn(live)
  const excluded = recorded(live, (s) => excludeDevices(s, [ruled.id]))
  const back = recorded(excluded, (s) => includeDevice(s, ruled.id))

  // Include takes it off the customer's list and makes it an exception to the rule, in one change.
  expect(back.review.excluded).toEqual([])
  expect(back.review.included).toEqual([ruled.id])
  expect(whats(back).slice(before.length)).toEqual([
    'Excluded 1 device by hand', `Monitored ${ruled.hostname} again`,
  ])
})

test('several devices monitored again by one change are one version that counts them', () => {
  const [a, b, c] = idsOf(monitoredIn(live))
  const excluded = recorded(live, (s) => excludeDevices(s, [a, b, c]))
  // No screen includes more than one device at a time, but a change may take several off the list.
  const partly = recorded(excluded, (s) => ({ ...s, review: { ...s.review, excluded: [c] } }))

  expect(whats(partly).slice(before.length)).toEqual([
    'Excluded 3 devices by hand', 'Monitored 2 devices again',
  ])
})

test('a device that is not among the devices found is named by its id', () => {
  // An id that a save keeps for a later discovery to find.
  const saved = recorded(live, (s) => ({ ...s, review: { ...s.review, included: ['dev-99999'] } }))

  expect(whats(saved).slice(before.length)).toEqual(['Monitored dev-99999 again'])
})

test("before go live they are part of the setup's first version", () => {
  const [a, b] = idsOf(monitoredIn(draft))
  const [ruled] = ruledIn(draft)
  const chosen = recorded(draft, (s) => excludeDevices(s, [a, b]), (s) => includeDevice(s, ruled.id))
  const names = ['Excluded 2 devices by hand', `Monitored ${ruled.hostname} again`]

  // A draft saves nothing. Its history is worked out from the state, where they come right after the
  // last rule and before the start, counting every device they hold.
  expect(chosen.history.versions).toEqual([])
  const worked = whats(chosen)
  const rule = worked.indexOf('Excluded phones by MAC vendor Polycom')
  expect(worked.slice(rule + 1, rule + 3)).toEqual(names)
  expect(worked.indexOf('Started monitoring')).toBe(-1)

  // Start monitoring saves them with the other versions it saves, dated like those and not today's.
  const started = recorded(chosen, startRoles)
  expect(started.history.versions.filter(({ step }) => step === 'byHand')).toEqual([
    { step: 'byHand', key: 'excluded', what: names[0], today: false },
    { step: 'byHand', key: 'again', what: names[1], today: false },
  ])
  expect(setupHistory(started).filter(({ when }) => when === 'today')).toEqual([])
  expect(setupHistory(started)).toEqual(setupHistory(startRoles(chosen)))
  // The next press counts only its own devices, whatever the first version holds.
  const [c] = idsOf(monitoredIn(started))
  expect(newest(recorded(started, (s) => excludeDevices(s, [c]))).what).toBe('Excluded 1 device by hand')
})

test('a tick saves nothing for what is decided by hand', () => {
  const [a] = idsOf(monitoredIn(live))
  const [ruled] = ruledIn(live)
  const decided = recorded(live, (s) => excludeDevices(s, [a]), (s) => includeDevice(s, ruled.id))
  const ticked = advance(decided)

  // Every tick goes through recordVersions, which hands the state back as it is when it saves nothing.
  expect(ticked).not.toBe(decided)
  expect(recordVersions(decided, ticked)).toBe(ticked)
})

test('taking a rule away leaves its exception, and the exception has no version for it', () => {
  // The first device a rule excludes is a phone, which the Polycom rule (rule-3) takes.
  const [ruled] = ruledIn(live)
  expect(exclusionOf(live, ruled)).toMatchObject({ kind: 'rule', rule: { id: 'rule-3' } })
  const exception = recorded(live, (s) => includeDevice(s, ruled.id))
  const removed = recorded(exception, (s) => removeExclusionRule(s, 'rule-3'))

  expect(removed.review.included).toEqual([ruled.id])
  expect(whats(removed).slice(before.length)).toEqual([
    `Monitored ${ruled.hostname} again`, 'Stopped excluding phones by MAC vendor Polycom',
  ])
})

test('ignoring new devices excludes them by hand, and including one is a version too', () => {
  const found = recorded(draft, startRoles, triggerScheduledDiscovery)
  const ignored = recorded(found, (s) => ignoreScheduled(s, DC_IDS))

  expect(newest(ignored)).toMatchObject({ what: 'Excluded 9 devices by hand', when: 'today' })
  const [first] = DC_IDS
  const again = recorded(ignored, (s) => includeDevice(s, first))
  expect(newest(again).what).toBe(`Monitored ${hostnameOf(again, first)} again`)
})

// A device that answers only ping is named by its address, as step 4's table names it, and not by its id.
// Included, it is not monitored until the customer chooses it for ping only, so its version says the
// exclusion stopped ("Stopped excluding 10.10.2.199") and not that the device is monitored again. One that
// is chosen is monitored once it is included, so that version stays "Monitored 10.10.2.199 again".
// dev-10229 is at 10.10.2.199, and a hostname rule on the address excludes it.
const RESPONDER = 'dev-10229'
const RESPONDER_ADDRESS = '10.10.2.199'
const ruledResponder = (base: NetworkAgentState) => addExclusionRule(base, 'hostname', RESPONDER_ADDRESS)

test("including a device that answers only ping and isn't chosen is a stopped exclusion, named by its address", () => {
  const ruled = recorded(live, (s) => ruledResponder(s))
  const included = recorded(ruled, (s) => includeDevice(s, RESPONDER))

  expect(newest(included)).toMatchObject({ what: `Stopped excluding ${RESPONDER_ADDRESS}`, when: 'today' })
  expect(included.history.versions[included.history.versions.length - 1]).toMatchObject({
    step: 'byHand', what: `Stopped excluding ${RESPONDER_ADDRESS}`,
  })
})

test('including a device that answers only ping and is chosen is monitored again, named by its address', () => {
  const chosen = recorded(live, (s) => moveToPingOnly(s, [RESPONDER]), (s) => ruledResponder(s))
  const included = recorded(chosen, (s) => includeDevice(s, RESPONDER))

  expect(newest(included).what).toBe(`Monitored ${RESPONDER_ADDRESS} again`)
})

test('choosing the device after the include leaves the include as it was told, and adds the choice', () => {
  const included = recorded(live, (s) => ruledResponder(s), (s) => includeDevice(s, RESPONDER))
  const chosen = recorded(included, (s) => moveToPingOnly(s, [RESPONDER]))

  expect(whats(chosen)).toEqual([...whats(included), `Started monitoring ${RESPONDER_ADDRESS} with ping only`])
})

test('a draft names it the same way: its address, and stopped when it is not chosen', () => {
  const stopped = recorded(draft, (s) => ruledResponder(s), (s) => includeDevice(s, RESPONDER))
  expect(whats(stopped)).toContain(`Stopped excluding ${RESPONDER_ADDRESS}`)
  expect(whats(stopped).join('|')).not.toContain(RESPONDER)

  const chosen = recorded(draft, (s) => moveToPingOnly(s, [RESPONDER]), (s) => ruledResponder(s),
    (s) => includeDevice(s, RESPONDER))
  expect(whats(chosen)).toContain(`Monitored ${RESPONDER_ADDRESS} again`)
})

test('one change that includes a chosen device and one that is not chosen is two versions', () => {
  const chosen = recorded(live, (s) => moveToPingOnly(s, [RESPONDER]))
  const other = pingRespondersFound(chosen).find(({ id }) => id === 'dev-10230')
  // No screen includes more than one device at a time, but a change may take several onto the list.
  const both = recorded(chosen, (s) => ({ ...s, review: { ...s.review, included: [RESPONDER, 'dev-10230'] } }))

  expect(other).toBeDefined()
  // The version after `before` is the choice of the device ("Started monitoring ... with ping only").
  expect(whats(both).slice(before.length + 1)).toEqual([
    `Monitored ${RESPONDER_ADDRESS} again`, `Stopped excluding ${other?.ip}`,
  ])
})

// Step 4's two actions for a device that answers only ping are told as they are named, and not as a move
// of an SNMP device: "Monitor with ping only" is "Started monitoring 10.10.2.199 with ping only" and "Don't
// monitor" is "Stopped monitoring 10.10.2.199 with ping only", the one device by its address, several by
// their count. The words after the address keep it apart from step 2's "Stopped monitoring 10.10.2.199",
// which says a line was taken off the ranges.
test("Monitor with ping only and Don't monitor on a device that answers only ping are told as they are", () => {
  const chosen = recorded(live, (s) => moveToPingOnly(s, [RESPONDER]))
  const taken = recorded(chosen, (s) => dontMonitor(s, RESPONDER))

  expect(whats(chosen).slice(before.length)).toEqual([`Started monitoring ${RESPONDER_ADDRESS} with ping only`])
  expect(newest(chosen)).toEqual({
    version: before.length + 1, what: `Started monitoring ${RESPONDER_ADDRESS} with ping only`, when: 'today',
  })
  expect(whats(taken).slice(before.length)).toEqual([
    `Started monitoring ${RESPONDER_ADDRESS} with ping only`,
    `Stopped monitoring ${RESPONDER_ADDRESS} with ping only`,
  ])
  expect(whats(taken).join('|')).not.toContain('SNMP')
})

test('devices that answer only ping and devices that answer SNMP, moved in one change, are two versions', () => {
  const [a, b] = idsOf(monitoredIn(live))
  const responders = ['dev-10229', 'dev-10230', 'dev-10231']
  const chosen = recorded(live, (s) => moveToPingOnly(s, [a, ...responders, b]))
  const taken = recorded(chosen, (s) => ({ ...s, review: { ...s.review, pingOnly: [] } }))

  expect(whats(chosen).slice(before.length)).toEqual([
    'Moved 2 devices to ping only', 'Started monitoring 3 devices with ping only',
  ])
  expect(whats(taken).slice(before.length + 2)).toEqual([
    'Moved 2 devices back to SNMP', 'Stopped monitoring 3 devices with ping only',
  ])
})

test('SNMP again on a device moved to ping only is still "Moved 1 device back to SNMP"', () => {
  const [a] = idsOf(monitoredIn(live))
  const moved = recorded(live, (s) => moveToPingOnly(s, [a]))
  const back = recorded(moved, (s) => snmpAgain(s, a))

  expect(whats(back).slice(before.length)).toEqual(['Moved 1 device to ping only', 'Moved 1 device back to SNMP'])
})
