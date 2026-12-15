import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { LAB_TARGETS_TEXT, SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import { SCHEDULED_DEVICES } from '../data/scheduled'
import { ACME_SITES } from '../../../sample/acmeRetail'
import type { NetworkAgentState } from '../types'
import {
  advanceDiscovery, advanceExtraScan, applyLiveMonitor, EXTRA_SCAN_TICKS, discoveryView, foundDevices,
  pingRespondersFound, skipDiscovery, startDiscovery,
} from './discovery'
import { buildInventory } from './inventory'
import { modelRows } from './modelRows'
import { fillSampleMonitor, setNeverScanText, setTargetsText } from './monitor'
import { PING_RESPONDERS } from './pingResponders'
import { startSetup } from './setup'
import { inTargets, ipToNumber, parseTargets } from './targets'
import { filledSample } from './testStates'

beforeEach(() => localStorage.clear())

// The presenter's sample in step 2, and the discovery of it run to its end.
const sampleReady = (): NetworkAgentState => filledSample(startSetup(initialState()))
const sampleDone = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// The state after `n` ticks of the discovery that has started.
function tick(s: NetworkAgentState, n: number): NetworkAgentState {
  let next = s
  for (let i = 0; i < n; i++) next = advanceDiscovery(next)
  return next
}

test('542 devices answer ping but not SNMP, numbered in address order', () => {
  expect(PING_RESPONDERS).toHaveLength(542)
  expect([PING_RESPONDERS[0].id, PING_RESPONDERS[541].id]).toEqual(['dev-10229', 'dev-10770'])
  const addresses = PING_RESPONDERS.map((r) => ipToNumber(r.ip)!)
  expect(addresses).toEqual([...addresses].sort((a, b) => a - b))
})

test("each is at a free address inside the sample's ranges", () => {
  const taken = new Set(buildInventory().map((d) => d.ip))
  const { entries } = parseTargets(SAMPLE_TARGETS_TEXT)
  for (const r of PING_RESPONDERS) {
    expect(taken.has(r.ip)).toBe(false)
    expect(inTargets(entries, ipToNumber(r.ip)!)).toBe(true)
  }
  expect(new Set(PING_RESPONDERS.map((r) => r.ip)).size).toBe(542)
})

test("none is at an address the scheduled discovery's devices take, or in the separate network", () => {
  const event = new Set(SCHEDULED_DEVICES.map((d) => d.ip))
  const separate = parseTargets('10.200.0.0/16').entries
  for (const r of PING_RESPONDERS) {
    expect(event.has(r.ip)).toBe(false)
    expect(inTargets(separate, ipToNumber(r.ip)!)).toBe(false)
  }
})

test("each sits in the site whose range holds its address, the HQ and data centers among them", () => {
  const sites = new Map(ACME_SITES.map((site) => [site.id, parseTargets(site.subnet).entries]))
  for (const r of PING_RESPONDERS) {
    expect(inTargets(sites.get(r.siteId)!, ipToNumber(r.ip)!)).toBe(true)
  }
  const kinds = new Set(PING_RESPONDERS.map((r) => ACME_SITES.find((site) => site.id === r.siteId)!.kind))
  expect([...kinds].sort()).toEqual(['datacenter', 'hq', 'store'])
  const inSites = new Set(PING_RESPONDERS.map((r) => r.siteId))
  expect(inSites.has('site-hq01') && inSites.has('site-dc01') && inSites.has('site-dc02')).toBe(true)
  expect(inSites.size).toBeGreaterThan(100) // spread over the sites, not left in a few
})

test('discovery counts them once done', () => {
  const done = sampleDone()
  expect(pingRespondersFound(done)).toHaveLength(542)
  // The 10,156 devices found (the sample never scans the lab's 64 of the inventory's 10,214) and the 542.
  expect(discoveryView(done).responding).toBe(10156 + 542)
})

test("none is in the Lab setup's ranges, and none joins the devices found or the list by model", () => {
  const lab = parseTargets(LAB_TARGETS_TEXT).entries
  expect(PING_RESPONDERS.filter((r) => inTargets(lab, ipToNumber(r.ip)!))).toEqual([])
  const done = sampleDone()
  const ids = new Set(PING_RESPONDERS.map((r) => r.id))
  expect(foundDevices(done).some((d) => ids.has(d.id))).toBe(false)
  expect(modelRows(done).reduce((n, row) => n + row.devices.length, 0)).toBe(10156)
})

// A second setup at step 1 is the Lab as the presenter adds it, and Fill in gives it the Lab's ranges.
test('the Lab finds its 68 devices and no ping responder besides', () => {
  const second: NetworkAgentState = { ...startSetup(initialState()), id: 'setup-2' }
  const lab = skipDiscovery(startDiscovery(fillSampleMonitor(second)))
  expect(lab.monitor.targetsText).toBe(LAB_TARGETS_TEXT)
  expect(pingRespondersFound(lab)).toEqual([])
  expect(discoveryView(lab)).toMatchObject({ found: 68, responding: 68 })
})

test('they are found as discovery advances, an even share of the 542 each tick', () => {
  const s = startDiscovery(sampleReady())
  expect(pingRespondersFound(s)).toEqual([])
  const half = pingRespondersFound(tick(s, 30)) // 30 of the sample's 60 ticks
  expect(half).toHaveLength(271)
  expect(half).toEqual(PING_RESPONDERS.slice(0, 271)) // in address order, as devices are found in theirs
  expect(discoveryView(tick(s, 30)).responding).toBe(5078 + 271) // half of the 10,156 found, and half of the 542
  expect(pingRespondersFound(tick(s, 60))).toEqual(PING_RESPONDERS)
})

test("only those inside the scan's ranges are found, and a never-scan entry takes its own off", () => {
  const stores = (text: string) => {
    const s = skipDiscovery(startDiscovery(setTargetsText(sampleReady(), text)))
    return pingRespondersFound(s)
  }
  const inRange = (text: string) => {
    const entries = parseTargets(text).entries
    return PING_RESPONDERS.filter((r) => inTargets(entries, ipToNumber(r.ip)!))
  }
  const stores64 = stores('10.64.0.0/16')
  expect(stores64).toEqual(inRange('10.64.0.0/16'))
  expect(stores64.length).toBeGreaterThan(0)
  expect(stores('10.200.0.0/16')).toEqual([])

  const skipped = skipDiscovery(
    startDiscovery(setNeverScanText(setTargetsText(sampleReady(), '10.10.0.0/16'), '10.10.0.0/20')),
  )
  const left = new Set(pingRespondersFound(skipped).map((r) => r.id))
  const dc01 = new Set(inRange('10.10.0.0/20').map((r) => r.id))
  expect(dc01.size).toBeGreaterThan(0)
  expect(left.size).toBe(inRange('10.10.0.0/16').length - dc01.size)
  expect([...left].some((id) => dc01.has(id))).toBe(false)
})

test("a range added after discovery adds its responders only when its extra scan has ended", () => {
  const first = skipDiscovery(startDiscovery(setTargetsText(sampleReady(), '10.64.0.0/16')))
  const before = pingRespondersFound(first)
  const added = applyLiveMonitor(setTargetsText(first, '10.64.0.0/16\n10.10.0.0/20'))

  expect(pingRespondersFound(added)).toEqual(before) // the scan of 10.10.0.0/20 is still running
  expect(discoveryView(added).responding).toBe(discoveryView(first).responding)
  let ended = added
  for (let i = 0; i < EXTRA_SCAN_TICKS; i++) ended = advanceExtraScan(ended)

  const entries = parseTargets('10.10.0.0/20').entries
  const inRange = PING_RESPONDERS.filter((r) => inTargets(entries, ipToNumber(r.ip)!))
  expect(inRange.length).toBeGreaterThan(0)
  expect(pingRespondersFound(ended)).toHaveLength(before.length + inRange.length)
})
