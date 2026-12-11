import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import {
  applyLiveMonitor, discardLiveMonitor, extraScanView, foundDevices, liveMonitorAction, startDiscovery,
} from './discovery'
import { moveToPingOnly, snmpAgain } from './exclusions'
import { firewallRules } from './firewall'
import { addCredential, removeCredential, setTargetsText, setTraps } from './monitor'
import { setDefault, setOverride } from './polling'
import { profileRows } from './profiles'
import { deleteSetup } from './setups'
import { accountOf, discovered, labLive, live, liveOver, sampleReady, startedFleet } from './testStates'
import {
  SENDER_ADD_BLOCKED, addSender, ignoreSender, labTrapSender, sendTraps, senderAddBlocked,
  trapSenders, trapsAvailable, trapsInForce, trapsLine,
} from './traps'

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

// Production live with traps answered Yes and saved, as a setup that has gone live has it: nothing of
// step 2 is waiting to be saved. Once the first discovery is done the answer in force is the saved one
// (trapsAnswerInForce), so the Yes is saved with Save changes and not only typed.
const liveWithTraps = (): NetworkAgentState => applyLiveMonitor(setTraps(liveOver(), true))

const OUTSIDE_SENDERS = ['10.66.1.10', '10.66.1.11', '10.66.1.12']

test('Send traps adds 1,204 a time and the three senders no setup monitors, and the Lab device', () => {
  const lab = labTrapSender()
  // The fourth sender is a device of the Lab's own range, 10.10.30.0/24, taken from the sample.
  expect(lab).toMatch(/^10\.10\.30\.\d+$/)
  expect(foundDevices(labLive()).some(({ ip }) => ip === lab)).toBe(true)

  const once = sendTraps(liveWithTraps())
  expect(once.devices.traps).toEqual({ today: 1204, unknownSenders: [...OUTSIDE_SENDERS, lab] })
  // Sending again counts 1,204 more and no address twice.
  const twice = sendTraps(once)
  expect(twice.devices.traps).toEqual({ today: 2408, unknownSenders: [...OUTSIDE_SENDERS, lab] })
  // Nothing else of the state changes.
  expect({ ...twice, devices: once.devices }).toEqual(once)
})

test("the Lab's own device is no unknown sender of the Lab, which monitors it", () => {
  const sent = sendTraps(setTraps(labLive(), true))
  expect(sent.devices.traps.unknownSenders).toEqual(OUTSIDE_SENDERS)
})

// Production after Send traps, in an account with the Lab, which monitors the fourth sender.
const sentInAccount = () => {
  const production = sendTraps(liveWithTraps())
  return { production, account: accountOf(production, labLive()) }
}

test('after Send traps the line reads the traps today and the 3 senders no setup monitors', () => {
  const { production, account } = sentInAccount()
  expect(liveMonitorAction(production)).toBe('none')
  expect(trapsLine(account, production)).toEqual({
    traps: 'Traps · 1,204 today, each tied to its device',
    unmonitored: "3 devices sent traps but aren't monitored",
  })
  // The three are listed, none added yet, and the Lab's is not: another setup monitors it.
  expect(trapSenders(account, production)).toEqual(
    OUTSIDE_SENDERS.map((address) => ({ address, added: false })),
  )
  expect(production.devices.traps.unknownSenders).toContain(labTrapSender())
  // Without the Lab in the account nothing else monitors it, so it is listed too, not added.
  expect(trapSenders(accountOf(production), production)).toEqual(
    [...OUTSIDE_SENDERS, labTrapSender()].map((address) => ({ address, added: false })),
  )
})

test('the line counts the senders not yet added, in the singular for one, and has no part for none', () => {
  const { production } = sentInAccount()
  const lab = labLive()
  const words = (s: NetworkAgentState) => trapsLine(accountOf(s, lab), s)?.unmonitored
  const one = { ...production, devices: { ...production.devices, traps: {
    ...production.devices.traps, unknownSenders: ['10.66.1.10'],
  } } }
  expect(words(one)).toBe("1 device sent traps but isn't monitored")
  expect(words(ignoreSender(one, '10.66.1.10'))).toBeNull()
  // Before anything was sent the line is the traps alone.
  expect(trapsLine(accountOf(liveWithTraps(), lab), liveWithTraps())).toEqual({
    traps: 'Traps · 0 today, each tied to its device', unmonitored: null,
  })
})

test('there is no line while traps are not in force or before monitoring started', () => {
  const { production } = sentInAccount()
  // The Yes taken back and saved: until Save changes the saved Yes stays in force (trapsAnswerInForce).
  const off = applyLiveMonitor(setTraps(production, false))
  expect(trapsLine(accountOf(off, labLive()), off)).toBeNull()
  const notStarted = { ...production, golive: { ...production.golive, started: false } }
  expect(trapsLine(accountOf(notStarted, labLive()), notStarted)).toBeNull()
})

test('Add puts the sender in step 2 saved, with a scan under way', () => {
  const { production } = sentInAccount()
  const added = addSender(production, '10.66.1.10')
  expect(added.discovery.snapshot?.targetsText.split('\n')).toContain('10.66.1.10')
  expect(added.monitor.targetsText.split('\n')).toContain('10.66.1.10')
  expect(extraScanView(added)).toMatchObject({ running: true, ranges: ['10.66.1.10'] })
  expect(liveMonitorAction(added)).toBe('none')
  // The sender stays in the list, now marked added, and the other two are not.
  const account = accountOf(added, labLive())
  expect(trapSenders(account, added)).toEqual([
    { address: '10.66.1.10', added: true },
    { address: '10.66.1.11', added: false },
    { address: '10.66.1.12', added: false },
  ])
  // The line counts only those not added.
  expect(trapsLine(account, added)?.unmonitored).toBe("2 devices sent traps but aren't monitored")
  // Adding it again changes nothing.
  expect(addSender(added, '10.66.1.10')).toBe(added)
})

test('Add does nothing while step 2 has unsaved edits, and the screens can tell', () => {
  const { production } = sentInAccount()
  expect(senderAddBlocked(production)).toBe(false)
  const edited = setTargetsText(production, `${production.monitor.targetsText}\n10.64.9.0/24`)
  expect(liveMonitorAction(edited)).not.toBe('none')
  expect(senderAddBlocked(edited)).toBe(true)
  expect(addSender(edited, '10.66.1.10')).toBe(edited)
  expect(SENDER_ADD_BLOCKED).toBe(
    "What to monitor has changes that aren't saved. Save or discard them to add this address.",
  )
})

test('Add does nothing for an address that did not send traps, or before monitoring is saved', () => {
  const { production } = sentInAccount()
  expect(addSender(production, '10.66.1.99')).toBe(production)
  const neverSaved = sendTraps(setTraps(initialState(), true))
  expect(addSender(neverSaved, '10.66.1.10')).toBe(neverSaved)
})

test('Ignore drops the address from the senders, and only that one', () => {
  const { production } = sentInAccount()
  const ignored = ignoreSender(production, '10.66.1.11')
  expect(ignored.devices.traps.unknownSenders).toEqual(['10.66.1.10', '10.66.1.12', labTrapSender()])
  expect(trapSenders(accountOf(ignored, labLive()), ignored).map(({ address }) => address))
    .toEqual(['10.66.1.10', '10.66.1.12'])
  expect(ignoreSender(ignored, '10.66.1.11')).toBe(ignored)
})

// Production alone in its account after the Lab was deleted: nothing else monitors the Lab's device, and
// 10.10.30.0/24 is among Production's IP exclusions inside its own 10.10.0.0/16 range.
const aloneAfterDeletingLab = () => {
  const { production, account } = sentInAccount()
  return { production, account: deleteSetup(account, 'setup-2') }
}

test('a sender inside a range the setup scans but does not monitor is not added, and counts', () => {
  const { production, account } = aloneAfterDeletingLab()
  const lab = labTrapSender()
  expect(trapSenders(account, production)).toContainEqual({ address: lab, added: false })
  expect(trapsLine(account, production)?.unmonitored).toBe("4 devices sent traps but aren't monitored")
})

test('Add puts a sender a range covers on its own line, and then it reads added', () => {
  const { production, account } = aloneAfterDeletingLab()
  const lab = labTrapSender()
  const added = addSender(production, lab)
  expect(added).not.toBe(production)
  expect(added.discovery.snapshot?.targetsText.split('\n')).toContain(lab)
  expect(added.monitor.targetsText.split('\n')).toContain(lab)
  const after = accountOf(added)
  expect(trapSenders(after, added).filter(({ added: done }) => done)).toEqual([{ address: lab, added: true }])
  expect(trapsLine(after, added)?.unmonitored).toBe("3 devices sent traps but aren't monitored")
  // Its own line is there, so a second Add changes nothing.
  expect(addSender(added, lab)).toBe(added)
  expect(account.setups).toHaveLength(1)
})

test('Add is off, and changes nothing, while step 2 cannot start a discovery', () => {
  const { production } = sentInAccount()
  const saved = production.discovery.snapshot?.targetsText
  expect(saved).toBeDefined()
  // The box of ranges cleared and not saved: no discovery could start, though liveMonitorAction says none.
  const cleared = setTargetsText(production, '')
  expect(liveMonitorAction(cleared)).toBe('none')
  expect(senderAddBlocked(cleared)).toBe(true)
  expect(addSender(cleared, '10.66.1.10')).toBe(cleared)
  expect(cleared.discovery.snapshot?.targetsText).toBe(saved)
  // Every credential taken out and an unfinished one put in: nothing to try, the same.
  const emptied = production.monitor.credentials.reduce((s, { id }) => removeCredential(s, id), production)
  const unfinished = addCredential(emptied, 'v2c')
  expect(liveMonitorAction(unfinished)).toBe('none')
  expect(senderAddBlocked(unfinished)).toBe(true)
  expect(addSender(unfinished, '10.66.1.10')).toBe(unfinished)
  expect(unfinished.discovery.snapshot?.credentialIds).toEqual(production.discovery.snapshot?.credentialIds)
  // With step 2 as saved, and with one unsaved edit that can be saved, only the second is blocked by it.
  expect(senderAddBlocked(production)).toBe(false)
})
