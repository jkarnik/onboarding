import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import {
  DEFAULT_NAMING_PATTERN, DEFAULT_NAMING_RULE, namingRuleProblem, namingSummary, previewNaming,
  siteNameFromHostname,
} from './siteNaming'
import type { NamingRule } from './siteNaming'

const partsRule = (from: number, to: number, separator = '-'): NamingRule => ({
  mode: 'parts', from, to, separator,
})
const regexRule = (pattern: string): NamingRule => ({ mode: 'regex', pattern })

const PARTS_PROBLEM = 'Pick parts in order, like 1 to 3.'
const REGEX_PROBLEM = "This isn't a valid regular expression."

test('the default rule takes parts 1 to 3 split on a dash', () => {
  expect(DEFAULT_NAMING_RULE).toEqual({ mode: 'parts', from: 1, to: 3, separator: '-' })
  expect(namingRuleProblem(DEFAULT_NAMING_RULE)).toBeNull()
})

test('the default rule names a site from a device hostname', () => {
  expect(siteNameFromHostname(DEFAULT_NAMING_RULE, 'TX-DAL-STR405-SW1')).toBe('TX-DAL-STR405')
  expect(siteNameFromHostname(DEFAULT_NAMING_RULE, 'NY-NYC-HQ01-RTR1')).toBe('NY-NYC-HQ01')
})

test('the default rule cannot name a hostname with fewer than three parts', () => {
  expect(siteNameFromHostname(DEFAULT_NAMING_RULE, 'kiosk7')).toBeNull()
  expect(siteNameFromHostname(DEFAULT_NAMING_RULE, 'lab_switch_02')).toBeNull()
  // Exactly three parts is enough.
  expect(siteNameFromHostname(DEFAULT_NAMING_RULE, 'TX-DAL-STR405')).toBe('TX-DAL-STR405')
})

test('parts need at least as many parts as the rule reaches', () => {
  expect(siteNameFromHostname(partsRule(2, 5), 'TX-DAL-STR405-SW1')).toBeNull()
  expect(siteNameFromHostname(partsRule(2, 4), 'TX-DAL-STR405-SW1')).toBe('DAL-STR405-SW1')
})

test('joins the chosen parts with the separator', () => {
  expect(siteNameFromHostname(partsRule(1, 2), 'TX-DAL-STR405-SW1')).toBe('TX-DAL')
  expect(siteNameFromHostname(partsRule(2, 3), 'TX-DAL-STR405-SW1')).toBe('DAL-STR405')
  expect(siteNameFromHostname(partsRule(3, 3), 'TX-DAL-STR405-SW1')).toBe('STR405')
  expect(siteNameFromHostname(partsRule(1, 2, '_'), 'lab_switch_02')).toBe('lab_switch')
})

test('splits on the separator as typed, not as a pattern', () => {
  expect(siteNameFromHostname(partsRule(2, 3, '.'), 'sw1.dal.acme.example')).toBe('dal.acme')
  expect(siteNameFromHostname(partsRule(1, 2, '--'), 'tx--dal--sw1')).toBe('tx--dal')
})

test('a blank result is no name', () => {
  expect(siteNameFromHostname(partsRule(1, 1), '-DAL-STR405')).toBeNull()
  expect(siteNameFromHostname(regexRule('^()'), 'TX-DAL-STR405-SW1')).toBeNull()
})

test('the default pattern holds a single backslash at run time', () => {
  expect(DEFAULT_NAMING_PATTERN).toBe(String.raw`^([A-Z]{2}-[A-Z]{3}-[A-Z]+\d+)`)
  expect(namingRuleProblem(regexRule(DEFAULT_NAMING_PATTERN))).toBeNull()
})

test('the default pattern names a site from a device hostname', () => {
  const rule = regexRule(DEFAULT_NAMING_PATTERN)

  expect(siteNameFromHostname(rule, 'TX-DAL-STR405-SW1')).toBe('TX-DAL-STR405')
  expect(siteNameFromHostname(rule, 'TX-DAL-DC01-FW2')).toBe('TX-DAL-DC01')
  expect(siteNameFromHostname(rule, 'kiosk7')).toBeNull()
  expect(siteNameFromHostname(rule, 'lab_switch_02')).toBeNull()
})

test('a regex takes the site group, else group 1, else the whole match', () => {
  const hostname = 'TX-DAL-STR405-SW1'

  expect(siteNameFromHostname(regexRule('^(TX)-(?<site>DAL-STR405)'), hostname)).toBe('DAL-STR405')
  expect(siteNameFromHostname(regexRule('^(TX-DAL)-STR405'), hostname)).toBe('TX-DAL')
  expect(siteNameFromHostname(regexRule('^TX-DAL-STR405'), hostname)).toBe('TX-DAL-STR405')
})

test('a regex that does not match names nothing', () => {
  expect(siteNameFromHostname(regexRule('^(NJ-[A-Z]+)'), 'TX-DAL-STR405-SW1')).toBeNull()
})

test('a regex ignores case but keeps the hostname as it is spelled', () => {
  expect(siteNameFromHostname(regexRule('^(tx-dal-str\\d+)'), 'TX-DAL-STR405-SW1')).toBe('TX-DAL-STR405')
})

test('an invalid regex names nothing and says why', () => {
  const rule = regexRule('(')

  expect(siteNameFromHostname(rule, 'TX-DAL-STR405-SW1')).toBeNull()
  expect(namingRuleProblem(rule)).toBe(REGEX_PROBLEM)
})

test('a blank pattern is not a rule', () => {
  expect(namingRuleProblem(regexRule(''))).toBe(REGEX_PROBLEM)
  expect(namingRuleProblem(regexRule('   '))).toBe(REGEX_PROBLEM)
  expect(siteNameFromHostname(regexRule(''), 'TX-DAL-STR405-SW1')).toBeNull()
})

test('explains what is wrong with a parts rule', () => {
  expect(namingRuleProblem(partsRule(3, 1))).toBe(PARTS_PROBLEM)
  expect(namingRuleProblem(partsRule(0, 2))).toBe(PARTS_PROBLEM)
  expect(namingRuleProblem(partsRule(1.5, 3))).toBe(PARTS_PROBLEM)
  expect(namingRuleProblem(partsRule(Number.NaN, 3))).toBe(PARTS_PROBLEM)
  expect(namingRuleProblem(partsRule(1, 3, ''))).toBe('Enter a separator.')
  expect(namingRuleProblem(partsRule(2, 2))).toBeNull()
})

test('a parts rule with a problem names nothing', () => {
  expect(siteNameFromHostname(partsRule(3, 1), 'TX-DAL-STR405-SW1')).toBeNull()
  expect(siteNameFromHostname(partsRule(1, 3, ''), 'TX-DAL-STR405-SW1')).toBeNull()
})

test('previews the default rule over the sample sites', () => {
  const preview = previewNaming(DEFAULT_NAMING_RULE, ACME_SITES)

  expect(preview).toMatchObject({ named: 121, unnamed: 2 })
  expect(preview.rows).toHaveLength(123)
  // Rows follow the site list: the HQ, the two data centers, then the stores.
  expect(preview.rows[0]).toEqual({ hostname: 'NY-NYC-HQ01-RTR1', name: 'NY-NYC-HQ01', devices: 652 })
  expect(preview.rows.slice(1, 3).map((row) => row.name)).toEqual(['TX-DAL-DC01', 'NJ-SEC-DC02'])
  // The two stores that kept factory-style hostnames are the ones that need a name.
  const unnamed = preview.rows.filter((row) => row.name === null)
  expect(unnamed.map((row) => row.hostname)).toEqual(['kiosk7', 'lab_switch_02'])
})

test('counts the devices from every source', () => {
  const preview = previewNaming(DEFAULT_NAMING_RULE, ACME_SITES)
  const everySource = ACME_SITES.map((site) => site.naDevices + site.merakiDevices + site.mistDevices)

  expect(preview.rows.map((row) => row.devices)).toEqual(everySource)
  // The HQ has 640 Network Agent devices and 12 from Cisco Meraki.
  expect(preview.rows[0].devices).toBe(640 + 12)
})

test('the default pattern names the same 121 sites as the default rule', () => {
  const byParts = previewNaming(DEFAULT_NAMING_RULE, ACME_SITES)
  const byPattern = previewNaming(regexRule(DEFAULT_NAMING_PATTERN), ACME_SITES)

  expect(byPattern).toMatchObject({ named: 121, unnamed: 2 })
  expect(byPattern.rows).toEqual(byParts.rows)
})

test('an invalid rule leaves every site unnamed', () => {
  expect(previewNaming(regexRule('('), ACME_SITES)).toMatchObject({ named: 0, unnamed: 123 })
  expect(previewNaming(partsRule(3, 1), ACME_SITES)).toMatchObject({ named: 0, unnamed: 123 })
})

test('the summary for the sample sites is the spec line', () => {
  const { named, unnamed } = previewNaming(DEFAULT_NAMING_RULE, ACME_SITES)

  expect(namingSummary(named, unnamed)).toBe('121 sites named by the rule · 2 need a name')
})

test('the summary reads right for one site and for none', () => {
  expect(namingSummary(1, 1)).toBe('1 site named by the rule · 1 needs a name')
  expect(namingSummary(2, 1)).toBe('2 sites named by the rule · 1 needs a name')
  expect(namingSummary(1, 2)).toBe('1 site named by the rule · 2 need a name')
  expect(namingSummary(0, 0)).toBe('0 sites named by the rule · 0 need a name')
})

test('the summary adds how many sites were renamed, only when some were', () => {
  // Naming both sites that needed a name: nothing is left for the rule to name or to be missing.
  expect(namingSummary(121, 0, 2)).toBe('121 sites named by the rule · 0 need a name · 2 renamed')
  expect(namingSummary(120, 2, 1)).toBe('120 sites named by the rule · 2 need a name · 1 renamed')
  expect(namingSummary(1, 1, 1)).toBe('1 site named by the rule · 1 needs a name · 1 renamed')
})

test('the summary reads as before when nothing was renamed', () => {
  expect(namingSummary(121, 2, 0)).toBe('121 sites named by the rule · 2 need a name')
  expect(namingSummary(121, 2)).toBe(namingSummary(121, 2, 0))
})
