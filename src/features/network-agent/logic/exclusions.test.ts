import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { LAB_TARGETS_TEXT, SAMPLE_EXCLUSION_RULES, SAMPLE_RULES } from '../data/sampleData'
import type { ExclusionRule, ExclusionRuleKind, NetworkAgentState } from '../types'
import { deviceCounts } from './deviceRows'
import { macVendorOf } from './devices'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import {
  EXCLUSION_RULE_KINDS, RULE_KIND_LABELS, addExclusionRule, addSampleExclusionRules, excludeCounts,
  dontMonitor, excludeDevices, excludingRule, exclusionOf, exclusionRuleProblem, includeDevice,
  macVendorChoices, monitoredPingResponders, moveToPingOnly, previewNewRule,
  removeExclusionRule, replaceExclusionRule, ruleKey, ruleLabel, ruleMatches, rulePreviews,
  ruleText, snmpAgain,
} from './exclusions'
import { connectInRegion, filledSample, liveOver } from './testStates'
import { buildInventory } from './inventory'
import { monitoredLoads } from './load'
import { fillSampleMonitor } from './monitor'
import { collectorPlan } from './plan'
import { PING_RESPONDERS } from './pingResponders'
import { profileRows } from './profiles'
import { startSetup } from './setup'
import { UNIDENTIFIED_DEVICES } from './unidentified'
import { inTargets, ipToNumber, parseTargets } from './targets'

// A demo in setup with the agent connected and the presenter's sample in step 2, with its two
// exclusion rules (filledSample adds step 4's two to the fill): rule-1 and rule-2, so the rules these
// tests add are rule-3 and on.
const sampleReady = (): NetworkAgentState =>
  filledSample(connectInRegion(startSetup(initialState())))

// The same demo with discovery run to the end, so the 10,156 devices outside the Never scan list are
// found: the 10,214 of the inventory less the lab's 64.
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

const POLYCOM = 'Polycom'

// The Nevada stores, whose hostnames start NV-.
const NEVADA = 'NV-'

const PHONES: ExclusionRule = { id: 'rule-2', kind: 'mac-vendor', value: POLYCOM }
const KIOSKS: ExclusionRule = { id: 'rule-3', kind: 'hostname', value: 'kiosk' }

// The sample's two rules as a list shows them, each with what it excludes.
const SAMPLE_PREVIEWS: Array<[label: string, removes: number]> = [
  ['Hostname contains printer', 38],
  ['MAC vendor Axis Communications', 242],
]

test('previews a new rule', () => {
  const s = discovered()
  expect(previewNewRule(s, 'mac-vendor', POLYCOM)).toBe(5030)
  expect(previewNewRule(s, 'hostname', '_prt')).toBe(3) // the lab store's lab_prt_01 to 03
  expect(previewNewRule(s, 'hostname', '_Printer')).toBe(0) // they were lab_printer_01 to 03
  expect(previewNewRule(s, 'hostname', 'kiosk')).toBe(58) // not 60: the 2 cameras there are excluded

  expect(previewNewRule(s, 'hostname', '  ')).toBeNull()
  expect(exclusionRuleProblem(s, 'hostname', '  ')).toBe('Enter part of a hostname')
  expect(previewNewRule(s, 'mac-vendor', '')).toBeNull()
  expect(exclusionRuleProblem(s, 'mac-vendor', '')).toBe('Choose a vendor')
})

test('counts what each rule adds', () => {
  const withKiosks = addExclusionRule(discovered(), 'hostname', 'kiosk')
  const both = addExclusionRule(withKiosks, 'mac-vendor', POLYCOM)
  // The kiosk store's Poly phones are the kiosk rule's, so the vendor rule adds the rest of them. The
  // two rules of the sample come first, with what they exclude.
  expect(rulePreviews(both).map(({ rule, removes }) => [ruleLabel(rule), removes])).toEqual([
    ...SAMPLE_PREVIEWS,
    ['Hostname contains kiosk', 58],
    ['MAC vendor Polycom', 4988], // not 5,030: 42 of them are in the kiosk store
  ])

  const withoutKiosks = removeExclusionRule(both, 'rule-3')
  expect(rulePreviews(withoutKiosks).map(({ removes }) => removes)).toEqual([38, 242, 5030])
})

test('refuses a rule already in the list', () => {
  const s = addExclusionRule(addExclusionRule(discovered(), 'hostname', 'kiosk'), 'mac-vendor', POLYCOM)
  const again = 'This rule is already in the list'

  expect(exclusionRuleProblem(s, 'hostname', 'kiosk')).toBe(again)
  expect(exclusionRuleProblem(s, 'hostname', '  KIOSK ')).toBe(again) // any case, any spaces
  expect(exclusionRuleProblem(s, 'mac-vendor', ` ${POLYCOM} `)).toBe(again)
  expect(addExclusionRule(s, 'hostname', 'kiosk')).toBe(s)
  expect(addExclusionRule(s, 'hostname', ' Kiosk')).toBe(s)
  expect(addExclusionRule(s, 'mac-vendor', POLYCOM)).toBe(s)
  expect(previewNewRule(s, 'hostname', 'KIOSK')).toBeNull()

  // The same text under another kind is another rule, and so is other text under the same kind.
  expect(exclusionRuleProblem(s, 'mac-vendor', 'kiosk')).toBeNull()
  expect(exclusionRuleProblem(s, 'hostname', 'kiosk1')).toBeNull()
  expect(exclusionRuleProblem(s, 'mac-vendor', 'Cisco Systems')).toBeNull()
  // A problem of its own comes before the one about a repeat.
  expect(exclusionRuleProblem(s, 'hostname', '   ')).toBe('Enter part of a hostname')
})

// The type says a kind is one of the two, but a picker can hand over whatever it was holding.
test.each<unknown>(['mac', 'Range', 'range', 'MAC-VENDOR', '', 'toString', '__proto__', undefined, null, 7])(
  'a rule of kind %j is refused, because the kind is none of the two',
  (kind) => {
    const unknown = kind as ExclusionRuleKind
    const s = addExclusionRule(discovered(), 'hostname', 'kiosk')

    // Whatever the value is, even none: the kind is what is wrong, so that is what is said.
    for (const value of ['Polycom', 'kiosk', '10.64.60.0/24', '', '  ']) {
      expect(exclusionRuleProblem(s, unknown, value)).toBe('Choose a rule type')
      expect(addExclusionRule(s, unknown, value)).toBe(s)
      expect(previewNewRule(s, unknown, value)).toBeNull()
    }

    // Nothing was added, so the previews, which would throw on a rule of that kind, still work.
    expect(rulePreviews(addExclusionRule(s, unknown, 'Polycom'))).toEqual(rulePreviews(s))
    expect(rulePreviews(s).map(({ removes }) => removes)).toEqual([38, 242, 58])
  },
)

test('two ways of writing one rule are one rule', () => {
  expect(ruleKey('hostname', ' Kiosk ')).toBe(ruleKey('hostname', 'kiosk'))
  expect(ruleKey('mac-vendor', 'polycom')).toBe(ruleKey('mac-vendor', POLYCOM))
  // The same text under another kind is another rule.
  expect(ruleKey('hostname', 'polycom')).not.toBe(ruleKey('mac-vendor', 'polycom'))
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
  // Every device found has a vendor. The lab's 64 devices are never scanned, so they are not among them.
  expect(choices.reduce((sum, { devices }) => sum + devices, 0)).toBe(buildInventory().length - 64)
})

test('rules apply to devices found later', () => {
  const early = addExclusionRule(midway(), 'hostname', 'kiosk')
  // Neither of the sample's two rules has found anything to exclude yet either: the printers and the
  // cameras come last.
  expect(rulePreviews(early)).toEqual([
    ...SAMPLE_EXCLUSION_RULES.map((rule) => ({ rule, removes: 0 })),
    { rule: { id: 'rule-3', kind: 'hostname', value: 'kiosk' }, removes: 0 },
  ])

  const later = skipDiscovery(early)
  expect(rulePreviews(later).map(({ removes }) => removes)).toEqual([38, 242, 58])
})

test('a rule that is whole has no problem', () => {
  const s = discovered()
  expect(exclusionRuleProblem(s, 'mac-vendor', POLYCOM)).toBeNull()
  expect(exclusionRuleProblem(s, 'hostname', '_printer')).toBeNull()
  expect(exclusionRuleProblem(s, 'hostname', ' _printer\n')).toBeNull()
})

test('adds a rule under the next id, with its value trimmed', () => {
  const base = discovered()
  const one = addExclusionRule(base, 'hostname', '  _Printer ')
  expect(one.review.rules).toEqual([
    ...SAMPLE_EXCLUSION_RULES, { id: 'rule-3', kind: 'hostname', value: '_Printer' },
  ])
  expect(one.review.nextRuleSeq).toBe(4)
  expect(base.review.rules).toEqual(SAMPLE_EXCLUSION_RULES) // the state it was given is left alone
  expect(base.review.nextRuleSeq).toBe(3)

  const two = addExclusionRule(one, 'mac-vendor', ` ${POLYCOM} `)
  expect(two.review.rules.slice(2).map(({ id, value }) => [id, value])).toEqual([
    ['rule-3', '_Printer'],
    ['rule-4', POLYCOM],
  ])
  // Nothing else in the state is touched.
  expect({ ...two, review: { ...two.review, rules: base.review.rules, nextRuleSeq: 3 } }).toEqual(base)
})

test('removes a rule by its id, and an id is not used twice', () => {
  const base = discovered()
  const both = addExclusionRule(addExclusionRule(base, 'hostname', 'kiosk'), 'mac-vendor', POLYCOM)

  const one = removeExclusionRule(both, 'rule-3')
  expect(one.review.rules).toEqual([...SAMPLE_EXCLUSION_RULES, { ...PHONES, id: 'rule-4' }])
  expect(both.review.rules).toHaveLength(4) // the state it was given is left alone
  expect(one.review.nextRuleSeq).toBe(5) // the counter does not move back

  const again = addExclusionRule(one, 'hostname', 'kiosk')
  expect(again.review.rules.slice(2).map(({ id }) => id)).toEqual(['rule-4', 'rule-5'])

  expect(removeExclusionRule(both, 'rule-9')).toBe(both)
  expect(removeExclusionRule(base, 'rule-3')).toBe(base)
})

test('a rule is edited in place, under the same id', () => {
  const s = discovered()
  // The sample's vendor rule is the second. Edited, it is still the second and still rule-2, with its
  // value trimmed like an added rule's, and it counts what it removes now: Polycom's 5,030 devices.
  const out = replaceExclusionRule(s, 'rule-2', 'mac-vendor', ` ${POLYCOM} `)
  expect(out.review.rules).toEqual([
    SAMPLE_EXCLUSION_RULES[0],
    { id: 'rule-2', kind: 'mac-vendor', value: POLYCOM },
  ])
  expect(out.review.nextRuleSeq).toBe(3) // the counter does not move
  expect(rulePreviews(out).map(({ removes }) => removes)).toEqual([38, 5030])
  expect(excludeCounts(out)).toEqual({ found: 10156, monitored: 5082, excluded: 5074 })
  // The state it was given is left alone, and nothing but the rule is touched.
  expect(s.review.rules).toEqual(SAMPLE_EXCLUSION_RULES)
  expect({ ...out, review: { ...out.review, rules: s.review.rules } }).toEqual(s)
})

test('an edit can change the kind, and the rule keeps its place among the others', () => {
  const s = addExclusionRule(discovered(), 'hostname', 'kiosk')
  const out = replaceExclusionRule(s, 'rule-2', 'hostname', 'NV-LAS')

  expect(out.review.rules.map(({ id, kind, value }) => [id, kind, value])).toEqual([
    ['rule-1', 'hostname', 'printer'],
    ['rule-2', 'hostname', 'NV-LAS'],
    ['rule-3', 'hostname', 'kiosk'],
  ])
  // The rules it did not touch are the very rules they were.
  expect(out.review.rules[0]).toBe(s.review.rules[0])
  expect(out.review.rules[2]).toBe(s.review.rules[2])
  // The Axis cameras are monitored again, except the ones the new rules take: the 2 with kiosk in their
  // names, which the kiosk rule has now as well as the 58 it had, and those in the Nevada Las Vegas
  // stores' 238 devices.
  expect(rulePreviews(out).map(({ removes }) => removes)).toEqual([38, 238, 60])
  expect(excludeCounts(out)).toEqual({ found: 10156, monitored: 9814, excluded: 342 })
})

test('the rule being edited is not the same rule as itself', () => {
  const s = discovered()
  const again = 'This rule is already in the list'
  // As a new rule the vendor is in the list already. Judged for rule-2 itself it is not, nor is
  // another way of writing it, but another rule's value still is.
  expect(exclusionRuleProblem(s, 'mac-vendor', 'Axis Communications')).toBe(again)
  expect(exclusionRuleProblem(s, 'mac-vendor', 'Axis Communications', 'rule-2')).toBeNull()
  expect(exclusionRuleProblem(s, 'mac-vendor', ' axis communications ', 'rule-2')).toBeNull()
  expect(exclusionRuleProblem(s, 'hostname', ' PRINTER', 'rule-2')).toBe(again)
  // The shape is judged all the same.
  expect(exclusionRuleProblem(s, 'hostname', '  ', 'rule-2')).toBe('Enter part of a hostname')

  // Writing the same vendor another way changes the text of the rule and not what it does.
  const rewritten = replaceExclusionRule(s, 'rule-2', 'mac-vendor', 'axis communications')
  expect(rewritten.review.rules[1]).toEqual({
    id: 'rule-2', kind: 'mac-vendor', value: 'axis communications',
  })
  expect(excludeCounts(rewritten)).toEqual(excludeCounts(s))
})

test('an edit that is not allowed, or would change nothing, gives back the very state', () => {
  const s = discovered()
  // The rule as it is, with spaces around it: there is nothing to change.
  expect(replaceExclusionRule(s, 'rule-2', 'mac-vendor', ' Axis Communications ')).toBe(s)
  // An id that no rule has, one that was used and is gone, and one that is none.
  const gone = removeExclusionRule(s, 'rule-2')
  expect(replaceExclusionRule(s, 'rule-9', 'hostname', 'kiosk')).toBe(s)
  expect(replaceExclusionRule(gone, 'rule-2', 'hostname', 'kiosk')).toBe(gone)
  expect(replaceExclusionRule(s, '', 'hostname', 'kiosk')).toBe(s)
  // A value with a problem: not whole for its kind, or the value of another rule in the list.
  for (const [id, kind, value] of [
    ['rule-2', 'mac-vendor', '  '], ['rule-2', 'hostname', ''], ['rule-2', 'hostname', ' PRINTER '],
    ['rule-1', 'mac-vendor', 'axis communications'],
  ] as const) {
    expect(replaceExclusionRule(s, id, kind, value), `${kind} ${value}`).toBe(s)
  }
})

test.each<unknown>(['mac', 'Range', 'range', '', 'toString', undefined, null, 7])(
  'an edit to the kind %j, which is none, gives back the very state',
  (kind) => {
    const s = discovered()
    expect(replaceExclusionRule(s, 'rule-2', kind as ExclusionRuleKind, 'kiosk')).toBe(s)
  },
)

test('the kinds of rule are MAC vendor and hostname', () => {
  expect(EXCLUSION_RULE_KINDS).toEqual(['mac-vendor', 'hostname'])
})

test('labels each kind of rule', () => {
  expect(ruleLabel(PHONES)).toBe('MAC vendor Polycom')
  expect(ruleLabel({ ...KIOSKS, value: '_printer' })).toBe('Hostname contains _printer')
})

test('names each kind of rule once, for the screen and for the labels', () => {
  expect(RULE_KIND_LABELS).toEqual({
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
  // The words of the spec: "MAC vendor" and "hostname contains".
  expect(ruleText(PHONES)).toBe('MAC vendor Polycom')
  expect(ruleText(KIOSKS)).toBe(`hostname contains ${KIOSKS.value}`)
})

test('a rule matches a device by MAC vendor or hostname', () => {
  const printer = device('dev-164') // NY-NYC-HQ01-PRN4, 10.10.24.164, an HP LaserJet
  const router = device('dev-1') // NY-NYC-HQ01-RTR1, 10.10.24.1, a Cisco ISR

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
})

test('the first rule that matches a device is the one that excludes it', () => {
  let s = addExclusionRule(discovered(), 'hostname', 'hq01')
  s = addExclusionRule(s, 'mac-vendor', 'Hewlett Packard')
  s = addExclusionRule(s, 'hostname', 'prn')
  const [hq, hp] = s.review.rules.slice(2) // after the sample's two, which match none of these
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
  const s = addExclusionRule(midway(), 'hostname', 'STR212')
  const store = device('dev-9639') // NV-LAS-STR212-RTR1, 10.64.60.1: a store, found last
  expect(foundDevices(s).some((d) => d.id === store.id)).toBe(false)

  expect(excludingRule(s, store)).toBe(s.review.rules[2]) // the hostname rule, after the sample's two
  expect(excludingRule(s, device('dev-1'))).toBeNull()
})

test('the previews add up to the devices the rules exclude', () => {
  const base = discovered()
  let s = addExclusionRule(base, 'hostname', 'kiosk')
  s = addExclusionRule(s, 'mac-vendor', POLYCOM)
  s = addExclusionRule(s, 'hostname', NEVADA) // the Nevada stores: some phones are in them already
  s = addExclusionRule(s, 'mac-vendor', 'Cisco Systems') // and some of the routers

  // The last two overlap the rules before them, so they add less than they match on their own.
  expect(rulePreviews(s).map(({ removes }) => removes)).toEqual([38, 242, 58, 4988, 64, 665])
  expect(previewNewRule(base, 'hostname', NEVADA)).toBe(230)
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
  expect(excluded).toBe(280 + 58 + 4988 + 64 + 665)
})

test('a new rule is previewed by what it would add to the rules already there', () => {
  const s = addExclusionRule(discovered(), 'hostname', 'kiosk')
  expect(previewNewRule(s, 'mac-vendor', POLYCOM)).toBe(4988) // not 5,030
  expect(previewNewRule(s, 'hostname', 'kiosk1')).toBe(0) // inside what the kiosk rule removes
  expect(previewNewRule(s, 'hostname', 'NV-')).toBeGreaterThan(0)

  // Once added, the rule shows the same number.
  const added = addExclusionRule(s, 'mac-vendor', POLYCOM)
  expect(rulePreviews(added)[3].removes).toBe(4988)
})

test('before discovery there is nothing to remove or to choose from', () => {
  const s = addExclusionRule(sampleReady(), 'hostname', 'kiosk')
  expect(s.review.rules).toHaveLength(3) // the sample's two, and the kiosk rule
  expect(rulePreviews(s)).toEqual(s.review.rules.map((rule) => ({ rule, removes: 0 })))
  expect(previewNewRule(s, 'hostname', NEVADA)).toBe(0)
  expect(macVendorChoices(s)).toEqual([])
  // The sample's rules have nothing to remove yet either.
  expect(rulePreviews(sampleReady()).map(({ removes }) => removes)).toEqual([0, 0])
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

test('the sample rules exclude 280', () => {
  const s = discovered()
  expect(rulePreviews(s).map(({ rule, removes }) => [ruleLabel(rule), removes])).toEqual([
    ['Hostname contains printer', 38],
    ['MAC vendor Axis Communications', 242],
  ])
  expect(foundDevices(s)).toHaveLength(10156)
  // 38 + 242 are out, and the 9,870 the rest of the sample is built on are monitored.
  expect(monitoredLoads(s)).toHaveLength(9870)
  // They are the first 9,870 of the inventory. Compared one by one, so a failure does not print them all.
  const inventory = buildInventory()
  expect(monitoredLoads(s).every(({ device }, i) => device === inventory[i])).toBe(true)
  expect(collectorPlan(s)).toMatchObject({ devices: 9870 })
  // No rule takes a device another rule does, so each count is what the rule would take alone.
  const alone = (rule: ExclusionRule) => foundDevices(s).filter((d) => ruleMatches(rule, d)).length
  expect(s.review.rules.map(alone)).toEqual([38, 242])
})

test('the sample rules come with ids and a counter past them', () => {
  const s = discovered()
  expect(s.review.rules).toEqual([
    { id: 'rule-1', kind: 'hostname', value: 'printer' },
    { id: 'rule-2', kind: 'mac-vendor', value: 'Axis Communications' },
  ])
  expect(s.review.nextRuleSeq).toBe(3)
  expect(addExclusionRule(s, 'hostname', 'kiosk').review.rules.map(({ id }) => id)).toEqual(
    ['rule-1', 'rule-2', 'rule-3'],
  )
})

test('without the rules every device found is monitored', () => {
  const taken = ['rule-1', 'rule-2'].reduce(removeExclusionRule, discovered())
  expect(taken.review.rules).toEqual([])
  expect(foundDevices(taken)).toHaveLength(10156)
  expect(monitoredLoads(taken)).toHaveLength(10150) // the 6 that cannot be identified are not monitored
  expect(collectorPlan(taken)).toMatchObject({ devices: 10150 })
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

test('the sample excludes 280 and monitors 9,870', () => {
  expect(excludeCounts(discovered())).toEqual({ found: 10156, monitored: 9870, excluded: 286 })
})

test('counts the devices found so far, and none before discovery starts', () => {
  expect(excludeCounts(sampleReady())).toEqual({ found: 0, monitored: 0, excluded: 0 })

  // Midway the offices and data centers are found, not the stores, so none of the sample's rules
  // has anything to exclude yet.
  const early = midway()
  const found = foundDevices(early).length
  expect(found).toBeGreaterThan(0)
  expect(found).toBeLessThan(10156)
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
  expect(excludeCounts(out)).toEqual({ found: 10156, monitored: 9865, excluded: 291 })
  for (const id of five) expect(exclusionOf(out, device(id))).toEqual({ kind: 'you' })
  // They are out of the profiles too, and the rules' counts are as they were: no rule has them.
  expect(profileDevices(s)).toBe(9870)
  expect(profileDevices(out)).toBe(9865)
  expect(rulePreviews(out).map(({ removes }) => removes)).toEqual([38, 242])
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
  // The printer rule leaves it out of its count; the other rule, and the other printers, stay.
  expect(rulePreviews(out).map(({ removes }) => removes)).toEqual([37, 242])
  expect(exclusionOf(out, other)).toEqual({ kind: 'rule', rule: SAMPLE_EXCLUSION_RULES[0] })
  expect(excludeCounts(out)).toEqual({ found: 10156, monitored: 9871, excluded: 285 })
  expect(collectorPlan(out)).toMatchObject({ devices: 9871 })
  expect(monitoredLoads(out).map(({ device: d }) => d.id)).toContain(printer.id)
  expect(profileDevices(out)).toBe(9871)
})

test('including a device you excluded takes it back', () => {
  const s = discovered()
  const [id] = monitoredIds(s, 1)
  const gone = excludeDevices(s, [id])
  expect(exclusionOf(gone, device(id))).toEqual({ kind: 'you' })
  expect(excludeCounts(gone)).toEqual({ found: 10156, monitored: 9869, excluded: 287 })

  // No rule takes it, so there is no exception to make, and the review is as it was.
  const back = includeDevice(gone, id)
  expect(exclusionOf(back, device(id))).toEqual({ kind: 'monitored' })
  expect(back.review).toEqual(s.review)
  expect(excludeCounts(back)).toEqual({ found: 10156, monitored: 9870, excluded: 286 })
})

test('including a device you excluded that a rule also excludes makes it an exception', () => {
  const s = discovered()
  const [printer] = printersOf(s)
  // The rule excludes it already, and excluding it by hand makes it yours: the rule's count loses
  // it.
  const yours = excludeDevices(s, [printer.id])
  expect(exclusionOf(yours, printer)).toEqual({ kind: 'you' })
  expect(rulePreviews(yours).map(({ removes }) => removes)).toEqual([37, 242])
  expect(excludeCounts(yours)).toEqual({ found: 10156, monitored: 9870, excluded: 286 })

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
  // 280 are out again, but the rule counts 37 of them: this one is yours.
  expect(excludeCounts(out)).toEqual({ found: 10156, monitored: 9870, excluded: 286 })
  expect(rulePreviews(out).map(({ removes }) => removes)).toEqual([37, 242])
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
  expect(excludeCounts(s)).toEqual({ found: 10156, monitored: 9869, excluded: 287 })
  expect([tally('rule'), tally('you'), tally('monitored')]).toEqual([278, 3, 9869])
  // The rules' own counts leave out the exception and the two printers that are no longer theirs.
  expect(rulePreviews(s).map(({ removes }) => removes)).toEqual([36, 242])
})

test('ruleText reads the two kinds', () => {
  expect(SAMPLE_EXCLUSION_RULES.map(ruleText)).toEqual([
    'hostname contains printer', 'MAC vendor Axis Communications',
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
  expect(rulePreviews(again).map(({ removes }) => removes)).toEqual([242, 37])
  expect(excludeCounts(again)).toEqual({ found: 10156, monitored: 9871, excluded: 285 })
})

test('an edited rule leaves the exceptions and the devices you excluded, as every rule does', () => {
  const s = discovered()
  const [exception, yours] = printersOf(s)
  const decided = excludeDevices(includeDevice(s, exception.id), [yours.id])

  // The vendor rule is made the hostname of the exception, then that of the device excluded by hand.
  // Neither is counted by it, as with a rule added new, and neither choice is forgotten.
  const onException = replaceExclusionRule(decided, 'rule-2', 'hostname', exception.hostname)
  expect(rulePreviews(onException)[1].removes).toBe(0)
  expect(exclusionOf(onException, exception)).toEqual({ kind: 'monitored' })
  const onYours = replaceExclusionRule(decided, 'rule-2', 'hostname', yours.hostname)
  expect(rulePreviews(onYours)[1].removes).toBe(0)
  expect(exclusionOf(onYours, yours)).toEqual({ kind: 'you' })
  for (const out of [onException, onYours]) {
    expect(out.review).toMatchObject({ included: [exception.id], excluded: [yours.id] })
  }
})

test('280 excluded, then Include on 10, monitors 9,880 and plans for them', () => {
  const s = discovered()
  const ten = printersOf(s).slice(0, 10).map(({ id }) => id)
  const out = ten.reduce(includeDevice, s)

  expect(out.review.included).toEqual([...ten].sort())
  expect(excludeCounts(out)).toEqual({ found: 10156, monitored: 9880, excluded: 276 })
  expect(rulePreviews(out).map(({ removes }) => removes)).toEqual([28, 242])
  expect(collectorPlan(out)).toMatchObject({ devices: 9880 })
  expect(profileDevices(out)).toBe(9880)
})

test('a new rule leaves out the exceptions and the devices you excluded', () => {
  const s = discovered()
  // The kiosk store holds 58 monitored devices, and 2 cameras that the sample's rules have excluded.
  const members = foundDevices(s).filter(
    (d) => d.hostname.includes('kiosk') && exclusionOf(s, d).kind === 'monitored',
  ).map(({ id }) => id)
  expect(members).toHaveLength(58)
  expect(previewNewRule(s, 'hostname', 'kiosk')).toBe(58)

  // Two of them excluded by hand are out already, so the rule would add 56.
  const yours = excludeDevices(s, members.slice(0, 2))
  expect(previewNewRule(yours, 'hostname', 'kiosk')).toBe(56)
  expect(lastRemoves(addExclusionRule(yours, 'hostname', 'kiosk'))).toBe(56)

  // An exception is left by every rule, one added later too: a rule on a printer's own hostname
  // would take nothing.
  const [printer] = printersOf(s)
  const exception = includeDevice(s, printer.id)
  expect(previewNewRule(exception, 'hostname', printer.hostname)).toBe(0)
  const added = addExclusionRule(exception, 'hostname', printer.hostname)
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
  expect(exclusionOf(s, kiosk)).toEqual({ kind: 'rule', rule: s.review.rules[2] })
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
  expect(excludeCounts(both)).toEqual({ found: 10156, monitored: 9871, excluded: 285 })
})

// Only a rule, an exclusion by the customer or an exception takes a device out of monitoring: a device
// has no setting of its own that could leave it out too. So the count of devices monitored is the
// number of devices that are monitored, which the loads and the counts of the table of devices see.
test('the count of devices monitored is the number that are monitored', () => {
  const found = discovered()
  expect(excludeCounts(found).monitored).toBe(9870)

  // Two devices excluded by the customer, a printer the sample's rule excludes made an exception,
  // and a rule for the kiosk store.
  const [printer] = printersOf(found)
  let s = excludeDevices(found, ['dev-1', 'dev-2'])
  s = includeDevice(s, printer.id)
  s = addExclusionRule(s, 'hostname', 'kiosk')

  const { monitored, excluded } = excludeCounts(s)
  expect(monitored).toBe(9870 - 2 + 1 - 58)
  expect(excluded).toBe(10156 - monitored)
  expect(monitoredLoads(s)).toHaveLength(monitored)
  const counts = deviceCounts(s)
  expect(counts.snmp + counts.ping).toBe(monitored)
  expect(counts.excluded).toBe(excluded)
})

// filledSample (logic/testStates.ts) is the sample as a save from before 2026-11-30 holds it: the fill,
// with the setup's own clusters and traps off, then the sample's two rules and a rule counter past
// them. It holds whatever the fill sets besides, so the tests that build the sample need no change
// when the fill sets more or less of it.
test("filledSample is the fill with the sample's two rules, and a reducer", () => {
  const fresh = connectInRegion(startSetup(initialState()))
  const filled = filledSample(fresh)

  // A new setup gets the fill's step 2, with traps off as they were, and the two rules, copies, at a
  // counter past them.
  expect(filled.monitor).toEqual(fillSampleMonitor(fresh).monitor)
  expect(filled.monitor.neverScanText).toBe('10.10.30.0/24')
  expect(filled.review.rules).toEqual(SAMPLE_EXCLUSION_RULES)
  expect(filled.review.rules[0]).not.toBe(SAMPLE_EXCLUSION_RULES[0])
  expect(filled.review.rules[1]).not.toBe(SAMPLE_EXCLUSION_RULES[1])
  expect(filled.review.nextRuleSeq).toBe(3)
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

// "Add Acme Retail's exclusion rules", the button of step 4's Demo control: the fill sets step 2, with
// the lab on its Never scan list, and this adds the two rules of step 4 that the sample goes with.
test("Add Acme Retail's exclusion rules is offered in step 4 during setup and adds the two rules once", () => {
  // The fill alone, and discovery to its end: the lab is never scanned, and the printers and the
  // cameras are monitored until step 4's rules take them out.
  const found = skipDiscovery(startDiscovery(fillSampleMonitor(connectInRegion(startSetup(initialState())))))
  const at = (step: NetworkAgentState['currentStep']): NetworkAgentState => ({ ...found, currentStep: step })

  // Step 4 is not reachable yet at Discover: the very state.
  const early = at('discover')
  expect(addSampleExclusionRules(early)).toBe(early)

  // At step 4 the two rules go in under the first ids, and the counts are the sample's.
  const atStep4 = at('exclude')
  const added = addSampleExclusionRules(atStep4)
  expect(added.review.rules).toEqual([
    { id: 'rule-1', kind: 'hostname', value: 'printer' },
    { id: 'rule-2', kind: 'mac-vendor', value: 'Axis Communications' },
  ])
  expect(added.review.nextRuleSeq).toBe(3)
  expect(excludeCounts(added)).toEqual({ found: 10156, monitored: 9870, excluded: 286 })
  expect(rulePreviews(added).map(({ removes }) => removes)).toEqual([38, 242])
  expect(atStep4.review.rules).toHaveLength(0) // the state that went in is not changed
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
    { id: 'rule-1', kind: 'hostname', value: 'PRINTER' },
    { id: 'rule-2', kind: 'mac-vendor', value: 'Axis Communications' },
  ])
  expect(rest.review.nextRuleSeq).toBe(3)

  // Live, and not started, it is not offered: the very state.
  const live: NetworkAgentState = { ...atStep4, status: 'live' }
  expect(addSampleExclusionRules(live)).toBe(live)
  const empty = initialState()
  expect(addSampleExclusionRules(empty)).toBe(empty)
})

test("the sample's rules are built from its two step 4 rules", () => {
  expect(SAMPLE_RULES).toEqual([
    { kind: 'hostname', value: 'printer' },
    { kind: 'mac-vendor', value: 'Axis Communications' },
  ])
  // The two a save from before 2026-11-30 holds, so they cannot drift from the two.
  expect(SAMPLE_EXCLUSION_RULES).toEqual([
    { id: 'rule-1', kind: 'hostname', value: 'printer' },
    { id: 'rule-2', kind: 'mac-vendor', value: 'Axis Communications' },
  ])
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
  expect(monitoredPingResponders(addExclusionRule(chosen, 'hostname', ip))).toEqual([])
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
  const ruled = addExclusionRule(liveOver(), 'hostname', ip)
  expect(exclusionOf(ruled, responderTarget(inDc())).kind).toBe('rule')

  const back = includeDevice(ruled, id)
  expect(exclusionOf(back, responderTarget(inDc())).kind).toBe('monitored')
  expect(back.review.included).toEqual([id])
  // An exception: a rule added later leaves it too, and chosen for ping only it is monitored with it.
  const prefix = `${ip.split('.').slice(0, 3).join('.')}.`
  expect(exclusionOf(addExclusionRule(back, 'hostname', prefix), responderTarget(inDc())).kind)
    .toBe('monitored')
  expect(monitoredPingResponders(moveToPingOnly(back, [id])).map((r) => r.id)).toEqual([id])
  // Chosen first and excluded after, it is monitored with ping only again as soon as it is included.
  const chosen = addExclusionRule(moveToPingOnly(liveOver(), [id]), 'hostname', ip)
  expect(monitoredPingResponders(chosen)).toEqual([])
  expect(monitoredPingResponders(includeDevice(chosen, id)).map((r) => r.id)).toEqual([id])
})

test('Include passes over a device that answers only ping that nothing excludes, one not found yet and an id that is no device', () => {
  const { id } = inDc()
  const s = liveOver()
  expect(includeDevice(s, id)).toBe(s)
  // No discovery has found it yet, even when a rule would take it.
  const waiting = addExclusionRule(startSetup(initialState()), 'hostname', inDc().ip)
  expect(includeDevice(waiting, id)).toBe(waiting)
  expect(includeDevice(s, 'dev-99999')).toBe(s)
})

// The devices discovery cannot identify (logic/unidentified.ts): found, because they answer SNMP, and
// never monitored, because there is no profile to monitor them with. Nothing makes one monitored: not a
// rule, not Include, and a customer who excludes one by hand changes nothing.
const UNIDENTIFIED_IDS = UNIDENTIFIED_DEVICES.map(({ id }) => id)

test('the devices discovery cannot identify are found and excluded, and the monitored count stays', () => {
  const s = discovered()
  expect(foundDevices(s).slice(-6).map(({ id }) => id)).toEqual(UNIDENTIFIED_IDS)
  expect(excludeCounts(s)).toEqual({ found: 10156, monitored: 9870, excluded: 286 })
  expect(monitoredLoads(s)).toHaveLength(9870)
  for (const device of UNIDENTIFIED_DEVICES) expect(exclusionOf(s, device)).toEqual({ kind: 'unidentified' })
  // No rule counts them: the rules take what they took before, and the first rule that matches one by name
  // finds none of them open.
  expect(rulePreviews(s).map(({ removes }) => removes)).toEqual([38, 242])
  expect(previewNewRule(s, 'hostname', 'APPL')).toBe(0)
  expect(previewNewRule(s, 'hostname', 'ENV')).toBe(0)
  expect(excludingRule(s, UNIDENTIFIED_DEVICES[0])).toBeNull()
})

test('nothing makes a device that cannot be identified monitored, or is kept of it', () => {
  const s = discovered()
  expect(excludeDevices(s, UNIDENTIFIED_IDS)).toBe(s)
  expect(includeDevice(s, UNIDENTIFIED_IDS[0])).toBe(s)
  const ruled = addExclusionRule(s, 'hostname', 'HQ01-APPL')
  expect(exclusionOf(ruled, UNIDENTIFIED_DEVICES[0])).toEqual({ kind: 'unidentified' })
  expect(rulePreviews(ruled).map(({ removes }) => removes)).toEqual([38, 242, 0])
  expect(excludeCounts(ruled)).toEqual({ found: 10156, monitored: 9870, excluded: 286 })
  const exception: NetworkAgentState = { ...s, review: { ...s.review, included: [UNIDENTIFIED_IDS[0]] } }
  expect(exclusionOf(exception, UNIDENTIFIED_DEVICES[0])).toEqual({ kind: 'unidentified' })
  expect(excludeCounts(exception).monitored).toBe(9870)
})

test('the vendors to choose from are the owners of MAC blocks of devices that can be identified', () => {
  const choices = macVendorChoices(discovered())
  expect(choices.some(({ vendor }) => vendor === '')).toBe(false)
  expect(choices.reduce((sum, { devices }) => sum + devices, 0)).toBe(10150)
})
