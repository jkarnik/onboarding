import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { SAMPLE_EXCLUSION_RULES } from '../data/sampleData'
import type { ExclusionRule, ExclusionRuleKind, NetworkAgentState } from '../types'
import { macVendorOf } from './devices'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import {
  EXCLUSION_RULE_KINDS, RULE_KIND_LABELS, addExclusionRule, excludingRule, exclusionRuleProblem,
  macVendorChoices, previewNewRule, removeExclusionRule, ruleKey, ruleLabel, ruleMatches,
  rulePreviews,
} from './exclusions'
import { connectAgentNow } from './install'
import { buildInventory } from './inventory'
import { monitoredLoads } from './load'
import { fillSampleMonitor } from './monitor'
import { collectorPlan } from './plan'
import { profileRows } from './profiles'
import { startSetup } from './setup'

// A demo in setup with the agent connected and the presenter's sample in step 2, which comes with its
// three exclusion rules: rule-1 to rule-3, so the rules these tests add are rule-4 and on.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 10,214 devices are found.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// The same demo 30 ticks into discovery: the offices and data centers are found, not the stores.
function midway(): NetworkAgentState {
  let s = startDiscovery(sampleReady())
  for (let i = 0; i < 30; i++) s = advanceDiscovery(s)
  return s
}

// A device of the inventory, by its id.
function device(id: string) {
  const found = buildInventory().find((d) => d.id === id)
  if (found === undefined) throw new Error(`The inventory has no ${id}`)
  return found
}

const RANGE = '10.64.60.0/24'
const POLYCOM = 'Polycom'

const SUBNET: ExclusionRule = { id: 'rule-1', kind: 'range', value: RANGE }
const PHONES: ExclusionRule = { id: 'rule-2', kind: 'mac-vendor', value: POLYCOM }
const KIOSKS: ExclusionRule = { id: 'rule-3', kind: 'hostname', value: 'kiosk' }

// The sample's three rules as a list shows them, each with what it excludes.
const SAMPLE_PREVIEWS: Array<[label: string, removes: number]> = [
  ['Hostname contains printer', 38],
  ['MAC vendor Axis Communications', 242],
  ['Range 10.10.30.0/24', 64],
]

test('previews a new rule', () => {
  const s = discovered()
  expect(previewNewRule(s, 'mac-vendor', POLYCOM)).toBe(5030)
  expect(previewNewRule(s, 'hostname', '_prt')).toBe(3) // the lab store's lab_prt_01 to 03
  expect(previewNewRule(s, 'hostname', '_Printer')).toBe(0) // they were lab_printer_01 to 03
  expect(previewNewRule(s, 'range', RANGE)).toBe(232) // not 240: the 8 cameras there are excluded

  expect(previewNewRule(s, 'range', 'banana')).toBeNull()
  expect(exclusionRuleProblem(s, 'range', 'banana')).toBe('Enter a range like 10.64.60.0/24')
  expect(previewNewRule(s, 'hostname', '  ')).toBeNull()
  expect(exclusionRuleProblem(s, 'hostname', '  ')).toBe('Enter part of a hostname')
  expect(previewNewRule(s, 'mac-vendor', '')).toBeNull()
  expect(exclusionRuleProblem(s, 'mac-vendor', '')).toBe('Choose a vendor')
})

test('counts what each rule adds', () => {
  const withRange = addExclusionRule(discovered(), 'range', RANGE)
  const both = addExclusionRule(withRange, 'mac-vendor', POLYCOM)
  // The 168 Poly phones in the range are the range's, so the vendor rule adds the rest of them. The
  // three rules of the sample come first, with what they exclude.
  expect(rulePreviews(both).map(({ rule, removes }) => [ruleLabel(rule), removes])).toEqual([
    ...SAMPLE_PREVIEWS,
    ['Range 10.64.60.0/24', 232],
    ['MAC vendor Polycom', 4862],
  ])

  const withoutRange = removeExclusionRule(both, 'rule-4')
  expect(rulePreviews(withoutRange).map(({ removes }) => removes)).toEqual([38, 242, 64, 5030])
})

test('refuses a rule already in the list', () => {
  const s = addExclusionRule(addExclusionRule(discovered(), 'hostname', 'kiosk'), 'range', RANGE)
  const again = 'This rule is already in the list'

  expect(exclusionRuleProblem(s, 'hostname', 'kiosk')).toBe(again)
  expect(exclusionRuleProblem(s, 'hostname', '  KIOSK ')).toBe(again) // any case, any spaces
  expect(exclusionRuleProblem(s, 'range', ` ${RANGE} `)).toBe(again)
  expect(addExclusionRule(s, 'hostname', 'kiosk')).toBe(s)
  expect(addExclusionRule(s, 'hostname', ' Kiosk')).toBe(s)
  expect(addExclusionRule(s, 'range', RANGE)).toBe(s)
  expect(previewNewRule(s, 'hostname', 'KIOSK')).toBeNull()

  // The same text under another kind is another rule, and so is other text under the same kind.
  expect(exclusionRuleProblem(s, 'mac-vendor', 'kiosk')).toBeNull()
  expect(exclusionRuleProblem(s, 'hostname', 'kiosk1')).toBeNull()
  expect(exclusionRuleProblem(s, 'range', '10.64.61.0/24')).toBeNull()
  // A problem of its own comes before the one about a repeat.
  expect(exclusionRuleProblem(s, 'hostname', '   ')).toBe('Enter part of a hostname')
})

// The type says a kind is one of the three, but a picker can hand over whatever it was holding.
test.each<unknown>(['mac', 'Range', 'MAC-VENDOR', '', 'toString', '__proto__', undefined, null, 7])(
  'a rule of kind %j is refused, because the kind is none of the three',
  (kind) => {
    const unknown = kind as ExclusionRuleKind
    const s = addExclusionRule(discovered(), 'range', RANGE)

    // Whatever the value is, even none: the kind is what is wrong, so that is what is said.
    for (const value of ['Polycom', 'kiosk', RANGE, '', '  ']) {
      expect(exclusionRuleProblem(s, unknown, value)).toBe('Choose a rule type')
      expect(addExclusionRule(s, unknown, value)).toBe(s)
      expect(previewNewRule(s, unknown, value)).toBeNull()
    }

    // Nothing was added, so the previews, which would throw on a rule of that kind, still work.
    expect(rulePreviews(addExclusionRule(s, unknown, 'Polycom'))).toEqual(rulePreviews(s))
    expect(rulePreviews(s).map(({ removes }) => removes)).toEqual([38, 242, 64, 232])
  },
)

test('two ways of writing one range are one rule', () => {
  const again = 'This rule is already in the list'
  const s = addExclusionRule(discovered(), 'range', RANGE)

  // The host bits are dropped, so each of these is the same 256 addresses as 10.64.60.0/24.
  for (const value of ['10.64.60.9/24', '10.64.60.255/24', ' 10.64.60.77/24\n']) {
    expect(exclusionRuleProblem(s, 'range', value)).toBe(again)
    expect(addExclusionRule(s, 'range', value)).toBe(s)
    expect(previewNewRule(s, 'range', value)).toBeNull()
  }
  expect(ruleKey('range', '10.64.60.9/24')).toBe(ruleKey('range', RANGE))

  // One address is the /32 around it, and nothing else is.
  const one = addExclusionRule(discovered(), 'range', '10.10.24.164')
  expect(exclusionRuleProblem(one, 'range', '10.10.24.164/32')).toBe(again)
  expect(exclusionRuleProblem(one, 'range', '10.10.24.164/31')).toBeNull()

  // Other addresses are another rule, whether they sit inside the range, around it or beside it.
  expect(exclusionRuleProblem(s, 'range', '10.64.60.0/25')).toBeNull()
  expect(exclusionRuleProblem(s, 'range', '10.64.60.0/23')).toBeNull()
  expect(exclusionRuleProblem(s, 'range', '10.64.61.0/24')).toBeNull()
  // And so is the same text under another kind.
  expect(exclusionRuleProblem(s, 'hostname', RANGE)).toBeNull()
})

test('a range rule keeps its value as it was typed, whatever it is the same as', () => {
  const typed = addExclusionRule(discovered(), 'range', ' 10.64.60.9/24 ')
  const [added] = typed.review.rules.slice(3) // after the sample's three
  expect(added).toEqual({ id: 'rule-4', kind: 'range', value: '10.64.60.9/24' })
  expect(ruleLabel(added)).toBe('Range 10.64.60.9/24')

  // The rule is the range's, so the same range written another way is the rule already there.
  expect(exclusionRuleProblem(typed, 'range', RANGE)).toBe('This rule is already in the list')
  expect(rulePreviews(typed).map(({ removes }) => removes)).toEqual([38, 242, 64, 232])
})

test('lists MAC vendors with counts', () => {
  const choices = macVendorChoices(discovered())

  // One entry for each vendor, in alphabetical order.
  expect(choices.map(({ vendor }) => vendor)).toEqual([
    'American Power Conversion', 'Arista Networks', 'Aruba Networks', 'Axis Communications',
    'Cisco Systems', 'Cradlepoint', 'Eaton', 'Fortinet', 'Hewlett Packard', 'Juniper Networks',
    'Northlink Systems', 'Palo Alto Networks', 'Polycom', 'Raritan', 'Ruckus Wireless',
    'Server Technology', 'Vertiv', 'Voltrix Power', 'Zebra Technologies',
  ])
  expect(choices).toContainEqual({ vendor: 'Hewlett Packard', devices: 308 }) // 270 and the HQ's 38
  expect(choices).toContainEqual({ vendor: 'Axis Communications', devices: 242 })
  expect(choices).toContainEqual({ vendor: POLYCOM, devices: 5030 })
  expect(choices.reduce((sum, { devices }) => sum + devices, 0)).toBe(buildInventory().length)
})

test('rules apply to devices found later', () => {
  const early = addExclusionRule(midway(), 'hostname', 'kiosk')
  // None of the sample's three rules has found anything to exclude yet either: the printers, the
  // cameras and the lab come last.
  expect(rulePreviews(early)).toEqual([
    ...SAMPLE_EXCLUSION_RULES.map((rule) => ({ rule, removes: 0 })),
    { rule: { id: 'rule-4', kind: 'hostname', value: 'kiosk' }, removes: 0 },
  ])

  const later = skipDiscovery(early)
  expect(rulePreviews(later).map(({ removes }) => removes)).toEqual([38, 242, 64, 58])
})

test('a rule that is whole has no problem', () => {
  const s = discovered()
  expect(exclusionRuleProblem(s, 'range', RANGE)).toBeNull()
  expect(exclusionRuleProblem(s, 'range', '10.10.24.164')).toBeNull() // one address
  expect(exclusionRuleProblem(s, 'range', ` ${RANGE}\n`)).toBeNull()
  expect(exclusionRuleProblem(s, 'mac-vendor', POLYCOM)).toBeNull()
  expect(exclusionRuleProblem(s, 'hostname', '_printer')).toBeNull()
})

test.each([
  '', '   ', 'banana', '10.64.60.0/33', '10.64.60.0/7', '10.64.60.0/', '10.64.60', '10.64.60.256',
  '10.64.60.1-10.64.60.9', '10.64.60.0/24\n10.64.61.0/24', '10.64.60.0 / 24',
])('a range of %j is not one CIDR or IP address', (value) => {
  const s = discovered()
  expect(exclusionRuleProblem(s, 'range', value)).toBe('Enter a range like 10.64.60.0/24')
  expect(previewNewRule(s, 'range', value)).toBeNull()
  expect(addExclusionRule(s, 'range', value)).toBe(s)
})

test('adds a rule under the next id, with its value trimmed', () => {
  const base = discovered()
  const one = addExclusionRule(base, 'hostname', '  _Printer ')
  expect(one.review.rules).toEqual([
    ...SAMPLE_EXCLUSION_RULES, { id: 'rule-4', kind: 'hostname', value: '_Printer' },
  ])
  expect(one.review.nextRuleSeq).toBe(5)
  expect(base.review.rules).toEqual(SAMPLE_EXCLUSION_RULES) // the state it was given is left alone
  expect(base.review.nextRuleSeq).toBe(4)

  const two = addExclusionRule(one, 'range', ` ${RANGE} `)
  expect(two.review.rules.slice(3).map(({ id, value }) => [id, value])).toEqual([
    ['rule-4', '_Printer'],
    ['rule-5', RANGE],
  ])
  // Nothing else in the state is touched.
  expect({ ...two, review: { ...two.review, rules: base.review.rules, nextRuleSeq: 4 } }).toEqual(base)
})

test('removes a rule by its id, and an id is not used twice', () => {
  const base = discovered()
  const both = addExclusionRule(addExclusionRule(base, 'range', RANGE), 'mac-vendor', POLYCOM)

  const one = removeExclusionRule(both, 'rule-4')
  expect(one.review.rules).toEqual([...SAMPLE_EXCLUSION_RULES, { ...PHONES, id: 'rule-5' }])
  expect(both.review.rules).toHaveLength(5) // the state it was given is left alone
  expect(one.review.nextRuleSeq).toBe(6) // the counter does not move back

  const again = addExclusionRule(one, 'range', RANGE)
  expect(again.review.rules.slice(3).map(({ id }) => id)).toEqual(['rule-5', 'rule-6'])

  expect(removeExclusionRule(both, 'rule-9')).toBe(both)
  expect(removeExclusionRule(base, 'rule-4')).toBe(base)
})

test('the kinds of rule are range, MAC vendor and hostname', () => {
  expect(EXCLUSION_RULE_KINDS).toEqual(['range', 'mac-vendor', 'hostname'])
})

test('labels each kind of rule', () => {
  expect(ruleLabel(SUBNET)).toBe('Range 10.64.60.0/24')
  expect(ruleLabel(PHONES)).toBe('MAC vendor Polycom')
  expect(ruleLabel({ ...KIOSKS, value: '_printer' })).toBe('Hostname contains _printer')
})

test('names each kind of rule once, for the screen and for the labels', () => {
  expect(RULE_KIND_LABELS).toEqual({
    range: 'Range',
    'mac-vendor': 'MAC vendor',
    hostname: 'Hostname contains',
  })
  // A label is the name of the kind and then the value, so the two cannot drift apart.
  for (const kind of EXCLUSION_RULE_KINDS) {
    expect(ruleLabel({ id: 'rule-1', kind, value: 'x' })).toBe(`${RULE_KIND_LABELS[kind]} x`)
  }
})

test('a rule matches a device by range, MAC vendor or hostname', () => {
  const printer = device('dev-164') // NY-NYC-HQ01-PRN4, 10.10.24.164, an HP LaserJet
  const router = device('dev-1') // NY-NYC-HQ01-RTR1, 10.10.24.1, a Cisco ISR

  const range = (value: string): ExclusionRule => ({ ...SUBNET, value })
  expect(ruleMatches(range('10.10.24.0/24'), printer)).toBe(true)
  expect(ruleMatches(range('10.10.24.164'), printer)).toBe(true)
  expect(ruleMatches(range('10.10.24.164'), router)).toBe(false)
  expect(ruleMatches(range(RANGE), printer)).toBe(false)
  expect(ruleMatches(range('banana'), printer)).toBe(false) // no range, so it matches nothing

  const vendor = (value: string): ExclusionRule => ({ ...PHONES, value })
  expect(ruleMatches(vendor('Hewlett Packard'), printer)).toBe(true) // the block's owner, not "HP"
  expect(ruleMatches(vendor('hewlett packard'), printer)).toBe(true)
  expect(ruleMatches(vendor('HP'), printer)).toBe(false)
  expect(ruleMatches(vendor(POLYCOM), printer)).toBe(false)

  const host = (value: string): ExclusionRule => ({ ...KIOSKS, value })
  expect(ruleMatches(host('prn'), printer)).toBe(true) // contains, anywhere in the name
  expect(ruleMatches(host('PRN4'), printer)).toBe(true) // in any case
  expect(ruleMatches(host('hq01-rtr'), router)).toBe(true)
  expect(ruleMatches(host('prn'), router)).toBe(false)
})

test('a rule with nothing to look for matches nothing', () => {
  const printer = device('dev-164')
  expect(ruleMatches({ ...KIOSKS, value: '' }, printer)).toBe(false)
  expect(ruleMatches({ ...KIOSKS, value: '  ' }, printer)).toBe(false)
  expect(ruleMatches({ ...PHONES, value: '' }, printer)).toBe(false)
  expect(ruleMatches({ ...SUBNET, value: '' }, printer)).toBe(false)
})

test('the first rule that matches a device is the one that excludes it', () => {
  let s = addExclusionRule(discovered(), 'hostname', 'hq01')
  s = addExclusionRule(s, 'mac-vendor', 'Hewlett Packard')
  s = addExclusionRule(s, 'range', '10.10.24.0/24')
  const [hq, hp] = s.review.rules.slice(3) // after the sample's three, which match none of these
  const printer = device('dev-164') // all three rules match it
  const router = device('dev-1')
  const remote = device('dev-665') // TX-DAL-DC01-RTR25, 10.10.0.25: none of them matches

  expect(excludingRule(s, printer)).toBe(hq) // the first one is named
  expect(excludingRule(s, router)).toBe(hq)
  expect(excludingRule(removeExclusionRule(s, hq.id), printer)).toBe(hp)
  expect(excludingRule(s, remote)).toBeNull()
  expect(excludingRule(discovered(), printer)).toBeNull() // none of the sample's rules matches it
})

test('a device not found yet is judged by the rules all the same', () => {
  const s = addExclusionRule(midway(), 'range', RANGE)
  const store = device('dev-9639') // NV-LAS-STR212-RTR1, 10.64.60.1: a store, found last
  expect(foundDevices(s).some((d) => d.id === store.id)).toBe(false)

  expect(excludingRule(s, store)).toBe(s.review.rules[3]) // the range, after the sample's three
  expect(excludingRule(s, device('dev-1'))).toBeNull()
})

test('the previews add up to the devices the rules exclude', () => {
  const base = discovered()
  let s = addExclusionRule(base, 'range', RANGE)
  s = addExclusionRule(s, 'mac-vendor', POLYCOM)
  s = addExclusionRule(s, 'hostname', 'NV-') // the Nevada stores: some phones are in them already
  s = addExclusionRule(s, 'mac-vendor', 'Cisco Systems') // and some of the routers

  // The last two overlap the rules before them, so they add less than they match on their own.
  expect(rulePreviews(s).map(({ removes }) => removes)).toEqual([38, 242, 64, 232, 4862, 48, 663])
  expect(previewNewRule(base, 'hostname', 'NV-')).toBe(230)
  expect(previewNewRule(base, 'mac-vendor', 'Cisco Systems')).toBe(670)

  // The same count worked out device by device, with ruleMatches and no precomputing.
  const tally = s.review.rules.map(() => 0)
  for (const d of foundDevices(s)) {
    const first = s.review.rules.findIndex((rule) => ruleMatches(rule, d))
    if (first >= 0) tally[first]++
  }
  const previews = rulePreviews(s)
  expect(previews.map(({ removes }) => removes)).toEqual(tally)
  expect(previews.map(({ rule }) => rule)).toEqual(s.review.rules)

  const excluded = foundDevices(s).filter((d) => excludingRule(s, d) !== null).length
  expect(previews.reduce((sum, { removes }) => sum + removes, 0)).toBe(excluded)
  expect(excluded).toBe(344 + 232 + 4862 + 48 + 663)
})

test('a new rule is previewed by what it would add to the rules already there', () => {
  const s = addExclusionRule(discovered(), 'range', RANGE)
  expect(previewNewRule(s, 'mac-vendor', POLYCOM)).toBe(4862) // not 5,030
  expect(previewNewRule(s, 'range', '10.64.60.0/25')).toBe(0) // inside what the range removes
  expect(previewNewRule(s, 'range', '10.64.0.0/16')).toBeGreaterThan(0)

  // Once added, the rule shows the same number.
  const added = addExclusionRule(s, 'mac-vendor', POLYCOM)
  expect(rulePreviews(added)[4].removes).toBe(4862)
})

test('before discovery there is nothing to remove or to choose from', () => {
  const s = addExclusionRule(sampleReady(), 'range', RANGE)
  expect(s.review.rules).toHaveLength(4) // the sample's three, and the range
  expect(rulePreviews(s)).toEqual(s.review.rules.map((rule) => ({ rule, removes: 0 })))
  expect(previewNewRule(s, 'hostname', 'kiosk')).toBe(0)
  expect(macVendorChoices(s)).toEqual([])
  // The sample's rules have nothing to remove yet either.
  expect(rulePreviews(sampleReady()).map(({ removes }) => removes)).toEqual([0, 0, 0])
})

test('lists only the vendors of the devices found so far, whatever the rules are', () => {
  const s = midway()
  const counts = new Map<string, number>()
  for (const d of foundDevices(s)) counts.set(macVendorOf(d), (counts.get(macVendorOf(d)) ?? 0) + 1)
  const expected = [...counts]
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([vendor, devices]) => ({ vendor, devices }))

  const choices = macVendorChoices(s)
  expect(choices).toEqual(expected)
  expect(choices.length).toBeGreaterThan(1)

  // Rules take devices off the table, not out of the list of vendors to choose from.
  expect(macVendorChoices(addExclusionRule(s, 'mac-vendor', POLYCOM))).toEqual(choices)
})

test('the vendor list that comes back is a copy, so changing it changes no other', () => {
  const s = discovered()
  const before = macVendorChoices(s).map((choice) => ({ ...choice }))

  const list = macVendorChoices(s)
  list[0].devices = 0
  list.reverse()
  list.pop()

  expect(macVendorChoices(s)).toEqual(before)
})

test('matches the rules once for a state, not once for each call', () => {
  // A rule that counts how often its value is read: matching reads it, and so would a rule that
  // is matched again for every device on every call.
  let reads = 0
  const rule: ExclusionRule = {
    id: 'rule-1',
    kind: 'hostname',
    get value() {
      reads++
      return 'kiosk'
    },
  }
  const base = discovered()
  const review = { ...base.review, rules: [rule], nextRuleSeq: 2 }
  const s: NetworkAgentState = { ...base, review }

  // The kiosk store's 58 devices and its 2 cameras, which no Axis rule takes first here: this list
  // has the one rule in it.
  expect(rulePreviews(s)[0].removes).toBe(60)
  const readsToMatch = reads
  expect(readsToMatch).toBeGreaterThan(0)

  for (const d of foundDevices(s)) excludingRule(s, d)
  rulePreviews(s)
  rulePreviews(s)
  expect(reads).toBe(readsToMatch)
})

test('the sample rules exclude 344', () => {
  const s = discovered()
  expect(rulePreviews(s).map(({ rule, removes }) => [ruleLabel(rule), removes])).toEqual([
    ['Hostname contains printer', 38],
    ['MAC vendor Axis Communications', 242],
    ['Range 10.10.30.0/24', 64],
  ])
  expect(foundDevices(s)).toHaveLength(10214)
  // 38 + 242 + 64 are out, and the 9,870 the rest of the sample is built on are monitored.
  expect(monitoredLoads(s)).toHaveLength(9870)
  // They are the first 9,870 of the inventory. Compared one by one, so a failure does not print them all.
  const inventory = buildInventory()
  expect(monitoredLoads(s).every(({ device }, i) => device === inventory[i])).toBe(true)
  expect(collectorPlan(s)).toMatchObject({ devices: 9870 })
  // No rule takes a device another rule does, so each count is what the rule would take alone.
  const alone = (rule: ExclusionRule) => foundDevices(s).filter((d) => ruleMatches(rule, d)).length
  expect(s.review.rules.map(alone)).toEqual([38, 242, 64])
})

test('the sample rules come with ids and a counter past them', () => {
  const s = discovered()
  expect(s.review.rules).toEqual([
    { id: 'rule-1', kind: 'hostname', value: 'printer' },
    { id: 'rule-2', kind: 'mac-vendor', value: 'Axis Communications' },
    { id: 'rule-3', kind: 'range', value: '10.10.30.0/24' },
  ])
  expect(s.review.nextRuleSeq).toBe(4)
  expect(addExclusionRule(s, 'hostname', 'kiosk').review.rules.map(({ id }) => id)).toEqual(
    ['rule-1', 'rule-2', 'rule-3', 'rule-4'],
  )
})

test('without the rules every device found is monitored', () => {
  const taken = ['rule-1', 'rule-2', 'rule-3'].reduce(removeExclusionRule, discovered())
  expect(taken.review.rules).toEqual([])
  expect(foundDevices(taken)).toHaveLength(10214)
  expect(monitoredLoads(taken)).toHaveLength(10214)
  expect(collectorPlan(taken)).toMatchObject({ devices: 10214 })
  // The cameras are monitored, so their profile is in the Profiles table.
  const cameras = profileRows(taken).find(({ name }) => name === 'Axis network cameras')
  expect(cameras).toMatchObject({ id: 'axis-q-series', devices: 242, model: 'Q3536-LVE', metrics: 48 })
  expect(profileRows(taken)).toHaveLength(32)
  // With the rules the table is without it.
  expect(profileRows(discovered()).some(({ id }) => id === 'axis-q-series')).toBe(false)
  expect(profileRows(discovered())).toHaveLength(31)
})
