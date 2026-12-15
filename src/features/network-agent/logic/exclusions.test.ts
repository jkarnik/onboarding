import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import {
  LAB_TARGETS_TEXT, SAMPLE_EXCLUSION_RULES, SAMPLE_IP_EXCLUSION, SAMPLE_RULES,
} from '../data/sampleData'
import type { Cluster, ExclusionRule, ExclusionRuleKind, NetworkAgentState } from '../types'
import { clustersInForce } from './clusters'
import { deviceCounts } from './deviceRows'
import { devicesInRange, macVendorOf } from './devices'
import {
  advanceDiscovery, applyLiveMonitor, foundDevices, skipDiscovery, startDiscovery,
} from './discovery'
import {
  EXCLUSION_RULE_KINDS, RULE_KIND_LABELS, addExclusionRule, addSampleExclusionRules,
  alsoExcludedLine, excludeCounts,
  dontMonitor, excludeDevices, excludingRule, exclusionOf, exclusionRuleProblem, includeDevice,
  kindsMadeIn, macVendorChoices, monitoredPingResponders, moveToPingOnly, previewNewRule,
  removeExclusionRule, replaceExclusionRule, ruleKey, ruleLabel, ruleMatches, rulePreviews,
  rulePreviewsIn, ruleText, snmpAgain,
} from './exclusions'
import {
  changeCluster, connectInRegion, filledSample, liveOver, testCluster, withCluster, withoutRules,
} from './testStates'
import { buildInventory } from './inventory'
import { monitoredLoads } from './load'
import { FIX_LINES, fillSampleMonitor, startDiscoveryProblem } from './monitor'
import { collectorPlan } from './plan'
import { PING_RESPONDERS } from './pingResponders'
import { profileRows } from './profiles'
import { startSetup } from './setup'
import { inTargets, ipToNumber, parseTargets } from './targets'

// A demo in setup with the agent connected and the presenter's sample in step 2, with its three
// exclusion rules (filledSample adds step 4's two to the fill's IP exclusion): rule-1 to rule-3, so the
// rules these tests add are rule-4 and on.
const sampleReady = (): NetworkAgentState =>
  filledSample(connectInRegion(startSetup(initialState())))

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
  ['IP range 10.10.30.0/24', 64],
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
    ['IP range 10.64.60.0/24', 232],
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
  expect(ruleLabel(added)).toBe('IP range 10.64.60.9/24')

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

test('a rule is edited in place, under the same id', () => {
  const s = discovered()
  // The sample's range rule is the third. Edited, it is still the third and still rule-3, with its
  // value trimmed like an added rule's, and it counts what it removes now: nothing is found in
  // 10.10.31.0/24, so the 64 devices of the lab store are monitored again.
  const out = replaceExclusionRule(s, 'rule-3', 'range', ' 10.10.31.0/24 ')
  expect(out.review.rules).toEqual([
    SAMPLE_EXCLUSION_RULES[0], SAMPLE_EXCLUSION_RULES[1],
    { id: 'rule-3', kind: 'range', value: '10.10.31.0/24' },
  ])
  expect(out.review.nextRuleSeq).toBe(4) // the counter does not move
  expect(rulePreviews(out).map(({ removes }) => removes)).toEqual([38, 242, 0])
  expect(excludeCounts(out)).toEqual({ found: 10214, monitored: 9934, excluded: 280 })
  // The state it was given is left alone, and nothing but the rule is touched.
  expect(s.review.rules).toEqual(SAMPLE_EXCLUSION_RULES)
  expect({ ...out, review: { ...out.review, rules: s.review.rules } }).toEqual(s)
})

test('an edit can change the kind, and the rule keeps its place among the others', () => {
  const s = discovered()
  const out = replaceExclusionRule(s, 'rule-2', 'hostname', 'kiosk')

  expect(out.review.rules.map(({ id, kind, value }) => [id, kind, value])).toEqual([
    ['rule-1', 'hostname', 'printer'],
    ['rule-2', 'hostname', 'kiosk'],
    ['rule-3', 'range', '10.10.30.0/24'],
  ])
  // The rules it did not touch are the very rules they were.
  expect(out.review.rules[0]).toBe(s.review.rules[0])
  expect(out.review.rules[2]).toBe(s.review.rules[2])
  // The Axis cameras are monitored again, but the 2 with kiosk in their names: the Axis rule is gone,
  // so the kiosk rule has them as well as the 58 it had in the last place.
  expect(rulePreviews(out).map(({ removes }) => removes)).toEqual([38, 60, 64])
  expect(excludeCounts(out)).toEqual({ found: 10214, monitored: 10052, excluded: 162 })
})

test('the rule being edited is not the same rule as itself', () => {
  const s = discovered()
  // As a new rule the range is in the list already. Judged for rule-3 itself it is not, nor is
  // another way of writing it, but another rule's value still is.
  expect(exclusionRuleProblem(s, 'range', '10.10.30.0/24')).toBe('This rule is already in the list')
  expect(exclusionRuleProblem(s, 'range', '10.10.30.0/24', 'rule-3')).toBeNull()
  expect(exclusionRuleProblem(s, 'range', '10.10.30.9/24', 'rule-3')).toBeNull()
  expect(exclusionRuleProblem(s, 'hostname', ' PRINTER', 'rule-3')).toBe(
    'This rule is already in the list',
  )
  // The shape is judged all the same.
  expect(exclusionRuleProblem(s, 'range', 'banana', 'rule-3')).toBe(
    'Enter a range like 10.64.60.0/24',
  )

  // Writing the same range another way changes the text of the rule and not what it does.
  const rewritten = replaceExclusionRule(s, 'rule-3', 'range', '10.10.30.9/24')
  expect(rewritten.review.rules[2]).toEqual({ id: 'rule-3', kind: 'range', value: '10.10.30.9/24' })
  expect(excludeCounts(rewritten)).toEqual(excludeCounts(s))
})

test('an edit that is not allowed, or would change nothing, gives back the very state', () => {
  const s = discovered()
  // The rule as it is, with spaces around it: there is nothing to change.
  expect(replaceExclusionRule(s, 'rule-3', 'range', ' 10.10.30.0/24 ')).toBe(s)
  // An id that no rule has, one that was used and is gone, and one that is none.
  const gone = removeExclusionRule(s, 'rule-3')
  expect(replaceExclusionRule(s, 'rule-9', 'range', RANGE)).toBe(s)
  expect(replaceExclusionRule(gone, 'rule-3', 'range', RANGE)).toBe(gone)
  expect(replaceExclusionRule(s, '', 'range', RANGE)).toBe(s)
  // A value with a problem: not whole for its kind, or the value of another rule in the list.
  for (const [kind, value] of [
    ['range', 'banana'], ['range', ''], ['range', '10.64.60.1-10.64.60.9'], ['mac-vendor', '  '],
    ['hostname', ''], ['mac-vendor', 'axis communications'], ['hostname', ' PRINTER '],
  ] as const) {
    expect(replaceExclusionRule(s, 'rule-3', kind, value), `${kind} ${value}`).toBe(s)
  }
})

test.each<unknown>(['mac', 'Range', '', 'toString', undefined, null, 7])(
  'an edit to the kind %j, which is none, gives back the very state',
  (kind) => {
    const s = discovered()
    expect(replaceExclusionRule(s, 'rule-3', kind as ExclusionRuleKind, RANGE)).toBe(s)
  },
)

test('the kinds of rule are range, MAC vendor and hostname', () => {
  expect(EXCLUSION_RULE_KINDS).toEqual(['range', 'mac-vendor', 'hostname'])
})

test('labels each kind of rule', () => {
  expect(ruleLabel(SUBNET)).toBe('IP range 10.64.60.0/24')
  expect(ruleLabel(PHONES)).toBe('MAC vendor Polycom')
  expect(ruleLabel({ ...KIOSKS, value: '_printer' })).toBe('Hostname contains _printer')
})

test('names each kind of rule once, for the screen and for the labels', () => {
  expect(RULE_KIND_LABELS).toEqual({
    range: 'IP range',
    'mac-vendor': 'MAC vendor',
    hostname: 'Hostname contains',
  })
  // A label is the name of the kind and then the value, so the two cannot drift apart.
  for (const kind of EXCLUSION_RULE_KINDS) {
    expect(ruleLabel({ id: 'rule-1', kind, value: 'x' })).toBe(`${RULE_KIND_LABELS[kind]} x`)
  }
})

test("a rule's label and its text are one wording, the label with a capital first letter", () => {
  for (const kind of EXCLUSION_RULE_KINDS) {
    const text = ruleText({ id: 'rule-1', kind, value: 'x' })
    expect(ruleLabel({ id: 'rule-1', kind, value: 'x' })).toBe(text.charAt(0).toUpperCase() + text.slice(1))
  }
  // The words of the spec: "IP range", "MAC vendor" and "hostname contains".
  expect(ruleText(SUBNET)).toBe('IP range 10.64.60.0/24')
  expect(ruleText(PHONES)).toBe('MAC vendor Polycom')
  expect(ruleText(KIOSKS)).toBe(`hostname contains ${KIOSKS.value}`)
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

  for (const d of foundDevices(s)) {
    excludingRule(s, d)
    exclusionOf(s, d)
  }
  rulePreviews(s)
  rulePreviews(s)
  excludeCounts(s)
  expect(reads).toBe(readsToMatch)
})

test('the sample rules exclude 344', () => {
  const s = discovered()
  expect(rulePreviews(s).map(({ rule, removes }) => [ruleLabel(rule), removes])).toEqual([
    ['Hostname contains printer', 38],
    ['MAC vendor Axis Communications', 242],
    ['IP range 10.10.30.0/24', 64],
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
  expect(cameras).toMatchObject({ id: 'axis-q-series', type: 'standard', devices: 242, metrics: 48 })
  expect(profileRows(taken)).toHaveLength(32)
  // With the rules the table is without it.
  expect(profileRows(discovered()).some(({ id }) => id === 'axis-q-series')).toBe(false)
  expect(profileRows(discovered())).toHaveLength(31)
})

// Exclusions by the customer, and exceptions to the rules. A device is out because a rule excludes
// it ("rule"), because the customer excluded it themselves ("you"), or not at all. A device that a
// rule excludes can be included, which makes it an exception to the rules: the rule leaves it, and
// so does any rule added later.

// The HQ's printers, which the sample's first rule (hostname contains printer) excludes.
const printersOf = (s: NetworkAgentState) =>
  foundDevices(s).filter((d) => ruleMatches(SAMPLE_EXCLUSION_RULES[0], d))

// The ids of the first few devices that are monitored, which the sample's rules leave.
const monitoredIds = (s: NetworkAgentState, count: number): string[] =>
  monitoredLoads(s).slice(0, count).map(({ device }) => device.id)

// How many devices the profiles of the Profiles table say they monitor, all together.
const profileDevices = (s: NetworkAgentState): number =>
  profileRows(s).reduce((sum, { devices }) => sum + devices, 0)

// How many devices the last rule of the list removes, which is the rule added most lately.
const lastRemoves = (s: NetworkAgentState): number | undefined => {
  const previews = rulePreviews(s)
  return previews[previews.length - 1]?.removes
}

test('the sample excludes 344 and monitors 9,870', () => {
  expect(excludeCounts(discovered())).toEqual({ found: 10214, monitored: 9870, excluded: 344 })
})

test('counts the devices found so far, and none before discovery starts', () => {
  expect(excludeCounts(sampleReady())).toEqual({ found: 0, monitored: 0, excluded: 0 })

  // Midway the offices and data centers are found, not the stores, so none of the sample's rules
  // has anything to exclude yet.
  const early = midway()
  const found = foundDevices(early).length
  expect(found).toBeGreaterThan(0)
  expect(found).toBeLessThan(10214)
  expect(excludeCounts(early)).toEqual({ found, monitored: found, excluded: 0 })
})

test('excluding devices takes them out of the plan', () => {
  const s = discovered()
  const five = monitoredIds(s, 5)
  const out = excludeDevices(s, five)

  expect(out.review.excluded).toEqual([...five].sort())
  expect(out.review.included).toEqual([])
  expect(collectorPlan(s)).toMatchObject({ devices: 9870 })
  expect(collectorPlan(out)).toMatchObject({ devices: 9865 })
  expect(monitoredLoads(out)).toHaveLength(9865)
  expect(excludeCounts(out)).toEqual({ found: 10214, monitored: 9865, excluded: 349 })
  for (const id of five) expect(exclusionOf(out, device(id))).toEqual({ kind: 'you' })
  // They are out of the profiles too, and the rules' counts are as they were: no rule has them.
  expect(profileDevices(s)).toBe(9870)
  expect(profileDevices(out)).toBe(9865)
  expect(rulePreviews(out).map(({ removes }) => removes)).toEqual([38, 242, 64])
  // The state it was given is left alone.
  expect(s.review.excluded).toEqual([])
})

test('including a rule-excluded device makes it an exception', () => {
  const s = discovered()
  const printers = printersOf(s)
  expect(printers).toHaveLength(38)
  const [printer, other] = printers
  expect(exclusionOf(s, printer)).toEqual({ kind: 'rule', rule: SAMPLE_EXCLUSION_RULES[0] })

  const out = includeDevice(s, printer.id)
  expect(out.review.included).toEqual([printer.id])
  expect(out.review.excluded).toEqual([])
  expect(exclusionOf(out, printer)).toEqual({ kind: 'monitored' })
  expect(excludingRule(out, printer)).toBeNull()
  // The printer rule leaves it out of its count; the other two rules, and the other printers, stay.
  expect(rulePreviews(out).map(({ removes }) => removes)).toEqual([37, 242, 64])
  expect(exclusionOf(out, other)).toEqual({ kind: 'rule', rule: SAMPLE_EXCLUSION_RULES[0] })
  expect(excludeCounts(out)).toEqual({ found: 10214, monitored: 9871, excluded: 343 })
  expect(collectorPlan(out)).toMatchObject({ devices: 9871 })
  expect(monitoredLoads(out).map(({ device: d }) => d.id)).toContain(printer.id)
  expect(profileDevices(out)).toBe(9871)
})

test('including a device you excluded takes it back', () => {
  const s = discovered()
  const [id] = monitoredIds(s, 1)
  const gone = excludeDevices(s, [id])
  expect(exclusionOf(gone, device(id))).toEqual({ kind: 'you' })
  expect(excludeCounts(gone)).toEqual({ found: 10214, monitored: 9869, excluded: 345 })

  // No rule takes it, so there is no exception to make, and the review is as it was.
  const back = includeDevice(gone, id)
  expect(exclusionOf(back, device(id))).toEqual({ kind: 'monitored' })
  expect(back.review).toEqual(s.review)
  expect(excludeCounts(back)).toEqual({ found: 10214, monitored: 9870, excluded: 344 })
})

test('including a device you excluded that a rule also excludes makes it an exception', () => {
  const s = discovered()
  const [printer] = printersOf(s)
  // The rule excludes it already, and excluding it by hand makes it yours: the rule's count loses
  // it.
  const yours = excludeDevices(s, [printer.id])
  expect(exclusionOf(yours, printer)).toEqual({ kind: 'you' })
  expect(rulePreviews(yours).map(({ removes }) => removes)).toEqual([37, 242, 64])
  expect(excludeCounts(yours)).toEqual({ found: 10214, monitored: 9870, excluded: 344 })

  const back = includeDevice(yours, printer.id)
  expect(back.review).toMatchObject({ excluded: [], included: [printer.id] })
  expect(exclusionOf(back, printer)).toEqual({ kind: 'monitored' })
})

test('excluding an exception makes it excluded by you', () => {
  const s = discovered()
  const [printer] = printersOf(s)
  const exception = includeDevice(s, printer.id)
  expect(exclusionOf(exception, printer)).toEqual({ kind: 'monitored' })

  const out = excludeDevices(exception, [printer.id])
  expect(out.review).toMatchObject({ excluded: [printer.id], included: [] })
  expect(exclusionOf(out, printer)).toEqual({ kind: 'you' })
  expect(excludingRule(out, printer)).toBeNull()
  // 344 are out again, but the rule counts 37 of them: this one is yours.
  expect(excludeCounts(out)).toEqual({ found: 10214, monitored: 9870, excluded: 344 })
  expect(rulePreviews(out).map(({ removes }) => removes)).toEqual([37, 242, 64])
})

// The count line and the table must agree: the devices that exclusionOf says are out, one by one, are
// the devices excludeCounts says are out, in a state with all three ways of being out or in at once.
test('the excluded count is the devices exclusionOf says are not monitored', () => {
  const d = discovered()
  const [exception, yoursToo] = printersOf(d)
  const [plain, other] = monitoredIds(d, 2)
  // One printer is an exception, another is excluded by hand though its rule has it too, and two
  // devices no rule has are excluded by hand.
  const base = includeDevice(d, exception.id)
  const s = excludeDevices(base, [yoursToo.id, plain, other])

  const kinds = foundDevices(s).map((device) => exclusionOf(s, device).kind)
  const tally = (kind: string) => kinds.filter((k) => k === kind).length
  expect(kinds.filter((kind) => kind !== 'monitored')).toHaveLength(excludeCounts(s).excluded)
  expect(excludeCounts(s)).toEqual({ found: 10214, monitored: 9869, excluded: 345 })
  expect([tally('rule'), tally('you'), tally('monitored')]).toEqual([342, 3, 9869])
  // The rules' own counts leave out the exception and the two printers that are no longer theirs.
  expect(rulePreviews(s).map(({ removes }) => removes)).toEqual([36, 242, 64])
})

test('ruleText reads the three kinds', () => {
  expect(SAMPLE_EXCLUSION_RULES.map(ruleText)).toEqual([
    'hostname contains printer', 'MAC vendor Axis Communications', 'IP range 10.10.30.0/24',
  ])
  // The value is as the customer typed it, in any case.
  expect(ruleText({ id: 'rule-9', kind: 'hostname', value: '_Printer' })).toBe(
    'hostname contains _Printer',
  )
})

test('an exception stays one when its rule is removed and added again', () => {
  const s = discovered()
  const [printer] = printersOf(s)
  const exception = includeDevice(s, printer.id)

  const without = removeExclusionRule(exception, 'rule-1')
  expect(exclusionOf(without, printer)).toEqual({ kind: 'monitored' })
  expect(without.review.included).toEqual([printer.id]) // not forgotten with the rule

  // The rule is back, as the last one now, and counts the other 37 printers.
  const again = addExclusionRule(without, 'hostname', 'printer')
  expect(exclusionOf(again, printer)).toEqual({ kind: 'monitored' })
  expect(rulePreviews(again).map(({ removes }) => removes)).toEqual([242, 64, 37])
  expect(excludeCounts(again)).toEqual({ found: 10214, monitored: 9871, excluded: 343 })
})

test('an edited rule leaves the exceptions and the devices you excluded, as every rule does', () => {
  const s = discovered()
  const [exception, yours] = printersOf(s)
  const decided = excludeDevices(includeDevice(s, exception.id), [yours.id])

  // The range rule is made the address of the exception, then that of the device excluded by hand.
  // Neither is counted by it, as with a rule added new, and neither choice is forgotten.
  const onException = replaceExclusionRule(decided, 'rule-3', 'range', exception.ip)
  expect(rulePreviews(onException)[2].removes).toBe(0)
  expect(exclusionOf(onException, exception)).toEqual({ kind: 'monitored' })
  const onYours = replaceExclusionRule(decided, 'rule-3', 'range', yours.ip)
  expect(rulePreviews(onYours)[2].removes).toBe(0)
  expect(exclusionOf(onYours, yours)).toEqual({ kind: 'you' })
  for (const out of [onException, onYours]) {
    expect(out.review).toMatchObject({ included: [exception.id], excluded: [yours.id] })
  }
})

test('344 excluded, then Include on 10, monitors 9,880 and plans for them', () => {
  const s = discovered()
  const ten = printersOf(s).slice(0, 10).map(({ id }) => id)
  const out = ten.reduce(includeDevice, s)

  expect(out.review.included).toEqual([...ten].sort())
  expect(excludeCounts(out)).toEqual({ found: 10214, monitored: 9880, excluded: 334 })
  expect(rulePreviews(out).map(({ removes }) => removes)).toEqual([28, 242, 64])
  expect(collectorPlan(out)).toMatchObject({ devices: 9880 })
  expect(profileDevices(out)).toBe(9880)
})

test('a new rule leaves out the exceptions and the devices you excluded', () => {
  const s = discovered()
  // The range holds 232 monitored devices, and 8 cameras that the sample's rules have excluded.
  const members = (devicesInRange(s, RANGE) ?? []).filter(
    (id) => exclusionOf(s, device(id)).kind === 'monitored',
  )
  expect(members).toHaveLength(232)
  expect(previewNewRule(s, 'range', RANGE)).toBe(232)

  // Two of them excluded by hand are out already, so the rule would add 230.
  const yours = excludeDevices(s, members.slice(0, 2))
  expect(previewNewRule(yours, 'range', RANGE)).toBe(230)
  expect(lastRemoves(addExclusionRule(yours, 'range', RANGE))).toBe(230)

  // An exception is left by every rule, one added later too: a rule on a printer's own address
  // would take nothing.
  const [printer] = printersOf(s)
  const exception = includeDevice(s, printer.id)
  expect(previewNewRule(exception, 'range', printer.ip)).toBe(0)
  const added = addExclusionRule(exception, 'range', printer.ip)
  expect(lastRemoves(added)).toBe(0)
  expect(exclusionOf(added, printer)).toEqual({ kind: 'monitored' })
})

test('ids that are not devices found are ignored, and nothing changes the very state', () => {
  const s = midway()
  const found = new Set(foundDevices(s).map((d) => d.id))
  const notYet = buildInventory().find((d) => !found.has(d.id))
  if (notYet === undefined) throw new Error('Every device has been found midway')

  for (const id of ['dev-99999', 'x', '', 'constructor', '__proto__', notYet.id]) {
    expect(excludeDevices(s, [id])).toBe(s)
    expect(includeDevice(s, id)).toBe(s)
  }
  expect(excludeDevices(s, [])).toBe(s)

  // The ones that are found are excluded, and the others in the same call are left out.
  const two = excludeDevices(s, ['dev-99999', 'dev-2', notYet.id, 'dev-1', 'x'])
  expect(two.review.excluded).toEqual(['dev-1', 'dev-2'])
  expect(excludeDevices(two, ['dev-2', 'dev-1'])).toBe(two) // already excluded
  expect(includeDevice(s, 'dev-1')).toBe(s) // monitored, and no rule matches it: nothing to include
})

test('a device not found yet is excluded by a rule that matches it, but not by you', () => {
  const s = addExclusionRule(midway(), 'hostname', 'kiosk')
  const found = new Set(foundDevices(s).map((d) => d.id))
  const [kiosk] = buildInventory().filter(
    (d) => d.hostname.toLowerCase().includes('kiosk') && !found.has(d.id),
  )
  expect(exclusionOf(s, kiosk)).toEqual({ kind: 'rule', rule: s.review.rules[3] })
  expect(excludeDevices(s, [kiosk.id])).toBe(s)
  expect(includeDevice(s, kiosk.id)).toBe(s)
})

test('keeps the excluded and the included devices sorted as text, each once', () => {
  const s = discovered()
  const first = excludeDevices(s, ['dev-10', 'dev-2', 'dev-1', 'dev-10'])
  const out = excludeDevices(first, ['dev-3', 'dev-1'])
  expect(out.review.excluded).toEqual(['dev-1', 'dev-10', 'dev-2', 'dev-3'])

  const ids = printersOf(s).map(({ id }) => id)
  const included = ids.slice(0, 4).reverse().reduce(includeDevice, s)
  expect(included.review.included).toEqual(ids.slice(0, 4).sort())
  expect(includeDevice(included, ids[0])).toBe(included) // already an exception
})

test('an id in both lists is an exception, because the exceptions are asked first', () => {
  const s = discovered()
  const [printer] = printersOf(s)
  const both: NetworkAgentState = {
    ...s, review: { ...s.review, excluded: [printer.id], included: [printer.id] },
  }

  expect(exclusionOf(both, printer)).toEqual({ kind: 'monitored' })
  expect(excludeCounts(both)).toEqual({ found: 10214, monitored: 9871, excluded: 343 })
})

// Only a rule, an exclusion by the customer or an exception takes a device out of monitoring: a device
// has no setting of its own that could leave it out too. So the count of devices monitored is the
// number of devices that are monitored, which the loads and the counts of the table of devices see.
test('the count of devices monitored is the number that are monitored', () => {
  const found = discovered()
  expect(excludeCounts(found).monitored).toBe(9870)

  // Two devices excluded by the customer, a printer the sample's rule excludes made an exception,
  // and a range for a store.
  const [printer] = printersOf(found)
  let s = excludeDevices(found, ['dev-1', 'dev-2'])
  s = includeDevice(s, printer.id)
  s = addExclusionRule(s, 'range', '10.64.60.0/24')

  const { monitored, excluded } = excludeCounts(s)
  expect(monitored).toBe(9870 - 2 + 1 - 232)
  expect(excluded).toBe(10214 - monitored)
  expect(monitoredLoads(s)).toHaveLength(monitored)
  const counts = deviceCounts(s)
  expect(counts.snmp + counts.ping).toBe(monitored)
  expect(counts.excluded).toBe(excluded)
})

// One list of rules, two steps: an IP exclusion (a range rule) is made in step 2, and the rules by
// MAC vendor or hostname in step 4. Each step reads its own kinds out of the one list.
test('each kind of rule is made in one step: ranges in step 2, MAC vendors and hostnames in step 4', () => {
  expect(kindsMadeIn('monitor')).toEqual(['range'])
  expect(kindsMadeIn('exclude')).toEqual(['mac-vendor', 'hostname'])
})

test("each step's previews are its own rules, in the list's order, with the one list's counts", () => {
  const s = discovered()
  const labelled = (step: 'monitor' | 'exclude') =>
    rulePreviewsIn(s, step).map(({ rule, removes }) => [ruleLabel(rule), removes])

  expect(labelled('monitor')).toEqual([['IP range 10.10.30.0/24', 64]])
  expect(labelled('exclude')).toEqual([
    ['Hostname contains printer', 38],
    ['MAC vendor Axis Communications', 242],
  ])
})

test("step 4's line counts step 2's IP exclusions and names them", () => {
  const found = discovered()
  expect(alsoExcludedLine(found)).toBe('Also excluded: 64 devices in 10.10.30.0/24, set in step 2.')

  // The 8 cameras of 10.64.60.0/24 are Axis's, which the rule before it already excludes.
  const two = addExclusionRule(found, 'range', '10.64.60.0/24')
  expect(alsoExcludedLine(two)).toBe(
    'Also excluded: 296 devices in 10.10.30.0/24 and 10.64.60.0/24, set in step 2.',
  )
  const three = addExclusionRule(two, 'range', '10.99.0.0/24')
  expect(alsoExcludedLine(three)).toBe(
    'Also excluded: 296 devices in 10.10.30.0/24, 10.64.60.0/24 and 10.99.0.0/24, set in step 2.',
  )

  const one = addExclusionRule(withoutRules(found), 'range', '10.10.30.5')
  expect(alsoExcludedLine(one)).toBe('Also excluded: 1 device in 10.10.30.5, set in step 2.')
})

test('before discovery is done the line has no count, and with no IP exclusion there is no line', () => {
  expect(alsoExcludedLine(sampleReady())).toBe(
    'Also excluded: devices in 10.10.30.0/24, set in step 2.',
  )

  expect(alsoExcludedLine(withoutRules(discovered()))).toBeNull()
  const hostnameOnly = addExclusionRule(withoutRules(discovered()), 'hostname', 'printer')
  expect(alsoExcludedLine(hostnameOnly)).toBeNull()
})

// filledSample (logic/testStates.ts) is the sample as a save from before 2026-11-30 holds it: the fill,
// which then set only step 2's IP exclusion, with the setup's own clusters and traps off, then the
// sample's three rules and a rule counter past them. It holds whatever the fill sets of the three, so
// the tests that build the sample need no change when the fill sets more or less of them.
test("filledSample is the fill with the sample's three exclusions, and a reducer", () => {
  const fresh = connectInRegion(startSetup(initialState()))
  const filled = filledSample(fresh)

  // A new setup gets the fill's step 2, with traps off as they were, and the three rules, copies, at a
  // counter past them.
  expect(filled.monitor).toEqual({ ...fillSampleMonitor(fresh).monitor, traps: false })
  expect(filled.review.rules).toEqual(SAMPLE_EXCLUSION_RULES)
  expect(filled.review.rules[0]).not.toBe(SAMPLE_EXCLUSION_RULES[0])
  expect(filled.review.rules[2]).not.toBe(SAMPLE_EXCLUSION_RULES[2])
  expect(filled.review.nextRuleSeq).toBe(4)
  // Nothing else of the state moves.
  const { rules, nextRuleSeq } = fresh.review
  expect({ ...filled, monitor: fresh.monitor, review: { ...filled.review, rules, nextRuleSeq } })
    .toEqual(fresh)

  // The counter never moves back.
  const further = { ...fresh, review: { ...fresh.review, nextRuleSeq: 9 } }
  expect(filledSample(further).review.nextRuleSeq).toBeGreaterThanOrEqual(9)

  // Applied twice it is the very state, and a demo that is not in setup comes back as it is.
  expect(filledSample(filled)).toBe(filled)
  const live = { ...filled, status: 'live' as const }
  expect(filledSample(live)).toBe(live)
  const empty = initialState()
  expect(filledSample(empty)).toBe(empty)

  // The Lab's sample, for a second setup, is the fill's own: the Lab has no rule of the sample's.
  const second = { ...fresh, id: 'setup-2' }
  const lab = filledSample(second)
  expect(lab).toEqual(fillSampleMonitor(second))
  expect(lab.monitor.targetsText).toBe(LAB_TARGETS_TEXT)
  expect(lab.review.rules).toEqual([])
})

// "Add Acme Retail's exclusion rules", the button of step 4's Demo control: the fill sets step 2's IP
// exclusion, and this adds the two rules of step 4 that the sample goes with.
test("Add Acme Retail's exclusion rules is offered in step 4 during setup and adds the two rules once", () => {
  // The fill alone, and discovery to its end: rule-1 is the IP exclusion, and the printers and the
  // cameras are monitored until step 4's rules take them out.
  const found = skipDiscovery(startDiscovery(fillSampleMonitor(connectInRegion(startSetup(initialState())))))
  const at = (step: NetworkAgentState['currentStep']): NetworkAgentState => ({ ...found, currentStep: step })

  // Step 4 is not reachable yet at Discover: the very state.
  const early = at('discover')
  expect(addSampleExclusionRules(early)).toBe(early)

  // At step 4 the two rules go in after rule-1, under the next ids, and the counts are the sample's.
  const atStep4 = at('exclude')
  const added = addSampleExclusionRules(atStep4)
  expect(added.review.rules).toEqual([
    { id: 'rule-1', kind: 'range', value: '10.10.30.0/24' },
    { id: 'rule-2', kind: 'hostname', value: 'printer' },
    { id: 'rule-3', kind: 'mac-vendor', value: 'Axis Communications' },
  ])
  expect(added.review.nextRuleSeq).toBe(4)
  expect(excludeCounts(added)).toEqual({ found: 10214, monitored: 9870, excluded: 344 })
  expect(rulePreviews(added).map(({ removes }) => removes)).toEqual([64, 38, 242])
  expect(atStep4.review.rules).toHaveLength(1) // the state that went in is not changed
  // Only the review slice moves.
  expect({ ...added, review: atStep4.review }).toEqual(atStep4)

  // A step past step 4 can still open it, so it adds there too.
  expect(addSampleExclusionRules(at('review')).review.rules).toEqual(added.review.rules)

  // Again, there is nothing to add: the very state.
  expect(addSampleExclusionRules(added)).toBe(added)

  // A hostname rule typed first is the same rule in any case, so only the Axis rule is added.
  const typed = addExclusionRule(atStep4, 'hostname', 'PRINTER')
  const rest = addSampleExclusionRules(typed)
  expect(rest.review.rules).toEqual([
    { id: 'rule-1', kind: 'range', value: '10.10.30.0/24' },
    { id: 'rule-2', kind: 'hostname', value: 'PRINTER' },
    { id: 'rule-3', kind: 'mac-vendor', value: 'Axis Communications' },
  ])
  expect(rest.review.nextRuleSeq).toBe(4)

  // Live, and not started, it is not offered: the very state.
  const live: NetworkAgentState = { ...atStep4, status: 'live' }
  expect(addSampleExclusionRules(live)).toBe(live)
  const empty = initialState()
  expect(addSampleExclusionRules(empty)).toBe(empty)
})

test("the sample's three rules are built from its IP exclusion and its two step 4 rules", () => {
  expect(SAMPLE_IP_EXCLUSION).toBe('10.10.30.0/24')
  expect(SAMPLE_RULES).toEqual([
    { kind: 'hostname', value: 'printer' },
    { kind: 'mac-vendor', value: 'Axis Communications' },
  ])
  // The three a save from before 2026-11-30 holds, so they cannot drift from the two.
  expect(SAMPLE_EXCLUSION_RULES).toEqual([
    { id: 'rule-1', kind: 'hostname', value: 'printer' },
    { id: 'rule-2', kind: 'mac-vendor', value: 'Axis Communications' },
    { id: 'rule-3', kind: 'range', value: SAMPLE_IP_EXCLUSION },
  ])
})

// A cluster's own IP exclusions (Task 3b), over the fill with only step 2's IP exclusion 10.10.30.0/24.
const filledMonitor = (): NetworkAgentState => fillSampleMonitor(startSetup(initialState()))
const dataCenter = (excludeText = '10.10.19.0/27'): Cluster =>
  testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21', { excludeText })
const discoveredWith = (c: Cluster): NetworkAgentState =>
  skipDiscovery(startDiscovery(withCluster(filledMonitor(), c)))
const pdu = () => {
  const found = buildInventory().find((d) => d.hostname === 'NJ-SEC-DC02-PDU278')
  if (found === undefined) throw new Error('The inventory has no NJ-SEC-DC02-PDU278')
  return found
}

test("a cluster's IP exclusions take its devices out, and step 4's line counts them", () => {
  const s = discoveredWith(dataCenter())
  expect(exclusionOf(s, pdu())).toEqual({
    kind: 'cluster', cluster: clustersInForce(s)[0], entry: '10.10.19.0/27',
  })
  expect(excludeCounts(s)).toEqual({ found: 10214, monitored: 10214 - 96, excluded: 96 })
  expect(alsoExcludedLine(s)).toBe(
    "Also excluded: 96 devices in 10.10.30.0/24 and Data center's 10.10.19.0/27, set in step 2.",
  )
  expect(alsoExcludedLine(withCluster(filledMonitor(), dataCenter()))).toBe(
    "Also excluded: devices in 10.10.30.0/24 and Data center's 10.10.19.0/27, set in step 2.",
  )
})

test("they cover only the cluster's ranges", () => {
  const s = discoveredWith(dataCenter('10.64.1.0/24'))
  expect(excludeCounts(s).excluded).toBe(64)
  expect(alsoExcludedLine(s)).toBe(
    "Also excluded: 64 devices in 10.10.30.0/24 and Data center's 10.64.1.0/24, set in step 2.",
  )
})

test('Include makes an exception of a device its cluster takes', () => {
  const s = includeDevice(discoveredWith(dataCenter()), pdu().id)
  expect([exclusionOf(s, pdu()).kind, s.review.included.includes(pdu().id)]).toEqual(['monitored', true])
  expect(excludeCounts(s).excluded).toBe(64 + 31)
})

test("after the first discovery, a cluster's exclusions apply once step 2 is saved", () => {
  const edited = changeCluster(discoveredWith(dataCenter('')), 'data-center', {
    excludeText: '10.10.19.0/27',
  })
  expect(exclusionOf(edited, pdu()).kind).toBe('monitored')
  expect(exclusionOf(applyLiveMonitor(edited), pdu()).kind).toBe('cluster')
})

test("a cluster's lines come before the rules, and the line under the rules names both", () => {
  // The cluster's ranges hold step 2's 10.10.30.0/24, and it excludes the same addresses.
  const wide = testCluster('hq', 'Headquarters', '10.10.0.0/16', { excludeText: '10.10.30.0/24' })
  const s = skipDiscovery(startDiscovery(withCluster(filledMonitor(), wide)))
  const [taken] = devicesInRange(s, '10.10.30.0/24') ?? []
  // The 64 devices are the cluster's, not the range rule's, which counts none of them.
  expect(exclusionOf(s, device(taken)).kind).toBe('cluster')
  expect(rulePreviews(s).map(({ removes }) => removes)).toEqual([0])
  expect(excludeCounts(s).excluded).toBe(64)
  expect(alsoExcludedLine(s)).toBe(
    "Also excluded: 64 devices in 10.10.30.0/24 and Headquarters' 10.10.30.0/24, set in step 2.",
  )
})

test("rulePreviews gives a cluster's devices to no rule, and a new rule's preview is what its row says", () => {
  const s = discoveredWith(dataCenter())
  expect(rulePreviews(s).reduce((sum, { removes }) => sum + removes, 0)).toBe(64)
  // The hostname rule would match the device its cluster takes already, so it leaves that one out.
  const open = skipDiscovery(startDiscovery(withCluster(filledMonitor(), dataCenter(''))))
  const before = previewNewRule(open, 'hostname', 'PDU278')
  expect(before).toBeGreaterThan(0)
  const preview = previewNewRule(s, 'hostname', 'PDU278')
  expect(preview).toBe(before! - 1)

  // Once it is added its row says what the preview said, since a cluster's lines are asked before the
  // rules and the rule never takes or counts a device they took. The device keeps its cluster's words, and
  // nothing the cluster took moves: the devices excluded grow by what the rule removes.
  const added = addExclusionRule(s, 'hostname', 'PDU278')
  expect(lastRemoves(added)).toBe(preview)
  expect(exclusionOf(added, pdu()).kind).toBe('cluster')
  expect(excludeCounts(added).excluded).toBe(excludeCounts(s).excluded + preview!)
  expect(alsoExcludedLine(added)).toBe(alsoExcludedLine(s))
})

test("a device the customer excluded stays the customer's, and Include takes both back", () => {
  const taken = excludeDevices(discoveredWith(dataCenter()), [pdu().id])
  expect(exclusionOf(taken, pdu())).toEqual({ kind: 'you' })
  expect(excludeCounts(taken).excluded).toBe(96)
  const back = includeDevice(taken, pdu().id)
  expect(exclusionOf(back, pdu()).kind).toBe('monitored')
  expect(back.review.excluded).not.toContain(pdu().id)
  expect(excludeCounts(back).excluded).toBe(95)
})

test("a setup whose only exclusion is a cluster's has the line, with every cluster's lines in order", () => {
  const west = testCluster('west', 'West stores', '10.64.0.0/16', {
    excludeText: '10.64.60.0/24\nnot a range\n10.64.61.5',
  })
  const base = withoutRules(withCluster(withCluster(startSetup(initialState()), dataCenter()), west))
  expect(alsoExcludedLine(base)).toBe(
    "Also excluded: devices in Data center's 10.10.19.0/27, West stores' 10.64.60.0/24 and West stores' 10.64.61.5, set in step 2.",
  )
  // Start discovery is held back while a line is unreadable (03's "Fix the lines marked in red"), so the
  // discovery runs once West's line is fixed; the line is skipped above and in the count below.
  expect(startDiscoveryProblem(fillSampleMonitor(base))).toBe(FIX_LINES)
  const fixed = changeCluster(base, 'west', { excludeText: '10.64.60.0/24\n10.64.61.5' })
  const s = skipDiscovery(startDiscovery(fillSampleMonitor(fixed)))
  const inWest = devicesInRange(s, '10.64.60.0/24') ?? []
  const removed = 32 + 64 + inWest.length + (devicesInRange(s, '10.64.61.5') ?? []).length
  expect(excludeCounts(s).excluded).toBe(removed)
  expect(alsoExcludedLine(s)).toBe(
    `Also excluded: ${removed} devices in 10.10.30.0/24, Data center's 10.10.19.0/27, West stores' 10.64.60.0/24 and West stores' 10.64.61.5, set in step 2.`,
  )
  expect(alsoExcludedLine(withoutRules(withCluster(startSetup(initialState()), dataCenter('')))))
    .toBeNull()
})

test('moving to ping only and back', () => {
  const s = moveToPingOnly(initialState(), ['dev-1', 'dev-1', 'dev-10229'])
  expect(s.review.pingOnly).toEqual(['dev-1', 'dev-10229'])
  expect(snmpAgain(s, 'dev-1').review.pingOnly).toEqual(['dev-10229'])
})

test('moving to ping only keeps the order chosen, passes over ids that are no device, adds each once', () => {
  const first = moveToPingOnly(initialState(), ['dev-5', 'dev-3'])
  expect(first.review.pingOnly).toEqual(['dev-5', 'dev-3'])
  // dev-5 is there already, dev-9999999 and "banana" are no device of the inventory or the responders.
  const next = moveToPingOnly(first, ['dev-5', 'dev-9999999', 'banana', 'dev-4'])
  expect(next.review.pingOnly).toEqual(['dev-5', 'dev-3', 'dev-4'])
  // A device the scheduled discovery found can be moved too.
  expect(moveToPingOnly(initialState(), ['dev-10215']).review.pingOnly).toEqual(['dev-10215'])
})

test('moving to ping only and back give the very state when nothing would change', () => {
  const s = moveToPingOnly(initialState(), ['dev-1'])
  expect(moveToPingOnly(s, ['dev-1'])).toBe(s)
  expect(moveToPingOnly(s, [])).toBe(s)
  expect(moveToPingOnly(s, ['banana'])).toBe(s)
  expect(snmpAgain(s, 'dev-2')).toBe(s)
  expect(snmpAgain(snmpAgain(s, 'dev-1'), 'dev-1')).toEqual(initialState())
})

test("Don't monitor takes a device that answers only ping out of ping only, and passes over any other", () => {
  const s = moveToPingOnly(initialState(), ['dev-10229', 'dev-10230', 'dev-1'])
  expect(dontMonitor(s, 'dev-10229').review.pingOnly).toEqual(['dev-10230', 'dev-1'])
  // The id was not chosen, or is no device: the very state comes back.
  expect(dontMonitor(s, 'dev-10231')).toBe(s)
  expect(dontMonitor(s, 'banana')).toBe(s)
  // Chosen again, it goes to the end of the order chosen.
  expect(moveToPingOnly(dontMonitor(s, 'dev-10229'), ['dev-10229']).review.pingOnly)
    .toEqual(['dev-10230', 'dev-1', 'dev-10229'])
})

// A device that answers only ping, inside the data center's 10.10.0.0/20.
const inDc = () =>
  PING_RESPONDERS.find((r) => inTargets(parseTargets('10.10.0.0/20').entries, ipToNumber(r.ip)!))!

test('the devices that answer only ping a setup monitors are the chosen ones no exclusion takes', () => {
  const s = moveToPingOnly(liveOver(), [inDc().id])
  expect(monitoredPingResponders(s).map((r) => r.id)).toEqual([inDc().id])
  expect(monitoredPingResponders(liveOver())).toEqual([])
})

test('a device that answers only ping that a rule or the customer excludes, or that no scan found, is not monitored', () => {
  const { id, ip } = inDc()
  const chosen = moveToPingOnly(liveOver(), [id])
  expect(monitoredPingResponders(addExclusionRule(chosen, 'range', `${ip}/32`))).toEqual([])
  expect(monitoredPingResponders({ ...chosen, review: { ...chosen.review, excluded: [id] } })).toEqual([])
  expect(monitoredPingResponders(chosen)).toBe(monitoredPingResponders(chosen))
  expect(monitoredPingResponders(moveToPingOnly(startSetup(initialState()), [id]))).toEqual([])
})

// Include on a device that answers only ping. The device is not among the devices found (foundDevices),
// which hold those that answer SNMP, so Include looks for it among those the scan found that answer only ping.
const responderTarget = ({ id, ip }: { id: string; ip: string }) =>
  ({ id, ip, hostname: ip, vendor: '' })

test('Include brings back a device that answers only ping and a rule excludes, as an exception to the rules', () => {
  const { id, ip } = inDc()
  const ruled = addExclusionRule(liveOver(), 'range', `${ip}/32`)
  expect(exclusionOf(ruled, responderTarget(inDc())).kind).toBe('rule')

  const back = includeDevice(ruled, id)
  expect(exclusionOf(back, responderTarget(inDc())).kind).toBe('monitored')
  expect(back.review.included).toEqual([id])
  // An exception: a rule added later leaves it too, and chosen for ping only it is monitored with it.
  expect(exclusionOf(addExclusionRule(back, 'hostname', ip), responderTarget(inDc())).kind)
    .toBe('monitored')
  expect(monitoredPingResponders(moveToPingOnly(back, [id])).map((r) => r.id)).toEqual([id])
  // Chosen first and excluded after, it is monitored with ping only again as soon as it is included.
  const chosen = addExclusionRule(moveToPingOnly(liveOver(), [id]), 'range', `${ip}/32`)
  expect(monitoredPingResponders(chosen)).toEqual([])
  expect(monitoredPingResponders(includeDevice(chosen, id)).map((r) => r.id)).toEqual([id])
})

test("Include brings back a device that answers only ping and its cluster's lines take", () => {
  const { id } = inDc()
  const s = discoveredWith(dataCenter('10.10.2.192/26'))
  expect(exclusionOf(s, responderTarget(inDc())).kind).toBe('cluster')
  const back = includeDevice(s, id)
  expect(exclusionOf(back, responderTarget(inDc())).kind).toBe('monitored')
  expect(back.review.included).toEqual([id])
})

test('Include passes over a device that answers only ping that nothing excludes, one not found yet and an id that is no device', () => {
  const { id } = inDc()
  const s = liveOver()
  expect(includeDevice(s, id)).toBe(s)
  // No discovery has found it yet, even when a rule would take it.
  const waiting = addExclusionRule(startSetup(initialState()), 'range', `${inDc().ip}/32`)
  expect(includeDevice(waiting, id)).toBe(waiting)
  expect(includeDevice(s, 'dev-99999')).toBe(s)
})
