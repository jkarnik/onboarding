import { createElement } from 'react'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test } from 'vitest'
import { DEFAULT_NAMING_RULE } from '../logic/siteNaming'
import {
  TOPOLOGY_RUN_TICKS, advanceTopology, renameSite, runTopologyNow, setNamingRule,
} from '../logic/topology'
import { NetworkManagementDemoControls } from '../NetworkManagementDemoControls'
import { SitesPage } from '../sites/SitesPage'
import { TaggingRulesPage } from '../tagging/TaggingRulesPage'
import type { CustomTagTarget, NetworkManagementState, NewRule } from '../types'
import { NETWORK_MANAGEMENT_KEY, addRule, initialNmState, nmStore } from './networkManagementStore'
import {
  DEVICES_BYS, NAMING_MODES, RULE_KINDS, SOURCE_FILTERS, TARGET_KINDS, TOPOLOGY_STATUSES,
} from './normalize'
import { SAMPLE_RULES } from './sampleData'

beforeEach(() => localStorage.clear())

// Saves `json` straight to storage, the way an older version or a hand edit would, and loads it.
// nmStore.update can't stand in for this: it keeps what it saves as it is, so nothing is repaired.
function loadSaved(json: string): NetworkManagementState {
  localStorage.setItem(NETWORK_MANAGEMENT_KEY, json)
  return nmStore.get()
}

const REGEX_RULE = SAMPLE_RULES[0] // rule-1, the location and type rule
const GOOD_RULE = SAMPLE_RULES[1] // rule-2, a custom tag on metrics

// Each list is built from a record keyed by its type, so a value added to the type and left out of
// the record fails to compile. Without that, a demo saved with the new value would load back at
// its default. These pin what the lists hold now.
test('accepts the source filters all, network-agent, cisco-meraki and juniper-mist', () => {
  expect(SOURCE_FILTERS).toEqual(['all', 'network-agent', 'cisco-meraki', 'juniper-mist'])
})

test('accepts the rule kinds regex and custom', () => {
  expect(RULE_KINDS).toEqual(['regex', 'custom'])
})

test('accepts the target kinds devices and metrics, and the devices "by" values', () => {
  expect(TARGET_KINDS).toEqual(['devices', 'metrics'])
  expect(DEVICES_BYS).toEqual(['selection', 'source', 'range'])
})

test('accepts the topology statuses never, running and done', () => {
  expect(TOPOLOGY_STATUSES).toEqual(['never', 'running', 'done'])
})

test('accepts the naming modes parts and regex', () => {
  expect(NAMING_MODES).toEqual(['parts', 'regex'])
})

// A regex rule with no pattern, which the rule form never saves. JSON.stringify leaves out a key
// whose value is undefined, so this is how a save missing a field is written.
const NO_PATTERN = {
  id: 'rule-9', kind: 'regex', name: 'No pattern', source: 'all', pattern: undefined, valueMaps: {},
}

// Each slice is repaired on its own: a wrong one takes its default and the good ones beside it are
// kept. The dropped rule-9 does not raise the counter: only the rules that are kept count.
test('repairs each slice', () => {
  const defaults = initialNmState()

  const state = loadSaved(JSON.stringify({
    rules: [NO_PATTERN, GOOD_RULE],
    nextRuleSeq: 3,
    topology: null,
    naming: { mode: 'regex', pattern: 5 },
    renames: { a: 3, 'site-hq01': 'New York HQ' },
  }))
  expect(state).toEqual({
    rules: [GOOD_RULE],
    nextRuleSeq: 3,
    topology: defaults.topology,
    naming: defaults.naming,
    renames: { 'site-hq01': 'New York HQ' },
  })

  // Each wrong slice alone, with the rest of the save left out, so the rest is the defaults.
  expect(loadSaved('{"topology":null}')).toEqual(defaults)
  expect(loadSaved('{"naming":{"mode":"regex","pattern":5}}')).toEqual(defaults)
  expect(loadSaved('{"renames":{"a":3}}')).toEqual(defaults)
  expect(loadSaved(JSON.stringify({ rules: [NO_PATTERN] })).rules).toEqual([])
})

// New rules are given ids from the counter, so it has to stay past every rule-N id in the list.
test('raises nextRuleSeq past saved ids', () => {
  const saved = (seq: unknown) =>
    JSON.stringify({ rules: [{ ...GOOD_RULE, id: 'rule-5' }], nextRuleSeq: seq })

  expect(loadSaved(saved(2)).nextRuleSeq).toBe(6) // behind the ids, so moved past them
  expect(loadSaved(saved('x')).nextRuleSeq).toBe(6) // not a counter, so 3, then moved past
  expect(loadSaved(saved(6)).nextRuleSeq).toBe(6) // just past them already
  expect(loadSaved(saved(40)).nextRuleSeq).toBe(40) // far past them, as after deletions
})

const CUSTOM_RULE: NewRule = {
  kind: 'custom',
  name: 'Meraki gear owned by NetOps',
  source: 'cisco-meraki',
  key: 'owner',
  value: 'netops',
  target: { kind: 'devices', by: 'source' },
}

// A save that is already valid has to come back as it went in: the next load runs what update()
// saved back through the normalizer. This one has a rule added, a finished run, a rule for naming
// and a rename, so it is what a customer who has used every page leaves behind.
test('keeps valid saved state as it is', () => {
  let state = addRule(initialNmState(), CUSTOM_RULE)
  state = runTopologyNow(state)
  for (let i = 0; i < TOPOLOGY_RUN_TICKS; i++) state = advanceTopology(state)
  state = setNamingRule(state, { mode: 'parts', from: 2, to: 3, separator: '_' })
  state = renameSite(state, 'site-hq01', 'New York HQ')
  expect(state.topology).toEqual({ status: 'done', runTicks: TOPOLOGY_RUN_TICKS, runs: 1 })

  expect(loadSaved(JSON.stringify(state))).toEqual(state)
})

// The Demo controls panel is part of every page and sits outside the error boundary, so a throw
// there blanks the whole app, not just a page. The topology job's clock reads the state every
// 500 ms from a timer, where nothing catches a throw either.
test('Demo controls and the Sites page render with "topology": null saved', () => {
  const saved = { ...initialNmState(), topology: null }
  localStorage.setItem(NETWORK_MANAGEMENT_KEY, JSON.stringify(saved))

  const controls = render(createElement(NetworkManagementDemoControls))
  expect(screen.getByRole('button', { name: 'Run the topology job' })).toBeEnabled()
  controls.unmount()

  render(createElement(SitesPage))
  expect(screen.getByRole('heading', { level: 1, name: 'Sites & topology' })).toBeInTheDocument()
  expect(screen.getByText('Last run: never')).toBeInTheDocument()
  expect(nmStore.get().topology).toEqual(initialNmState().topology)
  expect(() => nmStore.update(advanceTopology)).not.toThrow()
})

// JSON.stringify leaves out a key whose value is undefined, so those cases are rules missing a
// field. A rule that is not whole is left out and the rule beside it is kept.
test.each<[string, unknown]>([
  ['is null', null],
  ['is text', 'rule-9'],
  ['is a list', []],
  ['has no id', { ...REGEX_RULE, id: undefined }],
  ['has an id that is not text', { ...REGEX_RULE, id: 9 }],
  ['has no kind', { ...REGEX_RULE, kind: undefined }],
  ['has a kind that is not on the list', { ...REGEX_RULE, kind: 'script' }],
  ['has no source', { ...REGEX_RULE, source: undefined }],
  ['has a source that is not on the list', { ...REGEX_RULE, source: 'cisco' }],
  ['has a name that is not text', { ...REGEX_RULE, name: 7 }],
  ['has a pattern that is not text', { ...REGEX_RULE, pattern: ['^x'] }],
  ['has value maps that are null', { ...REGEX_RULE, valueMaps: null }],
  ['has no value maps', { ...REGEX_RULE, valueMaps: undefined }],
  ['has value maps that are a list', { ...REGEX_RULE, valueMaps: [] }],
  ['has a value map that is not a record', { ...REGEX_RULE, valueMaps: { type: 'Switch' } }],
  ['has a readable value that is not text', { ...REGEX_RULE, valueMaps: { type: { SW: 1 } } }],
  ['has a tag key that is not text', { ...GOOD_RULE, key: 1 }],
  ['has a tag value that is not text', { ...GOOD_RULE, value: null }],
])('drops a rule that %s', (_name, bad) => {
  const other = { ...GOOD_RULE, id: 'rule-4' }
  expect(loadSaved(JSON.stringify({ rules: [bad, other] })).rules).toEqual([other])
})

const GOOD_TARGETS: Array<[string, CustomTagTarget]> = [
  ['devices picked one by one', {
    kind: 'devices', by: 'selection', hostnames: ['TX-DAL-STR405-SW1', 'printer-3f-east'],
  }],
  ['the devices of a source', { kind: 'devices', by: 'source' }],
  ['the devices in a range', { kind: 'devices', by: 'range', cidr: '10.64.0.0/16' }],
  ['metrics', { kind: 'metrics', metrics: ['Optic receive power', 'CPU utilization'] }],
]

test.each(GOOD_TARGETS)('keeps a custom tag on %s', (_name, target) => {
  const rule = { ...GOOD_RULE, target }
  expect(loadSaved(JSON.stringify({ rules: [rule] })).rules).toEqual([rule])
})

test.each<[string, unknown]>([
  ['no target', undefined],
  ['a null target', null],
  ['a target that is a list', []],
  ['a target kind that is not on the list', { kind: 'hosts' }],
  ['a devices target with no "by"', { kind: 'devices' }],
  ['a devices target by something that is not on the list', { kind: 'devices', by: 'name' }],
  ['a selection with no hostnames', { kind: 'devices', by: 'selection' }],
  ['a selection with a hostname that is not text', {
    kind: 'devices', by: 'selection', hostnames: ['a', 3],
  }],
  ['a range with no cidr', { kind: 'devices', by: 'range' }],
  ['a range whose cidr is not text', { kind: 'devices', by: 'range', cidr: 24 }],
  ['a metrics target with no list', { kind: 'metrics' }],
  ['a metrics target with a metric that is not text', {
    kind: 'metrics', metrics: ['CPU utilization', null],
  }],
])('drops a custom tag with %s', (_name, target) => {
  const rules = [{ ...GOOD_RULE, target }, REGEX_RULE]
  expect(loadSaved(JSON.stringify({ rules })).rules).toEqual([REGEX_RULE])
})

test('keeps the order of the rules, and drops a repeat of an earlier id', () => {
  const first = { ...GOOD_RULE, id: 'rule-4', name: 'First' }
  const repeat = { ...REGEX_RULE, id: 'rule-4', name: 'Repeat' }
  const last = { ...REGEX_RULE, id: 'rule-1', name: 'Last' }

  expect(loadSaved(JSON.stringify({ rules: [first, repeat, last] })).rules).toEqual([first, last])
})

test('keeps only the known fields of a saved rule and its target', () => {
  const metrics = { kind: 'metrics', metrics: ['CPU utilization'] }
  const saved = { ...GOOD_RULE, extra: 1, target: { ...metrics, by: 'source' } }

  const state = loadSaved(JSON.stringify({ rules: [saved], legacy: true }))
  expect(state.rules).toEqual([{ ...GOOD_RULE, target: metrics }])
  expect(Object.keys(state).sort()).toEqual(
    ['naming', 'nextRuleSeq', 'renames', 'rules', 'topology'],
  )
})

// A rule is judged on its type alone. The forms don't save these, but the pages show their problem
// (no match, nothing to tag), so there is nothing to repair.
test('keeps a rule whose pattern, metrics or range the form would not save', () => {
  const rules = [
    { ...REGEX_RULE, id: 'rule-5', pattern: '(' },
    { ...GOOD_RULE, id: 'rule-6', target: { kind: 'metrics', metrics: [] } },
    { ...GOOD_RULE, id: 'rule-7', target: { kind: 'devices', by: 'range', cidr: 'ten' } },
  ]
  expect(loadSaved(JSON.stringify({ rules })).rules).toEqual(rules)
})

test.each(['null', '{}', '"x"', '5', 'true'])(
  'loads the sample rules for rules saved as %s',
  (value) => {
    const state = loadSaved(`{"rules":${value},"nextRuleSeq":9}`)

    expect(state.rules).toEqual(SAMPLE_RULES)
    expect(state.nextRuleSeq).toBe(9)
  },
)

test('keeps a list of no rules, and the counter that goes with it', () => {
  const state = loadSaved('{"rules":[],"nextRuleSeq":7}')

  expect(state.rules).toEqual([])
  expect(state.nextRuleSeq).toBe(7)
})

test.each<[string, string]>([
  ['zero', '0'],
  ['a negative number', '-4'],
  ['a fraction', '2.5'],
  ['text', '"7"'],
  ['null', 'null'],
  ['infinity', '1e999'], // JSON.parse turns this into Infinity
  ['a number past the whole numbers', '1e300'],
])('loads nextRuleSeq saved as %s as 3', (_name, value) => {
  expect(loadSaved(`{"rules":[],"nextRuleSeq":${value}}`).nextRuleSeq).toBe(3)
})

// Only an id of the form rule-3 counts: the forms never give a rule another kind of id.
test('moves the counter past rule-N ids only', () => {
  const ids = ['custom-12', 'rule-x', 'rule-', 'rule-2-copy', 'Rule-30']
  const rules = ids.map((id) => ({ ...GOOD_RULE, id }))
  expect(loadSaved(JSON.stringify({ rules, nextRuleSeq: 4 })).nextRuleSeq).toBe(4)
})

test.each(TOPOLOGY_STATUSES)('keeps a saved topology job that is %s', (status) => {
  const topology = { status, runTicks: 2, runs: 5 }
  expect(loadSaved(JSON.stringify({ topology })).topology).toEqual(topology)
})

// The three fields describe one job, so any one of them being wrong takes the whole job back to
// its default.
test.each<[string, unknown]>([
  ['null', null],
  ['a list', []],
  ['text', 'done'],
  ['no fields', {}],
  ['a status that is not on the list', { status: 'paused', runTicks: 0, runs: 0 }],
  ['no status', { runTicks: 0, runs: 0 }],
  ['a negative tick count', { status: 'running', runTicks: -1, runs: 0 }],
  ['a tick count with a fraction', { status: 'running', runTicks: 1.5, runs: 0 }],
  ['a tick count that is text', { status: 'running', runTicks: '2', runs: 0 }],
  ['a negative run count', { status: 'done', runTicks: 4, runs: -1 }],
  ['a run count that is null', { status: 'done', runTicks: 4, runs: null }],
  ['no run count', { status: 'done', runTicks: 4 }],
])('loads the default topology job for %s', (_name, topology) => {
  const state = loadSaved(JSON.stringify({ topology, renames: { 'site-hq01': 'New York HQ' } }))

  expect(state.topology).toEqual({ status: 'never', runTicks: 0, runs: 0 })
  expect(state.renames).toEqual({ 'site-hq01': 'New York HQ' }) // the field beside it is kept
})

test.each<[string, unknown]>([
  ['parts', { mode: 'parts', from: 2, to: 2, separator: '_' }],
  ['parts with a longer separator', { mode: 'parts', from: 1, to: 4, separator: ' - ' }],
  ['a pattern', { mode: 'regex', pattern: '^(?<site>.+)-SW1$' }],
])('keeps a saved naming rule of %s', (_name, naming) => {
  expect(loadSaved(JSON.stringify({ naming })).naming).toEqual(naming)
})

test.each<[string, unknown]>([
  ['null', null],
  ['a list', []],
  ['text', 'parts'],
  ['no mode', { from: 1, to: 3, separator: '-' }],
  ['a mode that is not on the list', { mode: 'glob', pattern: '*' }],
  ['a pattern that is not text', { mode: 'regex', pattern: 5 }],
  ['no pattern', { mode: 'regex' }],
  ['a first part below 1', { mode: 'parts', from: 0, to: 3, separator: '-' }],
  ['a last part below 1', { mode: 'parts', from: 1, to: 0, separator: '-' }],
  ['a part with a fraction', { mode: 'parts', from: 1.5, to: 3, separator: '-' }],
  ['a part that is text', { mode: 'parts', from: '1', to: 3, separator: '-' }],
  ['a separator that is not text', { mode: 'parts', from: 1, to: 3, separator: 5 }],
  ['no separator', { mode: 'parts', from: 1, to: 3 }],
])('loads the default naming rule for %s', (_name, naming) => {
  expect(loadSaved(JSON.stringify({ naming })).naming).toEqual(DEFAULT_NAMING_RULE)
})

test.each(['null', '[]', '"x"', '5', 'true'])(
  'loads no renames for renames saved as %s',
  (value) => {
    expect(loadSaved(`{"renames":${value}}`).renames).toEqual({})
  },
)

// A blank name would give a site no name at all, because the pages read any name that is not empty
// as the customer's own.
test('keeps the renames that are names and drops the rest', () => {
  const renames = {
    'site-hq01': 'New York HQ', a: 3, b: '', c: '   ', d: null, e: ['x'], f: { name: 'x' },
    'site-dal': 'Dallas',
  }
  expect(loadSaved(JSON.stringify({ renames })).renames).toEqual({
    'site-hq01': 'New York HQ', 'site-dal': 'Dallas',
  })
})

// The store hands the normalizer only a saved object; anything else it loads as the defaults. A
// field that is every wrong kind at once still comes out at its default, field by field.
test('loads the defaults for a save that has nothing usable in it', () => {
  expect(loadSaved('{}')).toEqual(initialNmState())
  expect(loadSaved('{"unknown":1}')).toEqual(initialNmState())

  const wrong = loadSaved(JSON.stringify({
    rules: 'x', nextRuleSeq: 'x', topology: 5, naming: [], renames: true,
  }))
  expect(wrong).toEqual(initialNmState())
})

// The Tagging rules page lists a card for each rule and reads the value maps, the target and the
// source of every one, so it is the page most exposed to a wrong-shaped rule.
test('the Tagging rules page renders with wrong-shaped rules saved', () => {
  const rules = [
    { ...REGEX_RULE, id: 'rule-5', name: 'No value maps', valueMaps: null },
    null,
    { ...GOOD_RULE, id: 'rule-6', name: 'No target', target: null },
    { ...GOOD_RULE, id: 'rule-7', name: 'Unknown source', source: 'cisco' },
    GOOD_RULE,
  ]
  localStorage.setItem(NETWORK_MANAGEMENT_KEY, JSON.stringify({ ...initialNmState(), rules }))

  render(createElement(MemoryRouter, null, createElement(TaggingRulesPage)))
  expect(screen.getByText(GOOD_RULE.name)).toBeInTheDocument()
  for (const name of ['No value maps', 'No target', 'Unknown source']) {
    expect(screen.queryByText(name)).not.toBeInTheDocument()
  }
})
