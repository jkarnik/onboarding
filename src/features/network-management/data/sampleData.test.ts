import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { ipInCidr, parseCidr } from '../logic/customTags'
import { SAMPLE_DEVICES } from './sampleData'

// The sample devices and the shared Acme site list describe one network, so a device named for a
// site has to sit in that site's address range.
test("every sample device named for a site has an IP inside that site's subnet", () => {
  const named = SAMPLE_DEVICES.flatMap((device) => {
    const site = ACME_SITES.find(
      (s) => device.hostname.startsWith(`${s.state}-${s.city}-${s.code}-`),
    )
    return site ? [{ device, site }] : []
  })

  // 13 of the 16 follow STATE-CITY-SITE-TYPE; printer-3f-east, lab-switch-old and Mist-AP-guest-12
  // don't, so no site claims them.
  expect(named).toHaveLength(13)
  for (const { device, site } of named) {
    const where = `${device.hostname} (${device.ip}) in ${site.id} (${site.subnet})`
    expect(ipInCidr(device.ip, site.subnet), where).toBe(true)
  }
})

test('the 120 store subnets never overlap, nor do the other sites', () => {
  const ranges = ACME_SITES.map((site) => {
    const range = parseCidr(site.subnet)
    if (!range) throw new Error(`${site.id} has no readable subnet: ${site.subnet}`)
    return { id: site.id, first: range.base, end: range.base + 2 ** (32 - range.bits) }
  })
  expect(ranges).toHaveLength(123)

  // Sorted by first address, each range has to end before the next one starts.
  const sorted = [...ranges].sort((a, b) => a.first - b.first)
  sorted.slice(1).forEach((range, i) => {
    expect(sorted[i].end, `${sorted[i].id} runs into ${range.id}`).toBeLessThanOrEqual(range.first)
  })
})
