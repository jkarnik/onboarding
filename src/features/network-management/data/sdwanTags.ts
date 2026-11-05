import type { AcmeSite } from '../../../sample/acmeRetail'

// The SD-WAN tags of the 123 sample sites, as the customer's SD-WAN controller would hold them.
// Network management names a site from its tags, so this is where the sample says what each site is
// called. The tags are worked out from each site's fields by fixed rules, so no site is typed out
// here; the few sites that break the rules are listed by site code. Nothing here is a real account.

// The city each city code of the sample stands for. A site_name tag spells the city out, while the
// city tag keeps the code.
export const CITY_NAMES: Readonly<Record<string, string>> = {
  DAL: 'Dallas',
  HOU: 'Houston',
  AUS: 'Austin',
  LAX: 'Los Angeles',
  SFO: 'San Francisco',
  SDG: 'San Diego',
  BUF: 'Buffalo',
  ALB: 'Albany',
  MIA: 'Miami',
  ORL: 'Orlando',
  TPA: 'Tampa',
  ATL: 'Atlanta',
  CHI: 'Chicago',
  CLE: 'Cleveland',
  CMH: 'Columbus',
  SEA: 'Seattle',
  DEN: 'Denver',
  PHX: 'Phoenix',
  LAS: 'Las Vegas',
  BOS: 'Boston',
  PHL: 'Philadelphia',
  PIT: 'Pittsburgh',
  DET: 'Detroit',
  MSP: 'Minneapolis',
  STL: 'St. Louis',
  CLT: 'Charlotte',
  BNA: 'Nashville',
  PDX: 'Portland',
  SLC: 'Salt Lake City',
  NWK: 'Newark',
  NYC: 'New York',
  SEC: 'Secaucus',
}

// The rules: a store carries three tags, its city code, its store number and a name made of both,
// like "Dallas Store 405". The HQ and the data centers carry only a name. Two lists hold the
// exceptions.

// Three stores carry their city code and store number but no name, so the app has to suggest one
// (see SUGGESTED_NAMES).
const PARTS_ONLY_STORES = ['STR233', 'STR150', 'STR420']

// Two stores were never tagged: the last two of the sample, whose devices keep factory-style
// hostnames (kiosk7, lab_switch_02) that say nothing about where they are.
const UNTAGGED_STORES = ['STR214', 'STR215']

// The tags of one site, by tag name. A site that was never tagged has none.
export function siteTags(site: Readonly<AcmeSite>): Readonly<Record<string, string>> {
  if (UNTAGGED_STORES.includes(site.code)) return {}

  const city = CITY_NAMES[site.city]
  if (site.kind === 'hq') return { site_name: `${city} HQ` }
  if (site.kind === 'datacenter') return { site_name: `${city} Data Center` }

  // The store number is what follows STR in the site code: STR405 is store 405.
  const store = site.code.replace(/^STR/, '')
  const parts = { city: site.city, store }
  if (PARTS_ONLY_STORES.includes(site.code)) return parts
  return { site_name: `${city} Store ${store}`, ...parts }
}

// What the LLM suggests for the three stores that tag only their parts, by site id: the parts read
// as a name, like city=ATL and store=233 as "Atlanta Store 233". In the mock they are fixed text:
// no model is called.
export const SUGGESTED_NAMES: Readonly<Record<string, string>> = {
  'site-str233': 'Atlanta Store 233',
  'site-str150': 'Chicago Store 150',
  'site-str420': 'Seattle Store 420',
}
