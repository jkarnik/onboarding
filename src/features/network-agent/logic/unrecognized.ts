import { ACME_SITES } from '../../../sample/acmeRetail'
import type { DraftModelId } from '../data/profiles'
import type { NetworkAgentState } from '../types'
import { standardNameOf } from './discovery'
import { draftStages, foundForTypes, isMerged, newDeviceTypes } from './drafts'
import type { DraftStageLine } from './drafts'
import type { Device } from './inventory'
import { oncePerState } from './memo'
import { formatCount } from './targets'

// The cards of the unrecognized devices: what is said about each device model that had no profile,
// and the notice above the list. A model has a card once discovery has found a device of it, so the
// list grows as the scan does. Only the Overview's New devices page reads them, and it shows the cards
// of the models a scheduled discovery finds (newTypeCards there): the models of the first discovery
// have cards here that no screen shows. A card groups what was found by model: how many devices there
// are and the ranges they sit in, then the model's three automatic stages. Everything is worked out
// from the state, so the screen holds no logic.

// How many ranges a card names before it says how many more there are.
const RANGES_NAMED = 3

// One card. `name` is the model's standard name, the one its profile has once the pull request has
// merged. `rangesText` is the whole line under the name: the devices and the ranges they sit in.
// `merged` is whether the model's pull request has merged. From then on the draft is a standard
// profile, and `viewLabel` says "View profile" and not "View draft". `canView` is whether there is
// a profile to open yet: it is true once the model is monitoring with its draft, which is when its
// pull request is opened, and stays true after the merge. Before that the draft is still being
// built. The cards are shared by every caller of the same state, so they are read-only.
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
  canView: boolean
}

// The range each site's devices sit in, by the site's id.
const SUBNETS = new Map(ACME_SITES.map((site) => [site.id, site.subnet]))

// The range a device sits in: its site's. A device whose site is not in the Acme Retail list has no
// range of its site to give, so it sits in the /24 its own address is in ("10.200.1.7" is in
// "10.200.1.0/24"), and its card is shown all the same, with no error.
function subnetOf(device: Readonly<Device>): string {
  const subnet = SUBNETS.get(device.siteId)
  if (subnet !== undefined) return subnet
  return `${device.ip.split('.').slice(0, 3).join('.')}.0/24`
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
  ranges: ReadonlyArray<string>
}

// The devices of one model among `found`, the devices discovery has found so far that a new device type
// is made of (see foundForTypes), and the ranges they sit in.
function foundOf(model: DraftModelId, found: ReadonlyArray<Readonly<Device>>): Found {
  const devices = found.filter((device) => device.draftModelId === model)
  const ranges = new Set(devices.map((device) => subnetOf(device)))
  return { devices: devices.length, ranges: [...ranges] }
}

function buildCards(s: NetworkAgentState): ReadonlyArray<Readonly<UnrecognizedCard>> {
  const found = foundForTypes(s)
  return newDeviceTypes(s).map((model): UnrecognizedCard => {
    const seen = foundOf(model.id, found)
    const progress = s.drafts[model.id]
    const merged = isMerged(progress)
    return {
      id: model.id,
      name: standardNameOf(model.id),
      sysObjectId: model.sysObjectId,
      devices: seen.devices,
      rangesText: devicesAndRanges(seen.devices, seen.ranges),
      lines: draftStages(model.id, progress),
      pr: model.pr,
      merged,
      viewLabel: merged ? 'View profile' : 'View draft',
      canView: progress.stage === 'monitoring',
    }
  })
}

// The cards for a state: one for each model with no profile that discovery has found a device of, in
// the order of DRAFT_MODELS (see newDeviceTypes). They are worked out once for each state, so a screen
// that asks on every render does not pass over the devices found again.
export const unrecognizedCards = oncePerState(buildCards)

// The notice above the cards: what happened and where the drafts are kept until their pull requests
// merge, then what the pull requests hold. It is about the models whose pull requests are open, the
// cards that can be viewed, and counts only those. A model still being built has had nothing opened,
// and its card's own lines say what is happening, so while none can be viewed there is no notice.
// One model gets the same words in the singular. Once every pull request counted has merged, the last
// sentence of the first part says so, and that the drafts were removed from the account.
export function noticeText(
  cards: ReadonlyArray<Readonly<UnrecognizedCard>>,
): { first: string; second: string } | null {
  const opened = cards.filter((card) => card.canView)
  const count = opened.length
  if (count < 1) return null
  const allMerged = opened.every((card) => card.merged)
  if (count === 1) {
    return {
      first:
        '1 device model had no profile, so we built a profile from an SNMP walk and opened a pull ' +
        'request to the New Relic profile repo. ' +
        (allMerged
          ? 'The pull request has now merged, and the draft was removed from your account.'
          : 'Until it merges, its draft profile is stored in your New Relic account.'),
      second:
        'The pull request contains only the profile, never the walk data or anything that ' +
        'identifies you.',
    }
  }
  return {
    first:
      `${count} device models had no profile, so we built profiles from SNMP walks and opened ` +
      'pull requests to the New Relic profile repo. ' +
      (allMerged
        ? 'Each pull request has now merged, and the drafts were removed from your account.'
        : 'Until each pull request merges, its draft profile is stored in your New Relic account.'),
    second:
      'The pull requests contain only the profiles, never the walk data or anything that ' +
      'identifies you.',
  }
}
