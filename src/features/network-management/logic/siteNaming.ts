import type { AcmeSite } from '../../../sample/acmeRetail'
import { SUGGESTED_NAMES, siteTags } from '../data/sdwanTags'

// "SD-WAN" as the screens write it, with the non-breaking hyphen (U+2011). The sites list wraps its
// text at hyphens as well as at spaces, and a plain hyphen could leave "SD-" ending one line and "WAN"
// starting the next. The two look the same, so every text a customer reads that says SD-WAN, in Network
// management and in the Integrations catalog, is built with this, and the tests compare through it too.
export const SD_WAN = 'SD\u2011WAN'

// A site's name, and where it came from. `namedFrom` says so in words, for the sites list.
export interface SiteName {
  name: string
  nameSource: 'you' | 'tag' | 'suggested' | 'entity-id'
  namedFrom: string
}

// The name a site shows, the first of these that applies: the customer's own rename, an SD-WAN tag
// that is a name, a name suggested from the tags' parts (a city and a store number), and last the
// site's entity ID, when nothing can be worked out.
export function siteNameOf(renames: Readonly<Record<string, string>>, site: Readonly<AcmeSite>): SiteName {
  // A blank rename is never saved (see normalizeRenames), so a name found here is the customer's.
  const renamed = renames[site.id]
  if (renamed) return { name: renamed, nameSource: 'you', namedFrom: 'Renamed by you' }

  const tags = siteTags(site)
  // A tag with no text in it names nothing, so it counts as no tag at all. The typing says every
  // tag holds text, but a site carries only some of them. A tag that is a name is used as it is.
  const tagName: string | undefined = tags.site_name
  if (tagName !== undefined && tagName.trim() !== '') {
    return { name: tagName, nameSource: 'tag', namedFrom: `${SD_WAN} tag site_name` }
  }

  // In the mock the suggestion is fixed text, so only the stores that carry just their parts have one.
  const suggested = SUGGESTED_NAMES[site.id]
  if (suggested && 'city' in tags && 'store' in tags) {
    return {
      name: suggested,
      nameSource: 'suggested',
      namedFrom: `${SD_WAN} tags city=${tags.city} store=${tags.store}`,
    }
  }

  return {
    name: site.id,
    nameSource: 'entity-id',
    namedFrom: `No name in its ${SD_WAN} tags · showing the site entity ID`,
  }
}

// The devices at a site from every source: the Network Agent, Cisco Meraki and Juniper Mist.
export function siteDevices(site: AcmeSite): number {
  return site.naDevices + site.merakiDevices + site.mistDevices
}
