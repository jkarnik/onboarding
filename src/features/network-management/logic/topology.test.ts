import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { initialNmState } from '../data/networkManagementStore'
import { normalizeNm } from '../data/normalize'
import { SOURCES } from '../data/sampleData'
import type { NetworkManagementState } from '../types'
import { DEFAULT_NAMING_PATTERN, DEFAULT_NAMING_RULE, siteDevices } from './siteNaming'
import type { NamingRule } from './siteNaming'
import {
  TOPOLOGY_RUN_TICKS, TOPOLOGY_SOURCES_LABEL, advanceTopology, renameSite, runTopologyNow,
  setNamingRule, sitesSummary, sitesView,
} from './topology'
import type { SiteRow } from './topology'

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

test('entity-ID sites are listed first, the rest in sample order', () => {
  const rows = sitesView(run(initialNmState()))

  // The two stores with no tags are the last two sites in the shared list.
  const entityIds = ['site-str214', 'site-str215']
  expect(rows.slice(0, 2).map((r) => ({ id: r.id, name: r.name, nameSource: r.nameSource }))).toEqual([
    { id: 'site-str214', name: 'site-str214', nameSource: 'entity-id' },
    { id: 'site-str215', name: 'site-str215', nameSource: 'entity-id' },
  ])
  expect(rows.slice(2).every((r) => r.nameSource !== 'entity-id')).toBe(true)
  expect(rows.slice(2, 5).map((r) => r.id)).toEqual([HQ_ID, DC_ID, 'site-dc02']) // then list order
  expect(rows.map((r) => r.id)).toEqual([
    ...entityIds,
    ...ACME_SITES.map((site) => site.id).filter((id) => !entityIds.includes(id)),
  ])
})

test('the entity-ID sites stay first after another run and after a reload', () => {
  const done = renameSite(run(initialNmState()), 'site-str233', 'Atlanta flagship')
  const ids = (s: State) => sitesView(s).map((r) => r.id)

  expect(ids(run(done))).toEqual(ids(done))

  // A saved state comes back through the normalizer, as the store loads it.
  const reloaded = normalizeNm(JSON.parse(JSON.stringify(done)), initialNmState())
  expect(sitesView(reloaded)).toEqual(sitesView(done))
  expect(ids(reloaded).slice(0, 2)).toEqual(['site-str214', 'site-str215'])
})

test('a site that gets a name drops back to its place in the list, and clearing it brings it up', () => {
  const done = run(initialNmState())
  const ids = (s: State) => sitesView(s).map((r) => r.id)

  const named = renameSite(done, 'site-str214', 'Kiosk store')
  expect(ids(named).slice(0, 3)).toEqual(['site-str215', HQ_ID, DC_ID])
  expect(ids(named).slice(-1)).toEqual(['site-str214']) // the second to last of the list, last of the rest

  // Both named: no site shows its entity ID, so the list is the sample list.
  const bothNamed = renameSite(named, 'site-str215', 'Lab store')
  expect(ids(bothNamed)).toEqual(ACME_SITES.map((site) => site.id))

  // A blank rename takes the name away, so the site shows its entity ID again and moves back to the top.
  const cleared = renameSite(bothNamed, 'site-str214', '  ')
  expect(ids(cleared)).toEqual([
    'site-str214',
    ...ACME_SITES.map((site) => site.id).filter((id) => id !== 'site-str214'),
  ])
})

test('a blank rename clears it', () => {
  const done = run(initialNmState())
  const renamed = renameSite(done, HQ_ID, '  NYC headquarters  ')
  expect(renamed.renames).toEqual({ [HQ_ID]: 'NYC headquarters' }) // trimmed
  expect(row(renamed, HQ_ID)).toMatchObject({ name: 'NYC headquarters', nameSource: 'you' })

  // The site goes back to the name in its SD-WAN tags.
  const cleared = renameSite(renamed, HQ_ID, '   ')
  expect(Object.keys(cleared.renames)).toEqual([]) // the key is gone, not set to ''
  expect(row(cleared, HQ_ID)).toMatchObject({ name: 'New York HQ', nameSource: 'tag' })
})

test('a rename that changes nothing returns the same state', () => {
  const renamed = renameSite(run(initialNmState()), HQ_ID, 'New York HQ')
  expect(renameSite(renamed, HQ_ID, 'New York HQ')).toBe(renamed)
  expect(renameSite(renamed, HQ_ID, '  New York HQ ')).toBe(renamed)
  expect(renameSite(renamed, DC_ID, '')).toBe(renamed) // nothing to clear
  expect(renameSite(renamed, HQ_ID, 'NYC headquarters')).not.toBe(renamed)
})

test('118 sites are named from their tags, 3 suggested, 2 show their entity ID', () => {
  const rows = sitesView(run(initialNmState()))
  const named = (nameSource: SiteRow['nameSource']) => rows.filter((r) => r.nameSource === nameSource)

  expect(named('tag')).toHaveLength(118)
  expect(named('suggested').map((r) => r.name).sort()).toEqual([
    'Atlanta Store 233', 'Chicago Store 150', 'Seattle Store 420',
  ])
  expect(named('entity-id').map((r) => r.id)).toEqual(['site-str214', 'site-str215'])
  expect(named('you')).toHaveLength(0) // nobody has renamed a site yet
  // Every row says where its name came from.
  expect(rows.every((r) => r.name !== '' && r.namedFrom !== '')).toBe(true)
})

test('naming a site that shows its entity ID', () => {
  const done = run(initialNmState())
  const [first] = sitesView(done)
  expect(first.nameSource).toBe('entity-id')

  const named = renameSite(done, first.id, 'Kiosk store, Philadelphia')
  expect(row(named, first.id)).toMatchObject({
    name: 'Kiosk store, Philadelphia', nameSource: 'you', namedFrom: 'Renamed by you',
  })
  expect(sitesView(named).filter((r) => r.nameSource === 'entity-id')).toHaveLength(1)
})

test('HQ lists Network Agent · Cisco Meraki', () => {
  expect(row(run(initialNmState()), HQ_ID)).toEqual({
    id: HQ_ID,
    name: 'New York HQ',
    nameSource: 'tag',
    namedFrom: 'SD-WAN tag site_name',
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

test('the summary counts what applies now', () => {
  const done = run(initialNmState())
  const summary = (s: State) => sitesSummary(sitesView(s))
  const fresh = '123 sites · 118 named from SD-WAN tags · 3 suggested · 2 showing their entity ID'
  expect(summary(done)).toBe(fresh)

  // A renamed site leaves its group, and the line ends with how many were renamed.
  const renamed = renameSite(done, 'site-str233', 'Atlanta flagship')
  expect(summary(renamed)).toBe(
    '123 sites · 118 named from SD-WAN tags · 2 suggested · 2 showing their entity ID · 1 renamed by you',
  )

  // Clearing the rename brings the suggestion back, and the counts with it.
  const cleared = renameSite(renamed, 'site-str233', '')
  expect(row(cleared, 'site-str233')).toMatchObject({
    name: 'Atlanta Store 233', nameSource: 'suggested', namedFrom: 'SD-WAN tags city=ATL store=233',
  })
  expect(summary(cleared)).toBe(fresh)
})

test('the summary leaves out a group that has no site', () => {
  const done = run(initialNmState())

  // Naming both sites that show their entity ID empties that group.
  const named = renameSite(renameSite(done, 'site-str214', 'Kiosk store'), 'site-str215', 'Lab store')
  expect(sitesSummary(sitesView(named))).toBe(
    '123 sites · 118 named from SD-WAN tags · 3 suggested · 2 renamed by you',
  )
  expect(sitesSummary([])).toBe('0 sites')
})

test('the summary reads right for one site of a kind', () => {
  const rows = sitesView(renameSite(run(initialNmState()), HQ_ID, 'Head office'))
  const one = (nameSource: SiteRow['nameSource']) => rows.find((r) => r.nameSource === nameSource)!

  expect(sitesSummary([one('tag'), one('suggested'), one('entity-id')])).toBe(
    '3 sites · 1 named from SD-WAN tags · 1 suggested · 1 showing its entity ID',
  )
  expect(sitesSummary([one('tag'), one('suggested'), one('entity-id'), one('you')])).toBe(
    '4 sites · 1 named from SD-WAN tags · 1 suggested · 1 showing its entity ID · 1 renamed by you',
  )
  expect(sitesSummary([one('entity-id')])).toBe('1 site · 1 showing its entity ID')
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
