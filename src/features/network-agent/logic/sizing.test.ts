import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/initialState'
import type { NetworkAgentState } from '../types'
import {
  addCluster, setClusterFlow, setClusterFlowRate, setClusterSyslog, setClusterSyslogRate, setClusterTargets,
} from './clusterEdits'
import { applyLiveMonitor, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { excludeDevices, moveToPingOnly, snmpAgain } from './exclusions'
import { flowDevices, setDeviceKept } from './flowSources'
import { joinMachine } from './joining'
import { PING_LOAD, monitoredLoads } from './load'
import { setFlow, setFlowRate, setSyslog, setSyslogRate, setTargetsText } from './monitor'
import { collectorPlan } from './plan'
import { deviceCluster } from './clusters'
import { PING_RESPONDERS } from './pingResponders'
import { setOverride } from './polling'
import { profileIdOf } from './profiles'
import {
  FLOW_PER_MACHINE, MACHINE_SIZE, MACHINE_SIZE_TEXT, NO_VOLUME, PER_CORE, PING_PER_MACHINE, RAISED_FLOW,
  ROLE_LABELS, SYSLOG_PER_MACHINE, pingOnlyCount, provisionHeader, provisionRows, roleLoads, roleNeeds,
  sizingText, snmpPerMachine, totalNeeded, volumeLeft, volumeText,
} from './sizing'
import type { ProvisionRow } from './sizing'
import { formatCount, inTargets, ipToNumber, parseTargets } from './targets'
import { carriedOver, clusterPlans } from './clusterPlan'
import {
  DATA_CENTER_ONLY, HQ_ONLY, changeCluster, discovered, idsOf, lastMachine, live, liveOver, pollEvery,
  raised, sampleReady, savedAs, startedFleet, testCluster, withCluster, withClusters, withDataCenter,
  withDataCenterLive, withPingOnly as withPdusPingOnly,
} from './testStates'

// Step 6's plan by role: how many 1 vCPU / 1 GB machines SNMP polling, flow, syslog and failover
// need, from New Relic's figures per CPU core filled to about 85%, and the words the screen uses
// for it. The tests run on the presenter's sample with discovery done: 9,870 devices in 12 blocks
// of ranges, 12,000 flow records and 3,000 syslog messages a second expected. With discovery done an
// answer of step 2 counts once step 2 is saved, so a test that changes one saves it as step 2's button
// does (applyLiveMonitor), or with savedAs for the one answer the button refuses: a Yes with no number.

beforeEach(() => localStorage.clear())

// The sample with other volumes expected, as typed in step 2 and saved. They are numbers: step 2 does
// not save a Yes without one, so the tests that need that use savedAs. A save that is refused hands the
// state back as it was, still at the sample's 12,000 and 3,000, and a test that expects those would pass
// without the edit ever applying, so the volumes are checked to be the ones in force.
const expecting = (flow: string, syslog: string): NetworkAgentState => {
  const saved = applyLiveMonitor(setSyslogRate(setFlowRate(discovered(), flow), syslog))
  expect(saved.discovery.snapshot).toMatchObject({ flowRate: flow, syslogRate: syslog })
  return saved
}

// A demo that scanned only `range`, with discovery run to the end.
const scanned = (range: string): NetworkAgentState =>
  skipDiscovery(startDiscovery(setTargetsText(sampleReady(), range)))

// The same demo with every device found excluded, so nothing is monitored.
const nothingMonitored = (): NetworkAgentState => {
  const base = discovered()
  return excludeDevices(base, idsOf(foundDevices(base)))
}

test('Acme needs 12 + 8 + 2 + 1', () => {
  // 9,870 devices in 12 blocks of ranges, 12,000 flow records a second over 1,700 each, 3,000
  // syslog messages a second over 1,700 each, and one machine to stand in for any of them.
  expect(roleNeeds(discovered())).toEqual({ snmp: 12, ping: 0, flow: 8, syslog: 2, failover: 1 })
  expect(totalNeeded(discovered())).toBe(23)
})

test('a machine takes 875 SNMP devices, 1,700 flow records or 1,700 syslog messages', () => {
  expect(MACHINE_SIZE).toEqual({ vcpu: 1, memoryGb: 1 })
  expect(PER_CORE).toEqual({ snmp: 1000, flow: 2000, syslog: 2000 })
  expect(snmpPerMachine(discovered())).toBe(875)
  expect(FLOW_PER_MACHINE).toBe(1700)
  expect(SYSLOG_PER_MACHINE).toBe(1700)
  expect(RAISED_FLOW).toBe(15000)
})

test('the loads are the devices monitored and the volumes as entered', () => {
  expect(roleLoads(discovered())).toEqual({ snmp: 9870, ping: 0, flow: 12000, syslog: 3000 })
  // A kind answered No has no load, whatever its box still holds.
  const noFlow = roleLoads(applyLiveMonitor(setFlow(discovered(), false)))
  expect(noFlow).toEqual({ snmp: 9870, ping: 0, flow: null, syslog: 3000 })
  const noSyslog = roleLoads(applyLiveMonitor(setSyslog(discovered(), false)))
  expect(noSyslog).toEqual({ snmp: 9870, ping: 0, flow: 12000, syslog: null })
})

test("the provision table reads as the spec's", () => {
  expect(provisionRows(discovered())).toEqual([
    {
      role: 'snmp', label: 'SNMP polling', load: '9,870 devices', takes: '~875', machines: '12',
      clusters: [],
    },
    {
      role: 'flow', label: 'Flow', load: '12,000 records a second', takes: '~1,700',
      machines: '8', clusters: [],
    },
    {
      role: 'syslog', label: 'Syslog', load: '3,000 messages a second', takes: '~1,700',
      machines: '2', clusters: [],
    },
    {
      role: 'failover', label: 'Failover', load: 'stands in for any machine',
      takes: 'nothing until needed', machines: '1', clusters: [],
    },
  ])
})

test('the header asks for 23 machines of 1 vCPU / 1 GB', () => {
  expect(provisionHeader(discovered())).toBe('Provision 23 machines · 1 vCPU / 1 GB each')
})

test('a volume is said as a count a second, or as not entered', () => {
  // The words of the table, of the machine cards and of the diagrams: one function says them.
  expect(volumeText(12000, 'record')).toBe('12,000 records a second')
  expect(volumeText(1, 'message')).toBe('1 message a second')
  expect(volumeText(0, 'record')).toBe('0 records a second')
  expect(volumeText(null, 'record')).toBe(NO_VOLUME)
  expect(NO_VOLUME).toBe('volume not entered')
})

test("the role names and the size of a machine are the screen's words", () => {
  // Exported so the cards and the diagrams say them as the table does.
  expect(ROLE_LABELS).toEqual({
    snmp: 'SNMP polling', ping: 'Ping only', flow: 'Flow', syslog: 'Syslog', failover: 'Failover',
  })
  expect(MACHINE_SIZE_TEXT).toBe('1 vCPU / 1 GB')
  // The table takes its row names from the same list.
  for (const { role, label } of provisionRows(discovered())) expect(label).toBe(ROLE_LABELS[role])
})

test('the sizing text names the figures, the fill, one container, subnets and the half-polling saving', () => {
  // The data center's /20 holds 1,420 devices, more than the 875 a machine takes, so it is split in
  // two. Polling half as often would let a machine take twice the devices: 6 machines, not 12.
  expect(sizingText(discovered())).toEqual([
    "New Relic's figures per CPU core: about 1,000 SNMP devices, 2,000 flow records a second or 2,000 syslog messages a second.",
    'Machines are filled to about 85%, so one 1 vCPU / 1 GB machine takes about 875 SNMP devices, 1,700 flow records a second or 1,700 syslog messages a second.',
    "Each machine runs one container, which does about one core's work.",
    'Devices on the same subnet stay on one machine.',
    "10.10.0.0/20 is split in 2 because it's too big for one machine.",
    'Polling half as often would need 6 SNMP machines instead of 12.',
  ])
})

const rolesOf = (s: NetworkAgentState): string[] => provisionRows(s).map(({ role }) => role)

test('a role that is off is left out', () => {
  // Syslog answered No: no Syslog row and no syslog machines, and the failover machine is still
  // needed because the rest need machines.
  const noSyslog = applyLiveMonitor(setSyslog(discovered(), false))
  expect(roleNeeds(noSyslog)).toEqual({ snmp: 12, ping: 0, flow: 8, syslog: 0, failover: 1 })
  expect(totalNeeded(noSyslog)).toBe(21)
  expect(rolesOf(noSyslog)).toEqual(['snmp', 'flow', 'failover'])
  expect(provisionHeader(noSyslog)).toBe('Provision 21 machines · 1 vCPU / 1 GB each')
  // With flow off as well only SNMP polling and failover are left.
  const neither = applyLiveMonitor(setFlow(noSyslog, false))
  expect(roleNeeds(neither)).toEqual({ snmp: 12, ping: 0, flow: 0, syslog: 0, failover: 1 })
  expect(rolesOf(neither)).toEqual(['snmp', 'failover'])
})

test('a No leaves its kind out whatever its volume box holds', () => {
  // The box keeps what was typed when the answer goes back to No, and an empty one is not "volume
  // not entered": that is for a Yes.
  const off = applyLiveMonitor(setFlow(setFlowRate(discovered(), ''), false))
  expect(roleNeeds(off).flow).toBe(0)
  expect(rolesOf(off)).toEqual(['snmp', 'syslog', 'failover'])
})

test.each(['', '0', '12.5', '1e4', 'plenty'])(
  'flow on with the volume %j needs one machine',
  (text) => {
    // The answer is Yes but there is no number to size by: the box is empty, or the save is from
    // before volumes were asked for. A machine is still needed to receive. Step 2 does not save
    // such a Yes, so it is put in force as that older save left it.
    const unread = savedAs(discovered(), { flowRate: text })
    expect(roleLoads(unread).flow).toBeNull()
    expect(roleNeeds(unread)).toEqual({ snmp: 12, ping: 0, flow: 1, syslog: 2, failover: 1 })
    expect(provisionRows(unread)[1]).toEqual({
      role: 'flow', label: 'Flow', load: 'volume not entered', takes: '~1,700',
      machines: '1', clusters: [],
    })
  },
)

test('syslog on with no volume entered needs one machine too', () => {
  const unread = savedAs(discovered(), { syslogRate: '' })
  expect(roleNeeds(unread)).toEqual({ snmp: 12, ping: 0, flow: 8, syslog: 1, failover: 1 })
  expect(provisionRows(unread)[2]).toEqual({
    role: 'syslog', label: 'Syslog', load: 'volume not entered', takes: '~1,700',
    machines: '1', clusters: [],
  })
})

test('raised flow needs nine flow machines', () => {
  // 15,000 records a second is more than the 13,600 eight flow machines take.
  const up = raised(discovered())
  expect(roleLoads(up).flow).toBe(15000)
  expect(roleNeeds(up)).toEqual({ snmp: 12, ping: 0, flow: 9, syslog: 2, failover: 1 })
  expect(totalNeeded(up)).toBe(24)
  expect(provisionRows(up)[1]).toMatchObject({
    load: '15,000 records a second', machines: '9',
  })
})

test('raising flow volume only raises', () => {
  // A volume above 15,000 stays as entered. A kind that is off stays off, since the raise does not
  // turn it on. A Yes with no readable volume is raised to 15,000 like any other.
  expect(roleLoads(raised(expecting('20,000', '3,000'))).flow).toBe(20000)
  expect(roleNeeds(raised(expecting('20,000', '3,000'))).flow).toBe(12)
  const off = raised(applyLiveMonitor(setFlow(discovered(), false)))
  expect(roleLoads(off).flow).toBeNull()
  expect(roleNeeds(off).flow).toBe(0)
  expect(rolesOf(off)).toEqual(['snmp', 'syslog', 'failover'])
  expect(roleLoads(raised(savedAs(discovered(), { flowRate: '' }))).flow).toBe(15000)
})

// A machine is full at its figure and one more record or message a second asks for another. The
// spec's own numbers are in here: eight flow machines take ~13,600 and syslog's third machine joins
// when volume passes ~3,400.
test.each<[flow: string, syslog: string, flowMachines: number, syslogMachines: number]>([
  ['1,700', '1,700', 1, 1],
  ['1,701', '1,701', 2, 2],
  ['13,600', '3,400', 8, 2],
  ['13,601', '3,401', 9, 3],
])('flow %s and syslog %s need %i flow and %i syslog machines', (flow, syslog, nFlow, nSyslog) => {
  const needs = roleNeeds(expecting(flow, syslog))
  expect(needs.flow).toBe(nFlow)
  expect(needs.syslog).toBe(nSyslog)
})

test('flow and syslog rows give the count alone', () => {
  const small = expecting('1,000', '500')
  expect(provisionRows(small).map(({ machines }) => machines)).toEqual([
    '12', '1', '1', '1',
  ])
})

test('nothing to provision before discovery is done', () => {
  // Not started, and started but still running: the devices are not all found, so the machines the
  // plan needs are not known.
  expect(provisionRows(sampleReady())).toEqual([])
  expect(provisionRows(startDiscovery(sampleReady()))).toEqual([])
  expect(provisionRows(skipDiscovery(startDiscovery(sampleReady())))).toHaveLength(4)
})

test('polling every device every 120 s halves the load, so 6 machines do the work of 12', () => {
  // What a machine takes follows the settings (capacityAtSettings), and so does the SNMP count,
  // which is round 1's collector plan. No profile has an override, so every device polls at the SNMP
  // default, and the default at 120 s is every device every 120 s.
  const slow = pollEvery(discovered(), 120)
  expect(snmpPerMachine(slow)).toBe(1750)
  expect(roleNeeds(slow)).toEqual({ snmp: 6, ping: 0, flow: 8, syslog: 2, failover: 1 })
  // The table says ~1,750 (the next test).
  expect(provisionRows(slow)[0]).toMatchObject({ takes: '~1,750', machines: '6' })
  // No range is too big now, and polling half as often again would still save machines.
  const text = sizingText(slow)
  expect(text[1]).toContain('takes about 1,750 SNMP devices')
  expect(text.slice(4)).toEqual(['Polling half as often would need 3 SNMP machines instead of 6.'])
})

test('the SNMP figure of the table and of the sizing text is the one snmpPerMachine gives', () => {
  // At 120 s the limit of 875 scales with the capacity of 2,060. 85% of 2,060 is 1,751, which is not
  // taken as it is, so the table and the sizing text say the same figure, and it is the one
  // snmpPerMachine gives.
  const base = discovered()
  const everyDevice = (seconds: 30 | 120) => pollEvery(base, seconds)
  const cases: Array<[settings: string, s: NetworkAgentState, devices: number, figure: string]> = [
    ['the defaults', base, 875, '875'],
    ['every 120 s', everyDevice(120), 1750, '1,750'],
    ['every 30 s', everyDevice(30), 442, '442'],
  ]
  for (const [settings, s, devices, figure] of cases) {
    expect(snmpPerMachine(s), settings).toBe(devices)
    expect(provisionRows(s)[0].takes, settings).toBe(`~${figure}`)
    expect(sizingText(s)[1], settings).toContain(`takes about ${figure} SNMP devices, `)
  }
})

test('one block of stores is one SNMP machine, and polling less often saves none', () => {
  const block = scanned('10.64.0.0/22')
  expect(roleNeeds(block)).toEqual({ snmp: 1, ping: 0, flow: 8, syslog: 2, failover: 1 })
  // The sizing text is the sample's first four sentences: no range is split, and one machine
  // cannot need fewer than one.
  expect(sizingText(block)).toEqual(sizingText(discovered()).slice(0, 4))
})

test('failover is needed only while another role needs a machine', () => {
  // Nothing monitored leaves SNMP polling with no machine, but flow and syslog still take some.
  const none = nothingMonitored()
  expect(roleNeeds(none)).toEqual({ snmp: 0, ping: 0, flow: 8, syslog: 2, failover: 1 })
  expect(sizingText(none)).toHaveLength(4)
  // With both of those off as well nothing is needed, not even the machine that stands in.
  const idle = applyLiveMonitor(setSyslog(setFlow(none, false), false))
  expect(roleNeeds(idle)).toEqual({ snmp: 0, ping: 0, flow: 0, syslog: 0, failover: 0 })
  expect(totalNeeded(idle)).toBe(0)
  expect(provisionHeader(idle)).toBe('Provision 0 machines · 1 vCPU / 1 GB each')
  expect(provisionRows(idle)[0]).toMatchObject({ load: '0 devices', machines: '0' })
})

test('sizing reads the volumes as entered, not what the Flow page drops', () => {
  const base = discovered()
  const dropped = flowDevices(base).reduce(
    (s, { deviceId }) => setDeviceKept(s, deviceId, false), base,
  )
  expect(dropped.review.droppedInterfaces.length).toBeGreaterThan(0)
  expect(roleNeeds(dropped)).toEqual(roleNeeds(base))
})

test('each range that is split is a sentence of its own, in address order', () => {
  // A polling interval is set for a profile, not for a range, so the two ranges are loaded through
  // the profiles only they use, polled every 30 s. The data center then loads 2,730 and is cut in
  // six. The HQ loads 1,106 and is halved, and each half fits (511 devices load 848, 129 load 258).
  // The HQ's are set first, so the sentences follow the addresses and not the order of the changes.
  const every30 = (s: NetworkAgentState, profiles: readonly string[]): NetworkAgentState =>
    profiles.reduce((now, id) => setOverride(now, id, 'snmp', 30), s)
  const fast = every30(every30(discovered(), HQ_ONLY), DATA_CENTER_ONLY)
  expect(sizingText(fast).filter((line) => line.includes(' is split in '))).toEqual([
    "10.10.0.0/20 is split in 6 because it's too big for one machine.",
    "10.10.24.0/22 is split in 2 because it's too big for one machine.",
  ])
})

test('once live, sizing reads the answers saved and not an edit of step 2 that is not saved', () => {
  const live = liveOver()
  expect(roleNeeds(live)).toEqual({ snmp: 12, ping: 0, flow: 8, syslog: 2, failover: 1 })
  // Flow answered No and a new volume typed: nothing runs differently until step 2 is saved.
  expect(roleNeeds(setFlow(setFlowRate(live, '20,000'), false))).toEqual(roleNeeds(live))
  // Saved with 20,000 expected, flow takes 12 machines. Saved with flow off, it takes none.
  expect(roleNeeds(applyLiveMonitor(setFlowRate(live, '20,000'))).flow).toBe(12)
  const off = applyLiveMonitor(setFlow(live, false))
  expect(roleNeeds(off).flow).toBe(0)
  expect(rolesOf(off)).toEqual(['snmp', 'syslog', 'failover'])
})

// What the setup keeps of flow and syslog is what its clusters don't. Data center keeps 4,000 of the
// sample's 12,000 flow records and 800 of its 3,000 syslog messages a second, on machines of its own.
const dataCenter = testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21',
  { flow: true, flowRate: '4,000', syslog: true, syslogRate: '800' })
const discoveredWith = (s: NetworkAgentState): NetworkAgentState => skipDiscovery(startDiscovery(s))

test('the setup keeps what its clusters don\'t, never below 0, and none of a kind it doesn\'t collect', () => {
  const live = discoveredWith(withCluster(sampleReady(), dataCenter))
  expect([volumeLeft(live, 'flow'), volumeLeft(live, 'syslog')]).toEqual([8000, 2200])
  expect(volumeLeft(withCluster(sampleReady(), { ...dataCenter, flowRate: '20,000' }), 'flow')).toBe(0)
  const noFlow = discoveredWith(withCluster(setFlow(sampleReady(), false), dataCenter))
  expect(volumeLeft(noFlow, 'flow')).toBe(0)
  expect(volumeLeft(noFlow, 'syslog')).toBe(2200)
})

test('with no cluster the setup keeps all it expects, and nothing when its volume can\'t be read', () => {
  expect([volumeLeft(sampleReady(), 'flow'), volumeLeft(sampleReady(), 'syslog')]).toEqual([12000, 3000])
  expect(volumeLeft(setFlowRate(withCluster(sampleReady(), dataCenter), 'plenty'), 'flow')).toBe(0)
})

test('once the first discovery is done, the volume left follows the clusters and volumes as saved', () => {
  // West's range is outside Never scan, which holds the lab's /24: a cluster whose ranges are all on it
  // cannot be saved.
  const live = discoveredWith(withCluster(sampleReady(), dataCenter))
  const edited = setSyslogRate(setFlowRate(withCluster(live, testCluster('west', 'West', '10.64.60.0/24', {
    flow: true, flowRate: '5,000',
  })), '20,000'), '9,000')
  expect([volumeLeft(edited, 'flow'), volumeLeft(edited, 'syslog')]).toEqual([8000, 2200])
  // Saved, the 20,000 expected less the 4,000 and the 5,000 the two clusters keep.
  expect(volumeLeft(applyLiveMonitor(edited), 'flow')).toBe(11000)
})

test('the setup\'s flow and syslog machines take what clusters don\'t keep', () => {
  const s = discoveredWith(withCluster(sampleReady(), dataCenter))
  expect([roleLoads(s).flow, roleLoads(s).syslog]).toEqual([8000, 2200])
  expect([roleNeeds(s).flow, roleNeeds(s).syslog]).toEqual([5, 2])
  expect(provisionRows(s).find((r) => r.label === 'Flow · Other devices')?.load).toBe('8,000 records a second')
})

test('the Demo\'s Raise flow volume raises the setup\'s share', () => {
  const s = raised(discoveredWith(withCluster(sampleReady(), dataCenter)))
  expect([roleLoads(s).flow, roleNeeds(s).flow]).toEqual([15000, 9])
})

test('clusters keeping all of a kind leave the setup none; a No or an unread volume is as before', () => {
  const all = discoveredWith(withCluster(sampleReady(), { ...dataCenter, flowRate: '12,000' }))
  expect([roleLoads(all).flow, roleNeeds(all).flow]).toEqual([0, 0])
  const noSyslog = discoveredWith(withCluster(setSyslog(sampleReady(), false), dataCenter))
  expect([roleLoads(noSyslog).syslog, roleNeeds(noSyslog).syslog]).toEqual([null, 0])
  expect(roleLoads(setFlowRate(withCluster(sampleReady(), dataCenter), '')).flow).toBeNull()
})

test('a cluster edit not saved yet moves nothing', () => {
  const s = discoveredWith(withCluster(sampleReady(), dataCenter))
  expect(roleLoads(changeCluster(s, 'data-center', { flowRate: '6,000' })).flow).toBe(8000)
})

test('the ping only role is labelled and needs no machine yet', () => {
  expect(ROLE_LABELS.ping).toBe('Ping only')
  expect(roleNeeds(initialState()).ping).toBe(0)
})

// Ping-only devices are on the Ping only machines, so they leave the SNMP machines.
test('one machine pings about 8,750 devices', () => expect(PING_PER_MACHINE).toBe(8750))

test('devices moved to ping only leave the SNMP machines', () => {
  const s = discovered()
  const pdus = monitoredLoads(s).filter((l) => l.device.category === 'pdu').slice(0, 58).map((l) => l.device.id)
  const moved = { ...s, review: { ...s.review, pingOnly: pdus } }
  expect(collectorPlan(moved).devices).toBe(collectorPlan(s).devices - 58)
  expect(pingOnlyCount(moved)).toBe(58)
  // What an SNMP machine takes is the same, since the devices that are left load what they did.
  expect(snmpPerMachine(moved)).toBe(snmpPerMachine(s))
  expect(roleLoads(moved).snmp).toBe(9870 - 58)
})

test('a profile with SNMP off makes its devices ping only too', () => {
  const s = discovered()
  const pdu = monitoredLoads(s).find((l) => l.device.category === 'pdu')!.device
  const off = setOverride(s, profileIdOf(pdu), 'snmp', 'off')
  expect(pingOnlyCount(s)).toBe(0)
  expect(pingOnlyCount(off)).toBeGreaterThan(0)
  expect(collectorPlan(off).devices).toBe(9870 - pingOnlyCount(off))
})

test('a device that is moved and also in a profile with SNMP off counts once, and an excluded one not at all', () => {
  const s = discovered()
  const pdu = monitoredLoads(s).find((l) => l.device.category === 'pdu')!.device
  const off = setOverride(s, profileIdOf(pdu), 'snmp', 'off')
  const both = { ...off, review: { ...off.review, pingOnly: [pdu.id] } }
  expect(pingOnlyCount(both)).toBe(pingOnlyCount(off))
  expect(pingOnlyCount(excludeDevices(both, [pdu.id]))).toBe(pingOnlyCount(off) - 1)
})

// The Ping only role: the devices moved to ping only (the first `n` of the PDUs, or of every
// monitored device when `n` is more than they are) are on machines of their own, after the SNMP ones.
const withPingOnly = (n: number, s: NetworkAgentState = discovered()): NetworkAgentState => {
  const pdus = monitoredLoads(s).filter((l) => l.device.category === 'pdu')
  const devices = n > pdus.length ? monitoredLoads(s) : pdus
  return { ...s, review: { ...s.review, pingOnly: devices.slice(0, n).map((l) => l.device.id) } }
}

test('ping-only devices need a Ping only machine, after SNMP polling', () => {
  const s = withPingOnly(58)
  expect(roleNeeds(s)).toMatchObject({ snmp: 12, ping: 1 })
  const rows = provisionRows(s)
  expect(rows.map((r) => r.label).slice(0, 2)).toEqual(['SNMP polling', 'Ping only'])
  expect(rows[1]).toMatchObject({ role: 'ping', load: '58 devices', takes: '~8,750', machines: '1' })
  // The SNMP row counts the devices it still polls, and Flow, Syslog and Failover follow.
  expect(rows[0]).toMatchObject({ load: '9,812 devices' })
  expect(rows.map((r) => r.role)).toEqual(['snmp', 'ping', 'flow', 'syslog', 'failover'])
})

test('no ping-only devices, no Ping only row', () => {
  const s = withPingOnly(0)
  expect(roleNeeds(s).ping).toBe(0)
  expect(provisionRows(s).some((r) => r.role === 'ping')).toBe(false)
  expect(roleLoads(s).ping).toBe(0)
})

test('the Ping only load is the devices only pinged, and it follows a profile with SNMP off', () => {
  expect(roleLoads(withPingOnly(58)).ping).toBe(58)
  const s = discovered()
  const pdu = monitoredLoads(s).find((l) => l.device.category === 'pdu')!.device
  const off = setOverride(s, profileIdOf(pdu), 'snmp', 'off')
  expect(roleLoads(off).ping).toBe(pingOnlyCount(off))
  expect(roleLoads(off).ping).toBeGreaterThan(0)
  expect(roleNeeds(off).ping).toBe(1)
})

test.each([[1, 1], [8750, 1], [8751, 2]])(
  'pinging %i devices takes %i Ping only machines, 8,750 to a machine',
  (devices, machines) => expect(roleNeeds(withPingOnly(devices)).ping).toBe(machines),
)

test('the plan counts the Ping only machines in the total and in the header', () => {
  expect(totalNeeded(withPingOnly(58))).toBe(24)
  expect(provisionHeader(withPingOnly(58))).toBe('Provision 24 machines · 1 vCPU / 1 GB each')
  expect(totalNeeded(withPingOnly(0))).toBe(23)
})

test('failover is wanted when only the Ping only role needs a machine', () => {
  // Every device only pinged, and flow and syslog off: SNMP polling has none to poll, Ping only needs
  // two machines (9,870 over 8,750) and the machine that stands in is needed for them.
  const idle = applyLiveMonitor(setSyslog(setFlow(discovered(), false), false))
  const s = withPingOnly(9870, idle)
  expect(roleNeeds(s)).toEqual({ snmp: 0, ping: 2, flow: 0, syslog: 0, failover: 1 })
  expect(totalNeeded(s)).toBe(3)
  expect(provisionRows(s).map(({ role }) => role)).toEqual(['snmp', 'ping', 'failover'])
})

const PING_SENTENCE =
  'A ping-only device is about a tenth of an SNMP one, so one machine pings about 8,750.'

test('the sizing text says what a Ping only machine takes when any device is only pinged', () => {
  const text = sizingText(withPingOnly(58))
  expect(text).toContain(PING_SENTENCE)
  // It follows the figures and the fill, ahead of the container, the subnets and the splits.
  expect(text.indexOf(PING_SENTENCE)).toBe(2)
  expect(text.filter((line) => line !== PING_SENTENCE)).toEqual(sizingText(discovered()))
})

test('the sizing text leaves the Ping only sentence out with no device only pinged', () => {
  expect(sizingText(discovered()).some((line) => line.includes('ping-only'))).toBe(false)
})

// Step 6 with clusters: each cluster in force is planned apart (clusterPlans), and the table has its
// rows beside the setup's own.

test('the plan has a row per cluster and one for the rest', () => {
  expect(provisionRows(withClusters()).filter((r) => r.role === 'snmp').map((r) => r.label))
    .toEqual(['SNMP polling · West', 'SNMP polling · North', 'SNMP polling · Devices in no cluster'])
})

test('a cluster\'s SNMP row is sized by revision 2\'s figures, and names the cluster it is for', () => {
  const s = withClusters()
  const [west, north] = clusterPlans(s)
  const rows = provisionRows(s).filter((r) => r.role === 'snmp')
  expect(rows.map((r) => [r.load, r.takes, r.machines, r.clusters])).toEqual([
    ['868 devices', '~875', String(west.machines), ['west']],
    ['852 devices', '~875', String(north.machines), ['north']],
    ['8,150 devices', '~875', String(roleNeeds(s).snmp), []],
  ])
})

test('with no cluster the SNMP row is revision 2\'s, named SNMP polling', () => {
  expect(provisionRows(discovered()).map((r) => r.label)).toEqual(['SNMP polling', 'Flow', 'Syslog', 'Failover'])
})

test('chosen devices that answer only ping count as ping only', () => {
  const s = discovered()
  expect(pingOnlyCount(moveToPingOnly(s, PING_RESPONDERS.map((r) => r.id)))).toBe(542)
})

test('a cluster that keeps flow and syslog gets rows of its own, and the rest a row each', () => {
  const rows = provisionRows(withDataCenter()).filter((r) => r.role === 'flow' || r.role === 'syslog')
  expect(rows.map((r) => [r.label, r.load, r.machines, r.clusters])).toEqual([
    ['Flow · Data center', '4,000 records a second', '3', ['data-center']],
    ['Flow · Other devices', '8,000 records a second', '5', []],
    ['Syslog · Data center', '800 messages a second', '1', ['data-center']],
    ['Syslog · Other devices', '2,200 messages a second', '2', []],
  ])
  expect(rows.map((r) => r.takes)).toEqual(['~1,700', '~1,700', '~1,700', '~1,700'])
})

test("a cluster's flow and syslog machines count in the plan's total", () => {
  const s = withDataCenter(), [dc] = clusterPlans(s), n = roleNeeds(s)
  expect([dc.devices, dc.flowMachines, dc.syslogMachines]).toEqual([2280, 3, 1])
  expect(totalNeeded(s)).toBe(n.snmp + n.ping + n.flow + n.syslog + n.failover + dc.machines + 3 + 1)
})

test("a kind the setup doesn't collect is never kept by a cluster", () => {
  const s = withDataCenter({ syslog: false })
  expect(clusterPlans(s)[0].syslogMachines).toBe(0)
  expect(provisionRows(s).some((r) => r.role === 'syslog')).toBe(false)
})

test('with no cluster keeping flow, the flow row is revision 2\'s', () => {
  expect(provisionRows(withClusters()).filter((r) => r.role === 'flow').map((r) => r.label)).toEqual(['Flow'])
})

test('a Yes whose volume was never read has a row that says so, and one machine', () => {
  const s = withDataCenter()
  const { snapshot } = s.discovery
  const unread = {
    ...s,
    discovery: {
      ...s.discovery,
      snapshot: { ...snapshot!, clusters: snapshot!.clusters!.map((c) => ({ ...c, flowRate: '' })) },
    },
  }
  const row = provisionRows(unread).find((r) => r.label === 'Flow · Data center')
  expect(row).toMatchObject({ load: NO_VOLUME, takes: '~1,700', machines: '1', clusters: ['data-center'] })
})

test("a cluster's ping-only devices are on its machines and not on the Ping only row", () => {
  const s = withClusters()
  const inWest = PING_RESPONDERS.find((r) => deviceCluster(r, s)?.id === 'west')!
  const moved = moveToPingOnly(s, [inWest.id])
  expect(roleLoads(moved).ping).toBe(0)
  expect(provisionRows(moved).some((r) => r.role === 'ping')).toBe(false)
  expect(provisionRows(moved).find((r) => r.label === 'SNMP polling · West')?.load).toBe('869 devices')
})

test('failover is wanted when only a cluster needs a machine', () => {
  // Data center takes every range the setup scans, and no flow or syslog is collected, so the setup's
  // own roles need none and the cluster's three SNMP machines are all the plan holds.
  const s = withDataCenter({ flow: false, syslog: false, targetsText: '10.10.0.0/20\n10.10.16.0/21' })
  expect(roleNeeds(s)).toEqual({ snmp: 0, ping: 0, flow: 0, syslog: 0, failover: 1 })
  expect(totalNeeded(s)).toBe(clusterPlans(s)[0].machines + 1)
})

test("the sizing text keeps a cluster's split ranges and counts its machines in the saving", () => {
  const s = withDataCenter()
  const text = sizingText(s)
  expect(text).toContain("10.10.0.0/20 is split in 2 because it's too big for one machine.")
  const [dc] = clusterPlans(s)
  const rest = roleNeeds(s).snmp
  const saving = text.find((line) => line.startsWith('Polling half as often'))
  expect(saving).toMatch(/^Polling half as often would need \d+ SNMP machines? instead of \d+\.$/)
  expect(saving!.endsWith(`instead of ${rest + dc.machines}.`)).toBe(true)
})

// Data center (10.10.0.0/20 and 10.10.16.0/21) added to the whole fleet once monitoring has started,
// keeping 4,000 flow records and 800 syslog messages a second on machines of its own, and saved as the
// live Save changes saves it. Its plan holds 3 SNMP polling machines, 3 for flow and 1 for syslog.
function dataCenterAddedLive(fleet: NetworkAgentState): NetworkAgentState {
  const id = 'data-center'
  let s = setClusterTargets(addCluster(fleet, 'Data center'), id, '10.10.0.0/20\n10.10.16.0/21')
  s = setClusterFlowRate(setClusterFlow(s, id, true), id, '4000')
  s = setClusterSyslogRate(setClusterSyslog(s, id, true), id, '800')
  return applyLiveMonitor(s)
}

test("the setup's flow and syslog loads keep a cluster's moved flow and syslog until its own machines are in", () => {
  const fleet = startedFleet()
  const s = dataCenterAddedLive(fleet)
  const before = roleLoads(fleet)
  expect([before.flow, before.syslog]).toEqual([12000, 3000])
  expect([volumeLeft(s, 'flow'), volumeLeft(s, 'syslog')]).toEqual([8000, 2200])
  expect(roleLoads(s)).toMatchObject({ flow: 12000, syslog: 3000 })
  expect(roleNeeds(s)).toEqual(roleNeeds(fleet))
  // Data center's 3 SNMP polling machines and 1 of its 3 flow machines: its flow is 2,667 short of it.
  let joined = s
  for (let i = 0; i < 4; i++) joined = joinMachine(joined, { clusters: ['data-center'] })
  expect(roleLoads(joined)).toMatchObject({ flow: 8000 + 2667, syslog: 3000 })
  // Its flow and its syslog are in: the setup keeps what no cluster keeps.
  for (let i = 0; i < 3; i++) joined = joinMachine(joined, { clusters: ['data-center'] })
  expect(roleLoads(joined)).toMatchObject({ flow: 8000, syslog: 2200 })
  expect(roleNeeds(joined).flow).toBe(Math.ceil(8000 / FLOW_PER_MACHINE))
})

// The rows while a cluster's flow, syslog or devices are carried by the setup's machines until its own
// machines are in: each row says the setup's own figure and names the carried part, and the machines it
// asks for keep counting the carried share (roleLoads).
const rowOf = (s: NetworkAgentState, label: string): ProvisionRow => {
  const row = provisionRows(s).find((r) => r.label === label)
  if (row === undefined) throw new Error(`no row "${label}"`)
  return row
}

test("the Flow row says its own flow and names Data center's carried part until its machines are in", () => {
  const s = dataCenterAddedLive(startedFleet())
  const other = rowOf(s, 'Flow · Other devices')
  expect(other.load).toBe("8,000 records a second, and 4,000 of Data center's until its machines are in")
  // The setup's machines still carry the 4,000, so the row still asks for the 8 machines of 12,000.
  expect(other.machines).toBe('8')
  expect(rowOf(s, 'Flow · Data center').load).toBe('4,000 records a second')
  // Its syslog needs one machine, which the row says in the singular.
  expect(rowOf(s, 'Syslog · Other devices').load)
    .toBe("2,200 messages a second, and 800 of Data center's until its machine is in")
  // One of its 3 flow machines is in (after its 3 for SNMP polling): the figures follow carriedVolume.
  let joined = s
  for (let i = 0; i < 4; i++) joined = joinMachine(joined, { clusters: ['data-center'] })
  expect(rowOf(joined, 'Flow · Other devices').load)
    .toBe("8,000 records a second, and 2,667 of Data center's until its machines are in")
  // All of its machines are in: the rows read as they did before the carry.
  for (let i = 0; i < 3; i++) joined = joinMachine(joined, { clusters: ['data-center'] })
  expect(rowOf(joined, 'Flow · Other devices').load).toBe('8,000 records a second')
  expect(rowOf(joined, 'Syslog · Other devices').load).toBe('2,200 messages a second')
})

// West (10.64.0.0/22: 868 devices, one SNMP polling machine) added to a started setup and saved as the
// live Save changes saves it, with `flowRate` flow records a second kept on its own machine when given.
function westAddedLive(base: NetworkAgentState, flowRate?: string): NetworkAgentState {
  let s = setClusterTargets(addCluster(base, 'West'), 'west', '10.64.0.0/22')
  if (flowRate !== undefined) s = setClusterFlowRate(setClusterFlow(s, 'west', true), 'west', flowRate)
  return applyLiveMonitor(s)
}

test("the SNMP polling row names the devices of a cluster whose machine isn't in", () => {
  const s = westAddedLive(startedFleet())
  const rest = rowOf(s, 'SNMP polling · Devices in no cluster')
  expect(rest.load).toBe("9,002 devices, and 868 of West's until its machine is in")
  // The setup's machines still poll them, so the row still asks for the 12 machines of 9,870.
  expect(rest.machines).toBe('12')
  expect(roleLoads(s).snmp).toBe(9870)
  // West's own row is its 868, as it was.
  expect(rowOf(s, 'SNMP polling · West').load).toBe('868 devices')
  // Its machine is in: West polls them, and the row has only the setup's own.
  const joined = joinMachine(s, { clusters: ['west'] })
  expect(rowOf(joined, 'SNMP polling · Devices in no cluster').load).toBe('9,002 devices')
})

test('a cluster with several machines says "its machines", and the carried devices follow them', () => {
  const s = dataCenterAddedLive(startedFleet())
  expect(rowOf(s, 'SNMP polling · Devices in no cluster').load)
    .toBe("7,590 devices, and 2,280 of Data center's until its machines are in")
  // One of its 3 SNMP polling machines is in: its block is let go, and the rest are still carried.
  const joined = joinMachine(s, { clusters: ['data-center'] })
  const carried = carriedOver(joined).length
  expect(carried).toBeLessThan(2280)
  expect(rowOf(joined, 'SNMP polling · Devices in no cluster').load)
    .toBe(`${formatCount(roleLoads(joined).snmp - carried)} devices, and ${formatCount(carried)} ` +
      "of Data center's until its machines are in")
})

test("two clusters carried in one row are named in the clusters' order, joined as a list", () => {
  // Data center (4,000 flow records a second) and then West (1,200), each keeping flow on its own machines.
  const withDc = dataCenterAddedLive(startedFleet())
  const s = westAddedLive(withDc, '1200')
  const other = rowOf(s, 'Flow · Other devices')
  expect(other.load).toBe(
    "6,800 records a second, and 4,000 of Data center's and 1,200 of West's until their machines are in")
  expect(other.machines).toBe('8')
  // West alone says "its machine", as its one flow machine is all it needs.
  expect(rowOf(westAddedLive(startedFleet(), '1200'), 'Flow · Other devices').load)
    .toBe("10,800 records a second, and 1,200 of West's until its machine is in")
})

test("the Ping only row names the ping-only devices carried for a cluster whose machine isn't in", () => {
  const fleet = live()
  const s = westAddedLive(fleet)
  // 32 of the 542 devices that answer only ping sit in West's /22, and are still pinged from the setup's
  // machines, so the row still asks for what it did.
  expect(roleLoads(s).ping).toBe(roleLoads(fleet).ping)
  expect(rowOf(s, 'Ping only').load).toBe("510 devices, and 32 of West's until its machine is in")
  expect(rowOf(s, 'Ping only').machines).toBe(rowOf(fleet, 'Ping only').machines)
  expect(rowOf(joinMachine(s, { clusters: ['west'] }), 'Ping only').load).toBe('510 devices')
})

test('with nothing carried the rows read as they did', () => {
  // Data center kept its flow and syslog from the start, so none is carried and none of its machines is in.
  expect(provisionRows(withDataCenterLive())).toEqual([
    { role: 'snmp', label: 'SNMP polling · Data center', load: '2,280 devices', takes: '~875', machines: '3',
      clusters: ['data-center'] },
    { role: 'snmp', label: 'SNMP polling · Devices in no cluster', load: '7,590 devices', takes: '~875',
      machines: '9', clusters: [] },
    { role: 'flow', label: 'Flow · Data center', load: '4,000 records a second', takes: '~1,700',
      machines: '3', clusters: ['data-center'] },
    { role: 'flow', label: 'Flow · Other devices', load: '8,000 records a second', takes: '~1,700',
      machines: '5', clusters: [] },
    { role: 'syslog', label: 'Syslog · Data center', load: '800 messages a second', takes: '~1,700',
      machines: '1', clusters: ['data-center'] },
    { role: 'syslog', label: 'Syslog · Other devices', load: '2,200 messages a second', takes: '~1,700',
      machines: '2', clusters: [] },
    { role: 'failover', label: 'Failover', load: 'stands in for any machine', takes: 'nothing until needed',
      machines: '1', clusters: [] },
  ])
})

test('a row with none of its own left still says its carried part', () => {
  // Five devices moved to ping only that West takes: the setup has none of its own left to ping.
  const west = parseTargets('10.64.0.0/22').entries
  const moving = monitoredLoads(startedFleet())
    .filter(({ device }) => inTargets(west, ipToNumber(device.ip)!))
    .slice(0, 5)
    .map(({ device }) => device.id)
  const s = westAddedLive(moveToPingOnly(startedFleet(), moving))
  expect(rowOf(s, 'Ping only').load).toBe("0 devices, and 5 of West's until its machine is in")
})

// Devices moved to ping only after go live (spec §4, "Editing later"): until a Ping only machine
// connects, the SNMP machines that polled them keep pinging them, at PING_LOAD, and they move to the
// Ping only machine once it holds the role. `startedFleet()` has no Ping only machine, as `live()`
// has (it moved its 542 devices before go live), so the 58 PDUs are moved here, after it.

// The fleet as started, and the same with its 58 PDUs moved to ping only after go live. The ids are
// the ones withPingOnly picks first.
const movedAfterGoLive = (): { started: NetworkAgentState; moved: NetworkAgentState; ids: string[] } => {
  const started = startedFleet()
  const ids = withPdusPingOnly(started, 58).review.pingOnly
  expect(ids).toHaveLength(58)
  const moved = moveToPingOnly(started, ids)
  // No Ping only machine is connected, and monitoring has started: the interim these tests are about.
  expect(moved.golive.started).toBe(true)
  expect(moved.fleet.roles.ping).toEqual([])
  return { started, moved, ids }
}

test('devices moved to ping only after go live stay on their SNMP machines, at a lighter load', () => {
  const { started, moved } = movedAfterGoLive()
  const [before, now] = [collectorPlan(started), collectorPlan(moved)]
  // The devices are still in the plan's units, on the machines that polled them, and each loads
  // PING_LOAD in place of an SNMP poll's 1: the machines' load falls by the difference.
  expect(now.devices).toBe(before.devices)
  expect(now.load).toBeCloseTo(before.load - 58 * (1 - PING_LOAD), 6)
  expect(now.collectors.map(({ id }) => id)).toEqual(before.collectors.map(({ id }) => id))
  // No machine takes more, and together they take less by that difference.
  const falls = now.collectors.map(({ load }, i) => before.collectors[i].load - load)
  expect(Math.min(...falls)).toBeGreaterThanOrEqual(0)
  expect(falls.reduce((sum, fall) => sum + fall, 0)).toBeCloseTo(58 * (1 - PING_LOAD), 6)
  // What a machine can take is the average of the devices polled with SNMP, which is the same, and so is
  // how many machines polling half as often would take: a ping does not follow the interval.
  expect(now.capacity).toBe(before.capacity)
  expect(now.whatIf).toEqual(before.whatIf)
})

test('while they wait, the Ping only role still counts them and asks for its machine', () => {
  const { started, moved } = movedAfterGoLive()
  expect(pingOnlyCount(moved)).toBe(58)
  expect(roleNeeds(moved).ping).toBe(1)
  expect(roleLoads(moved).ping).toBe(58)
  expect(rowOf(moved, 'Ping only')).toMatchObject({ load: '58 devices', machines: '1' })
  // The SNMP machines still carry the 58 in their plan, so they are not counted twice: the SNMP row
  // is the 9,812 SNMP devices, and the plan still asks for the machines it did.
  expect(collectorPlan(moved).devices).toBe(collectorPlan(started).devices)
  expect(roleLoads(moved).snmp).toBe(collectorPlan(started).devices - 58)
  expect(rowOf(moved, 'SNMP polling').load).toBe('9,812 devices')
  expect(roleNeeds(moved).snmp).toBe(roleNeeds(started).snmp)
})

test('once a Ping only machine takes the ping role, the 58 are on it and leave the SNMP machines', () => {
  const { started, moved } = movedAfterGoLive()
  // Waiting: the SNMP machines carry all 9,870.
  expect(collectorPlan(moved).devices).toBe(collectorPlan(started).devices)
  const joined = joinMachine(moved)
  expect(joined.fleet.roles.ping).toEqual([lastMachine(joined).name])
  // On the Ping only machine: the plan holds the SNMP devices only, so their load is 58 lighter.
  const [before, now] = [collectorPlan(started), collectorPlan(joined)]
  expect(now.devices).toBe(before.devices - 58)
  expect(now.load).toBeCloseTo(before.load - 58, 6)
  expect(roleLoads(joined)).toMatchObject({ snmp: before.devices - 58, ping: 58 })
  expect(roleNeeds(joined).ping).toBe(1)
})

test('SNMP again puts a device back as revision 2 polls it', () => {
  const { started, moved, ids } = movedAfterGoLive()
  const back = snmpAgain(moved, ids[0])
  // Polled with SNMP again, it loads 1 on the machines that poll it and is no longer ping only.
  expect(pingOnlyCount(back)).toBe(57)
  expect(collectorPlan(back).devices).toBe(collectorPlan(started).devices)
  expect(collectorPlan(back).load).toBeCloseTo(collectorPlan(moved).load + (1 - PING_LOAD), 6)
  expect(roleLoads(back).snmp).toBe(roleLoads(moved).snmp + 1)
  // All of them back is the fleet as it started, and it stays so once a Ping only machine is in.
  const every = ids.reduce(snmpAgain, moved)
  expect(collectorPlan(every).load).toBeCloseTo(collectorPlan(started).load, 6)
  expect(roleNeeds(every).ping).toBe(0)
  const joinedBack = joinMachine(back)
  expect(collectorPlan(joinedBack).devices).toBe(collectorPlan(started).devices - 57)
})

test("a moved device in a cluster is held on the setup's until its machine is in, and one not found before go live isn't", () => {
  const { started, ids } = movedAfterGoLive()
  // Five devices in West's /22 are moved to ping only, and then West takes its range. West's machine is
  // not in yet: they stay on the machines that pinged them, as West's other devices do (the plan holds
  // all the same). Once it is in they are on it, and the setup's machines hold none of them.
  const west = parseTargets('10.64.0.0/22').entries
  const inWest = monitoredLoads(started).filter(({ device }) => inTargets(west, ipToNumber(device.ip)!))
  const moving = inWest.slice(0, 5).map(({ device }) => device.id)
  const [kept, moved] = [westAddedLive(started), westAddedLive(moveToPingOnly(started, moving))]
  expect(collectorPlan(moved).devices).toBe(collectorPlan(kept).devices)
  const westIn = (s: NetworkAgentState): NetworkAgentState => joinMachine(s, { clusters: ['west'] })
  expect(collectorPlan(westIn(kept)).devices).toBe(9002)
  expect(collectorPlan(westIn(moved)).devices).toBe(9002)
  // The discovery go live started with found the other two ranges and not the PDUs' (10.10.0.0/16): they
  // were never polled by these machines, so moving them leaves the plan, as one moved before go live does.
  const baseline = { ...started.golive.baseline!, targetsText: '10.64.0.0/16\n10.200.0.0/16' }
  const narrow = { ...started, golive: { ...started.golive, baseline } }
  expect(collectorPlan(moveToPingOnly(narrow, ids)).devices).toBe(collectorPlan(narrow).devices - ids.length)
})
