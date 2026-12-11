import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { DeviceCategory } from '../data/profiles'
import { commandAddress } from '../data/sampleData'
import { SCHEDULED_DEVICE_IDS, eventDevices } from '../data/scheduled'
import type {
  Cluster, DiscoverySnapshot, ExclusionRule, NetworkAgentState, PollKind, PollSetting, SavedVersion,
} from '../types'
import { clustersInForce, possessive } from './clusters'
import { matchKey } from './deviceCredentials'
import {
  devicesInForce, discoveryView, foundDevices, isMerged, liveMonitorAction, pingRespondersFound,
  scannedBySave, snapshotOfStep2, standardNameOf, trapsAnswerInForce,
} from './discovery'
import { excludingRule, monitoredPingResponders, ruleLabel } from './exclusions'
import { oncePerState } from './memo'
import { parseVolume } from './monitor'
import { PING_RESPONDERS } from './pingResponders'
import { intervalWords, missedPingsWords } from './polling'
import { sameValue } from './profileEditor'
import { countOf, countTargetLines, formatCount, parseTargets } from './targets'
import { UPGRADE_VERSION, upgradeFinished } from './upgrade'

// The saved setup's version history (step 8). The setup is saved in the customer's New Relic account,
// and every change to it is a version that they can read and not change. The app keeps no clock, so
// when a version was saved is fixed text, not a date.
//
// Before go live the setup is a draft, and its history is worked out from it as the state shows it:
// each step of the journey says which versions have happened (a machine has installed, discovery is
// done, a rule was added), in the order the journey goes. Go live saves those versions in the log
// (`history` in the state). From then on, each saved change appends a version (the store passes every
// change it saves through recordVersions), and the log is never reordered or pruned (a Reset empties
// it with the rest). When the log is empty (before go live, or an old save), the history is the one
// worked out from the state.
//
// A step gives its versions as items, each with a key that tells it from the others of its step (a
// rule's id, a profile's id, a machine's name). recordVersions compares the items of the state before
// a change with the items of the state after it, by key, and appends what is new. A step whose item
// can be changed again says so itself, by comparing what the item stands for, by value: a profile
// saved again with a change.
//
// The machines that join are the one step whose items also read the log (`joined`). The machines that
// join in one queue are one version, saved when the queue ends, so a tick of the queue saves nothing by
// itself, and which machines a version has told of is what the log says. The log is how a later change
// tells the machines that are new from the ones already in a version.
//
// What the customer decides about single devices (`byHand`) is the one step whose versions no state
// holds. A version counts the devices that one press excluded or included, and a state holds only their
// ids, so once live the step gives its versions from the state before a change and the one after it
// (`between`). Its items are what a draft shows, and what go live saves with the other versions.
//
// How the setup polls (`polling`: the Ping and SNMP defaults, and the overrides of single profiles) is
// told from the two states of a change as well, but for another reason. A default or an override that is
// given another value is a version under the same item, and the words of an item name the profile,
// which can change while the value does not (a draft's name changes when its pull request merges), so
// comparing items would miss a value or save an override again. Its items are what a draft shows and go
// live saves: each default that is not as it ships, and each override that is set.
//
// Step 2 is frozen once live, and a change made to it then is the step `liveEdits`. Its items are not
// facts of their own but a difference: what step 2 is saved with now against what monitoring started
// with. The log only grows, so a change undone does not take its version away. The item goes, and its
// undo is appended ("Started collecting syslog" after "Stopped collecting syslog"). The same
// difference, taken between step 2 as it stands and what it is saved with, is what the line under step
// 2's button names before it saves (`liveSaveLine`), so that line and the versions use the same words.
//
// The expected volumes of flow and syslog (`volumes`) are step 2's answers too, but they are not told as
// that difference. A volume is a number that moves, and each save that moves it is a version, from the
// volume the setup was saved with to the one it is saved with now ("Expected flow: 12,000 → 15,000
// records a second", and then "15,000 → 20,000"), which is what the line names for that save. Against
// what monitoring started with, a second change under the same item would go untold, and so would every
// volume of flow or syslog that monitoring started without. So once live they come from the two states of a
// change (`between`).

// One saved version of the setup: its number, counting from 1 with the oldest, what changed, and
// when, as text such as "2 days ago".
export interface SetupVersion {
  version: number
  what: string
  when: string
}

// One thing a step of the journey says has happened. `key` tells it from the other items of its step:
// a rule's id, a profile's id, a machine's name (the last one, for machines that joined together), or
// the step's own name when the step has one item.
// `what` is the text of its version. `undo` is the text of the version that records it going again,
// for the items that can go: a rule that is removed, a profile that is reset. An item without one
// leaves nothing behind when it goes.
interface Item {
  key: string
  what: string
  undo?: string
}

// A step of the journey. Its `name` is what the log saves as the `step` of a version. An *edit* is
// saved today when it is made after go live, and so is a step that is `today` (a replacement). A step
// that is *frozen* once live is not recorded then: a change to step 2 made after go live gets
// versions of its own (phase 10b). `revised` is asked about an item that both states have: it gives
// the text of a version to append when what the item stands for was changed between them, compared by
// value, and null when it was not. A step without it appends nothing for an item the log has already,
// and the item keeps the text it was saved with. A step with `between` is not compared by its items at
// all once live: it gives the versions that a change made, from the state before it and the one after
// (`byHand`, whose versions count what a single press did, which no state holds, and `polling` and
// `volumes`, whose versions are worded from values and not from the words of their items; and the
// settings that only a live setup is told to have changed, which have no items: `installSettings`,
// `pingOnly`, `traps` and `clusters`). Its items are what a draft shows, and what go live saves;
// `volumes` has neither, and shows its items only for a live setup that has no log.
interface Step {
  name: string
  items: (s: NetworkAgentState) => Item[]
  edit?: boolean
  frozen?: boolean
  today?: boolean
  revised?: (prev: NetworkAgentState, next: NetworkAgentState, item: Item) => string | null
  between?: (prev: NetworkAgentState, next: NetworkAgentState) => Item[]
}

// What a kind of device is called in a sentence, in the plural. A rule that removes devices of one
// kind is named for it ("Excluded phones by ..."). A profile named for a kind of device ends with
// the same word ("Ruckus ICX switches"), which the history leaves off. The UPS profiles do not end
// with "UPS units" ("Eaton 9PX UPS"), so they keep their whole names.
const KIND_NOUNS: Readonly<Record<DeviceCategory, string>> = {
  switch: 'switches',
  router: 'routers',
  firewall: 'firewalls',
  'access-point': 'access points',
  ups: 'UPS units',
  pdu: 'PDUs',
  'lte-router': 'LTE routers',
  'ip-phone': 'phones',
  printer: 'printers',
  camera: 'cameras',
}

// The nouns longest first, so that a profile ending with "LTE routers" loses both words and not only
// "routers".
const KIND_NOUNS_LONGEST_FIRST = Object.values(KIND_NOUNS).sort((a, b) => b.length - a.length)

// A profile's name without the kind of device that ends it: "Ruckus ICX switches" is "Ruckus ICX",
// as the history names the profile. A name that does not end with a kind of device is kept whole.
function productLineOf(name: string): string {
  const kind = KIND_NOUNS_LONGEST_FIRST.find((noun) => name.endsWith(` ${noun}`))
  return kind === undefined ? name : name.slice(0, name.length - kind.length - 1)
}

// "Installed the agent on nyc-netagent-01": the first machine that joined. The machines that join
// after it are versions of their own, further on.
function installed(s: NetworkAgentState): Item[] {
  if (s.machines.length === 0) return []
  return [{ key: 'installed', what: `Installed the agent on ${s.machines[0].name}` }]
}

// Where the machines pull the agent's images from, as an address: the company's registry's, as the
// install command names it (commandAddress: trimmed, no closing slash, so a slash added or dropped makes
// no other image), and none for New Relic's, which has no address of its own to set.
const registryAddress = ({ install }: NetworkAgentState): string =>
  install.registry.source === 'company' ? commandAddress(install.registry.address) : ''

// What a change of the registry says: "Switched to your company's registry" and "Switched to New Relic's
// registry" for a switch between the two, which moves every machine's pull, and "Changed the registry
// address" for a change of the company's address. None when the images come from the same place.
function registryChange(prev: NetworkAgentState, next: NetworkAgentState): Item[] {
  const [was, now] = [prev.install.registry.source, next.install.registry.source]
  const what = was !== now
    ? `Switched to ${now === 'company' ? "your company's" : "New Relic's"} registry`
    : registryAddress(prev) === registryAddress(next) ? null : 'Changed the registry address'
  return what === null ? [] : [{ key: 'registry', what }]
}

// The settings of step 1 that a live setup can still change, as the history tells them, each from the two
// states of a change (`between`): the setup's mode ("Switched to an advanced setup", "Switched to a simple
// setup"), the proxy ("Set the proxy", "Changed the proxy", "Removed the proxy": the address is compared
// without the spaces round it, as the install command uses it), and where the images are pulled from
// (registryChange: "Switched to your company's registry", "Switched to New Relic's registry", "Changed the
// registry address").
// A draft shows none: what the install settings were when monitoring started is the setup itself.
function installSettingsBetween(prev: NetworkAgentState, next: NetworkAgentState): Item[] {
  // Most ticks leave the install and the mode as they are, the very objects, and there is nothing to compare.
  if (prev.install === next.install && prev.mode === next.mode) return []
  const [was, now] = [prev.install.proxy.trim(), next.install.proxy.trim()]
  const proxy = now === '' ? 'Removed the proxy' : was === '' ? 'Set the proxy' : 'Changed the proxy'
  return [
    ...(prev.mode === next.mode ? [] : [{
      key: 'mode', what: `Switched to ${next.mode === 'advanced' ? 'an advanced' : 'a simple'} setup`,
    }]),
    ...(was === now ? [] : [{ key: 'proxy', what: proxy }]),
    ...registryChange(prev, next),
  ]
}

// "Chose what to monitor: 3 ranges, 1 IP, 2 credentials, flow and syslog": step 2's answers as the
// snapshot holds them, which is what discovery ran on when Start discovery took it. Step 2 can be
// changed afterwards, and the version goes on saying what the snapshot holds until Start discovery takes
// it again or, once the first discovery is done, a saved edit of step 2 does (`applyLiveMonitor`, before
// go live as after). Before the first press there is no version. A single IP is counted
// apart from the ranges (a CIDR range or a start-end range, as countTargetLines tells them apart), and
// a count of none is left out. The credentials counted are the complete ones, the only ones the
// snapshot holds. The clusters follow the credentials, counted when the snapshot has any: it is how a
// draft tells them (a cluster is told by itself only from go live on, `clusters`). Flow and syslog are
// named when they are on, and both are left out when neither is.
function chose(s: NetworkAgentState): Item[] {
  const { snapshot } = s.discovery
  if (snapshot === null) return []
  const { targetsText, credentialIds, flow, syslog, clusters = [] } = snapshot
  const { ranges, ips } = countTargetLines(targetsText)
  const parts = [
    ranges > 0 ? countOf(ranges, 'range') : '',
    ips > 0 ? countOf(ips, 'IP') : '',
    countOf(credentialIds.length, 'credential'),
    clusters.length > 0 ? countOf(clusters.length, 'cluster') : '',
  ].filter((part) => part !== '')
  const listening = [flow ? 'flow' : '', syslog ? 'syslog' : ''].filter((word) => word !== '')
  if (listening.length > 0) parts.push(listening.join(' and '))
  return [{ key: 'chose', what: `Chose what to monitor: ${parts.join(', ')}` }]
}

// "Discovered 10,214 devices": what the latest discovery found, once it is done: the one the snapshot
// was taken for. Until the first discovery is done, Start discovery replaces the snapshot, and starts a
// discovery again, when step 2's ranges, never-scan list or credentials have changed. From then on a
// saved edit of step 2 takes a new snapshot and runs no discovery (`applyLiveMonitor`), and the count
// follows the snapshot's ranges. The devices that a scheduled discovery found and the customer added
// later are not in this count, because they have a version of their own, and a discovery that found
// nothing saves nothing.
function discovered(s: NetworkAgentState): Item[] {
  if (s.discovery.status !== 'done') return []
  const { found } = discoveryView(s)
  return found === 0 ? [] : [{ key: 'discovered', what: `Discovered ${countOf(found, 'device')}` }]
}

// The kinds of device each rule removes, by the rule's id, among the devices of the latest discovery
// that are in force (devicesInForce: those in the scope of its snapshot, less the ones a credential,
// cluster or own credential removed from step 2 no longer finds, which goes at once): the ones the rule is
// the first to match, as the rules are checked in the order they were added. Those devices are all there
// from the moment a discovery starts, so the answer does not change while it runs again, and the devices
// of a scheduled discovery that the customer adds later do not change it. A rule that removes none has
// no entry.
function kindsRemoved(s: NetworkAgentState): Map<string, Set<DeviceCategory>> {
  const kinds = new Map<string, Set<DeviceCategory>>()
  for (const device of devicesInForce(s)) {
    const rule = excludingRule(s, device)
    if (rule === null) continue
    const seen = kinds.get(rule.id) ?? new Set<DeviceCategory>()
    kinds.set(rule.id, seen.add(device.category))
  }
  return kinds
}

// What a rule removes, in a word: the kind of device when they are all of one kind ("phones"), and
// "devices" when they are of several kinds, or when it removes none.
function removedNoun(kinds: ReadonlySet<DeviceCategory> | undefined): string {
  if (kinds === undefined || kinds.size !== 1) return 'devices'
  const [only] = kinds
  return KIND_NOUNS[only]
}

// A rule as it reads after the devices it removes. Most kinds read "by" and then the label as the
// Review screen words it, with the first letter in lower case ("by range 10.64.60.0/24") unless the
// label starts with an acronym ("by MAC vendor Polycom"). A hostname rule is not worded that way,
// since "by hostname contains lab" is not a sentence: it reads "with hostnames containing lab". The
// value stays as the customer typed it.
function ruleInSentence(rule: ExclusionRule): string {
  if (rule.kind === 'hostname') return `with hostnames containing ${rule.value}`
  return `by ${ruleLabel(rule).replace(/^[A-Z](?![A-Z])/, (letter) => letter.toLowerCase())}`
}

// "Excluded phones by MAC vendor Polycom": one version for each exclusion rule, in the order the
// rules were added, under the rule's id. A rule that is removed later is a version of its own,
// "Stopped excluding phones by MAC vendor Polycom".
function excluded(s: NetworkAgentState): Item[] {
  const { rules } = s.review
  if (rules.length === 0) return []
  const kinds = kindsRemoved(s)
  return rules.map((rule) => {
    const rest = `${removedNoun(kinds.get(rule.id))} ${ruleInSentence(rule)}`
    return { key: rule.id, what: `Excluded ${rest}`, undo: `Stopped excluding ${rest}` }
  })
}

// What a version calls a profile: its standard name, "Ruckus ICX switches", or, for the profile of a
// draft model, the draft's name with "(draft)" until its pull request has merged and the model's name
// from then on. The Profiles table names a Local profile otherwise ("Ruckus ICX switches (Acme)", and a
// draft by its model's name), and the versions keep the words they have. It is undefined for an id that
// is no profile's.
function profileNameFor(s: NetworkAgentState, id: string): string | undefined {
  const model = DRAFT_MODELS.find((m) => m.id === id)
  if (model !== undefined) return isMerged(s.drafts[model.id]) ? standardNameOf(model.id) : model.draftName
  return STANDARD_PROFILES.find((profile) => profile.id === id)?.name
}

// "Customized the Ruckus ICX profile": one version for each profile the customer saved from the
// profile editor, in the order they were saved, under the profile's id. The profile is named as
// profileNameFor names it, less the kind of device that ends the name. A polling interval set in the
// Profiles table does not save a profile, and is a version of its own (`polling`). A profile saved
// again with a change is the same version again, and one that is reset later is a version of its own,
// "Reset the Ruckus ICX profile".
function customized(s: NetworkAgentState): Item[] {
  return Object.keys(s.profiles.customized).flatMap((id) => {
    const name = profileNameFor(s, id)
    if (name === undefined) return []
    const profile = `the ${productLineOf(name)} profile`
    return [{ key: id, what: `Customized ${profile}`, undo: `Reset ${profile}` }]
  })
}

// "PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile": one version for each draft profile
// whose pull request has merged, in the order of the catalog.
function mergedPullRequests(s: NetworkAgentState): Item[] {
  return DRAFT_MODELS.filter(({ id }) => isMerged(s.drafts[id])).map(({ id, pr }) => ({
    key: id,
    what: `PR #${pr} merged: ${standardNameOf(id)} is a standard profile`,
  }))
}

// What the customer decided about single devices in step 4, as the history tells it: "Excluded 2
// devices by hand" for the devices they excluded (Exclude N selected, and Ignore on a new device, which
// excludes it), and "Monitored NY-NYC-HQ01-RTR1 again" for a device they included, one they had excluded
// or one a rule excludes (an exception to that rule). A device that answers only ping is not monitored
// by an include until the customer chooses it, so for that one the version says "Stopped excluding
// 10.10.2.199". The step comes after the rules, as step 4 does, but its versions are not items that a
// state holds. A state holds the ids of the devices (`review.excluded`, `review.included`), and a
// version counts the devices that one press changed, so once live they come from the two states a
// change goes between (`byHandBetween`). The items (`byHand`) are what a draft shows and go live saves:
// each list as it is then, in all.

// One device by its hostname, as step 4's table names it (a device that answers only ping by its address,
// which is its hostname there), and several by how many they are. An id that is no device found, which a
// save keeps for a later discovery, is named by the id.
function devicesNamed(s: NetworkAgentState, ids: readonly string[]): string {
  if (ids.length !== 1) return countOf(ids.length, 'device')
  const device = foundDevices(s).find(({ id }) => id === ids[0])
  if (device !== undefined) return device.hostname
  const responder = pingRespondersFound(s).find(({ id }) => id === ids[0])
  return responder === undefined ? ids[0] : responder.ip
}

// Whether an included device is not monitored for it: one that answers only ping, which an include does
// not choose, so it is monitored only once the customer chooses it (`monitoredPingResponders`).
function notMonitoredAfter(s: NetworkAgentState, id: string): boolean {
  return (
    pingRespondersFound(s).some((responder) => responder.id === id) &&
    !monitoredPingResponders(s).some((responder) => responder.id === id)
  )
}

// The versions of the step, in this order, each left out when it has no devices: how many devices were
// excluded by hand (key `excluded`), which were monitored again (key `again`), and which of the devices
// included are not monitored, because they answer only ping and are not chosen: their exclusion stopped
// (key `stopped`), as the state `s` names them.
function byHandVersions(s: NetworkAgentState, excluded: number, included: readonly string[]): Item[] {
  const versions: Item[] = []
  const stopped = included.filter((id) => notMonitoredAfter(s, id))
  const monitored = included.filter((id) => !stopped.includes(id))
  if (excluded > 0) {
    versions.push({ key: 'excluded', what: `Excluded ${countOf(excluded, 'device')} by hand` })
  }
  if (monitored.length > 0) {
    versions.push({ key: 'again', what: `Monitored ${devicesNamed(s, monitored)} again` })
  }
  if (stopped.length > 0) {
    versions.push({ key: 'stopped', what: `Stopped excluding ${devicesNamed(s, stopped)}` })
  }
  return versions
}

// What a draft shows: both lists as they are, each counting all the devices it holds. A device that a
// rule excludes counts as excluded by hand when the customer excluded it too, since it stays out if its
// rule goes.
function byHand(s: NetworkAgentState): Item[] {
  const { excluded: byYou, included: exceptions } = s.review
  return byHandVersions(s, byYou.length, exceptions)
}

// The ids of `after` that `before` does not have.
function idsAdded(before: readonly string[], after: readonly string[]): string[] {
  const had = new Set(before)
  return after.filter((id) => !had.has(id))
}

// The versions one change made, counting only the devices it changed. The devices that came onto the
// list of the customer's exclusions are excluded by hand. The ones that left it, or came onto the list
// of exceptions, are monitored again; a device that does both (one a rule excludes too, which Include
// takes off the customer's list and makes an exception) is one device, so it is one version. Excluding
// an exception takes it off the exceptions and puts it on the other list: it is excluded, not
// monitored again.
function byHandBetween(prev: NetworkAgentState, next: NetworkAgentState): Item[] {
  const [was, now] = [prev.review, next.review]
  // Most ticks leave both lists as they are, the very arrays, and there is nothing to compare.
  if (was.excluded === now.excluded && was.included === now.included) return []
  const monitored = new Set([
    ...idsAdded(now.excluded, was.excluded), ...idsAdded(was.included, now.included),
  ])
  return byHandVersions(next, idsAdded(was.excluded, now.excluded).length, [...monitored])
}

// The ids of the devices that answer only ping, which the list of those that are only pinged
// (`review.pingOnly`) holds beside the devices that answer SNMP and were moved to ping only. Read once.
let responderIds: ReadonlySet<string> | null = null
function isResponder(id: string): boolean {
  if (responderIds === null) responderIds = new Set(PING_RESPONDERS.map((responder) => responder.id))
  return responderIds.has(id)
}

// "Moved 58 devices to ping only" and "Moved 1 device back to SNMP": the devices that answer SNMP, which a
// change put on the list of those that are only pinged (`review.pingOnly`), are one version, the ones it
// took off it another, each counted as it is moved, whichever way they got there. A device that answers
// only ping was never polled over SNMP, so step 4's two actions for it are told as they are named: "Started
// monitoring 3 devices with ping only" (Monitor with ping only) and "Stopped monitoring 10.10.2.199 with
// ping only" (Don't monitor), each its own version, the one device by its address. Both end with "with
// ping only", so "Stopped monitoring 10.10.2.199" stays what step 2 says of a line taken off its ranges.
// In the order the four are told here. A draft shows none, as for `byHand`: a state holds only the ids,
// and a version counts what one change moved.
function pingOnlyBetween(prev: NetworkAgentState, next: NetworkAgentState): Item[] {
  const [was, now] = [prev.review.pingOnly, next.review.pingOnly]
  // Most ticks leave the list as it is, the very array, and there is nothing to compare.
  if (was === now) return []
  const [added, removed] = [idsAdded(was, now), idsAdded(now, was)]
  const [onto, started] = [added.filter((id) => !isResponder(id)), added.filter(isResponder)]
  const [back, stopped] = [removed.filter((id) => !isResponder(id)), removed.filter(isResponder)]
  const versions: Item[] = []
  if (onto.length > 0) {
    versions.push({ key: 'ping-only', what: `Moved ${countOf(onto.length, 'device')} to ping only` })
  }
  if (started.length > 0) {
    versions.push({
      key: 'ping-monitored', what: `Started monitoring ${devicesNamed(next, started)} with ping only`,
    })
  }
  if (back.length > 0) {
    versions.push({ key: 'snmp', what: `Moved ${countOf(back.length, 'device')} back to SNMP` })
  }
  if (stopped.length > 0) {
    versions.push({
      key: 'ping-stopped', what: `Stopped monitoring ${devicesNamed(next, stopped)} with ping only`,
    })
  }
  return versions
}

// How the setup polls, in step 5, as the history tells it: "Set the Ping default to every 2 min" for a
// default that is given another setting, "Gave Ruckus ICX its own SNMP polling: every 1 min" for a profile
// that is given polling of its own (an override), and "Ruckus ICX follows the SNMP default again" when it
// gives that up. An override is a setting on the profile's row and not a change to the profile, so it is
// no "Customized ...". Every change of what a default or an override says is a version, for each default
// and each kind of each profile, and a change that leaves it as it is is none. The versions of a change
// are worded from the values of the two states it goes between (`pollingBetween`). The items (`polling`)
// are what a draft shows and go live saves: each default that is not as it ships, and each override.

// The two kinds of polling and their names as step 5 names them, Ping first. The list is built from the
// record, so a kind added to the type and left out of the record fails to compile.
const POLL_NAMES: Readonly<Record<PollKind, string>> = { ping: 'Ping', snmp: 'SNMP' }
const POLL_KINDS = Object.keys(POLL_NAMES) as PollKind[]

// What a default does in a setup the customer has not changed (initialState.ts): Ping and SNMP are both
// on, every 1 min. A draft's history names a default that is anything else.
const SHIPPED_DEFAULT: Readonly<PollSetting> = { on: true, seconds: 60 }

// How often a kind of polling runs: the seconds between its runs, or `off`. A default that is off keeps
// its interval for when it is turned on again, but does not run, so `off` is all that it does.
type Interval = 'off' | number
const intervalOf = ({ on, seconds }: PollSetting): Interval => (on ? seconds : 'off')

// "every 2 min", "every 10 s", or "off": an interval worded as step 5 and the summary word it
// (`intervalWords`), never as the seconds it is saved in.
const howOften = (interval: Interval): string =>
  interval === 'off' ? 'off' : `every ${intervalWords(interval)}`

// "Set the Ping default to every 2 min": a default given another setting.
const defaultItem = (kind: PollKind, interval: Interval): Item => ({
  key: `default:${kind}`, what: `Set the ${POLL_NAMES[kind]} default to ${howOften(interval)}`,
})

// A profile's override of one kind as `s` shows it: "Gave Ruckus ICX its own SNMP polling: every 1 min"
// for one that is set (`interval`), and "Ruckus ICX follows the SNMP default again" for one that is
// taken away (`undefined`). The profile is named as the other versions name it. An id that is no
// profile's, which only a save edited by hand can hold, is told of by none.
function overrideItems(s: NetworkAgentState, id: string, kind: PollKind, interval?: Interval): Item[] {
  const name = profileNameFor(s, id)
  if (name === undefined) return []
  const [profile, kindName] = [productLineOf(name), POLL_NAMES[kind]]
  const what = interval === undefined
    ? `${profile} follows the ${kindName} default again`
    : `Gave ${profile} its own ${kindName} polling: ${howOften(interval)}`
  return [{ key: `override:${id}:${kind}`, what }]
}

// What a draft shows: the defaults that are not as they ship, Ping before SNMP, and then the overrides
// that are set, in the order the profiles were given one and a profile's Ping before its SNMP.
function polling(s: NetworkAgentState): Item[] {
  const { defaults, overrides } = s.polling
  const ofDefaults = POLL_KINDS.flatMap((kind) => {
    const interval = intervalOf(defaults[kind])
    return interval === intervalOf(SHIPPED_DEFAULT) ? [] : [defaultItem(kind, interval)]
  })
  const ofOverrides = Object.keys(overrides).flatMap((id) => POLL_KINDS.flatMap((kind) => {
    const interval = overrides[id]?.[kind]
    return interval === undefined ? [] : overrideItems(s, id, kind, interval)
  }))
  return [...ofDefaults, ...ofOverrides]
}

// The versions one change made, from the values it changed: a default that runs differently, the number
// of missed pings after which a device is offline, and an override that is set, given another value or
// taken away. The defaults come first, Ping before SNMP, then the offline count ("Offline after: 3 → 5
// missed pings in a row": the number it was, and the number it is in the words of step 5), then the
// overrides: those of the profiles that had one before the change, in their order, then those of the
// profiles that got their first, and each profile's Ping before its SNMP. A count put back is a change
// like any other, told the same way round.
function pollingBetween(prev: NetworkAgentState, next: NetworkAgentState): Item[] {
  // Most ticks leave the polling as it is, the very object, and there is nothing to compare.
  if (prev.polling === next.polling) return []
  const ofDefaults = POLL_KINDS.flatMap((kind) => {
    const [was, now] = [intervalOf(prev.polling.defaults[kind]), intervalOf(next.polling.defaults[kind])]
    return was === now ? [] : [defaultItem(kind, now)]
  })
  const [missedWas, missedNow] = [prev.polling.offlineAfter, next.polling.offlineAfter]
  const ofOffline: Item[] = missedWas === missedNow ? [] : [{
    key: 'offline-after', what: `Offline after: ${missedWas} → ${missedPingsWords(missedNow)} in a row`,
  }]
  const ids = new Set([...Object.keys(prev.polling.overrides), ...Object.keys(next.polling.overrides)])
  const ofOverrides = [...ids].flatMap((id) => POLL_KINDS.flatMap((kind) => {
    const [was, now] = [prev.polling.overrides[id]?.[kind], next.polling.overrides[id]?.[kind]]
    return was === now ? [] : overrideItems(next, id, kind, now)
  }))
  return [...ofDefaults, ...ofOffline, ...ofOverrides]
}

// "Started monitoring": the press of Start monitoring. It has no count. The state does not keep how
// many devices started then, and how many can start today would mislead, since every machine that
// has joined since starts more.
function started(s: NetworkAgentState): Item[] {
  return s.golive.started ? [{ key: 'started', what: 'Started monitoring' }] : []
}

// The name of the step that the machines joining make, as the log saves it.
const JOINED = 'joined'

// How many of the machines, counted from the first, the log has told of. "Installed the agent" tells of
// the first, and a `joined` version names by its key the last machine it tells of. Machines never leave,
// so the ones before that machine are told of too. A key that no machine has, which only a save edited
// by hand can hold, tells of none.
function machinesTold(s: NetworkAgentState): number {
  const places = s.history.versions
    .filter(({ step }) => step === JOINED)
    .map(({ key }) => s.machines.findIndex(({ name }) => name === key) + 1)
  return Math.max(1, ...places)
}

// "22 machines joined": the machines that join in one queue (the Demo's Add every machine the plan
// needs joins one on each tick) are one version, saved when the queue ends. A queue of one, and a
// machine that joins alone, read as the machine: "nyc-netagent-24 joined". The version is under the
// name of the last machine it tells of, and it tells of every machine that has joined since the last
// version about machines, the first one aside, which the install tells of. While the queue runs
// (`fleet.joining`) none is told of, so a tick of the queue saves nothing, and the tick that ends it
// saves them all, one that joins nobody too, when the plan needs no more machines.
function joined(s: NetworkAgentState): Item[] {
  if (s.fleet.joining > 0) return []
  const waiting = s.machines.slice(machinesTold(s))
  const last = waiting[waiting.length - 1]
  if (last === undefined) return []
  const how = waiting.length === 1 ? last.name : countOf(waiting.length, 'machine')
  return [{ key: last.name, what: `${how} joined` }]
}

// "Added 14 devices": the devices of a scheduled discovery that the customer added. Ignoring a
// device does not count here (it excludes the device, which is a version of its own: `byHand`), and
// all the devices added are one version, so a version is not made for each press of Add. It is made
// once every device the scheduled discovery found has a decision and at least one was added, so the
// event is one version however the customer went through the devices.
//
// The count is of the decisions over all the event's devices, whatever step 2 reaches now. Saving step 2
// after go live moves what it reaches, and the devices of a range that is taken out are out of the
// review list until it is put back, so counting the devices in scope would take the version away and
// make it again. The devices still to decide about are those in the review list, which are the ones in
// scope; when the ranges reach none of them the review list is empty but not finished, so all 14 are.
function addedLater(s: NetworkAgentState): Item[] {
  const { found, decisions } = s.scheduled
  const added = SCHEDULED_DEVICE_IDS.filter((id) => decisions[id] === 'added').length
  if (!found || added === 0) return []
  const inScope = eventDevices(s).map(({ id }) => id)
  const toDecide: readonly string[] = inScope.length > 0 ? inScope : SCHEDULED_DEVICE_IDS
  if (toDecide.some((id) => decisions[id] === undefined)) return []
  return [{ key: 'addedLater', what: `Added ${countOf(added, 'device')}` }]
}

// "Upgraded to 2.4.1": every machine that has joined runs the new version. A machine in the upgrade's
// list that is not a joined machine does not count either way.
function upgraded(s: NetworkAgentState): Item[] {
  return upgradeFinished(s) ? [{ key: 'upgraded', what: `Upgraded to ${UPGRADE_VERSION}` }] : []
}

// "Replaced nyc-netagent-02": one version for each time a machine was replaced, in the order they
// were, under its place in the saved list (`recovery.replaced`), counting from 0, as text. A machine
// replaced twice is listed twice, so it has two versions. The list is saved because the message about
// the last replacement (`recovery.restored`) goes at the next failure and the versions must not.
function replaced(s: NetworkAgentState): Item[] {
  return s.recovery.replaced.map((machine, i) => ({ key: String(i), what: `Replaced ${machine}` }))
}

// The lines of a list typed in step 2, as step 2 reads it: each one trimmed, a blank one left out, and
// one typed twice counted once. A line that can't be read is not one, and a snapshot holds none.
const linesOf = (text: string): string[] => [
  ...new Set(parseTargets(text).entries.map((entry) => entry.text)),
]

// What a list of step 2 says of a line that goes into it (`put`) and of one that comes off it (`take`).
interface ListWording {
  put: (line: string) => string
  take: (line: string) => string
}

// The ranges and addresses to scan: a line put in is monitored, and one taken off is not.
const RANGES: ListWording = {
  put: (line) => `Added ${line} to what's monitored`,
  take: (line) => `Stopped monitoring ${line}`,
}

// The never-scan list: a line put in is not scanned, and one taken off is.
const NEVER_SCAN: ListWording = {
  put: (line) => `Stopped scanning ${line}`,
  take: (line) => `Started scanning ${line}`,
}

// How a list of step 2 differs from the same list when monitoring started, one item for each line,
// under the key `<kind>:<line>`. The lines added come first, in the order they are in now, then the
// lines of the baseline that were taken off, in the order they were in. Each line's undo is the other
// wording, so putting a line back, or taking it off again, is a version of its own.
function listEdits(before: string, after: string, kind: string, { put, take }: ListWording): Item[] {
  const [was, now] = [linesOf(before), linesOf(after)]
  const [had, has] = [new Set(was), new Set(now)]
  return [
    ...now.filter((line) => !had.has(line)).map((line) => (
      { key: `${kind}:${line}`, what: put(line), undo: take(line) }
    )),
    ...was.filter((line) => !has.has(line)).map((line) => (
      { key: `${kind}:${line}`, what: take(line), undo: put(line) }
    )),
  ]
}

// Flow or syslog that is on now and was off when monitoring started is "Started collecting flow", and
// one that was on and is off now is "Stopped ...", each the undo of the other. A snapshot made before an
// answer was kept (it is `undefined`) can't tell, so it is no difference. `key` tells which kind of data.
function collectionEdit(key: string, name: string, was?: boolean, now?: boolean): Item[] {
  if (was === undefined || now === undefined || was === now) return []
  const [start, stop] = [`Started collecting ${name}`, `Stopped collecting ${name}`]
  return [{ key, what: now ? start : stop, undo: now ? stop : start }]
}

const CREDENTIALS_CHANGED = 'Changed the SNMP credentials'

// The ids of the clusters that try a list of credentials of their own in a snapshot, in no order (a
// cluster that tries the setup's list has `credentialIds` null), as one text to compare. A snapshot made
// before clusters were kept has none, as for the clusters of step 2 (sameClusters, discovery.ts).
function ownListIds(snapshot: DiscoverySnapshot): string {
  const own = (snapshot.clusters ?? []).filter(({ credentialIds }) => credentialIds !== null)
  return own.map(({ id }) => id).sort().join('\n')
}

// Whether two lists of credential ids are the same ids in the same order (they are tried in order).
const sameIdList = (ids: readonly string[], others: readonly string[]): boolean =>
  ids.length === others.length && ids.every((id, i) => id === others[i])

// Whether a credential of a list that has the same ids in both snapshots was edited in place: it has
// another fingerprint of its own in the second. The list is the setup's (`owner` null) or a cluster's own.
// A credential that has no fingerprint on either side can't tell, and is no difference.
function editedInPlace(
  a: DiscoverySnapshot, b: DiscoverySnapshot, owner: string | null, ids: readonly string[],
): boolean {
  return ids.some((id) => {
    const key = matchKey(owner, id)
    const [was, now] = [a.credentialFingerprints?.[key], b.credentialFingerprints?.[key]]
    return was !== undefined && now !== undefined && was !== now
  })
}

// Whether a cluster that tries its own list in both snapshots has another list in the second: other ids,
// or one of them edited in place.
function ownListChanged(a: DiscoverySnapshot, b: DiscoverySnapshot): boolean {
  return (a.clusters ?? []).some((was) => {
    const now = (b.clusters ?? []).find(({ id }) => id === was.id)
    if (was.credentialIds === null || now === undefined || now.credentialIds === null) return false
    return !sameIdList(was.credentialIds, now.credentialIds) || editedInPlace(a, b, was.id, was.credentialIds)
  })
}

// Whether two snapshots try different credentials. The setup's list is compared apart from each
// cluster's own, so what a cluster does with its list (it switches between the setup's and its own, or
// comes or goes with one) is told as the cluster's own version (clusterChanges), and never hides a change
// to a list beside it in the same save. The setup's list differs when it has other ids, or the same ones
// in another order, or a credential edited in place, which only the fingerprint of each credential tells.
// A cluster's own list differs the same way, for a cluster that tries its own on both sides, and is
// told as "Changed the SNMP credentials" too. A snapshot made before the credentials were kept one by one
// has only the fingerprint of them all, and one made before that, none, so then only the ids can tell.
// The fingerprint of them all holds the clusters' own lists as well, so it changes when a cluster
// switches or comes or goes with a list, though no credential was edited, and speaks only when the same
// clusters have lists of their own on both sides: there, a save that does a switch and edits a list in
// place tells the switch alone.
function credentialsDiffer(a: DiscoverySnapshot, b: DiscoverySnapshot): boolean {
  if (!sameIdList(a.credentialIds, b.credentialIds)) return true
  const [x, y] = [a.credentialsFingerprint, b.credentialsFingerprint]
  if (x === undefined || y === undefined || x === y) return false
  if (a.credentialFingerprints === undefined || b.credentialFingerprints === undefined) {
    return ownListIds(a) === ownListIds(b)
  }
  return editedInPlace(a, b, null, a.credentialIds) || ownListChanged(a, b)
}

// What a volume of flow or syslog counts, and the kinds' answers a volume goes with: a snapshot's, or a
// cluster's own.
const VOLUME_UNITS = { flow: 'records', syslog: 'messages' } as const
type Volumes = Pick<DiscoverySnapshot, 'flow' | 'syslog' | 'flowRate' | 'syslogRate'>

// A volume expected of flow or syslog that is on in both answers, and another number in the second, as
// "12,000 → 15,000 records a second", or null when it is not that. It is compared as the number step 2
// reads, so "12000" is "12,000". A number in the box of a kind that is off on either side sizes nothing
// (the kind's own item says it started or stopped), a snapshot made before the volumes were kept can't
// tell, and nor can a volume that isn't a number (only a save edited by hand holds one under a Yes), so
// none of them is a difference. `kind` tells flow or syslog. A volume put back is a change like any
// other, so it has no undo: it is the change the other way round.
function volumeChange(kind: 'flow' | 'syslog', before: Volumes, after: Volumes): string | null {
  const rate = kind === 'flow' ? 'flowRate' : 'syslogRate'
  const [was, now] = [before[rate], after[rate]]
  const from = was === undefined ? null : parseVolume(was)
  const to = now === undefined ? null : parseVolume(now)
  if (!before[kind] || !after[kind] || from === null || to === null || from === to) return null
  return `${formatCount(from)} → ${formatCount(to)} ${VOLUME_UNITS[kind]} a second`
}

// The setup's own expected volume as a version: "Expected flow: 12,000 → 15,000 records a second".
function volumeEdit(kind: 'flow' | 'syslog', before: DiscoverySnapshot, after: DiscoverySnapshot): Item[] {
  const change = volumeChange(kind, before, after)
  return change === null ? [] : [{ key: `${kind}-volume`, what: `Expected ${kind}: ${change}` }]
}

// The volumes of flow and syslog, flow first.
function volumeEdits(before: DiscoverySnapshot, after: DiscoverySnapshot): Item[] {
  return [...volumeEdit('flow', before, after), ...volumeEdit('syslog', before, after)]
}

// How one snapshot of step 2's answers differs from another, one item for each change, in this order:
// the ranges and addresses, flow and syslog started or stopped, the expected
// flow and syslog volumes, the credentials, and the never-scan list. The credentials are one item,
// "Changed the SNMP credentials", whatever changed in them. A change that is undone leaves no
// difference, and the item's undo records that. The credentials' undo says the same words, because
// changing them back is a change like any other. It is the difference the history keeps (liveEdits) and
// the one that step 2's button names before it saves (liveSaveLine), so the two use the same words. The
// history leaves the volumes out of it, because a volume is a number that moves and `volumes` tells it
// from the snapshot before each save. The line has them, since it is taken between that snapshot and
// step 2, which is the pair a save goes between.
function snapshotEdits(
  before: DiscoverySnapshot,
  after: DiscoverySnapshot,
  { volumes = true }: { volumes?: boolean } = {},
): Item[] {
  const credentials = credentialsDiffer(before, after)
    ? [{ key: 'credentials', what: CREDENTIALS_CHANGED, undo: CREDENTIALS_CHANGED }]
    : []
  return [
    ...listEdits(before.targetsText, after.targetsText, 'range', RANGES),
    ...collectionEdit('flow', 'flow', before.flow, after.flow),
    ...collectionEdit('syslog', 'syslog', before.syslog, after.syslog),
    ...(volumes ? volumeEdits(before, after) : []),
    ...credentials,
    ...listEdits(before.neverScanText, after.neverScanText, 'never', NEVER_SCAN),
  ]
}

// What step 2 has been saved with since monitoring started (phase 10b): the difference between the
// answers it started with (`golive.baseline`) and the ones in force now (the discovery's snapshot,
// which saving step 2 takes), as snapshotEdits gives it, less the expected volumes (`volumes`). A save
// made before monitoring kept a baseline has nothing to compare with, and so has no items.
function liveEdits(s: NetworkAgentState): Item[] {
  const { baseline } = s.golive
  const { snapshot } = s.discovery
  if (baseline === null || snapshot === null) return []
  return snapshotEdits(baseline, snapshot, { volumes: false })
}

// "Expected flow: 12,000 → 15,000 records a second": the expected volumes step 2 is saved with against
// the ones monitoring started with. Only a live setup with no log of its own shows them, and works its
// versions out from them: a draft has no baseline to compare with, and at go live there is no
// difference yet. Once live, each save tells its own volumes, from the two states it goes between
// (`volumesBetween`).
function volumes(s: NetworkAgentState): Item[] {
  const { baseline } = s.golive
  const { snapshot } = s.discovery
  return baseline === null || snapshot === null ? [] : volumeEdits(baseline, snapshot)
}

// The versions one save made for the volumes: those of flow and syslog, when on before it and after it
// with another number, flow first. They are told from the answers in force before the save and the ones
// it puts in force, and not from the baseline, so a volume saved again is a version again, from the
// volume it was saved with, and flow or syslog that monitoring started without is told its volume once it
// is on. These are the words the line under step 2's button gave for the same pair.
function volumesBetween(prev: NetworkAgentState, next: NetworkAgentState): Item[] {
  const [was, now] = [prev.discovery.snapshot, next.discovery.snapshot]
  // Most ticks leave the snapshot as it is, the very object, and there is nothing to compare.
  if (was === now || was === null || now === null) return []
  return volumeEdits(was, now)
}

// "Turned traps on" and "Turned traps off": the traps answer going from one to the other, or none when it
// stays as it was or is not known on either side (a snapshot saved before the answer was kept has none).
function trapsEdit(was: boolean | undefined, now: boolean | undefined): Item[] {
  if (was === undefined || now === undefined || was === now) return []
  return [{ key: 'traps', what: now ? 'Turned traps on' : 'Turned traps off' }]
}

// The traps answer of step 2, as a version: it waits for Save changes like flow and syslog (it is the
// answer in force, trapsAnswerInForce, that is compared), so the version is made, and dated, at the save
// and not when the answer is changed. A draft shows none.
function trapsBetween(prev: NetworkAgentState, next: NetworkAgentState): Item[] {
  return trapsEdit(trapsAnswerInForce(prev), trapsAnswerInForce(next))
}

// A cluster's own lists and answers, as versions (`clusterEdits`). The words of a version that names a
// line end with the cluster it is in, so the line under step 2's button and the history both say
// "Stopped scanning 10.10.8.61-10.10.8.110 in the cluster Data center".
const inCluster = (name: string): string => ` in the cluster ${name}`

// A cluster's own Never scan list reads as the setup's, with the cluster named after the line.
const clusterNeverScan = (name: string): ListWording => ({
  put: (line) => NEVER_SCAN.put(line) + inCluster(name),
  take: (line) => NEVER_SCAN.take(line) + inCluster(name),
})

// A cluster's own IP exclusions: a line put in excludes those addresses, and one taken off stops
// excluding them.
const clusterExclusions = (name: string): ListWording => ({
  put: (line) => `Excluded ${line}${inCluster(name)}`,
  take: (line) => `Stopped excluding ${line}${inCluster(name)}`,
})

// Whether two lists of lines hold the same lines as step 2 reads them: the order, a blank line and a line
// typed twice make no difference.
function sameLines(a: string, b: string): boolean {
  const [x, y] = [new Set(linesOf(a)), new Set(linesOf(b))]
  return x.size === y.size && [...x].every((line) => y.has(line))
}

// Flow or syslog moved onto the cluster's own machines, or back to the setup's, and then its volume
// while it keeps the kind: "Moved Data center's flow onto its own machines", "Expected flow in the cluster
// Data center: 4,000 → 5,000 records a second". `name` is the cluster's now.
function clusterKindEdits(kind: 'flow' | 'syslog', name: string, was: Cluster, now: Cluster): Item[] {
  const items: Item[] = []
  if (was[kind] !== now[kind]) {
    const where = now[kind] ? 'onto its own machines' : "back to the setup's machines"
    items.push({ key: `cluster:${now.id}:${kind}`, what: `Moved ${possessive(name)} ${kind} ${where}` })
  }
  const volume = volumeChange(kind, was, now)
  if (volume !== null) {
    items.push({
      key: `cluster:${now.id}:${kind}-volume`, what: `Expected ${kind}${inCluster(name)}: ${volume}`,
    })
  }
  return items
}

// What changed in a cluster that is in force before and after, in the order of its line in the setup
// summary (clusterLine, setupSummary.ts): its name, its ranges, whose credentials it tries, its Never
// scan lines, its IP exclusions, then the flow and the syslog it keeps on machines of its own. The ranges
// are "Changed West stores' ranges" whatever lines changed, and the credentials a switch between the
// setup's and its own; the names in the words are the cluster's name now.
function clusterChanges(was: Cluster, now: Cluster): Item[] {
  const [before, name] = [was.name.trim(), now.name.trim()]
  const key = (what: string): string => `cluster:${now.id}:${what}`
  const renamed: Item[] = before === name ? [] : [
    { key: key('name'), what: `Renamed the cluster ${before} to ${name}` },
  ]
  const ranges: Item[] = sameLines(was.targetsText, now.targetsText) ? [] : [
    { key: key('ranges'), what: `Changed ${possessive(name)} ranges` },
  ]
  const credentials: Item[] = was.credentials === now.credentials ? [] : [{
    key: key('credentials'),
    what: `Switched ${name} to ${now.credentials === 'own' ? 'its own' : "the setup's"} credentials`,
  }]
  return [
    ...renamed,
    ...ranges,
    ...credentials,
    ...listEdits(was.neverScanText, now.neverScanText, key('never'), clusterNeverScan(name)),
    ...listEdits(was.excludeText, now.excludeText, key('excluded'), clusterExclusions(name)),
    ...clusterKindEdits('flow', name, was, now),
    ...clusterKindEdits('syslog', name, was, now),
  ]
}

// How two lists of clusters differ, compared by id: a cluster in `after` only is "Added the cluster
// West stores" and says nothing more, and one in `before` only is "Removed the cluster West stores", and
// says nothing more; one in both gives its own changes (clusterChanges). The clusters of `after` come in
// its order, each with its versions, and the removed ones last, in the order they were in.
function clusterEdits(before: readonly Cluster[], after: readonly Cluster[]): Item[] {
  const had = new Map(before.map((cluster) => [cluster.id, cluster]))
  const has = new Set(after.map(({ id }) => id))
  return [
    ...after.flatMap((now) => {
      const was = had.get(now.id)
      return was === undefined
        ? [{ key: `cluster:${now.id}:added`, what: `Added the cluster ${now.name.trim()}` }]
        : clusterChanges(was, now)
    }),
    ...before.filter(({ id }) => !has.has(id)).map((was) => (
      { key: `cluster:${was.id}:removed`, what: `Removed the cluster ${was.name.trim()}` }
    )),
  ]
}

// The versions one change made for the clusters, from the clusters in force before it and after it
// (clustersInForce): each is told when its change takes effect, a field at the save of step 2, a new
// cluster at the save that puts it in force, a rename or a removal at once. A draft tells its clusters in
// "Chose what to monitor", and a save from before the log has none, so the step has no items. Most ticks
// leave the snapshot and the clusters as they are, the very objects, and there is nothing to compare.
function clustersBetween(prev: NetworkAgentState, next: NetworkAgentState): Item[] {
  const same = prev.discovery.snapshot === next.discovery.snapshot
  if (same && prev.monitor.clusters === next.monitor.clusters) return []
  return clusterEdits(clustersInForce(prev), clustersInForce(next))
}

// The verbs the items of snapshotEdits and clusterEdits begin with, in the present tense.
const PRESENT_TENSE: Readonly<Record<string, string>> = {
  Added: 'Adds', Started: 'Starts', Stopped: 'Stops', Changed: 'Changes', Excluded: 'Excludes',
  Moved: 'Moves', Removed: 'Removes', Renamed: 'Renames', Switched: 'Switches', Turned: 'Turns',
}

const APPLIES_AT_ONCE = 'Applies at once, with no restarts.'

// How many changes the line names before it counts the rest.
const NAMED_CHANGES = 3

// What pressing step 2's button would do once monitoring has started (phase 10b), as one quiet line, or
// null when it would do nothing. It says the change applies at once, and then what changes, joined with
// "; ": the difference between step 2 and what is saved (snapshotEdits), the traps answer (trapsEdit), then
// the difference between its clusters and the clusters in force (clusterEdits), in the words of the versions
// that saving adds, with the verbs in the present tense. A range that brings addresses to scan, the
// ones the button reads "Discover the new ranges" for, is "Scans <range>"; one that brings none, such as
// an address a range holds already, is "Adds <range> to what's monitored". Three changes at most are
// named, then "and N more". Every change that is saved has words in the history (the ranges in another
// order are no change to step 2, so nothing is saved for them), bar one: a cluster removed. It is in
// force at once and told when it happens, and the snapshot keeps the cluster until the next save, so a
// step 2 that differs only by a removal has the button on and nothing to name, and the line is its first
// sentence alone. A cluster's own credentials edited while it stays on its own are in the credentials
// fingerprint, and are "Changes the SNMP credentials". Before go live the button applies an edit too,
// once the first discovery is done, but nothing is monitored or listening yet for these words to be
// about, so there is no line.
export function liveSaveLine(s: NetworkAgentState): string | null {
  const saved = s.discovery.snapshot
  if (!s.golive.started || saved === null || liveMonitorAction(s) === 'none') return null
  const draft = snapshotOfStep2(s)
  const scanned = scannedBySave(saved, draft)
  const edits = [
    ...snapshotEdits(saved, draft),
    ...trapsEdit(saved.traps, draft.traps),
    ...clusterEdits(clustersInForce(s), s.monitor.clusters),
  ]
  const changes = edits.map(({ key, what }) => {
    const range = key.startsWith('range:') ? key.slice('range:'.length) : null
    if (range !== null && what === RANGES.put(range) && scanned(range)) return `Scans ${range}`
    return what.replace(/^\w+/, (verb) => PRESENT_TENSE[verb] ?? verb)
  })
  if (changes.length === 0) return APPLIES_AT_ONCE
  const named = changes.slice(0, NAMED_CHANGES)
  const rest = changes.length - named.length
  const parts = rest > 0 ? [...named, `and ${rest} more`] : named
  // Only the first change starts a sentence, so the others begin with a small letter.
  const list = parts.map((part, i) => (i === 0 ? part : part.charAt(0).toLowerCase() + part.slice(1)))
  return `${APPLIES_AT_ONCE} ${list.join('; ')}.`
}

// "Renamed the setup to Plant 7": the setup was given another name on the setup summary. The name is no
// fact of a draft (step 1 names the setup, and nothing is saved before go live), so the step has no
// items, and each rename is told from the two states of a change (`between`): the name the setup had and
// the name it has. The name is worded without the spaces around it, though it is saved as typed, and a
// change of those spaces alone is no rename: the version would read as the one before it.
function renamedBetween(prev: NetworkAgentState, next: NetworkAgentState): Item[] {
  if (prev.name.trim() === next.name.trim()) return []
  return [{ key: 'name', what: `Renamed the setup to ${next.name.trim()}` }]
}

// The steps of the journey, in the order they go. Each gives the items its facts show have happened,
// and none when they show that nothing has. Rules and profiles are edits: made after go live they
// are saved today. Step 2 and the discovery are frozen once live: what step 2 is saved with then is
// `liveEdits`, an edit too, which comes after the upgrade because nothing in it can happen before
// monitoring has started. A replacement is last, and it is saved today. Two edits are asked about
// what they hold already (`revised`): a profile, when its saved copy differs between the two states
// (the version reads as the first one did), and the SNMP credentials, when the ones tried differ
// between the two states (each change to them is a version while they differ from the baseline's,
// and the change back to it is one too, by the item's undo). The decisions about single devices
// (`byHand`), how the setup polls (`polling`, after the profiles it is set on) and the expected volumes
// (`volumes`, after the rest of what step 2 is saved with) are edits too, told from the two states of a
// change (`between`), and so is a new name for the setup (`renamed`, which has no items at all). The
// settings that only a live setup can be told to have changed have no items either: the install settings
// (`installSettings`, in step 1's place), the devices moved to ping only (`pingOnly`, after the decisions
// about single devices), traps and the clusters (`traps` and `clusters`, after the expected volumes). A
// draft shows none of them.
const JOURNEY: ReadonlyArray<Step> = [
  { name: 'installed', items: installed },
  { name: 'installSettings', items: () => [], between: installSettingsBetween, edit: true },
  { name: 'chose', items: chose, frozen: true },
  { name: 'discovered', items: discovered, frozen: true },
  { name: 'excluded', items: excluded, edit: true },
  { name: 'byHand', items: byHand, between: byHandBetween, edit: true },
  { name: 'pingOnly', items: () => [], between: pingOnlyBetween, edit: true },
  {
    name: 'customized', items: customized, edit: true,
    revised: (prev, next, { key, what }) =>
      sameValue(prev.profiles.customized[key], next.profiles.customized[key]) ? null : what,
  },
  { name: 'polling', items: polling, between: pollingBetween, edit: true },
  { name: 'mergedPullRequests', items: mergedPullRequests },
  { name: 'started', items: started },
  { name: JOINED, items: joined },
  { name: 'addedLater', items: addedLater },
  { name: 'upgraded', items: upgraded },
  {
    name: 'liveEdits', items: liveEdits, edit: true,
    revised: (prev, next, { key, what }) => {
      const [was, now] = [prev.discovery.snapshot, next.discovery.snapshot]
      const again = key === 'credentials' && was !== null && now !== null && credentialsDiffer(was, now)
      return again ? what : null
    },
  },
  { name: 'volumes', items: volumes, between: volumesBetween, edit: true },
  { name: 'traps', items: () => [], between: trapsBetween, edit: true },
  { name: 'clusters', items: () => [], between: clustersBetween, edit: true },
  { name: 'renamed', items: () => [], between: renamedBetween, edit: true },
  { name: 'replaced', items: replaced, today: true },
]

// What the history says for a version saved today, in place of its days.
const TODAY = 'today'

// The items of every step for a state, in the order of the journey: one list for each step. They are
// worked out once for each state, because the rules take a pass over the devices found, and a tick
// compares the state before it with the state after it, which was the state after on the tick before.
// The lists are shared by everyone who asks about the state, so they are read-only.
const stepItems = oncePerState(
  (s): ReadonlyArray<ReadonlyArray<Readonly<Item>>> => JOURNEY.map(({ items }) => items(s)),
)

// The state as it is when the versions it has saved are `log`: the state itself when that is its own
// log, or when both are empty, and a copy with that log otherwise. The machines that join (`joined`)
// are told of by the log, so a state is read with the log a change goes on from: an old save with no
// log goes on from the one its facts show, and the versions that the facts show are read as if none
// were saved.
function withLog(s: NetworkAgentState, log: ReadonlyArray<SavedVersion>): NetworkAgentState {
  const same = s.history.versions === log || (log.length === 0 && s.history.versions.length === 0)
  return same ? s : { ...s, history: { versions: [...log] } }
}

// The versions a state shows as they would be saved, oldest first: every item of every step, in the
// order of the journey. Only a replacement is saved today. These are the log at go live, and the
// history of a state that has no log. The list is new each time, so a state can keep it.
export function seedVersions(s: NetworkAgentState): SavedVersion[] {
  const items = stepItems(withLog(s, []))
  return JOURNEY.flatMap((step, i) =>
    items[i].map(({ key, what }) => ({ step: step.name, key, what, today: step.today === true })),
  )
}

// The versions a change made, in the order of the journey, to append to `log`. The items of the state
// before the change and of the state after it are compared by key, step by step, leaving out the steps
// that are frozen once live. An item that is new is appended with its text. An item that is gone is
// appended with its undo, if it has one ("Stopped excluding ...", "Reset the ... profile"), and
// leaves nothing behind otherwise. An item in both is appended again only for a step that asks for it
// (`revised`: a profile saved again with a change), with the text the step gives; the other steps
// keep the text they were saved with, whatever the item reads now. A step with `between` saves what it
// gives for the two states, and its items are not compared.
// A version is saved today when it is a replacement or an edit, or when the version before it is: a
// dated version never follows a today one. One change dates all its versions alike: when any of them is
// today, all of them are. A replacement that joins ends the rolling upgrade it was passed over in, so
// the change saves "Upgraded to 2.4.1" and "Replaced ..." together, and the upgrade is no older.
function appendedBy(
  prev: NetworkAgentState,
  next: NetworkAgentState,
  log: ReadonlyArray<SavedVersion>,
): SavedVersion[] {
  const [before, after] = [stepItems(withLog(prev, log)), stepItems(withLog(next, log))]
  const added: SavedVersion[] = []
  let today = log.length > 0 && log[log.length - 1].today
  JOURNEY.forEach((step, i) => {
    if (step.frozen === true) return
    const save = (key: string, what: string): void => {
      today = today || step.today === true || step.edit === true
      added.push({ step: step.name, key, what, today })
    }
    if (step.between !== undefined) {
      for (const { key, what } of step.between(prev, next)) save(key, what)
      return
    }
    const was = new Set(before[i].map(({ key }) => key))
    const now = new Set(after[i].map(({ key }) => key))
    for (const { key, undo } of before[i]) {
      if (!now.has(key) && undo !== undefined) save(key, undo)
    }
    for (const item of after[i]) {
      if (!was.has(item.key)) save(item.key, item.what)
      else {
        const again = step.revised?.(prev, next, item) ?? null
        if (again !== null) save(item.key, again)
      }
    }
  })
  return added.some((version) => version.today)
    ? added.map((version) => ({ ...version, today: true }))
    : added
}

// The state to keep after a change, with the versions the change made added to its log: `prev` is the
// state before the change and `next` the state it made. The log goes on from go live, so `next` comes
// back as it is, and nothing is recorded, when
// - the log is not the one `prev` had: a Reset or a load replaced it, and it is kept as it is;
// - `next` is not live: the setup is still a draft, and its history is worked out from it;
// - or the change made no version, which is most ticks.
// The press of Start monitoring (`prev` is not live, `next` is) starts the log with the versions the
// state shows (seedVersions). After that the log only grows: an empty log, which is an old save that
// went live before the log was kept, starts from the versions `prev` shows, and goes on from there.
export function recordVersions(prev: NetworkAgentState, next: NetworkAgentState): NetworkAgentState {
  if (next.history !== prev.history || !next.golive.started) return next
  if (!prev.golive.started) return { ...next, history: { versions: seedVersions(next) } }
  const log = prev.history.versions.length > 0 ? prev.history.versions : seedVersions(prev)
  const added = appendedBy(prev, next, log)
  return added.length === 0 ? next : { ...next, history: { versions: [...log, ...added] } }
}

// The history of a state, oldest version first: the log, or the versions worked out from the state
// when the log is empty. The versions are numbered by their places, from 1. One that was saved today
// says "today". The others come before it: the newest of them was saved 2 days ago and each one
// before it a day earlier, so the first of ten was saved 11 days ago.
function buildHistory(s: NetworkAgentState): ReadonlyArray<Readonly<SetupVersion>> {
  const log = s.history.versions.length > 0 ? s.history.versions : seedVersions(s)
  const dated = log.filter(({ today }) => !today).length
  let older = 0
  return log.map(({ what, today }, i) => {
    const when = today ? TODAY : `${dated - older + 1} days ago`
    if (!today) older += 1
    return { version: i + 1, what, when }
  })
}

// The saved setup's versions for a state, oldest first (view-only: the screen reads them and
// changes nothing). They are worked out once for each state, so a screen that asks on every render
// does not pass over the devices again. The list is shared by everyone who asks about the state, so
// it is read-only: copy it before reversing it to show the newest first.
export const setupHistory = oncePerState(buildHistory)
