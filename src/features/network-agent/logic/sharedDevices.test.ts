import { expect, test } from 'vitest'
import { initialState } from '../data/initialState'
import { LAB_TARGETS_TEXT, POLLED_OUTSIDE_IDS, SAMPLE_NEVER_SCAN, SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { applyLiveMonitor, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { excludeShowCounts } from './excludeRows'
import { excludeDevices, moveToPingOnly } from './exclusions'
import { setNeverScanText, setTargetsText } from './monitor'
import { PING_RESPONDERS } from './pingResponders'
import { setDefault } from './polling'
import { completeStep, SETUP_STEPS, startSetup, stepIndex } from './setup'
import {
  alsoMonitoredBy, alsoMonitoredLine, OUTSIDE_AGENT, sharedDeviceRows, trapSendersToList,
} from './sharedDevices'
import { inTargets, ipToNumber, parseTargets } from './targets'
import {
  accountOf, filledSample, idsOf, labLive, liveOver, settle, withoutRules,
} from './testStates'

const PRODUCTION = 'Acme Retail – Production'
const LAB = 'Acme Retail – Lab'

// Production as the presenter's sample leaves it: live over the three /16 ranges, with the lab's
// 10.10.30.0/24 on its Never scan list, so it finds 10,156 of the inventory's 10,214 devices (the lab's
// 64 are never found) and monitors 9,870 of them.
const production = (): NetworkAgentState => liveOver(SAMPLE_TARGETS_TEXT, SAMPLE_NEVER_SCAN)

// HQ01's four core switches, dev-9 to dev-12, which the Lab's second range covers.
const SWITCHES = ['dev-9', 'dev-10', 'dev-11', 'dev-12']

// A setup live over these ranges with no rule, under this id and name.
const liveAs = (id: string, name: string, ranges: string): NetworkAgentState => ({
  ...withoutRules(liveOver(ranges)), id, name,
})

// A setup that has typed its ranges in step 2 and nothing more: no discovery, so no device found.
const typed = (id: string, name: string, ranges: string): NetworkAgentState => ({
  ...setTargetsText(startSetup(initialState()), ranges), id, name,
})

// A setup that has not gone live: the sample filled in, its discovery run to the end over these ranges
// with nothing on its Never scan list (the sample's own is the lab, which the Lab's ranges hold), and
// the steps before `step` finished, so it stands at step 3 (Discover) or step 4 (Exclude devices).
const beforeGoLive = (ranges: string, step: 'discover' | 'exclude'): NetworkAgentState => {
  const filled = setNeverScanText(setTargetsText(filledSample(startSetup(initialState())), ranges), '')
  return SETUP_STEPS.slice(0, stepIndex(step)).reduce(
    (acc, { key }) => completeStep(acc, key), skipDiscovery(startDiscovery(filled)),
  )
}

// The map as a list of [device id, who else] pairs, in the order of the map.
const entriesOf = (map: ReadonlyMap<string, string>): Array<[string, string]> => [...map]

test('a device both setups monitor is also monitored by the other, in each', () => {
  const a = accountOf(production(), labLive())

  // Production: the 4 switches, as the Lab's, then the 2 routers an agent outside polls.
  expect(entriesOf(alsoMonitoredBy(a, 'setup-1'))).toEqual([
    ['dev-9', LAB], ['dev-10', LAB], ['dev-11', LAB], ['dev-12', LAB],
    ['dev-2061', OUTSIDE_AGENT], ['dev-2062', OUTSIDE_AGENT],
  ])
  expect(OUTSIDE_AGENT).toBe('an agent outside your setups')
  // The Lab: the same 4 switches, as Production's. It does not monitor the 2 routers.
  expect(entriesOf(alsoMonitoredBy(a, 'setup-2'))).toEqual([
    ['dev-9', PRODUCTION], ['dev-10', PRODUCTION], ['dev-11', PRODUCTION], ['dev-12', PRODUCTION],
  ])
})

test('a device either setup excludes, or one Production never scans, is not shared', () => {
  const a = accountOf(production(), labLive())
  const labOnly = idsOf(foundDevices(a.setups[1])).filter((id) => !SWITCHES.includes(id))

  // The 64 lab devices are on Production's Never scan list, so it never finds them: in neither map.
  expect(labOnly).toHaveLength(64)
  for (const setupId of ['setup-1', 'setup-2']) {
    const map = alsoMonitoredBy(a, setupId)
    expect(labOnly.some((id) => map.has(id))).toBe(false)
  }
  // Without the lab on that list Production finds and monitors them too, so they are shared.
  const scanning = accountOf(liveOver(SAMPLE_TARGETS_TEXT, ''), labLive())
  expect(labOnly.every((id) => alsoMonitoredBy(scanning, 'setup-2').get(id) === PRODUCTION)).toBe(true)

  // dev-9 excluded in either setup is in neither map.
  const byProduction = accountOf(excludeDevices(production(), ['dev-9']), labLive())
  const byLab = accountOf(production(), excludeDevices(labLive(), ['dev-9']))
  for (const excluded of [byProduction, byLab]) {
    expect(alsoMonitoredBy(excluded, 'setup-1').has('dev-9')).toBe(false)
    expect(alsoMonitoredBy(excluded, 'setup-2').has('dev-9')).toBe(false)
    expect(alsoMonitoredBy(excluded, 'setup-1').has('dev-10')).toBe(true)
    expect(alsoMonitoredBy(excluded, 'setup-2').has('dev-10')).toBe(true)
  }
})

test('the 2 devices polled from outside show in a setup that monitors them', () => {
  expect(POLLED_OUTSIDE_IDS).toEqual(['dev-2061', 'dev-2062'])

  // Production alone: those 2, and no other setup in the names.
  expect(entriesOf(alsoMonitoredBy(accountOf(production()), 'setup-1'))).toEqual([
    ['dev-2061', OUTSIDE_AGENT], ['dev-2062', OUTSIDE_AGENT],
  ])
  // A setup whose ranges don't hold them monitors them not.
  const elsewhere = accountOf(liveOver('10.64.0.0/16'))
  expect(alsoMonitoredBy(elsewhere, 'setup-1').size).toBe(0)
  // One it has excluded is not shared either.
  const excluded = accountOf(excludeDevices(production(), ['dev-2061']))
  expect(entriesOf(alsoMonitoredBy(excluded, 'setup-1'))).toEqual([['dev-2062', OUTSIDE_AGENT]])
})

test('the others are named in the order the setups were added, the agent outside last', () => {
  const second = liveAs('setup-2', LAB, '10.10.16.0/30')
  const third = liveAs('setup-3', 'Setup 3', '10.10.16.0/30')

  const both = alsoMonitoredBy(accountOf(production(), second, third), 'setup-1')
  expect(both.get('dev-2061')).toBe(`${LAB}, Setup 3 and ${OUTSIDE_AGENT}`)
  expect(both.get('dev-2062')).toBe(`${LAB}, Setup 3 and ${OUTSIDE_AGENT}`)

  const one = alsoMonitoredBy(accountOf(production(), second), 'setup-1')
  expect(one.get('dev-2061')).toBe(`${LAB} and ${OUTSIDE_AGENT}`)

  // Each setup names the others, in the order they were added, whichever setup asks.
  expect(alsoMonitoredBy(accountOf(production(), second, third), 'setup-3').get('dev-2061')).toBe(
    `${PRODUCTION}, ${LAB} and ${OUTSIDE_AGENT}`,
  )
  expect(alsoMonitoredBy(accountOf(production(), second, third), 'setup-2').get('dev-2061')).toBe(
    `${PRODUCTION}, Setup 3 and ${OUTSIDE_AGENT}`,
  )
})

// A live setup whose step 2 holds an edit of its ranges that is not applied yet: another setup
// reads the answers in force (the ranges the discovery's snapshot keeps, and the devices it has
// found), so the edit counts once it is applied and not before.
test("another setup's edit of its ranges counts once it is applied, not before", () => {
  // The Lab is live over its two ranges, and its step 2 now says 10.99.0.0/24.
  const edited = setTargetsText(labLive(), '10.99.0.0/24')
  const a = accountOf(production(), edited)

  expect(alsoMonitoredBy(a, 'setup-1').get('dev-9')).toBe(LAB)
  expect(alsoMonitoredBy(a, 'setup-1').size).toBe(6)

  // Applied, the Lab no longer covers the switches: Production keeps only its 2 from outside.
  const applied = accountOf(production(), applyLiveMonitor(edited))
  expect([...alsoMonitoredBy(applied, 'setup-1').keys()]).toEqual(POLLED_OUTSIDE_IDS)
})

test("a range another setup typed and has not applied is not counted yet", () => {
  // The Lab is live over 10.99.0.0/24, and its step 2 now says its two ranges.
  const saved = liveAs('setup-2', LAB, '10.99.0.0/24')
  const edited = setTargetsText(saved, LAB_TARGETS_TEXT)
  const a = accountOf(production(), edited)

  expect(alsoMonitoredBy(a, 'setup-1').size).toBe(2)

  // Applied, the range is in force. Its devices are found when the scan of the new range ends.
  const applied = settle(applyLiveMonitor(edited))
  expect(alsoMonitoredBy(accountOf(production(), applied), 'setup-1').size).toBe(6)
})

// Going back to step 2 after discovery, before go live, saves an edit with the same button as once
// live (applyLiveMonitor), so the edit waits to be applied there too: the others read the ranges
// the discovery was run over and the devices it found, as they do for a live setup.
test('a setup that is not live yet counts by its saved ranges until an edit is applied', () => {
  for (const step of ['discover', 'exclude'] as const) {
    // The Lab's discovery is done over its two ranges, and its step 2 now says 10.99.0.0/24.
    const saved = { ...withoutRules(beforeGoLive(LAB_TARGETS_TEXT, step)), id: 'setup-2', name: LAB }
    const edited = setTargetsText(saved, '10.99.0.0/24')
    const a = accountOf(production(), edited)

    expect(edited).toMatchObject({ status: 'setup', currentStep: step })
    expect(idsOf(foundDevices(edited))).toHaveLength(68)
    expect(alsoMonitoredBy(a, 'setup-1').get('dev-9')).toBe(LAB)
    expect(alsoMonitoredBy(a, 'setup-1').size).toBe(6)
    expect(alsoMonitoredBy(a, 'setup-2').get('dev-9')).toBe(PRODUCTION)

    // Applied, the Lab no longer covers the switches.
    const applied = accountOf(production(), applyLiveMonitor(edited))
    expect(alsoMonitoredBy(applied, 'setup-1').size).toBe(2)
    expect(alsoMonitoredBy(applied, 'setup-1').has('dev-9')).toBe(false)
  }
})

test('a setup that has found no device yet shares none', () => {
  const a = accountOf(production(), typed('setup-2', LAB, LAB_TARGETS_TEXT))

  // Its ranges are typed, but it has found nothing, so it monitors nothing and no switch is shared.
  expect(alsoMonitoredBy(a, 'setup-2').size).toBe(0)
  expect(entriesOf(alsoMonitoredBy(a, 'setup-1'))).toEqual([
    ['dev-2061', OUTSIDE_AGENT], ['dev-2062', OUTSIDE_AGENT],
  ])
})

test('a device that is only pinged is still shared', () => {
  const pinged = setDefault(production(), 'snmp', { on: false, seconds: 60 })
  const a = accountOf(pinged, labLive())

  expect(entriesOf(alsoMonitoredBy(a, 'setup-2')).map(([id]) => id)).toEqual(SWITCHES)
  expect(alsoMonitoredBy(a, 'setup-1').size).toBe(6)
})

test('an unknown id: nothing', () => {
  const a = accountOf(production(), labLive())
  const none = alsoMonitoredBy(a, 'setup-9')

  expect(none.size).toBe(0)
  // One empty map, whichever the account and id.
  expect(alsoMonitoredBy(accountOf(production()), 'setup-7')).toBe(none)
})

test('the same map comes back while it says the same', () => {
  const a = accountOf(production(), labLive())
  const first = alsoMonitoredBy(a, 'setup-2')
  expect(alsoMonitoredBy(a, 'setup-2')).toBe(first)

  // Production copied with a new object in it, as a tick makes: the Lab's map is the one it had.
  const ticked = { ...a.setups[0], fleet: { ...a.setups[0].fleet } }
  const b = accountOf(ticked, a.setups[1])
  expect(b.setups[0]).not.toBe(a.setups[0])
  expect(alsoMonitoredBy(b, 'setup-2')).toBe(first)

  // A device excluded in Production changes what it says, so the Lab gets a new map without it.
  const c = accountOf(excludeDevices(a.setups[0], ['dev-9']), a.setups[1])
  const changed = alsoMonitoredBy(c, 'setup-2')
  expect(changed).not.toBe(first)
  expect(changed.has('dev-9')).toBe(false)
  expect(changed.size).toBe(3)
  expect(first.has('dev-9')).toBe(true)
})

test('sharedDeviceRows lists them in found order, with who else monitors each', () => {
  const a = accountOf(production(), labLive())
  const map = alsoMonitoredBy(a, 'setup-1')
  const rows = sharedDeviceRows(a.setups[0], map)

  expect(rows).toHaveLength(6)
  expect(rows[0]).toEqual({
    id: 'dev-9', hostname: 'NY-NYC-HQ01-SW1', ip: '10.10.24.9', alsoBy: LAB,
  })
  expect(rows.map(({ id }) => id)).toEqual([...SWITCHES, ...POLLED_OUTSIDE_IDS])
  expect(rows[4]).toEqual({
    id: 'dev-2061', hostname: 'NJ-SEC-DC02-RTR1', ip: '10.10.16.1', alsoBy: OUTSIDE_AGENT,
  })
  expect(rows[5]).toMatchObject({ id: 'dev-2062', hostname: 'NJ-SEC-DC02-RTR2', ip: '10.10.16.2' })

  // The same array for the same state and map, and another for another map.
  expect(sharedDeviceRows(a.setups[0], map)).toBe(rows)
  const none = alsoMonitoredBy(accountOf(production()), 'setup-9')
  expect(sharedDeviceRows(a.setups[0], none)).toEqual([])
  expect(sharedDeviceRows(a.setups[0], map)).toBe(rows)
})

test('the line for the devices shared says how many and that each agent sends the data', () => {
  expect(alsoMonitoredLine(1)).toBe(
    '1 device is also monitored by another agent · its data is sent once by each',
  )
  expect(alsoMonitoredLine(6)).toBe(
    '6 devices are also monitored by another agent · their data is sent once by each',
  )
  expect(alsoMonitoredLine(9870)).toBe(
    '9,870 devices are also monitored by another agent · their data is sent once by each',
  )
})

// A device that answers only ping, inside the data center's 10.10.0.0/20.
const inDc = () =>
  PING_RESPONDERS.find((r) => inTargets(parseTargets('10.10.0.0/20').entries, ipToNumber(r.ip)!))!

test('a device that answers only ping, monitored with ping only by two setups, shows in both', () => {
  const production = moveToPingOnly(liveOver(), [inDc().id])
  const other = { ...liveOver('10.10.0.0/20'), id: 'setup-2', name: 'Acme Retail – Lab' }
  expect(alsoMonitoredBy(accountOf(production, other), production.id).has(inDc().id)).toBe(false)
  const both = accountOf(production, moveToPingOnly(other, [inDc().id]))
  expect(alsoMonitoredBy(both, production.id).get(inDc().id)).toBe('Acme Retail – Lab')
  expect(alsoMonitoredBy(both, 'setup-2').get(inDc().id)).toBe(production.name)
})

// The Lab as a setup that scans only this device's address, and monitors it with ping only.
const labOnly = (r: { id: string; ip: string }): NetworkAgentState => ({
  ...moveToPingOnly(liveOver(`${r.ip}/32`), [r.id]), id: 'setup-2', name: LAB,
})

test('sharedDeviceRows lists a device that answers only ping that two setups monitor with ping only', () => {
  const r = inDc()
  const a = accountOf(moveToPingOnly(production(), [r.id]), labOnly(r))
  // The Lab scans one address, so the one device it shares is the responder: one row, which reads as
  // step 4's row reads it, with the address for a hostname.
  const rows = sharedDeviceRows(a.setups[1], alsoMonitoredBy(a, 'setup-2'))
  expect(rows).toEqual([{ id: r.id, hostname: r.ip, ip: r.ip, alsoBy: PRODUCTION }])
  // And the Overview's count is step 4's.
  expect(excludeShowCounts(a.setups[1], alsoMonitoredBy(a, 'setup-2')).shared).toBe(rows.length)
})

test('sharedDeviceRows lists the routers shared and then the device that answers only ping', () => {
  const r = inDc()
  const a = accountOf(moveToPingOnly(production(), [r.id]), labOnly(r))
  const map = alsoMonitoredBy(a, 'setup-1')
  const rows = sharedDeviceRows(a.setups[0], map)
  expect(rows.map(({ id }) => id)).toEqual([...POLLED_OUTSIDE_IDS, r.id])
  expect(rows[2]).toEqual({ id: r.id, hostname: r.ip, ip: r.ip, alsoBy: LAB })
  expect(excludeShowCounts(a.setups[0], map).shared).toBe(rows.length)
  // A device that answers only ping that one setup monitors with ping only is not listed.
  const lab = { ...liveOver(`${r.ip}/32`), id: 'setup-2', name: LAB }
  const one = accountOf(moveToPingOnly(production(), [r.id]), lab)
  expect(sharedDeviceRows(one.setups[0], alsoMonitoredBy(one, 'setup-1')).map(({ id }) => id))
    .toEqual([...POLLED_OUTSIDE_IDS])
})

// The setup with these addresses as the senders that sent traps and no device of its own.
const sentFrom = (s: NetworkAgentState, ...senders: string[]): NetworkAgentState => ({
  ...s, devices: { ...s.devices, traps: { today: 1204, unknownSenders: senders } },
})

test('the senders listed leave out an address another setup monitors', () => {
  const lab = foundDevices(labLive()).find(({ ip }) => ip.startsWith('10.10.30.'))!
  const hq = foundDevices(labLive()).find(({ id }) => id === 'dev-9')!
  const prod = sentFrom(production(), '10.66.1.10', lab.ip, '10.66.1.11', hq.ip)

  // The Lab monitors a lab device and HQ01's switch: both are left out, the others stay in order.
  expect(trapSendersToList(accountOf(prod, labLive()), prod)).toEqual(['10.66.1.10', '10.66.1.11'])
  // Alone in its account, nothing else monitors them, so all four are listed.
  expect(trapSendersToList(accountOf(prod), prod)).toEqual(['10.66.1.10', lab.ip, '10.66.1.11', hq.ip])
  // The Lab's own sender list reads the Lab's, and asks Production, which never scans the lab range.
  const lab2 = sentFrom(labLive(), lab.ip, hq.ip)
  expect(trapSendersToList(accountOf(prod, lab2), lab2)).toEqual([lab.ip])
})

test('an address another setup excludes, or does not scan, is not one it monitors', () => {
  const lab = foundDevices(labLive()).find(({ ip }) => ip.startsWith('10.10.30.'))!
  const prod = sentFrom(production(), lab.ip)
  const excluded = excludeDevices(labLive(), [lab.id])
  expect(trapSendersToList(accountOf(prod, excluded), prod)).toEqual([lab.ip])
  // A setup that has typed its ranges and found nothing monitors nothing.
  const notFound = typed('setup-2', LAB, LAB_TARGETS_TEXT)
  expect(trapSendersToList(accountOf(prod, notFound), prod)).toEqual([lab.ip])
})

test('a device that answers only ping and another setup monitors with ping only is not listed', () => {
  const r = inDc()
  const prod = sentFrom(production(), r.ip, '10.66.1.10')
  expect(trapSendersToList(accountOf(prod, labOnly(r)), prod)).toEqual(['10.66.1.10'])
})
