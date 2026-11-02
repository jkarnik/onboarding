import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { DraftModelId } from '../data/profiles'
import type { DraftProgress, DraftStage, NetworkAgentState } from '../types'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { mergeDraftPr } from './drafts'
import { fillSampleMonitor, setTargetsText } from './monitor'
import { startSetup } from './setup'
import { advance } from './simulation'
import { noticeText, unrecognizedCards } from './unrecognized'

const RUCKUS: DraftModelId = 'ruckus-icx-8200-48pf'
const LTE: DraftModelId = 'northlink-lte-200'
const PDU: DraftModelId = 'voltrix-pdu-24'

// A demo in setup with the presenter's sample in step 2: three /16 ranges and two complete
// credentials, so discovery can start.
const sampleReady = (): NetworkAgentState => fillSampleMonitor(startSetup(initialState()))

// The state after `n` ticks of the ticker.
function ticks(s: NetworkAgentState, n: number): NetworkAgentState {
  let next = s
  for (let i = 0; i < n; i++) next = advance(next)
  return next
}

// A discovery of these targets that has run to its end (the presenter's skip), and then long enough
// for every model it found to be monitoring with its draft: the first tick starts the walks, and a
// walk and a draft take four ticks each.
const discovered = (targetsText: string | null): NetworkAgentState => {
  const ready = targetsText === null ? sampleReady() : setTargetsText(sampleReady(), targetsText)
  return ticks(skipDiscovery(startDiscovery(ready)), 9)
}
const sampleDone = (): NetworkAgentState => discovered(null)

const progress = (stage: DraftStage, ticksInStage = 0, merged = false): DraftProgress => ({
  stage, ticksInStage, merged,
})

const withDrafts = (
  s: NetworkAgentState,
  drafts: Partial<Record<DraftModelId, DraftProgress>>,
): NetworkAgentState => ({ ...s, drafts: { ...s.drafts, ...drafts } })

test('three cards after the sample\'s discovery, in the order of the catalog', () => {
  const s = sampleDone()
  expect(s.drafts[RUCKUS].stage).toBe('monitoring') // the helper left every draft monitoring
  const cards = unrecognizedCards(s)

  expect(cards.map((card) => card.id)).toEqual([RUCKUS, LTE, PDU])
  expect(cards.map((card) => card.name)).toEqual([
    'RUCKUS ICX 8200-48PF', 'Northlink LTE-200', 'Voltrix PDU-24',
  ])
  expect(cards.map((card) => card.sysObjectId)).toEqual([
    '1.3.6.1.4.1.1991.1.3.68.2.3', '1.3.6.1.4.1.65001.1.200', '1.3.6.1.4.1.65002.2.24',
  ])
  expect(cards.map((card) => card.devices)).toEqual([48, 30, 40])
  expect(cards.map((card) => card.pr)).toEqual([482, 483, 484])
  expect(cards.map((card) => card.merged)).toEqual([false, false, false])
  expect(cards.map((card) => card.viewLabel)).toEqual(['View draft', 'View draft', 'View draft'])
})

test('a card says how many devices there are and the ranges they sit in', () => {
  const cards = unrecognizedCards(sampleDone())

  // The ranges are the subnets of the sites the devices are in, in inventory order: the first three,
  // then how many more. The Ruckus switches are two to a store, in 24 stores.
  expect(cards.map((card) => card.rangesText)).toEqual([
    '48 devices in 24 ranges: 10.64.18.128/26, 10.64.18.192/26, 10.64.19.0/26 and 21 more',
    '30 devices in 30 ranges: 10.64.0.0/26, 10.64.0.64/26, 10.64.0.128/26 and 27 more',
    '40 devices in 10.10.16.0/21', // all in one data center, so one range and no list
  ])
})

// Scans that find only Ruckus switches (two to a store), from one device up to four stores.
test.each<[string, string, string]>([
  ['one device', '10.64.21.14', '1 device in 10.64.21.0/26'],
  ['one store', '10.64.18.128/26', '2 devices in 10.64.18.128/26'],
  ['two stores', '10.64.18.128/25', '4 devices in 2 ranges: 10.64.18.128/26 and 10.64.18.192/26'],
  [
    'three stores',
    '10.64.18.128-10.64.19.63',
    '6 devices in 3 ranges: 10.64.18.128/26, 10.64.18.192/26 and 10.64.19.0/26',
  ],
  [
    'four stores',
    '10.64.18.128-10.64.19.127',
    '8 devices in 4 ranges: 10.64.18.128/26, 10.64.18.192/26, 10.64.19.0/26 and 1 more',
  ],
])('the ranges line for %s', (_name, targets, expected) => {
  const cards = unrecognizedCards(discovered(targets))

  expect(cards.map((card) => card.id)).toEqual([RUCKUS])
  expect(cards[0].rangesText).toBe(expected)
})

const WALK = 'Pulling an SNMP walk from a RUCKUS ICX 8200-48PF at 10.64.21.14… 84 OIDs answered'
const DRAFT = 'Drafting a profile with the SNMP profile creation skill… 41 OIDs picked'
const MONITORING = 'Monitoring now with the draft · PR #482 opened to the New Relic profile repo'

test('each card has its model\'s three lines, with the marks of step 3', () => {
  const [ruckus, lte, pdu] = unrecognizedCards(sampleDone())

  expect(ruckus.lines).toEqual([
    { label: WALK, status: 'done' },
    { label: DRAFT, status: 'done' },
    { label: MONITORING, status: 'done' },
  ])
  // The other two models have their own pull requests.
  expect(lte.lines[2].label).toBe(MONITORING.replace('#482', '#483'))
  expect(pdu.lines[2].label).toBe(MONITORING.replace('#482', '#484'))
  expect(lte.lines[0].label).toContain('Northlink LTE-200 at 10.64.0.5')
  expect(pdu.lines[0].label).toContain('Voltrix PDU-24 at 10.10.17.235')
})

test('a card\'s lines follow the stage its own model is at', () => {
  const statuses = (card: { lines: ReadonlyArray<{ status: string }> }) =>
    card.lines.map((line) => line.status)
  const mixed = withDrafts(sampleDone(), { [LTE]: progress('walk', 2), [PDU]: progress('draft', 1) })
  const [ruckus, lte, pdu] = unrecognizedCards(mixed)

  expect(statuses(ruckus)).toEqual(['done', 'done', 'done'])
  expect(statuses(lte)).toEqual(['running', 'pending', 'pending'])
  expect(statuses(pdu)).toEqual(['done', 'running', 'pending'])

  // Skipping discovery finds every device before the first tick starts a walk: the cards are there,
  // with nothing started.
  const skipped = unrecognizedCards(skipDiscovery(startDiscovery(sampleReady())))
  expect(skipped).toHaveLength(3)
  expect(skipped.map(statuses)).toEqual(Array(3).fill(['pending', 'pending', 'pending']))
})

test('a merged model\'s card says its pull request merged and opens the profile', () => {
  const [ruckus, lte, pdu] = unrecognizedCards(mergeDraftPr(sampleDone(), RUCKUS))

  expect(ruckus.merged).toBe(true)
  expect(ruckus.viewLabel).toBe('View profile')
  expect(ruckus.lines[2]).toEqual({
    label: 'PR #482 merged · now a standard profile',
    status: 'done',
  })
  expect(ruckus.pr).toBe(482) // it is still that pull request
  expect(ruckus.lines.slice(0, 2).map((line) => line.status)).toEqual(['done', 'done'])
  // The other two models have not merged, whatever happened to this one.
  for (const card of [lte, pdu]) {
    expect(card.merged).toBe(false)
    expect(card.viewLabel).toBe('View draft')
    expect(card.lines[2].label).toContain('opened to the New Relic profile repo')
  }
})

test('a model is merged only once it is monitoring', () => {
  // A saved demo can carry a merged flag on a model that is not monitoring (the store keeps it), but
  // the pull request opens when the model starts monitoring: until then there is nothing to merge.
  const early = withDrafts(sampleDone(), { [LTE]: progress('draft', 1, true) })
  const lte = unrecognizedCards(early)[1]

  expect(lte.merged).toBe(false)
  expect(lte.viewLabel).toBe('View draft')
  expect(lte.lines.map((line) => line.status)).toEqual(['done', 'running', 'pending'])
})

test('a narrower scan lists only the models it found', () => {
  // 10.10.0.0/16 holds the headquarters and the data centers: the PDUs and no other new model.
  const s = discovered('10.10.0.0/16')
  const cards = unrecognizedCards(s)

  expect(cards.map((card) => card.id)).toEqual([PDU])
  expect(cards[0].devices).toBe(40)
  expect(cards[0].rangesText).toBe('40 devices in 10.10.16.0/21')
  // The models it did not meet have not started, and have no card.
  expect(s.drafts[RUCKUS].stage).toBe('waiting')
  expect(noticeText(cards.length)?.first).toMatch(/^1 device model had no profile, /)
})

test('a scan under way lists the models found so far, with the devices found so far', () => {
  const started = startDiscovery(sampleReady())
  expect(unrecognizedCards(initialState())).toEqual([]) // no discovery yet
  expect(unrecognizedCards(started)).toEqual([]) // none found yet

  let partway = started
  for (let i = 0; i < 20; i++) partway = advanceDiscovery(partway)
  const foundOf = (id: DraftModelId) =>
    foundDevices(partway).filter((device) => device.draftModelId === id).length
  const cards = unrecognizedCards(partway)

  // The PDUs and the LTE routers come before the Ruckus switches in the inventory.
  expect(cards.map((card) => card.id)).toEqual([LTE, PDU])
  expect(cards.map((card) => card.devices)).toEqual([foundOf(LTE), foundOf(PDU)])
  expect(cards[0].devices).toBeLessThan(30) // not the 30 there are in all
  expect(cards[0].rangesText).toMatch(new RegExp(`^${cards[0].devices} devices in `))
})

test('works the cards out once for each state', () => {
  const s = sampleDone()
  const cards = unrecognizedCards(s)

  expect(unrecognizedCards(s)).toBe(cards)
  const next = unrecognizedCards(mergeDraftPr(s, RUCKUS))
  expect(next).not.toBe(cards)
  expect(next[0].merged).toBe(true)
  expect(cards[0].merged).toBe(false) // the first state's cards are as they were
})

test('the notice for 3, 1 and 0 models', () => {
  expect(noticeText(3)).toEqual({
    first:
      '3 device models had no profile, so we built profiles from SNMP walks and opened pull ' +
      'requests to the New Relic profile repo. Until each pull request merges, its draft profile ' +
      'is stored in your New Relic account.',
    second:
      'The pull requests contain only the profiles, never the walk data or anything that ' +
      'identifies you.',
  })
  expect(noticeText(2)?.first).toMatch(/^2 device models had no profile, so we built profiles /)
  expect(noticeText(1)).toEqual({
    first:
      '1 device model had no profile, so we built a profile from an SNMP walk and opened a pull ' +
      'request to the New Relic profile repo. Until it merges, its draft profile is stored in ' +
      'your New Relic account.',
    second:
      'The pull request contains only the profile, never the walk data or anything that ' +
      'identifies you.',
  })
  expect(noticeText(0)).toBeNull() // no model, no notice
})
