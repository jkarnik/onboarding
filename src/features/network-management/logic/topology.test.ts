import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { initialNmState } from '../data/networkManagementStore'
import { SOURCES } from '../data/sampleData'
import type { NetworkManagementState } from '../types'
import { DEFAULT_NAMING_PATTERN, DEFAULT_NAMING_RULE, siteDevices } from './siteNaming'
import type { NamingRule } from './siteNaming'
import {
  TOPOLOGY_RUN_TICKS, TOPOLOGY_SOURCES_LABEL, advanceTopology, renameSite, runTopologyNow,
  setNamingRule, sitesView,
} from './topology'

type State = NetworkManagementState

// A site's id is `site-` plus its lower-cased code.
const HQ_ID = 'site-hq01'
const DC_ID = 'site-dc01'

const tick = (s: State, times: number): State => {
  let next = s
  for (let i = 0; i < times; i++) next = advanceTopology(next)
  return next
}
// A whole run: start the job, then tick it to the end.
const run = (s: State): State => tick(runTopologyNow(s), TOPOLOGY_RUN_TICKS)
const row = (s: State, id: string) => sitesView(s).find((r) => r.id === id)

const firstTwoParts: NamingRule = { mode: 'parts', from: 1, to: 2, separator: '-' }

test('a run takes four ticks', () => {
  expect(TOPOLOGY_RUN_TICKS).toBe(4)

  let s = runTopologyNow(initialNmState())
  expect(s.topology).toEqual({ status: 'running', runTicks: 0, runs: 0 })
  for (const runTicks of [1, 2, 3]) {
    s = advanceTopology(s)
    expect(s.topology).toEqual({ status: 'running', runTicks, runs: 0 })
  }
  s = advanceTopology(s)
  expect(s.topology).toEqual({ status: 'done', runTicks: 4, runs: 1 })
  expect(advanceTopology(s)).toBe(s) // nothing left to tick
})

test('a run in progress is not restarted, and a state with no run has nothing to tick', () => {
  const never = initialNmState()
  expect(advanceTopology(never)).toBe(never)

  const running = runTopologyNow(never)
  expect(running).not.toBe(never)
  expect(runTopologyNow(running)).toBe(running)
  const ticked = advanceTopology(running)
  expect(runTopologyNow(ticked)).toBe(ticked) // the count of ticks is not reset

  // A finished job runs again from tick 0, and the earlier run stays counted.
  expect(runTopologyNow(run(never)).topology).toEqual({ status: 'running', runTicks: 0, runs: 1 })
})

test('no sites before the first run', () => {
  const never = initialNmState()
  expect(sitesView(never)).toEqual([])

  const running = runTopologyNow(never)
  expect(sitesView(running)).toEqual([])
  expect(sitesView(tick(running, 3))).toEqual([]) // the first run has not finished yet
  expect(sitesView(tick(running, 4))).toHaveLength(123)
})

test('running twice keeps renames and 123 sites', () => {
  const renamed = renameSite(run(initialNmState()), HQ_ID, 'New York HQ')

  const again = runTopologyNow(renamed)
  expect(sitesView(again)).toHaveLength(123) // the list stays while the job runs again

  const second = tick(again, TOPOLOGY_RUN_TICKS)
  expect(second.topology).toEqual({ status: 'done', runTicks: 4, runs: 2 })
  expect(second.renames).toEqual({ [HQ_ID]: 'New York HQ' })

  const rows = sitesView(second)
  expect(rows).toHaveLength(123)
  expect(new Set(rows.map((r) => r.id)).size).toBe(123) // no site is listed twice
  expect(rows.find((r) => r.id === HQ_ID)).toMatchObject({ name: 'New York HQ', nameSource: 'you' })
})

test('lists the sites that need a name first, then every other site in list order', () => {
  const rows = sitesView(run(initialNmState()))

  // The two stores with factory-style hostnames are the last two sites in the shared list.
  const needName = ['site-str214', 'site-str215']
  expect(rows.slice(0, 2).map((r) => ({ id: r.id, name: r.name }))).toEqual([
    { id: 'site-str214', name: null },
    { id: 'site-str215', name: null },
  ])
  expect(rows.slice(2).every((r) => r.name !== null)).toBe(true)
  expect(rows.slice(2, 5).map((r) => r.id)).toEqual([HQ_ID, DC_ID, 'site-dc02']) // then list order
  expect(rows.map((r) => r.id)).toEqual([
    ...needName,
    ...ACME_SITES.map((site) => site.id).filter((id) => !needName.includes(id)),
  ])
})

test('a site that gets a name drops back to its place in the list, and clearing it brings it up', () => {
  const done = run(initialNmState())
  const ids = (s: State) => sitesView(s).map((r) => r.id)

  const named = renameSite(done, 'site-str214', 'Kiosk store')
  expect(ids(named).slice(0, 3)).toEqual(['site-str215', HQ_ID, DC_ID])
  expect(ids(named).slice(-1)).toEqual(['site-str214']) // the second to last of the list, last of the rest

  // Both named: nothing needs a name, so the list is the sample list.
  const bothNamed = renameSite(named, 'site-str215', 'Lab store')
  expect(ids(bothNamed)).toEqual(ACME_SITES.map((site) => site.id))

  // A blank rename takes the name away, so the site needs one again and moves back to the top.
  const cleared = renameSite(bothNamed, 'site-str214', '  ')
  expect(ids(cleared)).toEqual([
    'site-str214',
    ...ACME_SITES.map((site) => site.id).filter((id) => id !== 'site-str214'),
  ])
})

test('a blank rename clears it', () => {
  const done = run(initialNmState())
  const renamed = renameSite(done, HQ_ID, '  New York HQ  ')
  expect(renamed.renames).toEqual({ [HQ_ID]: 'New York HQ' }) // trimmed
  expect(row(renamed, HQ_ID)).toMatchObject({ name: 'New York HQ', nameSource: 'you' })

  const cleared = renameSite(renamed, HQ_ID, '   ')
  expect(Object.keys(cleared.renames)).toEqual([]) // the key is gone, not set to ''
  expect(row(cleared, HQ_ID)).toMatchObject({ name: 'NY-NYC-HQ01', nameSource: 'rule' })
})

test('a rename that changes nothing returns the same state', () => {
  const renamed = renameSite(run(initialNmState()), HQ_ID, 'New York HQ')
  expect(renameSite(renamed, HQ_ID, 'New York HQ')).toBe(renamed)
  expect(renameSite(renamed, HQ_ID, '  New York HQ ')).toBe(renamed)
  expect(renameSite(renamed, DC_ID, '')).toBe(renamed) // nothing to clear
  expect(renameSite(renamed, HQ_ID, 'NYC headquarters')).not.toBe(renamed)
})

test('the default rule names 121 sites and leaves 2 unnamed', () => {
  const rows = sitesView(run(initialNmState()))
  expect(rows.filter((r) => r.nameSource === 'rule')).toHaveLength(121)

  const unnamed = rows.filter((r) => r.name === null)
  expect(unnamed).toHaveLength(2)
  expect(unnamed.every((r) => r.nameSource === null)).toBe(true)
  const hostnames = unnamed.map((r) => ACME_SITES.find((site) => site.id === r.id)?.hostnameExample)
  expect(hostnames).toEqual(['kiosk7', 'lab_switch_02'])
})

test('naming a site that needed a name', () => {
  const done = run(initialNmState())
  const [needsName] = sitesView(done).filter((r) => r.name === null)

  const named = renameSite(done, needsName.id, 'Kiosk store, Philadelphia')
  expect(row(named, needsName.id)).toMatchObject({ name: 'Kiosk store, Philadelphia', nameSource: 'you' })
  expect(sitesView(named).filter((r) => r.name === null)).toHaveLength(1)
})

test('HQ lists Network Agent · Cisco Meraki', () => {
  expect(row(run(initialNmState()), HQ_ID)).toEqual({
    id: HQ_ID,
    name: 'NY-NYC-HQ01',
    nameSource: 'rule',
    devices: 652, // 640 Network Agent + 12 Cisco Meraki
    sources: 'Network Agent · Cisco Meraki',
    lastUpdated: 'Just now',
  })
})

test('sources list the vendors with devices at the site, Network Agent first', () => {
  const rows = sitesView(run(initialNmState()))
  const sources = (id: string) => rows.find((r) => r.id === id)?.sources

  expect(sources(DC_ID)).toBe('Network Agent')
  expect(sources('site-str405')).toBe('Network Agent') // TX-DAL-STR405
  expect(sources('site-str318')).toBe('Network Agent · Cisco Meraki') // CA-LAX-STR318
  expect(sources('site-str420')).toBe('Network Agent · Juniper Mist') // WA-SEA-STR420
  for (const r of rows) {
    expect(r.sources).toMatch(/^Network Agent( · Cisco Meraki)?( · Juniper Mist)?$/)
  }
})

test('the sources label names all three sources, as the source labels do', () => {
  expect(TOPOLOGY_SOURCES_LABEL).toBe('Network Agent · Cisco Meraki · Juniper Mist')
  const labels = [SOURCES['network-agent'], SOURCES['cisco-meraki'], SOURCES['juniper-mist']]
  expect(TOPOLOGY_SOURCES_LABEL).toBe(labels.join(' · '))
})

test('a site has the devices from every source', () => {
  const site = (id: string) => ACME_SITES.find((s) => s.id === id)!
  expect(siteDevices(site(HQ_ID))).toBe(652)
  expect(siteDevices(site('site-str420'))).toBe(site('site-str420').naDevices + 3) // Mist
  expect(siteDevices(site('site-str318'))).toBe(site('site-str318').naDevices + 4) // Meraki

  // The view lists the sites that need a name first, so the counts are matched to sites by id.
  const devices = new Map(sitesView(run(initialNmState())).map((r) => [r.id, r.devices]))
  expect(devices.size).toBe(123)
  expect(ACME_SITES.map((s) => devices.get(s.id))).toEqual(ACME_SITES.map(siteDevices))
})

test('setNamingRule renames the sites that have no rename of their own', () => {
  const done = renameSite(run(initialNmState()), HQ_ID, 'New York HQ')

  const shorter = setNamingRule(done, firstTwoParts)
  expect(shorter.naming).toEqual(firstTwoParts)
  expect(row(shorter, DC_ID)).toMatchObject({ name: 'TX-DAL', nameSource: 'rule' })
  expect(row(shorter, HQ_ID)).toMatchObject({ name: 'New York HQ', nameSource: 'you' })
  expect(sitesView(shorter).filter((r) => r.name === null)).toHaveLength(2)

  const pattern = setNamingRule(done, { mode: 'regex', pattern: DEFAULT_NAMING_PATTERN })
  expect(row(pattern, DC_ID)).toMatchObject({ name: 'TX-DAL-DC01', nameSource: 'rule' })
  expect(sitesView(pattern).filter((r) => r.nameSource === 'rule')).toHaveLength(120) // 121, less HQ
})

test('setNamingRule with the rule already saved returns the same state', () => {
  const done = run(initialNmState())
  expect(setNamingRule(done, { ...DEFAULT_NAMING_RULE })).toBe(done)

  const shorter = setNamingRule(done, firstTwoParts)
  expect(shorter).not.toBe(done)
  expect(setNamingRule(shorter, { ...firstTwoParts })).toBe(shorter)
  expect(setNamingRule(shorter, { mode: 'regex', pattern: DEFAULT_NAMING_PATTERN })).not.toBe(shorter)
})

test('the reducers and the view leave the state they are given alone', () => {
  const siteIds = ACME_SITES.map((site) => site.id)
  const done = run(initialNmState())
  const before = JSON.stringify(done)

  const one = renameSite(done, HQ_ID, 'New York HQ')
  const two = renameSite(one, DC_ID, 'Dallas DC')
  renameSite(two, HQ_ID, '')
  setNamingRule(done, firstTwoParts)
  runTopologyNow(done)
  advanceTopology(done)
  sitesView(two)

  expect(JSON.stringify(done)).toBe(before)
  expect(one.renames).toEqual({ [HQ_ID]: 'New York HQ' })
  expect(two.renames).toEqual({ [HQ_ID]: 'New York HQ', [DC_ID]: 'Dallas DC' })
  expect(ACME_SITES.map((site) => site.id)).toEqual(siteIds) // the shared list is never reordered
})
