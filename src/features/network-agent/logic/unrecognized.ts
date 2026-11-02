import { ACME_SITES } from '../../../sample/acmeRetail'
import { DRAFT_MODELS } from '../data/profiles'
import type { DraftModelId } from '../data/profiles'
import type { DraftProgress, NetworkAgentState } from '../types'
import { foundDevices } from './discovery'
import { draftStages } from './drafts'
import type { DraftStageLine } from './drafts'
import { oncePerState } from './memo'
import { formatCount } from './targets'

// Step 5, "Unrecognized devices": what the screen says about each device model that had no profile,
// and the notice above the list. A model has a card once discovery has found a device of it, so the
// list grows as the scan does. A card groups what was found by model: how many devices there are and
// the ranges they sit in, then the model's three automatic stages. Everything is worked out from the
// state, so the screen holds no logic.

// How many ranges a card names before it says how many more there are.
const RANGES_NAMED = 3

// One card. `rangesText` is the whole line under the model's name: the devices and the ranges they
// sit in. `merged` is whether the model's pull request has merged. From then on the draft is a
// standard profile, and `viewLabel` says "View profile" and not "View draft". The cards are shared
// by every caller of the same state, so they are read-only.
export interface UnrecognizedCard {
  id: DraftModelId
  name: string
  sysObjectId: string
  devices: number
  rangesText: string
  lines: ReadonlyArray<Readonly<DraftStageLine>>
  pr: number
  merged: boolean
  viewLabel: 'View draft' | 'View profile'
}

// The range each site's devices sit in, by the site's id.
const SUBNETS = new Map(ACME_SITES.map((site) => [site.id, site.subnet]))

function subnetOf(siteId: string): string {
  const subnet = SUBNETS.get(siteId)
  if (subnet === undefined) throw new Error(`No site has the id ${siteId}`)
  return subnet
}

// Two or more ranges as the line names them: "A and B", "A, B and C", and from four on the first
// three and how many more, "A, B, C and 21 more".
function namedRanges(ranges: ReadonlyArray<string>): string {
  const more = ranges.length - RANGES_NAMED
  const named = more > 0 ? [...ranges.slice(0, RANGES_NAMED), `${formatCount(more)} more`] : ranges
  return `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`
}

// The line under a model's name: "48 devices in 24 ranges: A, B, C and 21 more", or, when the devices
// all sit in one range, "40 devices in 10.10.16.0/21".
function devicesAndRanges(devices: number, ranges: ReadonlyArray<string>): string {
  const count = `${formatCount(devices)} ${devices === 1 ? 'device' : 'devices'}`
  const where = ranges.length === 1
    ? ranges[0]
    : `${formatCount(ranges.length)} ranges: ${namedRanges(ranges)}`
  return `${count} in ${where}`
}

// What discovery has found of one model: the devices, and the ranges they sit in, each once and in
// the order the devices were found, which is the inventory's.
interface Found {
  devices: number
  ranges: Set<string>
}

function foundByModel(s: NetworkAgentState): Map<DraftModelId, Found> {
  const found = new Map<DraftModelId, Found>()
  for (const device of foundDevices(s)) {
    const model = device.draftModelId
    if (model === null) continue
    let entry = found.get(model)
    if (entry === undefined) {
      entry = { devices: 0, ranges: new Set() }
      found.set(model, entry)
    }
    entry.devices++
    entry.ranges.add(subnetOf(device.siteId))
  }
  return found
}

// A model's pull request has merged only once the model is monitoring, which is when the pull request
// is open. A merged flag saved at an earlier stage is not a merge, and the lines ignore it too.
const isMerged = ({ stage, merged }: DraftProgress): boolean => stage === 'monitoring' && merged

function buildCards(s: NetworkAgentState): ReadonlyArray<Readonly<UnrecognizedCard>> {
  const found = foundByModel(s)
  const cards: UnrecognizedCard[] = []
  for (const model of DRAFT_MODELS) {
    const seen = found.get(model.id)
    if (seen === undefined) continue
    const progress = s.drafts[model.id]
    const merged = isMerged(progress)
    cards.push({
      id: model.id,
      name: `${model.vendor} ${model.model}`,
      sysObjectId: model.sysObjectId,
      devices: seen.devices,
      rangesText: devicesAndRanges(seen.devices, [...seen.ranges]),
      lines: draftStages(model.id, progress),
      pr: model.pr,
      merged,
      viewLabel: merged ? 'View profile' : 'View draft',
    })
  }
  return cards
}

// The cards for a state: one for each model with no profile that discovery has found a device of, in
// the order of DRAFT_MODELS. They are worked out once for each state, so a screen that asks on every
// render does not pass over the devices found again.
export const unrecognizedCards = oncePerState(buildCards)

// The notice above the cards, for this many models: what happened and where the drafts are kept
// until their pull requests merge, then what the pull requests hold. One model gets the same words
// in the singular. There is no notice when there is no model: nothing was built.
export function noticeText(count: number): { first: string; second: string } | null {
  if (count < 1) return null
  if (count === 1) {
    return {
      first:
        '1 device model had no profile, so we built a profile from an SNMP walk and opened a pull ' +
        'request to the New Relic profile repo. Until it merges, its draft profile is stored in ' +
        'your New Relic account.',
      second:
        'The pull request contains only the profile, never the walk data or anything that ' +
        'identifies you.',
    }
  }
  return {
    first:
      `${count} device models had no profile, so we built profiles from SNMP walks and opened ` +
      'pull requests to the New Relic profile repo. Until each pull request merges, its draft ' +
      'profile is stored in your New Relic account.',
    second:
      'The pull requests contain only the profiles, never the walk data or anything that ' +
      'identifies you.',
  }
}
