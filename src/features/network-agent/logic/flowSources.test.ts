import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { advanceDiscovery, applyLiveMonitor, skipDiscovery, startDiscovery } from './discovery'
import {
  buildInterfaces, deviceFlowState, flowDevices, flowIngest, flowSavingLine, formatIngest,
  interfaceKept, isFlowLive, isInterfaceId, setDeviceKept, setInterfaceKept,
} from './flowSources'
import type { FlowDevice } from './flowSources'
import { connectAgentNow } from './install'
import { fillSampleMonitor, setFlow } from './monitor'
import { buildSenders } from './senders'
import { startSetup } from './setup'
import { liveOver } from './testStates'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 10,214 devices are found.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// The same demo `ticks` ticks into discovery.
function ticked(ticks: number): NetworkAgentState {
  let s = startDiscovery(sampleReady())
  for (let i = 0; i < ticks; i++) s = advanceDiscovery(s)
  return s
}

// A device in the list, by its name.
function listed(s: NetworkAgentState, hostname: string): FlowDevice {
  const device = flowDevices(s).find((d) => d.hostname === hostname)
  if (device === undefined) throw new Error(`The flow list has no ${hostname}`)
  return device
}

const sumGb = (device: FlowDevice) => device.interfaces.reduce((gb, i) => gb + i.monthlyGb, 0)

const VOLUMES = [900, 600, 400, 250, 60, 180]
const STORE_VOLUMES = [180, 120, 80, 50, 12, 36]
const ROLES = [
  'WAN uplink 1', 'WAN uplink 2', 'Core LAN', 'Server VLAN', 'Voice VLAN', 'Guest Wi-Fi',
]
const SAVES = 'Dropping these at the edge saves about'

test('lists the flow senders matched to devices', () => {
  const s = discovered()
  const devices = flowDevices(s)
  const flowSenders = buildSenders().filter((sender) => sender.kind === 'flow')
  const names = (hostname: string) => listed(s, hostname).interfaces.map((i) => i.name)
  const gb = (hostname: string) => listed(s, hostname).interfaces.map((i) => i.monthlyGb)

  expect(devices).toHaveLength(37)
  // In sender order: the HQ's routers and firewalls, the data centers' routers, then store routers.
  expect(devices.map((d) => d.deviceId)).toEqual(flowSenders.map((sender) => sender.deviceId))

  const [first] = devices
  expect(first).toMatchObject({
    deviceId: 'dev-1',
    hostname: 'NY-NYC-HQ01-RTR1',
    ip: '10.10.24.1',
    vendorModel: 'Cisco ISR4451-X',
  })
  expect(first.interfaces).toEqual(
    [0, 1, 2, 3, 4, 5].map((n) => ({
      id: `dev-1:${n + 1}`,
      name: `GigabitEthernet0/0/${n}`,
      role: ROLES[n],
      monthlyGb: VOLUMES[n],
    })),
  )

  // A store router carries a fifth of what the HQ and a data center do.
  expect(gb('TX-DAL-STR405-RTR1')).toEqual(STORE_VOLUMES)
  expect(names('TX-DAL-STR405-RTR1')[0]).toBe('GigabitEthernet0/0/0')
  expect(listed(s, 'TX-DAL-STR405-RTR1').interfaces[5].id).toBe('dev-2921:6')
  expect(gb('TX-DAL-DC01-RTR1')).toEqual(VOLUMES)
  expect(gb('NY-NYC-HQ01-FW1')).toEqual(VOLUMES)

  // Cisco counts its interfaces from 0, Juniper from 0 and Palo Alto Networks from 1.
  expect(names('TX-DAL-DC01-RTR1')).toEqual([0, 1, 2, 3, 4, 5].map((n) => `ge-0/0/${n}`))
  expect(names('NJ-SEC-DC02-RTR1')[5]).toBe('GigabitEthernet0/0/5')
  expect(names('NY-NYC-HQ01-FW1')).toEqual([1, 2, 3, 4, 5, 6].map((n) => `ethernet1/${n}`))
  expect(listed(s, 'NY-NYC-HQ01-FW1').interfaces[0].id).toBe('dev-5:1')

  expect(flowDevices(ticked(0))).toEqual([]) // discovery has started and has found nothing
})

test('lists only the senders whose device has been found', () => {
  expect(flowDevices(initialState())).toEqual([])
  expect(flowDevices(sampleReady())).toEqual([])
  expect(flowDevices(ticked(0))).toEqual([])

  // One tick finds the HQ's 4 routers and 4 firewalls, and five ticks the Dallas data center too.
  expect(flowDevices(ticked(1)).map((d) => d.hostname)).toEqual([
    'NY-NYC-HQ01-RTR1', 'NY-NYC-HQ01-RTR2', 'NY-NYC-HQ01-RTR3', 'NY-NYC-HQ01-RTR4',
    'NY-NYC-HQ01-FW1', 'NY-NYC-HQ01-FW2', 'NY-NYC-HQ01-FW3', 'NY-NYC-HQ01-FW4',
  ])
  expect(flowDevices(ticked(5))).toHaveLength(20)
  expect(flowDevices(discovered())).toHaveLength(37)
})

test('builds the six interfaces of a device once, whatever the state', () => {
  const s = discovered()
  const dropped = setInterfaceKept(s, 'dev-1:1', false)
  const [first] = flowDevices(s)

  expect(flowDevices(s)).toBe(flowDevices(s))
  expect(flowDevices(dropped)[0]).toBe(first)
  expect(flowDevices(dropped)[0].interfaces).toBe(first.interfaces)
  expect(flowDevices(ticked(1))[0]).toBe(first)
})

test('names the interfaces of a vendor the way it does', () => {
  const names = (vendor: string, siteKind: 'hq' | 'datacenter' | 'store' = 'hq') =>
    buildInterfaces('dev-7', vendor, siteKind).map((i) => i.name)

  expect(names('Cisco')[0]).toBe('GigabitEthernet0/0/0')
  expect(names('Juniper')[5]).toBe('ge-0/0/5')
  expect(names('Palo Alto Networks')[0]).toBe('ethernet1/1')
  // Any other vendor has port1 to port6, even one named like something every object has.
  expect(names('Arista')).toEqual([1, 2, 3, 4, 5, 6].map((n) => `port${n}`))
  expect(names('constructor')[0]).toBe('port1')
  expect(buildInterfaces('dev-7', 'Arista', 'store').map((i) => i.monthlyGb)).toEqual(STORE_VOLUMES)
  expect(buildInterfaces('dev-7', 'Arista', 'datacenter').map((i) => i.id)).toEqual(
    [1, 2, 3, 4, 5, 6].map((n) => `dev-7:${n}`),
  )
})

test.each(['dev-1:1', 'dev-1:6', 'dev-9870:3', 'dev-2921:6'])('%s is an interface id', (id) => {
  expect(isInterfaceId(id)).toBe(true)
})

test.each([
  '', 'x', 'dev-1', 'dev-1:', ':1', 'dev-1:0', 'dev-1:7', 'dev-1:01', 'dev-1:1:1', 'dev-0:1',
  'dev-01:1', 'Dev-1:1', ' dev-1:1', 'dev-1:1 ', 'dev-1:1\n', 'dev-1:-1', 'dev-1:1.5',
])('"%s" is not an interface id', (id) => {
  expect(isInterfaceId(id)).toBe(false)
})

test('adds up the monthly flow', () => {
  const s = discovered()
  const sums = flowDevices(s).map(sumGb)

  // 32 devices at the HQ and the data centers carry 2,390 GB a month, and 5 stores 478 GB each.
  expect(sums.filter((gb) => gb === 2390)).toHaveLength(32)
  expect(sums.filter((gb) => gb === 478)).toHaveLength(5)
  expect(flowIngest(s)).toEqual({ totalGb: 78870, droppedGb: 0, keptGb: 78870 })
  expect(flowIngest(s).totalGb).toBe(32 * 2390 + 5 * 478)
  expect(formatIngest(78870)).toBe('78.9 TB')
  expect(formatIngest(820)).toBe('820 GB')

  // Only the devices listed count: the HQ's eight, then nothing before discovery finds any.
  expect(flowIngest(ticked(1))).toEqual({ totalGb: 8 * 2390, droppedGb: 0, keptGb: 8 * 2390 })
  expect(flowIngest(ticked(0))).toEqual({ totalGb: 0, droppedGb: 0, keptGb: 0 })
  expect(flowIngest(initialState())).toEqual({ totalGb: 0, droppedGb: 0, keptGb: 0 })
})

// The Flow card shows what each device sends in a month, so the list hands over that total.
test('gives each flow device the sum of its interfaces as its monthly total', () => {
  const s = discovered()
  const devices = flowDevices(s)

  expect(devices[0].monthlyGb).toBe(2390) // an HQ router
  expect(listed(s, 'NY-NYC-HQ01-FW1').monthlyGb).toBe(2390)
  expect(listed(s, 'TX-DAL-DC01-RTR1').monthlyGb).toBe(2390) // a data center router
  expect(listed(s, 'TX-DAL-STR405-RTR1').monthlyGb).toBe(478) // a store router, a fifth of that

  // Each total is its own interfaces' sum, and the totals add up to the flow of the whole list.
  expect(devices.map((d) => d.monthlyGb)).toEqual(devices.map(sumGb))
  expect(devices.filter((d) => d.monthlyGb === 2390)).toHaveLength(32)
  expect(devices.filter((d) => d.monthlyGb === 478)).toHaveLength(5)
  expect(devices.reduce((gb, d) => gb + d.monthlyGb, 0)).toBe(flowIngest(s).totalGb)

  // Dropping flow changes what is saved and never what a device sends, so its total stays.
  const dropped = setDeviceKept(s, 'dev-1', false)
  expect(flowDevices(dropped)[0].monthlyGb).toBe(2390)
})

test.each<[gb: number, text: string]>([
  [0, '0 GB'], [1, '1 GB'], [820, '820 GB'], [999, '999 GB'],
  [1000, '1.0 TB'], [1400, '1.4 TB'], [1449, '1.4 TB'], [1450, '1.5 TB'], [5940, '5.9 TB'],
  [78870, '78.9 TB'], [1234567, '1,234.6 TB'],
  [999.4, '999 GB'], [999.6, '1.0 TB'], // a part of a GB is rounded before the unit is chosen
])('formats %d GB of ingest as %s', (gb, text) => {
  expect(formatIngest(gb)).toBe(text)
})

test('drops and keeps', () => {
  const s = discovered()
  expect(flowSavingLine(s)).toBe('Nothing is dropped yet')

  // Guest Wi-Fi dropped on every device: 32 × 180 GB and 5 × 36 GB.
  let guest = s
  for (const device of flowDevices(s)) {
    expect(device.interfaces[5].role).toBe('Guest Wi-Fi')
    guest = setInterfaceKept(guest, device.interfaces[5].id, false)
  }
  expect(flowIngest(guest)).toEqual({ totalGb: 78870, droppedGb: 5940, keptGb: 72930 })
  expect(flowSavingLine(guest)).toBe(`${SAVES} 5.9 TB of ingest a month`)
  expect(guest.review.droppedInterfaces).toHaveLength(37)
  expect(interfaceKept(guest, 'dev-1:6')).toBe(false)
  expect(interfaceKept(guest, 'dev-1:5')).toBe(true)
  expect(flowDevices(guest).every((d) => deviceFlowState(guest, d) === 'partly')).toBe(true)

  // One interface dropped leaves its device partly dropped, and the others as they were.
  const one = setInterfaceKept(s, 'dev-1:2', false)
  expect(deviceFlowState(one, listed(one, 'NY-NYC-HQ01-RTR1'))).toBe('partly')
  expect(deviceFlowState(one, listed(one, 'NY-NYC-HQ01-RTR2'))).toBe('kept')
  expect(flowSavingLine(one)).toBe(`${SAVES} 600 GB of ingest a month`)
  expect(interfaceKept(one, 'dev-1:2')).toBe(false)
  expect(s.review.droppedInterfaces).toEqual([]) // the state it came from is as it was
})

test('drops and keeps a whole device', () => {
  const s = discovered()
  const router = listed(s, 'NY-NYC-HQ01-RTR1')
  const ids = router.interfaces.map((i) => i.id)

  const dropped = setDeviceKept(s, 'dev-1', false)
  expect(deviceFlowState(dropped, router)).toBe('dropped')
  expect(dropped.review.droppedInterfaces).toEqual(ids)
  expect(ids.every((id) => !interfaceKept(dropped, id))).toBe(true)
  expect(flowIngest(dropped).droppedGb).toBe(2390)
  expect(flowSavingLine(dropped)).toBe(`${SAVES} 2.4 TB of ingest a month`)

  const kept = setDeviceKept(dropped, 'dev-1', true)
  expect(deviceFlowState(kept, router)).toBe('kept')
  expect(kept.review.droppedInterfaces).toEqual([])
  expect(flowSavingLine(kept)).toBe('Nothing is dropped yet')

  // A device that is partly dropped is all dropped, or all kept, in one step.
  const partly = setInterfaceKept(setInterfaceKept(s, 'dev-1:1', false), 'dev-1:4', false)
  expect(deviceFlowState(partly, router)).toBe('partly')
  expect(setDeviceKept(partly, 'dev-1', false).review.droppedInterfaces).toEqual(ids)
  expect(setDeviceKept(partly, 'dev-1', true).review.droppedInterfaces).toEqual([])
})

test('keeps the dropped interfaces sorted and once each, in any order of dropping', () => {
  const s = discovered()
  const ids = ['dev-641:6', 'dev-1:6', 'dev-2921:6', 'dev-2:1']
  const there = ids.reduce((next, id) => setInterfaceKept(next, id, false), s)
  const back = [...ids].reverse().reduce((next, id) => setInterfaceKept(next, id, false), s)

  // Sorted as text, where the colon comes after every digit.
  expect(there.review.droppedInterfaces).toEqual(['dev-1:6', 'dev-2921:6', 'dev-2:1', 'dev-641:6'])
  expect(back.review.droppedInterfaces).toEqual(there.review.droppedInterfaces)
  // A device dropped whole after one of its interfaces has all six, once each.
  const whole = setDeviceKept(setInterfaceKept(s, 'dev-2:3', false), 'dev-2', false)
  expect(whole.review.droppedInterfaces).toEqual([1, 2, 3, 4, 5, 6].map((n) => `dev-2:${n}`))
})

test('returns the same state when nothing changes', () => {
  const s = discovered()
  expect(setInterfaceKept(s, 'dev-1:1', true)).toBe(s) // already kept
  expect(setDeviceKept(s, 'dev-1', true)).toBe(s)

  const one = setInterfaceKept(s, 'dev-1:1', false)
  expect(one).not.toBe(s)
  expect(setInterfaceKept(one, 'dev-1:1', false)).toBe(one) // already dropped
  expect(setInterfaceKept(one, 'dev-1:2', true)).toBe(one)
  expect(setDeviceKept(one, 'dev-2', true)).toBe(one)

  const all = setDeviceKept(one, 'dev-1', false)
  expect(setDeviceKept(all, 'dev-1', false)).toBe(all)
  expect(setInterfaceKept(all, 'dev-1:6', false)).toBe(all)
})

test.each([
  'x', '', 'dev-1', 'dev-1:0', 'dev-1:7', 'dev-1:01', 'dev-1:1:1', ' dev-1:1',
  'dev-9:1', // a device, but not one that sends flow
  'dev-99999:1', '__proto__', 'constructor',
])('passes over "%s", which is not an interface of a flow sender', (id) => {
  const s = discovered()
  expect(setInterfaceKept(s, id, false)).toBe(s)
  expect(setInterfaceKept(s, id, true)).toBe(s)
})

test.each([
  'x', '', 'dev-1:1', ' dev-1', 'dev-0', 'dev-9', 'dev-99999', '__proto__', 'constructor',
])('passes over "%s", which is not a device that sends flow', (id) => {
  const s = discovered()
  expect(setDeviceKept(s, id, false)).toBe(s)
  expect(setDeviceKept(s, id, true)).toBe(s)
})

test('chooses for a device even before discovery has found it, and counts it once found', () => {
  const early = setDeviceKept(ticked(1), 'dev-2921', false) // a store router, not found yet
  expect(early.review.droppedInterfaces).toHaveLength(6)
  expect(flowIngest(early)).toEqual({ totalGb: 8 * 2390, droppedGb: 0, keptGb: 8 * 2390 })
  expect(flowSavingLine(early)).toBe('Nothing is dropped yet')

  const later = { ...early, discovery: discovered().discovery }
  expect(flowIngest(later).droppedGb).toBe(478)
})

test('the choices leave the rest of the state alone', () => {
  const s = discovered()
  const next = setDeviceKept(s, 'dev-641', false)

  const { droppedInterfaces } = next.review
  expect(next).toEqual({ ...s, review: { ...s.review, droppedInterfaces } })
  expect(droppedInterfaces).toHaveLength(6)
  expect(next.discovery).toBe(s.discovery)
  expect(next.review.excluded).toBe(s.review.excluded)
  expect(next.review.rules).toBe(s.review.rules)
})

// Flow is live once monitoring has started with flow on in force. That is the saved answer once the
// first discovery is done, so an edit of step 2 that is not saved moves nothing.
test('flow is live once monitoring has started with flow on', () => {
  // Before the start flow is not arriving, whether or not step 2 says it is on.
  expect(isFlowLive(initialState())).toBe(false)
  expect(isFlowLive(sampleReady())).toBe(false)
  expect(isFlowLive(discovered())).toBe(false)

  expect(isFlowLive(liveOver())).toBe(true)
})

test('flow is not live once flow is turned off and saved, and is again when it is turned on and saved', () => {
  const off = applyLiveMonitor(setFlow(liveOver(), false))

  expect(off.golive.started).toBe(true)
  expect(isFlowLive(off)).toBe(false)
  expect(isFlowLive(applyLiveMonitor(setFlow(off, true)))).toBe(true)
})

test('an edit of flow in step 2 that is not saved changes nothing', () => {
  const live = liveOver()
  const off = applyLiveMonitor(setFlow(live, false))

  expect(isFlowLive(setFlow(live, false))).toBe(true)
  expect(isFlowLive(setFlow(off, true))).toBe(false)
})
