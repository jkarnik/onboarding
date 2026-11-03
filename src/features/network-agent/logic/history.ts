import { DRAFT_MODELS } from '../data/profiles'
import type { DeviceCategory } from '../data/profiles'
import type { ExclusionRule, NetworkAgentState } from '../types'
import { discoveryView, isMerged, snapshotDevices, standardNameOf } from './discovery'
import { excludingRule, ruleLabel } from './exclusions'
import { oncePerState } from './memo'
import { profileRows } from './profiles'
import { countOf, parseTargets } from './targets'
import { UPGRADE_VERSION } from './upgrade'

// The saved setup's version history (step 8). The setup is saved in the customer's New Relic account,
// and every change to it is a version that they can read and not change. No log of the changes is
// kept. The versions are worked out from what the state already shows has happened (a machine has
// installed, discovery is done, a rule was added), in the order the journey goes. So the history of
// a state is always true to it: a setup with nothing in it has none, and a Reset empties it with the
// rest. The app keeps no clock, so when a version was saved is fixed text, not a date.

// One saved version of the setup: its number, counting from 1 with the oldest, what changed, and
// when, as text such as "2 days ago".
export interface SetupVersion {
  version: number
  what: string
  when: string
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
function installed(s: NetworkAgentState): string[] {
  return s.machines.length === 0 ? [] : [`Installed the agent on ${s.machines[0].name}`]
}

// "Chose what to monitor: 3 ranges, 2 credentials, flow and syslog": step 2's answers as discovery
// ran on them, which is what the snapshot taken when Start discovery was pressed holds. Step 2 can
// be changed afterwards, and the version goes on saying what discovery ran on until Start discovery
// is pressed again. Before the first press there is no version. The credentials counted are the
// complete ones, the only ones the snapshot holds. Flow and syslog are named when they are on, and
// both are left out when neither is.
function chose(s: NetworkAgentState): string[] {
  const { snapshot } = s.discovery
  if (snapshot === null) return []
  const { targetsText, credentialIds, flow, syslog } = snapshot
  const parts = [
    countOf(parseTargets(targetsText).entries.length, 'range'),
    countOf(credentialIds.length, 'credential'),
  ]
  const listening = [flow ? 'flow' : '', syslog ? 'syslog' : ''].filter((word) => word !== '')
  if (listening.length > 0) parts.push(listening.join(' and '))
  return [`Chose what to monitor: ${parts.join(', ')}`]
}

// "Discovered 9,870 devices": what the first discovery found, once it is done. The devices that a
// scheduled discovery found and the customer added later are not in this count, because they have a
// version of their own, and a discovery that found nothing saves nothing.
function discovered(s: NetworkAgentState): string[] {
  if (s.discovery.status !== 'done') return []
  const { found } = discoveryView(s)
  return found === 0 ? [] : [`Discovered ${countOf(found, 'device')}`]
}

// The kinds of device each rule removes, by the rule's id, among the devices of the first discovery
// (those in the scope of its snapshot): the ones the rule is the first to match, as the rules are
// checked in the order they were added. Those devices are all there from the moment a discovery
// starts, so the answer does not change while it runs again, and the devices of a scheduled discovery
// that the customer adds later do not change it. A rule that removes none has no entry.
function kindsRemoved(s: NetworkAgentState): Map<string, Set<DeviceCategory>> {
  const kinds = new Map<string, Set<DeviceCategory>>()
  const { snapshot } = s.discovery
  if (snapshot === null) return kinds
  for (const device of snapshotDevices(snapshot)) {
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

// A rule as it reads after "by": its label as the Review screen words it, with the first letter in
// lower case ("range 10.64.60.0/24") unless the label starts with an acronym ("MAC vendor Polycom").
// The value stays as the customer typed it.
function ruleInSentence(rule: ExclusionRule): string {
  return ruleLabel(rule).replace(/^[A-Z](?![A-Z])/, (letter) => letter.toLowerCase())
}

// "Excluded phones by MAC vendor Polycom": one version for each exclusion rule, in the order the
// rules were added.
function excluded(s: NetworkAgentState): string[] {
  const { rules } = s.review
  if (rules.length === 0) return []
  const kinds = kindsRemoved(s)
  return rules.map((rule) => `Excluded ${removedNoun(kinds.get(rule.id))} by ${ruleInSentence(rule)}`)
}

// "Changed how 214 devices are monitored": the devices the customer gave a choice of their own in
// step 4 (Ping only, ignored, or a polling interval). A device is counted once however many choices
// it has, and none is a version when there are no choices.
function reconfigured(s: NetworkAgentState): string[] {
  const changed = Object.keys(s.review.settings).length
  if (changed === 0) return []
  return [`Changed how ${countOf(changed, 'device')} ${changed === 1 ? 'is' : 'are'} monitored`]
}

// "Customized the Ruckus ICX profile": one version for each profile the customer saved from the
// profile editor, in the order they were saved. The profile is named as the Profiles table names
// it, less the kind of device that ends the name. A polling interval set in that table does not save
// a profile, and is no version of its own.
function customized(s: NetworkAgentState): string[] {
  const saved = Object.keys(s.profiles.customized)
  if (saved.length === 0) return []
  const rows = new Map(profileRows(s).map((row) => [row.id, row]))
  return saved.flatMap((id) => {
    const row = rows.get(id)
    return row === undefined ? [] : [`Customized the ${productLineOf(row.name)} profile`]
  })
}

// "PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile": one version for each draft profile
// whose pull request has merged, in the order of the catalog.
function mergedPullRequests(s: NetworkAgentState): string[] {
  return DRAFT_MODELS.filter(({ id }) => isMerged(s.drafts[id])).map(
    ({ id, pr }) => `PR #${pr} merged: ${standardNameOf(id)} is a standard profile`,
  )
}

// "Started monitoring": the press of Start monitoring. It has no count. The state does not keep how
// many devices started then, and how many can start today would mislead, since every machine that
// has joined since starts more.
function started(s: NetworkAgentState): string[] {
  return s.golive.started ? ['Started monitoring'] : []
}

// "nyc-netagent-02 joined": one version for each machine that joined after the first.
function joined(s: NetworkAgentState): string[] {
  return s.machines.slice(1).map(({ name }) => `${name} joined`)
}

// "Added 14 devices": the devices of a scheduled discovery that the customer added. Ignoring a
// device saves nothing, and all the devices added are one version, so a version is not made for
// each press of Add.
function addedLater(s: NetworkAgentState): string[] {
  const added = Object.values(s.scheduled.decisions).filter((choice) => choice === 'added').length
  return added === 0 ? [] : [`Added ${countOf(added, 'device')}`]
}

// "Upgraded to 2.4.1": every machine that has joined runs the new version. A machine in the upgrade's
// list that is not a joined machine does not count either way.
function upgraded(s: NetworkAgentState): string[] {
  const done = new Set(s.upgrade.done)
  const all = s.machines.length > 0 && s.machines.every(({ name }) => done.has(name))
  return all ? [`Upgraded to ${UPGRADE_VERSION}`] : []
}

// The steps of the journey, in the order they go. Each gives the versions its facts show have
// happened, and none when they show that nothing has.
const JOURNEY: ReadonlyArray<(s: NetworkAgentState) => string[]> = [
  installed, chose, discovered, excluded, reconfigured, customized, mergedPullRequests, started,
  joined, addedLater, upgraded,
]

// What a replacement says, and when. A replacement is not a step of the journey: it is last, and it
// happened today. The saved state records the machine that was replaced beside the version it was
// restored from (`restored`), so the version names it: "Replaced nyc-netagent-02".
const replaced = (machine: string): string => `Replaced ${machine}`
const TODAY = 'today'

// The history of a state, oldest version first. The newest version of the journey was saved 2 days
// ago and each one before it a day earlier, so the first of ten was saved 11 days ago. A replacement
// follows them as the newest of all.
function buildHistory(s: NetworkAgentState): ReadonlyArray<Readonly<SetupVersion>> {
  const whats = JOURNEY.flatMap((step) => step(s))
  const versions = whats.map((what, i) => ({
    version: i + 1,
    what,
    when: `${whats.length - i + 1} days ago`,
  }))
  const { restored } = s.recovery
  if (restored === null) return versions
  return [...versions, { version: versions.length + 1, what: replaced(restored.machine), when: TODAY }]
}

// The saved setup's versions for a state, oldest first (view-only: the screen reads them and
// changes nothing). They are worked out once for each state, so a screen that asks on every render
// does not pass over the devices again. The list is shared by everyone who asks about the state, so
// it is read-only: copy it before reversing it to show the newest first.
export const setupHistory = oncePerState(buildHistory)
