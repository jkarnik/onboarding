import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { DraftModelId } from '../data/profiles'
import { FIRST_MACHINE } from '../data/sampleData'
import { eventDevices } from '../data/scheduled'
import type { DiscoverySnapshot, DraftProgress, NetworkAgentState } from '../types'
import { credentialProblem } from './credentials'
import { buildInventory } from './inventory'
import type { Device } from './inventory'
import { startDiscoveryProblem } from './monitor'
import { buildSenders } from './senders'
import type { Sender } from './senders'
import { stepIndex } from './setup'
import { countTargetIps, formatCount, inTargets, ipToNumber, parseTargets } from './targets'
import type { TargetEntry } from './targets'

// Step 3, "Discover": a simulated discovery of the Acme Retail network, about an hour and a half of
// work shown in half a minute. Only the progress is saved (see DiscoveryState in types.ts). Which
// devices have been found, and every number the screen shows, is worked out from the snapshot and
// the tick count by a function here, so the same ticks always give the same screen: there is no
// randomness and no clock. Every reducer is pure. When nothing would change it gives back the very
// state it was handed, so the store can skip the save.

// The design's sample, three /16 ranges (196,608 addresses), takes 60 ticks of the 500 ms ticker
// and is shown as 90 minutes. A scan of another size takes ticks and shows minutes in proportion,
// the ticks kept between 4 and 120 so a tiny scan still shows some progress and a huge one ends.
const SAMPLE_IPS = 196608
const SAMPLE_TICKS = 60
const SAMPLE_MINUTES = 90
const MIN_TICKS = 4
const MAX_TICKS = 120

// One worker takes a /22 of address space, and no more than 96 run at once. Every /16 is split
// across workers this way.
const IPS_PER_WORKER = 1024
const MAX_WORKERS = 96
// Devices that answer a ping but not SNMP: the sample has 542 more of them than the 9,870 that do.
const PING_ONLY_DEVICES = 542
// The devices listed as just found, newest first.
const RECENT_COUNT = 8
// The list shows this where a device has no profile yet and one is being drafted for its model. Once
// the model is monitoring with its draft, the list shows the draft's name instead.
export const BUILDING_PROFILE = 'Building a profile automatically'

// How many ticks a scan of this many addresses takes.
export function discoveryTicksFor(ipCount: number): number {
  const ticks = Math.round((SAMPLE_TICKS * ipCount) / SAMPLE_IPS)
  return Math.min(MAX_TICKS, Math.max(MIN_TICKS, ticks))
}

// A target line the scan found no device behind: the line as typed, and what to tell the customer.
export interface SeparateNetwork {
  text: string
  message: string
}

type SenderKind = Sender['kind']

// What a snapshot covers, worked out once and kept. The ranges are read once for the snapshot, not
// on every tick. The cache is keyed by the snapshot's two texts, which are all the scan depends on,
// and holds the last one used: a discovery runs over one snapshot at a time. Devices are found in
// order, so what has been found at any tick is the first so many of `devices`.
interface Scope {
  /** How many addresses the scan visits: every target once, less the never-scan addresses. */
  ipCount: number
  /** How many ticks the scan takes. */
  totalTicks: number
  /** The inventory devices inside the targets and outside the never-scan list, in inventory order. */
  devices: ReadonlyArray<Readonly<Device>>
  /** `unrecognizedIn[n]` is how many of the first n devices are of a model with no profile. */
  unrecognizedIn: Uint32Array
  /**
   * The different models with no profile that the devices are of, each once. Their number is how many
   * new device types the scan meets, and their drafts are what the banner waits for.
   */
  newModels: ReadonlyArray<DraftModelId>
  /**
   * For each kind of sender: how many there are, and where in `devices` the device of each sender
   * that has one in scope sits.
   */
  senders: Record<SenderKind, { total: number; at: number[] }>
  /** The targets that hold no device, in the order they were typed. */
  separateNetworks: SeparateNetwork[]
}

// The address of each inventory device as a number, in inventory order. The inventory never
// changes, so this is worked out once.
let inventoryAddresses: number[] | null = null

function addressesOfInventory(): number[] {
  if (inventoryAddresses === null) {
    inventoryAddresses = buildInventory().map((device) => ipToNumber(device.ip) ?? -1)
  }
  return inventoryAddresses
}

const separateNetworkMessage = (text: string): string =>
  `${text} didn't answer from ${FIRST_MACHINE.name}. It looks like a separate network. ` +
  'Install an agent inside it.'

// The targets that hold no device of the inventory: nothing in them answers from the agent's
// machine, so they look like a separate network that needs an agent of its own. A line that the
// never-scan list takes off whole is not scanned, so it can't be one. A line typed twice is told once.
function separateNetworksIn(targets: TargetEntry[], neverScan: TargetEntry[]): SeparateNetwork[] {
  const addresses = addressesOfInventory()
  const networks: SeparateNetwork[] = []
  for (const entry of targets) {
    const hasDevice = addresses.some((address) => address >= entry.start && address <= entry.end)
    if (hasDevice || countTargetIps([entry], neverScan) === 0) continue
    if (networks.some((network) => network.text === entry.text)) continue
    networks.push({ text: entry.text, message: separateNetworkMessage(entry.text) })
  }
  return networks
}

// How many senders of each kind there are, and the place in `devices` of the device each one comes
// from, for the senders whose device is in scope. A sender is matched once its device is found, so
// it is the place in `devices` that counts: the device's number in the inventory says nothing about
// how many in-scope devices come before it.
function sendersIn(devices: ReadonlyArray<Readonly<Device>>): Scope['senders'] {
  const place = new Map(devices.map((device, i) => [device.id, i] as const))
  const senders: Scope['senders'] = { flow: { total: 0, at: [] }, syslog: { total: 0, at: [] } }
  for (const { kind, deviceId } of buildSenders()) {
    senders[kind].total++
    const at = deviceId === null ? undefined : place.get(deviceId)
    if (at !== undefined) senders[kind].at.push(at)
  }
  return senders
}

function buildScope(snapshot: DiscoverySnapshot): Scope {
  const targets = parseTargets(snapshot.targetsText).entries
  const neverScan = parseTargets(snapshot.neverScanText).entries
  const ipCount = countTargetIps(targets, neverScan)
  const addresses = addressesOfInventory()
  const devices = buildInventory().filter(
    (_, i) => inTargets(targets, addresses[i]) && !inTargets(neverScan, addresses[i]),
  )
  const unrecognizedIn = new Uint32Array(devices.length + 1)
  devices.forEach((device, i) => {
    unrecognizedIn[i + 1] = unrecognizedIn[i] + (device.draftModelId === null ? 0 : 1)
  })
  const models = new Set(devices.map((device) => device.draftModelId).filter((id) => id !== null))
  return {
    ipCount,
    totalTicks: discoveryTicksFor(ipCount),
    devices,
    unrecognizedIn,
    newModels: [...models],
    senders: sendersIn(devices),
    separateNetworks: separateNetworksIn(targets, neverScan),
  }
}

let cached: { targetsText: string; neverScanText: string; scope: Scope } | null = null

function scopeOf(snapshot: DiscoverySnapshot): Scope {
  const { targetsText, neverScanText } = snapshot
  if (cached !== null && cached.targetsText === targetsText && cached.neverScanText === neverScanText) {
    return cached.scope
  }
  const scope = buildScope(snapshot)
  cached = { targetsText, neverScanText, scope }
  return scope
}

// How many ticks the discovery over this snapshot takes.
export function snapshotTicks(snapshot: DiscoverySnapshot): number {
  return scopeOf(snapshot).totalTicks
}

// The devices the discovery over this snapshot finds once it is done, in the order it finds them: the
// inventory devices inside its ranges and outside its never-scan list. They are fixed from the moment
// the discovery starts, where foundDevices lists only the first so many of them as it goes, and they
// hold none of the devices of a scheduled discovery that the customer added.
export function snapshotDevices(snapshot: DiscoverySnapshot): ReadonlyArray<Readonly<Device>> {
  return scopeOf(snapshot).devices
}

// Whether two snapshots scan the same network the same way: the same ranges, the same never-scan
// list and the same credentials in the same order. The flow and syslog answers are left out,
// because listeners take in what devices send and scan nothing.
function sameScan(a: DiscoverySnapshot, b: DiscoverySnapshot): boolean {
  return (
    a.targetsText === b.targetsText &&
    a.neverScanText === b.neverScanText &&
    a.credentialIds.length === b.credentialIds.length &&
    a.credentialIds.every((id, i) => id === b.credentialIds[i])
  )
}

// "Start discovery": takes a snapshot of step 2 and starts the clock. It does nothing while
// startDiscoveryProblem has something to say, so the snapshot always has a range to scan and a
// complete credential. Only the complete credentials go in the snapshot, by id and in list order,
// the order they are tried in. Pressing it again is the customer coming back to the step. If step 2
// is as it was, a discovery that is under way or done is left alone. If only the flow or syslog
// answer changed, the discovery goes on as it was and the snapshot takes the new answers, because
// listeners scan nothing. If the ranges, the never-scan list or the credentials changed, a new
// discovery starts from the new snapshot, and a setup that had moved past Discover goes back to it,
// so that what follows reviews this discovery's results. The drafts are not touched: profiles
// already built stay built.
export function startDiscovery(s: NetworkAgentState): NetworkAgentState {
  if (startDiscoveryProblem(s) !== null) return s
  const { targetsText, neverScanText, credentials, flow, syslog } = s.monitor
  const snapshot: DiscoverySnapshot = {
    targetsText,
    neverScanText,
    credentialIds: credentials.filter((c) => credentialProblem(c) === null).map((c) => c.id),
    flow,
    syslog,
  }
  const current = s.discovery.snapshot
  const fresh: NetworkAgentState = { ...s, discovery: { status: 'running', ticks: 0, snapshot } }
  if (s.discovery.status === 'idle' || current === null) return fresh
  if (sameScan(current, snapshot)) {
    if (current.flow === flow && current.syslog === syslog) return s
    return { ...s, discovery: { ...s.discovery, snapshot: { ...current, flow, syslog } } }
  }
  const pastDiscover = s.status === 'setup' && stepIndex(s.currentStep) > stepIndex('discover')
  return pastDiscover ? { ...fresh, currentStep: 'discover' } : fresh
}

// One tick of a discovery that is running: it is done on the tick that makes the last one it needs.
export function advanceDiscovery(s: NetworkAgentState): NetworkAgentState {
  const { status, ticks, snapshot } = s.discovery
  if (status !== 'running' || snapshot === null) return s
  const total = scopeOf(snapshot).totalTicks
  const next = ticks + 1
  if (next >= total) return { ...s, discovery: { status: 'done', ticks: total, snapshot } }
  return { ...s, discovery: { status: 'running', ticks: next, snapshot } }
}

// The presenter's "skip discovery to the end": a running discovery is done at once, with the
// ticks it would have made. Anything else comes back unchanged.
export function skipDiscovery(s: NetworkAgentState): NetworkAgentState {
  const { status, snapshot } = s.discovery
  if (status !== 'running' || snapshot === null) return s
  return { ...s, discovery: { status: 'done', ticks: scopeOf(snapshot).totalTicks, snapshot } }
}

// A device in the list of devices just found.
export interface FoundDevice {
  hostname: string
  ip: string
  vendorModel: string
  profileName: string
}

// How many senders of one kind the listener has, and how many of them are matched to a device that
// discovery has found.
export interface SenderCount {
  total: number
  matched: number
}

// Everything the Discover screen shows. `fraction` runs from 0 to 1, `timeLeft` is a line like
// "About 1 h 12 min left" ("" before discovery starts), `recent` is the last devices found, newest
// first, and `summary` is the line for the banner once discovery is done ("" until then; it says
// the profiles are still being built until the drafts of the new types are monitoring, see
// summaryLine). Senders are counted only for the kinds whose listener was turned on in step 2.
// Before discovery starts every number is 0 and every text and list is empty.
export interface DiscoveryView {
  fraction: number
  timeLeft: string
  workers: number
  ipCount: number
  ipsScanned: number
  responding: number
  snmpReachable: number
  identified: number
  unrecognized: number
  recent: FoundDevice[]
  found: number
  separateNetworks: SeparateNetwork[]
  senders: { flow: SenderCount; syslog: SenderCount }
  summary: string
}

function emptyView(): DiscoveryView {
  return {
    fraction: 0,
    timeLeft: '',
    workers: 0,
    ipCount: 0,
    ipsScanned: 0,
    responding: 0,
    snmpReachable: 0,
    identified: 0,
    unrecognized: 0,
    recent: [],
    found: 0,
    separateNetworks: [],
    senders: { flow: { total: 0, matched: 0 }, syslog: { total: 0, matched: 0 } },
    summary: '',
  }
}

const PROFILE_NAMES = new Map(STANDARD_PROFILES.map((profile) => [profile.id, profile.name]))
const DRAFT_NAMES = new Map(DRAFT_MODELS.map((model) => [model.id, model.draftName]))
const STANDARD_NAMES = new Map(
  DRAFT_MODELS.map((model) => [model.id, `${model.vendor} ${model.model}`]),
)

// What a model is called: its vendor and model, "RUCKUS ICX 8200-48PF". This is the one place the name
// is made, and it is the name of the model's profile once its pull request has merged and the profile
// is a standard one, and the heading of the model's card on step 5. The name of the draft is this and
// " (draft)" (a test keeps the models' data to that). A model that is not in DRAFT_MODELS has none, "".
// It is kept here, beside profileNameOf which needs it, because drafts.ts imports this file and so
// this file cannot import drafts.ts.
export function standardNameOf(modelId: DraftModelId): string {
  return STANDARD_NAMES.get(modelId) ?? ''
}

// A model's pull request has merged only once the model is monitoring, which is when the pull request
// is open. A merged flag saved at an earlier stage is not a merge, and every reader ignores it too.
// It is kept here, beside standardNameOf, as this file cannot import drafts.ts, which exports it too.
export function isMerged(progress: DraftProgress): boolean {
  return progress.stage === 'monitoring' && progress.merged
}

// The profile a device is listed with. A device of a model with no profile shows "Building a profile
// automatically" until the model is monitoring with its draft, and the draft's name from then on,
// "(draft)" included until the draft's pull request merges and the profile is a standard one.
export function profileNameOf(device: Readonly<Device>, drafts: NetworkAgentState['drafts']): string {
  if (device.profileId !== null) return PROFILE_NAMES.get(device.profileId) ?? device.profileId
  const model = device.draftModelId
  if (model === null || drafts[model].stage !== 'monitoring') return BUILDING_PROFILE
  if (isMerged(drafts[model])) return standardNameOf(model)
  return DRAFT_NAMES.get(model) ?? BUILDING_PROFILE
}

// The last RECENT_COUNT devices found, newest first.
function recentDevices(
  scope: Scope,
  found: number,
  drafts: NetworkAgentState['drafts'],
): FoundDevice[] {
  const recent: FoundDevice[] = []
  for (let i = found - 1; i >= Math.max(0, found - RECENT_COUNT); i--) {
    const device = scope.devices[i]
    recent.push({
      hostname: device.hostname,
      ip: device.ip,
      vendorModel: `${device.vendor} ${device.model}`,
      profileName: profileNameOf(device, drafts),
    })
  }
  return recent
}

// The senders each listener has, and how many of them are matched to a device found by now. Only
// the kinds whose listener was on in step 2 are counted. A sender is matched once its device is
// among those found, so the senders of a device outside the targets are never matched.
function senderCounts(
  snapshot: DiscoverySnapshot,
  scope: Scope,
  found: number,
): DiscoveryView['senders'] {
  const count = (kind: SenderKind): SenderCount => {
    if (!snapshot[kind]) return { total: 0, matched: 0 }
    const { total, at } = scope.senders[kind]
    return { total, matched: at.filter((place) => place < found).length }
  }
  return { flow: count('flow'), syslog: count('syslog') }
}

// The banner line for a discovery that is done: how many devices were found, and how many models
// with no profile got one drafted for them. A scan that met none leaves that part out. The profiles
// are still being built when the scan ends, so the line says the new types are getting them until the
// draft of every model in the scan is monitoring. A model outside the scan is not waited for.
function summaryLine(
  found: number,
  newModels: ReadonlyArray<DraftModelId>,
  drafts: NetworkAgentState['drafts'],
): string {
  const devices = `Discovery finished: ${formatCount(found)} ${found === 1 ? 'device' : 'devices'}`
  const newTypes = newModels.length
  if (newTypes === 0) return devices
  const built = newModels.every((id) => drafts[id].stage === 'monitoring')
  if (newTypes === 1) {
    const result = built ? 'got a profile' : 'is getting a profile'
    return `${devices}. 1 new device type ${result} automatically`
  }
  const results = built ? 'got profiles' : 'are getting profiles'
  return `${devices}. ${newTypes} new device types ${results} automatically`
}

// Minutes as the screen writes them: "45 min", "1 h" or "1 h 12 min".
function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} min`
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

// The line for the time left. The scan is shown as lasting SAMPLE_MINUTES for the sample's size and
// in proportion for another, at least a minute, which is the least the step 2 estimate shows too.
// The ticks used up take their share of it.
function timeLeftText(done: boolean, made: number, scope: Scope): string {
  if (done) return 'Finished'
  const shown = Math.max(1, (scope.ipCount * SAMPLE_MINUTES) / SAMPLE_IPS)
  const left = (shown * (scope.totalTicks - made)) / scope.totalTicks
  return left < 1 ? 'Less than a minute left' : `About ${duration(Math.round(left))} left`
}

// How far along a discovery is. Devices are found in inventory order at an even rate, so after
// `made` of `total` ticks the first `made / total` of the devices in scope are found. A discovery
// that is done has made them all. Whole numbers throughout: a count multiplies before it divides,
// which is exact for numbers this small, where a fraction multiplied back up could land just under
// a whole number. Null before discovery starts.
interface Progress {
  snapshot: DiscoverySnapshot
  scope: Scope
  done: boolean
  made: number
  found: number
}

function progressOf(s: NetworkAgentState): Progress | null {
  const { status, ticks, snapshot } = s.discovery
  if (status === 'idle' || snapshot === null) return null
  const scope = scopeOf(snapshot)
  const done = status === 'done'
  const made = done ? scope.totalTicks : Math.min(ticks, scope.totalTicks)
  const found = Math.floor((made * scope.devices.length) / scope.totalTicks)
  return { snapshot, scope, done, made, found }
}

// The devices found so far, in the order they were found. These are the first so many of the
// inventory devices in scope, and then the devices of the scheduled discovery that the customer has
// added, in the order of the data. The added ones are not in the inventory, so none is listed twice,
// and they are there whatever the progress of the discovery, so one started again does not lose them.
// A device the scheduled discovery found and the customer has ignored, or not yet decided about, is
// only in the review list and is not here. No device in the list is outside the snapshot's targets.
export function foundDevices(s: NetworkAgentState): ReadonlyArray<Readonly<Device>> {
  const progress = progressOf(s)
  const fromDiscovery = progress === null ? [] : progress.scope.devices.slice(0, progress.found)
  const added = eventDevices(s).filter(({ id }) => s.scheduled.decisions[id] === 'added')
  return added.length === 0 ? fromDiscovery : [...fromDiscovery, ...added]
}

// Everything the Discover screen shows for this state, worked out from the snapshot and the tick,
// so the screen holds no logic. It reads the discovery slice, and the drafts slice for the names of
// profiles and for when the banner can say they are built: editing step 2 afterwards changes nothing
// here.
export function discoveryView(s: NetworkAgentState): DiscoveryView {
  const progress = progressOf(s)
  if (progress === null) return emptyView()
  const { snapshot, scope, done, made, found } = progress
  const total = scope.totalTicks
  const unrecognized = scope.unrecognizedIn[found]
  return {
    fraction: made / total,
    timeLeft: timeLeftText(done, made, scope),
    workers: Math.min(MAX_WORKERS, Math.ceil(scope.ipCount / IPS_PER_WORKER)),
    ipCount: scope.ipCount,
    ipsScanned: Math.floor((made * scope.ipCount) / total),
    responding: found + Math.round((PING_ONLY_DEVICES * found) / buildInventory().length),
    snmpReachable: found,
    identified: found - unrecognized,
    unrecognized,
    recent: recentDevices(scope, found, s.drafts),
    found,
    // A target that nothing answers in is called out once a quarter of the scan is done.
    separateNetworks: made * 4 >= total ? [...scope.separateNetworks] : [],
    senders: senderCounts(snapshot, scope, found),
    summary: done ? summaryLine(found, scope.newModels, s.drafts) : '',
  }
}
