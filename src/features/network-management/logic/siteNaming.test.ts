import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import type { AcmeSite } from '../../../sample/acmeRetail'
import { siteNameOf } from './siteNaming'

function site(id: string): Readonly<AcmeSite> {
  const found = ACME_SITES.find((s) => s.id === id)
  if (!found) throw new Error(`${id} is not in the sample`)
  return found
}

test('a site_name tag is used as is', () => {
  expect(siteNameOf({}, site('site-str405'))).toEqual({
    name: 'Dallas Store 405',
    nameSource: 'tag',
    namedFrom: 'SD-WAN tag site_name',
  })
  // The HQ and the data centers carry nothing but their name.
  expect(siteNameOf({}, site('site-hq01'))).toMatchObject({ name: 'New York HQ', nameSource: 'tag' })
  expect(siteNameOf({}, site('site-dc02'))).toMatchObject({ name: 'Secaucus Data Center', nameSource: 'tag' })
})

test('parts get the canned suggestion', () => {
  expect(siteNameOf({}, site('site-str233'))).toEqual({
    name: 'Atlanta Store 233',
    nameSource: 'suggested',
    namedFrom: 'SD-WAN tags city=ATL store=233',
  })
  // Each of the other two stores with only parts says which parts its name was read from.
  expect(siteNameOf({}, site('site-str150'))).toMatchObject({
    name: 'Chicago Store 150',
    nameSource: 'suggested',
    namedFrom: 'SD-WAN tags city=CHI store=150',
  })
  expect(siteNameOf({}, site('site-str420'))).toMatchObject({
    name: 'Seattle Store 420',
    nameSource: 'suggested',
    namedFrom: 'SD-WAN tags city=SEA store=420',
  })
})

test('no tags shows the entity ID', () => {
  for (const id of ['site-str214', 'site-str215']) {
    expect(siteNameOf({}, site(id)), id).toEqual({
      name: id,
      nameSource: 'entity-id',
      namedFrom: 'No name in its SD-WAN tags · showing the site entity ID',
    })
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
