import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import type { AcmeSite } from '../../../sample/acmeRetail'
import { CITY_NAMES, SUGGESTED_NAMES, siteTags } from './sdwanTags'

type Tags = Readonly<Record<string, string>>

function site(id: string): Readonly<AcmeSite> {
  const found = ACME_SITES.find((s) => s.id === id)
  if (!found) throw new Error(`${id} is not in the sample`)
  return found
}

// A site's tags give it a name, give it only the parts of one (its city and store number), or
// give it nothing to go on.
const hasName = (tags: Tags) => 'site_name' in tags
const hasOnlyParts = (tags: Tags) => !hasName(tags) && 'city' in tags && 'store' in tags
const hasNothing = (tags: Tags) => Object.keys(tags).length === 0

test('118 sites have a site_name tag, 3 only parts, 2 none', () => {
  const tags = ACME_SITES.map((s) => siteTags(s))
  expect(tags).toHaveLength(123)
  expect(tags.filter(hasName)).toHaveLength(118)
  expect(tags.filter(hasOnlyParts)).toHaveLength(3)
  expect(tags.filter(hasNothing)).toHaveLength(2)
})

test("a store's site_name is its city and number", () => {
  expect(siteTags(site('site-str405'))).toEqual({
    site_name: 'Dallas Store 405',
    city: 'DAL',
    store: '405',
  })
  // A city of more than one word reads the same way.
  expect(siteTags(site('site-str105')).site_name).toBe('San Francisco Store 105')
})

// They carry a name and nothing else: no city and no store number, which only a store has.
test('the HQ and data centers have only a name', () => {
  expect(siteTags(site('site-hq01'))).toEqual({ site_name: 'New York HQ' })
  expect(siteTags(site('site-dc01'))).toEqual({ site_name: 'Dallas Data Center' })
  expect(siteTags(site('site-dc02'))).toEqual({ site_name: 'Secaucus Data Center' })
})

test('Atlanta 233 has only its parts', () => {
  expect(siteTags(site('site-str233'))).toEqual({ city: 'ATL', store: '233' })
})

test('the two factory-named stores have no tags', () => {
  const factoryNamed = ACME_SITES.filter(
    (s) => ['kiosk7', 'lab_switch_02'].includes(s.hostnameExample),
  )
  expect(factoryNamed).toHaveLength(2)
  for (const s of factoryNamed) expect(siteTags(s), s.id).toEqual({})
})

test('every city code of the sample has a name', () => {
  for (const s of ACME_SITES) expect(CITY_NAMES[s.city], `${s.id} (${s.city})`).toBeTruthy()
  // The names with more than one word, or a dot, are the easy ones to get wrong.
  expect(CITY_NAMES).toMatchObject({
    LAS: 'Las Vegas',
    LAX: 'Los Angeles',
    NYC: 'New York',
    SFO: 'San Francisco',
    SLC: 'Salt Lake City',
    STL: 'St. Louis',
  })
})

test('the canned suggestions name the three parts-only stores', () => {
  expect(SUGGESTED_NAMES).toEqual({
    'site-str233': 'Atlanta Store 233',
    'site-str150': 'Chicago Store 150',
    'site-str420': 'Seattle Store 420',
  })

  // They are exactly the stores with only parts, and each one reads out of its own parts.
  const partsOnly = ACME_SITES.filter((s) => hasOnlyParts(siteTags(s)))
  expect(partsOnly.map((s) => s.id).sort()).toEqual(Object.keys(SUGGESTED_NAMES).sort())
  for (const s of partsOnly) {
    const { city, store } = siteTags(s)
    expect(SUGGESTED_NAMES[s.id], s.id).toBe(`${CITY_NAMES[city]} Store ${store}`)
  }
})
