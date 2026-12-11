import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { foundDevices } from './discovery'
import { moveToPingOnly, snmpAgain } from './exclusions'
import { setTraps } from './monitor'
import { setDefault, setOverride } from './polling'
import { profileRows } from './profiles'
import { discovered } from './testStates'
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
  const base = setTraps(discovered(), true)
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
  const base = setTraps(discovered(), true)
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
