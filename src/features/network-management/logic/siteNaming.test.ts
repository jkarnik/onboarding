import { afterEach, expect, test, vi } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import type { AcmeSite } from '../../../sample/acmeRetail'
import * as sdwanTags from '../data/sdwanTags'
import { SD_WAN, siteNameOf } from './siteNaming'

afterEach(() => vi.restoreAllMocks())

function site(id: string): Readonly<AcmeSite> {
  const found = ACME_SITES.find((s) => s.id === id)
  if (!found) throw new Error(`${id} is not in the sample`)
  return found
}

test('a site_name tag is used as is', () => {
  expect(siteNameOf({}, site('site-str405'))).toEqual({
    name: 'Dallas Store 405',
    nameSource: 'tag',
    namedFrom: `${SD_WAN} tag site_name`,
  })
  // The HQ and the data centers carry nothing but their name.
  expect(siteNameOf({}, site('site-hq01'))).toMatchObject({ name: 'New York HQ', nameSource: 'tag' })
  expect(siteNameOf({}, site('site-dc02'))).toMatchObject({ name: 'Secaucus Data Center', nameSource: 'tag' })
})

test('parts get the canned suggestion', () => {
  expect(siteNameOf({}, site('site-str233'))).toEqual({
    name: 'Atlanta Store 233',
    nameSource: 'suggested',
    namedFrom: `${SD_WAN} tags city=ATL store=233`,
  })
  // Each of the other two stores with only parts says which parts its name was read from.
  expect(siteNameOf({}, site('site-str150'))).toMatchObject({
    name: 'Chicago Store 150',
    nameSource: 'suggested',
    namedFrom: `${SD_WAN} tags city=CHI store=150`,
  })
  expect(siteNameOf({}, site('site-str420'))).toMatchObject({
    name: 'Seattle Store 420',
    nameSource: 'suggested',
    namedFrom: `${SD_WAN} tags city=SEA store=420`,
  })
})

test('no tags shows the entity ID', () => {
  for (const id of ['site-str214', 'site-str215']) {
    expect(siteNameOf({}, site(id)), id).toEqual({
      name: id,
      nameSource: 'entity-id',
      namedFrom: `No name in its ${SD_WAN} tags · showing the site entity ID`,
    })
  }
})

// The sites list wraps its text at hyphens as well as at spaces, and a plain hyphen could leave "SD-"
// ending one line and "WAN" starting the next. The non-breaking hyphen (U+2011) looks the same and
// keeps the word whole, so this test tells them apart by the character, not by eye.
test('"SD‑WAN" never breaks', () => {
  // None of the three texts a site can give, whichever site it is, spells it with a plain hyphen.
  for (const s of ACME_SITES) expect(siteNameOf({}, s).namedFrom, s.id).not.toContain('SD-WAN')
  expect(SD_WAN).toBe('SD\u2011WAN')
})

// No site of the sample has a blank site_name tag, so this test stands in for the tags of a site.
test('a site_name tag with no text in it is no name', () => {
  const tagsOf = vi.spyOn(sdwanTags, 'siteTags')

  // The tag says nothing, so the next of the four applies: the parts make a suggestion...
  tagsOf.mockReturnValue({ site_name: '   ', city: 'ATL', store: '233' })
  expect(siteNameOf({}, site('site-str233'))).toEqual({
    name: 'Atlanta Store 233',
    nameSource: 'suggested',
    namedFrom: `${SD_WAN} tags city=ATL store=233`,
  })

  // ...and with no parts either, the entity ID shows.
  for (const blank of ['', '  ']) {
    tagsOf.mockReturnValue({ site_name: blank })
    expect(siteNameOf({}, site('site-str214'))).toMatchObject({ name: 'site-str214', nameSource: 'entity-id' })
  }
})

test('a suggestion needs both parts, the city and the store number', () => {
  // The canned suggestion of site-str233 is not given to a site whose tags are gone: the code
  // STR214 is one of the two stores that were never tagged.
  const untagged = { ...site('site-str233'), code: 'STR214' }
  expect(siteNameOf({}, untagged)).toMatchObject({ name: 'site-str233', nameSource: 'entity-id' })

  // Nor to a site that carries only one of the two. No site of the sample does, so the tags are
  // stood in for.
  const tagsOf = vi.spyOn(sdwanTags, 'siteTags')
  const onlyOne: Array<Record<string, string>> = [{ city: 'ATL' }, { store: '233' }]
  for (const tags of onlyOne) {
    tagsOf.mockReturnValue(tags)
    expect(siteNameOf({}, site('site-str233'))).toMatchObject({ nameSource: 'entity-id' })
  }
})

test('a rename wins over all three', () => {
  // A name from a tag, a suggested name and an entity ID, each replaced.
  for (const id of ['site-str405', 'site-str233', 'site-str214']) {
    expect(siteNameOf({ [id]: 'Flagship' }, site(id)), id).toEqual({
      name: 'Flagship',
      nameSource: 'you',
      namedFrom: 'Renamed by you',
    })
  }
})

test('a rename belongs to its own site, and a blank one is no rename', () => {
  const renames = { 'site-hq01': 'Head office', 'site-dc01': '' }
  const nameOf = (id: string) => siteNameOf(renames, site(id))

  expect(nameOf('site-hq01')).toMatchObject({ name: 'Head office', nameSource: 'you' })
  expect(nameOf('site-dc01')).toMatchObject({ name: 'Dallas Data Center', nameSource: 'tag' })
  expect(nameOf('site-dc02')).toMatchObject({ name: 'Secaucus Data Center', nameSource: 'tag' })
})
