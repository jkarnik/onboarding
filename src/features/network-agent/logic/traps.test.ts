import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { applyLiveMonitor, discardLiveMonitor, foundDevices, liveMonitorAction, startDiscovery } from './discovery'
import { moveToPingOnly, snmpAgain } from './exclusions'
import { firewallRules } from './firewall'
import { setTraps } from './monitor'
import { setDefault, setOverride } from './polling'
import { profileRows } from './profiles'
import { discovered, live, sampleReady, startedFleet } from './testStates'
import { trapsAvailable, trapsInForce } from './traps'

test('traps are in force only while some device is polled over SNMP', () => {
  const on = setTraps(initialState(), true)
  expect([trapsAvailable(on), trapsInForce(on)]).toEqual([true, true])
  const snmpOff = setDefault(on, 'snmp', { on: false, seconds: 60 })
  expect([snmpOff.monitor.traps, trapsAvailable(snmpOff), trapsInForce(snmpOff)]).toEqual([true, false, false])
  const back = setDefault(snmpOff, 'snmp', { on: true, seconds: 60 })
  expect(trapsInForce(back)).toBe(true)
})


test('a Yes to traps is not in force without the answer, and the answer is not in force without SNMP', () => {
  const asked = initialState()
  expect([trapsAvailable(asked), trapsInForce(asked)]).toEqual([true, false])
  const snmpOff = setDefault(asked, 'snmp', { on: false, seconds: 60 })
  expect([trapsAvailable(snmpOff), trapsInForce(snmpOff)]).toEqual([false, false])
})

test('after the first discovery traps follow the profiles in use, not the default alone', () => {
  const base = applyLiveMonitor(setTraps(discovered(), true))
  expect([trapsAvailable(base), trapsInForce(base)]).toEqual([true, true])
  // SNMP off by default turns every profile that follows the default to ping only.
  const defaultOff = setDefault(base, 'snmp', { on: false, seconds: 60 })
  expect(trapsInForce(defaultOff)).toBe(false)
  // One profile in use that sets SNMP on again is enough.
  const inUse = profileRows(base).find((row) => row.devices > 0 && !row.greyed)
  if (inUse === undefined) throw new Error('the sample has no profile in use')
  const oneOn = setOverride(defaultOff, inUse.id, 'snmp', 120)
  expect([trapsAvailable(oneOn), trapsInForce(oneOn)]).toEqual([true, true])
  // And with the default on, SNMP off on every profile in use is the same as off everywhere.
  const allOff = profileRows(base)
    .filter((row) => !row.greyed)
    .reduce((s, row) => setOverride(s, row.id, 'snmp', 'off'), base)
  expect([allOff.polling.defaults.snmp.on, trapsAvailable(allOff), trapsInForce(allOff)])
    .toEqual([true, false, false])
})

test('devices moved to ping only one by one are not polled over SNMP, so the last of them ends the traps', () => {
  const base = applyLiveMonitor(setTraps(discovered(), true))
  const ids = foundDevices(base).map((device) => device.id)
  // Every device found but one moved: the one left is still polled over SNMP, and traps hold.
  const oneLeft = moveToPingOnly(base, ids.slice(1))
  expect([trapsAvailable(oneLeft), trapsInForce(oneLeft)]).toEqual([true, true])
  // That one moved too: nothing is polled over SNMP, the answer stays Yes and is not in force.
  const allMoved = moveToPingOnly(oneLeft, ids.slice(0, 1))
  expect([allMoved.monitor.traps, trapsAvailable(allMoved), trapsInForce(allMoved)])
    .toEqual([true, false, false])
  // One taken back with SNMP again brings them back.
  const again = snmpAgain(allMoved, ids[5])
  expect([trapsAvailable(again), trapsInForce(again)]).toEqual([true, true])
})

// Step 2's traps answer once the first discovery is done, as flow and syslog have it: it is a step 2
// change, so it takes effect at Save changes and Discard puts the draft back. The fleets are built once
// and shared, as no test changes a state in place.
const fleet = startedFleet()
const trapsOn = live({ traps: true })
const trapRule = (s: NetworkAgentState): string[] =>
  firewallRules(s).filter(({ text }) => text.includes('(traps)')).map(({ text }) => text)

test('before the first discovery is done the traps answer is in force as typed, while it runs too', () => {
  const ready = sampleReady()
  expect([trapsInForce(ready), trapsInForce(setTraps(ready, true))]).toEqual([false, true])
  expect(trapRule(setTraps(ready, true))).toEqual(['Inbound UDP 162 from the devices (traps)'])
  const running = startDiscovery(ready)
  expect([running.discovery.status, trapsInForce(running), trapsInForce(setTraps(running, true))])
    .toEqual(['running', false, true])
})

test('after go live, traps turned on wait for Save changes: not in force, no firewall rule, one change to save', () => {
  expect(trapsInForce(fleet)).toBe(false)
  const draft = setTraps(fleet, true)
  expect([draft.monitor.traps, trapsInForce(draft), trapRule(draft), liveMonitorAction(draft)])
    .toEqual([true, false, [], 'save'])
})

test('after go live, Save changes puts traps in force, with their firewall rule', () => {
  const saved = applyLiveMonitor(setTraps(fleet, true))
  expect([trapsInForce(saved), trapRule(saved), liveMonitorAction(saved)])
    .toEqual([true, ['Inbound UDP 162 from the devices (traps)'], 'none'])
})

test('after go live, traps turned off stay in force until Save changes, and then stop', () => {
  expect(trapsInForce(trapsOn)).toBe(true)
  const draft = setTraps(trapsOn, false)
  expect([draft.monitor.traps, trapsInForce(draft), trapRule(draft).length, liveMonitorAction(draft)])
    .toEqual([false, true, 1, 'save'])
  const saved = applyLiveMonitor(draft)
  expect([trapsInForce(saved), trapRule(saved)]).toEqual([false, []])
})

test('after go live, Discard changes puts the traps answer back to the saved one', () => {
  const on = discardLiveMonitor(setTraps(fleet, true))
  expect([on.monitor.traps, trapsInForce(on), liveMonitorAction(on)]).toEqual([false, false, 'none'])
  const off = discardLiveMonitor(setTraps(trapsOn, false))
  expect([off.monitor.traps, trapsInForce(off)]).toEqual([true, true])
})

test('a traps answer changed and changed back is no change to save', () => {
  expect(liveMonitorAction(setTraps(setTraps(fleet, true), false))).toBe('none')
})
