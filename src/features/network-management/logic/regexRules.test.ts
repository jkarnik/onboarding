import { expect, test } from 'vitest'
import type { RegexRule } from '../types'
import { SAMPLE_DEVICES, SAMPLE_REGEX_PATTERN, SAMPLE_RULES } from '../data/sampleData'
import {
  applyRegexRule, devicesForSource, namedGroups, patternProblem, previewRegexRule,
} from './regexRules'

// The first sample rule is the regex rule; the guard fails loudly if the samples ever change order.
const [firstSample] = SAMPLE_RULES
if (firstSample.kind !== 'regex') throw new Error('SAMPLE_RULES[0] should be the regex rule')
const sampleRule: RegexRule = firstSample

test('turns hostname parts into tags', () => {
  expect(applyRegexRule(sampleRule, 'TX-DAL-STR405-SW1')).toEqual({
    state: 'TX', city: 'DAL', site: 'STR405', type: 'Switch',
  })
})

test('keeps unknown codes as they are', () => {
  const rule = { pattern: sampleRule.pattern, valueMaps: { type: {} } }

  expect(applyRegexRule(rule, 'TX-DAL-STR405-SW1')).toEqual({
    state: 'TX', city: 'DAL', site: 'STR405', type: 'SW',
  })
})

test('returns null for a non-matching name or an invalid pattern', () => {
  expect(applyRegexRule(sampleRule, 'printer-3f-east')).toBeNull()
  expect(applyRegexRule({ pattern: '(', valueMaps: {} }, 'TX-DAL-STR405-SW1')).toBeNull()
})

test('previews matches and non-matches', () => {
  const all = previewRegexRule(sampleRule, SAMPLE_DEVICES)
  expect(all).toMatchObject({ matched: 13, total: 16 })
  expect(all.rows.map((row) => row.device)).toEqual(SAMPLE_DEVICES)
  expect(all.rows[0].tags).toEqual({ state: 'TX', city: 'DAL', site: 'STR405', type: 'Switch' })
  expect(all.rows.filter((row) => row.tags === null).map((row) => row.device.hostname)).toEqual([
    'printer-3f-east', 'lab-switch-old', 'Mist-AP-guest-12',
  ])

  const meraki = previewRegexRule({ ...sampleRule, source: 'cisco-meraki' }, SAMPLE_DEVICES)
  expect(meraki).toMatchObject({ matched: 3, total: 3 })

  const mist = previewRegexRule({ ...sampleRule, source: 'juniper-mist' }, SAMPLE_DEVICES)
  expect(mist).toMatchObject({ matched: 2, total: 3 })
})

test('explains what is wrong with a pattern', () => {
  expect(patternProblem('')).toBe('Enter a pattern.')
  expect(patternProblem('(')).toBe("This isn't a valid regular expression.")
  expect(patternProblem('^TX-')).toBe('Add a named group, like (?<site>…), to create tags.')
  expect(patternProblem(SAMPLE_REGEX_PATTERN)).toBeNull()
})

test('lists named groups in order', () => {
  expect(namedGroups(SAMPLE_REGEX_PATTERN)).toEqual(['state', 'city', 'site', 'type'])
})

test('picks devices by source without changing the list', () => {
  const before = [...SAMPLE_DEVICES]

  expect(devicesForSource('all', SAMPLE_DEVICES)).toEqual(SAMPLE_DEVICES)
  expect(devicesForSource('juniper-mist', SAMPLE_DEVICES).map((d) => d.hostname)).toEqual([
    'WA-SEA-STR420-AP1', 'CO-DEN-STR377-AP3', 'Mist-AP-guest-12',
  ])
  expect(SAMPLE_DEVICES).toEqual(before)
})

test('skips named groups that took no part in the match', () => {
  const rule = { pattern: '^(?<site>[A-Z]+)(?:-(?<unit>\\d+))?$', valueMaps: {} }

  expect(applyRegexRule(rule, 'HQ-7')).toStrictEqual({ site: 'HQ', unit: '7' })
  expect(applyRegexRule(rule, 'HQ')).toStrictEqual({ site: 'HQ' }) // no "unit" key at all
})

test('matches nothing while the pattern is empty', () => {
  const rule: Pick<RegexRule, 'pattern' | 'valueMaps' | 'source'> = {
    pattern: '', valueMaps: {}, source: 'all',
  }

  expect(applyRegexRule(rule, 'TX-DAL-STR405-SW1')).toBeNull()
  expect(previewRegexRule(rule, SAMPLE_DEVICES)).toMatchObject({ matched: 0, total: 16 })
})

test('does not mistake built-in object names for codes', () => {
  const rule = { pattern: '^(?<type>[a-z]+)$', valueMaps: { type: {} } }

  expect(applyRegexRule(rule, 'constructor')).toEqual({ type: 'constructor' })
  expect(applyRegexRule(rule, 'toString')).toEqual({ type: 'toString' })
})

test('ignores lookbehinds when listing named groups', () => {
  expect(namedGroups('(?<=TX-)(?<site>[A-Z]+)(?<!X)')).toEqual(['site'])
  expect(patternProblem('(?<=TX-)[A-Z]+')).toBe('Add a named group, like (?<site>…), to create tags.')
})

test('lists a repeated group name once', () => {
  expect(namedGroups('(?<site>[A-Z]+)|(?<site>\\d+)(?<unit>\\d)')).toEqual(['site', 'unit'])
})

test('leaves the rule, its value maps and the devices unchanged', () => {
  const rule = JSON.stringify(sampleRule)
  const devices = JSON.stringify(SAMPLE_DEVICES)

  previewRegexRule(sampleRule, SAMPLE_DEVICES)

  expect(JSON.stringify(sampleRule)).toBe(rule)
  expect(JSON.stringify(SAMPLE_DEVICES)).toBe(devices)
})

test('finds the readable value for a code written in lowercase', () => {
  // The pattern ignores case, so a lowercase hostname matches. Codes are stored in uppercase.
  expect(applyRegexRule(sampleRule, 'tx-dal-str405-sw1')).toEqual({
    state: 'tx', city: 'dal', site: 'str405', type: 'Switch',
  })

  // A code mapped exactly as the hostname spells it still wins over its uppercase twin.
  const rule = { pattern: sampleRule.pattern, valueMaps: { type: { sw: 'Soft switch', SW: 'Switch' } } }
  expect(applyRegexRule(rule, 'TX-DAL-STR405-sw1')).toMatchObject({ type: 'Soft switch' })
  expect(applyRegexRule(rule, 'TX-DAL-STR405-Sw1')).toMatchObject({ type: 'Switch' })
})
