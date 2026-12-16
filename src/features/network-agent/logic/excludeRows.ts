import type { NetworkAgentState } from '../types'
import { deviceCluster } from './clusters'
import { answeredToLabel, listFor } from './deviceCredentials'
import { answersPing } from './deviceStatus'
import { foundDevices, pingRespondersFound } from './discovery'
import { exclusionOf, ruleText, type DeviceExclusion } from './exclusions'
import type { Device } from './inventory'
import { oncePerState } from './memo'
import type { PingResponder } from './pingResponders'
import { profilePolling } from './polling'
import { profileIdOf } from './profiles'
import { answeredToNow } from './secretAccess'
import type { AlsoBy } from './sharedDevices'
import { CANT_IDENTIFY } from './unidentified'

// Step 4's table of devices: a row for each device discovery has found, in the order it found them,
// searched and filtered by Show. Nothing here is saved. A row says who excludes its device by
// asking exclusionOf, the one place that says so, which the loads and the profiles ask too, so the
// table agrees with the plan on who is monitored. Another setup that monitors a device does not
// take it from this one: the device is monitored here all the same, and its row says who else
// monitors it (the map alsoMonitoredBy gives). The rows of a state and that map are built in one
// pass and kept for as long as both live, and a search or a filter only reads them. The screen
// pages the rows that come back (`pageOf`). Every function here is pure.
// The table lists two kinds of device: those that answer SNMP (the devices found, each with the
// credential it answered to and its cluster) and, after them, the devices that answer only ping
// (pingRespondersFound), which are monitored only when the customer chooses them. A device that
// answers only ping has its address for a hostname and no vendor or model.

// The choices of "Show" above the table. Monitored is every device monitored here, over SNMP or ping, a
// device moved to ping only or chosen among those that answer only ping included. Excluded is every
// other device found: one a rule or the customer excludes, one discovery cannot identify, and one that
// answers only ping and nobody chose, which is not monitored either. So Monitored and Excluded add up
// to All, which is every device found, those that answer only ping too. Shared is a part of Monitored:
// the devices monitored here that another agent monitors too. Answer only ping lists the devices that
// answer only ping, chosen or not.
export type ExcludeShow = 'all' | 'monitored' | 'excluded' | 'shared' | 'ping-only'

// One row of the table. `kind` is whether the device answers SNMP or only ping. `status` is who
// excludes the device (the first rule that matches it, or the customer) and, for a device nobody
// excludes, how it is monitored: 'ping-you' when the customer moved it to ping only, 'ping-profile'
// when its profile has SNMP off, 'ping-added' when it answers only ping and the customer chose it, and
// 'not-monitored' when it answers only ping and nobody did; every other device is 'monitored'. `alsoBy`
// is who else monitors a device that is monitored here, "Acme Retail – Lab" or "an agent outside your
// setups", and null for any other row. `statusWord` is all the Status column says, one of two words:
// "Monitored" for a device monitored here however it is (over SNMP and ping, with ping only, or with
// another agent too), and "Excluded" for every other, one a rule, the customer or a missing profile
// excludes and one that answers only ping and nobody chose. `statusText` is the reason behind the word, which the
// table shows as the cell's tooltip: "SNMP and ping", "Excluded by rule: hostname contains printer",
// "Excluded by you", "Also monitored by Acme Retail – Lab", "Ping
// only · moved by you", "Ping only · its profile has SNMP off", "Ping only · added by you" or, for
// a device that answers only ping and nobody chose, that it is not monitored until it is. `vendor` and `model` are the device's own, like "Cisco" and "ISR4451-X", a column each, and
// both empty for a device that answers only ping. `answeredTo` is the credential the device answered to ("SNMPv3
// user nr-poller", "SNMPv2c community 2": never a community string), null when it answers none and
// for a device that answers only ping. `cluster` is the name of the cluster whose ranges hold its
// address, null in none. `answersPing` is whether it answers ping (see deviceStatus.ts).
export interface ExcludeRow {
  id: string
  hostname: string
  ip: string
  vendor: string
  model: string
  kind: 'snmp' | 'ping-responder'
  status:
    | 'monitored' | 'rule' | 'you' | 'unidentified' | 'ping-you' | 'ping-profile' | 'ping-added'
    | 'not-monitored'
  statusWord: StatusWord
  statusText: string
  alsoBy: string | null
  answeredTo: string | null
  cluster: string | null
  answersPing: boolean
}

// The word the Status column says: Monitored or Excluded, and nothing else.
export type StatusWord = 'Monitored' | 'Excluded'

// The word for a status: a device that is not monitored says Excluded, whoever or whatever keeps it out,
// an unchosen device that answers only ping included, and every other, ping only included, says Monitored.
function statusWordOf(status: ExcludeRow['status']): StatusWord {
  return status === 'rule' || status === 'you' || status === 'unidentified' || status === 'not-monitored'
    ? 'Excluded'
    : 'Monitored'
}

// Why a device that answers only ping and nobody chose reads Excluded: it is the tooltip of its Status.
export const NOT_CHOSEN =
  'Answers ping but not SNMP · not monitored until you choose Monitor with ping only'

// Asked with no map, nothing is shared.
const NOT_SHARED: AlsoBy = new Map()

// What the Status column says for a device that is excluded, by who excludes it. A rule of step 4 is
// named the way a rule reads after "Excluded by rule: ".
function excludedText(exclusion: Exclude<DeviceExclusion, { kind: 'monitored' }>): string {
  switch (exclusion.kind) {
    case 'rule':
      return `Excluded by rule: ${ruleText(exclusion.rule)}`
    case 'you':
      return 'Excluded by you'
    case 'unidentified':
      return CANT_IDENTIFY
  }
}

// What a device is, to the rules and to the lists: the part of it a rule reads, and the part the
// cluster and the credential read. A device that answers only ping has its address for a hostname.
type Subject = Readonly<Pick<Device, 'id' | 'hostname' | 'ip' | 'vendor'>>

// The devices the customer moved to ping only or chose among those that answer only ping, looked up
// once for a state, as every row asks.
const pingOnlyOf = oncePerState((s): ReadonlySet<string> => new Set(s.review.pingOnly))

// How a device nobody excludes is monitored. A device that answers SNMP is monitored over SNMP and ping,
// unless the customer moved it to ping only or its profile has SNMP off, and the customer's move is named
// before the profile's. The profile is the one the rest of the app reads (profileIdOf), which for a
// device whose model has no standard profile yet is its draft model's. A device that answers only ping is
// monitored with ping only when the customer chose it, and is not monitored otherwise: it reads Excluded,
// with the reason NOT_CHOSEN.
function monitoring(
  s: NetworkAgentState, device: Readonly<Device> | null, id: string,
): Pick<ExcludeRow, 'status' | 'statusText'> {
  const chosen = pingOnlyOf(s).has(id)
  if (device === null) {
    return chosen
      ? { status: 'ping-added', statusText: 'Ping only · added by you' }
      : { status: 'not-monitored', statusText: NOT_CHOSEN }
  }
  if (chosen) return { status: 'ping-you', statusText: 'Ping only · moved by you' }
  if (profilePolling(s, profileIdOf(device)).snmp === null) {
    return { status: 'ping-profile', statusText: 'Ping only · its profile has SNMP off' }
  }
  return { status: 'monitored', statusText: 'SNMP and ping' }
}

// The status of a device, what the Status column says of it, and who else monitors it, the first of
// these that applies: who excludes it (exclusionOf, the whole of what decides that); that another agent
// monitors it too, when the map holds it and it is monitored here, in the words "Also monitored by Acme
// Retail – Lab"; how it is monitored (see `monitoring`). A device excluded here carries no warning,
// whatever the map says of it, and neither does a device that answers only ping and is not chosen, for
// it is not monitored here. A device that another agent monitors too keeps the status 'monitored', its
// words being the warning's, so the table is asked (`movedIds`, `chosenIds`, `excludeLineCounts`) which of
// those are ping only.
function statusOf(
  s: NetworkAgentState,
  subject: Subject,
  device: Readonly<Device> | null,
  alsoBy: AlsoBy,
): Pick<ExcludeRow, 'status' | 'statusText' | 'alsoBy'> {
  const exclusion = exclusionOf(s, subject)
  if (exclusion.kind !== 'monitored') {
    return { status: exclusion.kind, statusText: excludedText(exclusion), alsoBy: null }
  }
  const how = monitoring(s, device, subject.id)
  const others = how.status === 'not-monitored' ? undefined : alsoBy.get(subject.id)
  if (others !== undefined) {
    return { status: 'monitored', statusText: `Also monitored by ${others}`, alsoBy: others }
  }
  return { ...how, alsoBy: null }
}

// The credential a device answers to now, as the row says it: "SNMPv3 user nr-poller". The credential
// that `answeredToNow` names is found in the list the device is tried with (`listFor`), so a cluster
// with its own list is read as its own. A device whose machine can't read the secret has moved on to the
// next credential it accepts, or to none (answeredToNow).
function answeredToOf(s: NetworkAgentState, device: Readonly<Device>): string | null {
  const answered = answeredToNow(device, s)
  if (answered === null) return null
  const credential = listFor(device, s).all.find((c) => c.id === answered.credentialId)
  return credential === undefined ? null : answeredToLabel(answered, credential)
}

// A status with the word the column says for it.
function withWord<T extends Pick<ExcludeRow, 'status'>>(parts: T): T & Pick<ExcludeRow, 'statusWord'> {
  return { ...parts, statusWord: statusWordOf(parts.status) }
}

// The row of one device found.
function rowOf(s: NetworkAgentState, device: Readonly<Device>, alsoBy: AlsoBy): ExcludeRow {
  return {
    id: device.id,
    hostname: device.hostname,
    ip: device.ip,
    vendor: device.vendor,
    model: device.model,
    kind: 'snmp',
    ...withWord(statusOf(s, device, device, alsoBy)),
    answeredTo: answeredToOf(s, device),
    cluster: deviceCluster(device, s)?.name ?? null,
    answersPing: answersPing(device, s),
  }
}

// The row of one device that answers only ping: its address is its hostname, and it has no vendor, model
// or credential.
function responderRowOf(s: NetworkAgentState, responder: Readonly<PingResponder>, alsoBy: AlsoBy): ExcludeRow {
  const subject: Subject = { id: responder.id, hostname: responder.ip, ip: responder.ip, vendor: '' }
  return {
    id: responder.id,
    hostname: responder.ip,
    ip: responder.ip,
    vendor: '',
    model: '',
    kind: 'ping-responder',
    ...withWord(statusOf(s, subject, null, alsoBy)),
    answeredTo: null,
    cluster: deviceCluster(responder, s)?.name ?? null,
    answersPing: answersPing(subject, s),
  }
}

// An excluded row: one that says Excluded, which is every device that is not monitored here.
const isExcluded = (row: ExcludeRow): boolean => row.statusWord === 'Excluded'

// A row nothing the customer presses can make monitored, or that is out already: excluded by a rule or by
// the customer, or a device discovery cannot identify. It has no box to select it. A device that answers
// only ping and nobody chose reads Excluded too, but keeps its box, to be chosen.
const isLocked = (row: ExcludeRow): boolean =>
  row.status === 'rule' || row.status === 'you' || row.status === 'unidentified'

// What each choice of "Show" keeps. Built as a record keyed by the type, so a choice added to the
// type and left out of the record fails to compile, and the choices are listed from it. Monitored and
// Excluded are each other's opposite: a device moved to ping only or chosen is monitored, and a device
// that answers only ping and was not chosen is excluded.
const SHOW_FILTERS: Record<ExcludeShow, (row: ExcludeRow) => boolean> = {
  all: () => true,
  monitored: (row) => !isExcluded(row),
  excluded: isExcluded,
  shared: (row) => row.alsoBy !== null,
  'ping-only': (row) => row.kind === 'ping-responder',
}

const SHOWS = Object.keys(SHOW_FILTERS) as ExcludeShow[]

// How many rows each choice of "Show" keeps. These are the numbers beside the choices.
function countsOf(rows: readonly ExcludeRow[]): Record<ExcludeShow, number> {
  const counts: Record<ExcludeShow, number> = {
    all: 0, monitored: 0, excluded: 0, shared: 0, 'ping-only': 0,
  }
  for (const row of rows) {
    for (const show of SHOWS) if (SHOW_FILTERS[show](row)) counts[show]++
  }
  return counts
}

// Whether a search finds a row: its text, already trimmed and in lower case, is in the hostname,
// the IP address, or the vendor and model of the row, in any case. The vendor and the model are searched
// as one text, as they read together ("cisco isr4451"), and the three are looked at on their own, so a
// search never runs from the end of one into the start of the next, and the status is not looked at.
function searchFinds(row: ExcludeRow, needle: string): boolean {
  return (
    row.hostname.toLowerCase().includes(needle) ||
    row.ip.toLowerCase().includes(needle) ||
    `${row.vendor} ${row.model}`.toLowerCase().includes(needle)
  )
}

// What is kept for a state: its rows, the counts of its rows, the ids of the rows that are
// monitored, the ids of the rows that can be selected, the row of each id, and the last answers given for
// it. Everyone who asks about the state is handed the same rows, counts and ids, so none of them can be
// changed. `asked` is the cache of answers, each under the choice and search text it was asked for, with
// the one made first at the front. Only `excludeRows` changes it.
interface Table {
  readonly rows: ReadonlyArray<Readonly<ExcludeRow>>
  readonly counts: Readonly<Record<ExcludeShow, number>>
  readonly unchosen: number
  readonly unidentified: number
  readonly monitored: ReadonlySet<string>
  readonly selectable: ReadonlySet<string>
  readonly byId: ReadonlyMap<string, Readonly<ExcludeRow>>
  readonly pingOnly: ReadonlySet<string>
  readonly moved: ReadonlySet<string>
  readonly chosen: ReadonlySet<string>
  readonly asked: Array<{ key: string; rows: ReadonlyArray<Readonly<ExcludeRow>> }>
}

// How many answers a state keeps. The cache is first in, first out: a new answer goes in at the
// back, and when that makes more than 8 the one made first goes, however lately it was asked for,
// because asking for an answer that is kept does not move it. A screen asks for the same answer on
// every render and the search box asks for a new one with every key, so what stays is the last 8
// answers made. All with no search is none of them: it is the rows, kept as long as the state is.
const ANSWERS_KEPT = 8

// Whether a status is that of a device monitored here with ping only: one the customer moved, one whose
// profile has SNMP off, and a device that answers only ping and was chosen.
const isPingOnlyStatus = (status: ExcludeRow['status']): boolean =>
  status === 'ping-you' || status === 'ping-profile' || status === 'ping-added'

function buildTable(s: NetworkAgentState, alsoBy: AlsoBy): Table {
  const devices = foundDevices(s)
  const rows = [
    ...devices.map((device) => rowOf(s, device, alsoBy)),
    ...pingRespondersFound(s).map((responder) => responderRowOf(s, responder, alsoBy)),
  ]
  const monitored = new Set<string>()
  const selectable = new Set<string>()
  const byId = new Map<string, ExcludeRow>()
  const pingOnly = new Set<string>()
  const moved = new Set<string>()
  const chosen = new Set<string>()
  let unchosen = 0
  let unidentified = 0
  rows.forEach((row, i) => {
    byId.set(row.id, row)
    if (row.status === 'not-monitored') unchosen++
    if (row.status === 'unidentified') unidentified++
    if (SHOW_FILTERS.monitored(row)) monitored.add(row.id)
    if (isLocked(row)) return
    selectable.add(row.id)
    // A device another agent monitors too says so in its words and not in its status, so how it is
    // monitored is asked again for those.
    const how = row.alsoBy === null ? row.status : monitoring(s, devices[i] ?? null, row.id).status
    if (isPingOnlyStatus(how)) pingOnly.add(row.id)
    if (how === 'ping-you') moved.add(row.id)
    if (how === 'ping-added') chosen.add(row.id)
  })
  return { rows, counts: countsOf(rows), unchosen, unidentified, monitored, selectable, byId, pingOnly, moved, chosen, asked: [] }
}

// Who else monitors a device comes from the account and not from the state, so what the rows of a
// state say depends on it too: one setup's step 4 changes when another setup's does, though its own
// state does not. So a table is kept for the state and then for the map of those devices.
// alsoMonitoredBy gives the very map for the same account and setup while the account lasts, and
// again for another account while the setup shares the same devices, so a screen that asks on every
// render finds its table, another setup's tick does not rebuild it, and a table goes when its state
// or its map does. Maps are told apart by being other objects, an empty one from none as well. A
// state asked about with no map has the table of the empty one.
const tablesOf = oncePerState((s: NetworkAgentState) => {
  const known = new WeakMap<AlsoBy, Table>()
  return (alsoBy: AlsoBy): Table => {
    let table = known.get(alsoBy)
    if (table === undefined) {
      table = buildTable(s, alsoBy)
      known.set(alsoBy, table)
    }
    return table
  }
})

const tableOf = (s: NetworkAgentState, alsoBy: AlsoBy): Table => tablesOf(s)(alsoBy)

// The choice of "Show" that a value stands for: the value when it is one of the five, and All when
// it is not. A select hands over text, so the value can be anything. The five are looked up in
// their own list, and not on SHOW_FILTERS, because an object has names of its own, like
// "constructor", that are no choice.
function showOf(show: ExcludeShow): ExcludeShow {
  return SHOWS.includes(show) ? show : 'all'
}

// The rows to show: those of the devices found, and after them of the devices that answer only ping, that
// the choice of "Show" keeps and the search finds, in the order the devices were found. A search is read
// without the spaces around it and in any case, and an empty one finds every row. A choice that is none
// of the five is read as All, and gets All's answer. The same state, search and choice give back the
// very same array while the state still keeps that answer: always for All with no search, and for any
// other until 8 newer answers have been made (see ANSWERS_KEPT). So a screen can ask on every render.
// The array and its rows are shared, so they are read-only. `alsoBy` is the devices this setup monitors that
// another agent monitors too, with who (see alsoMonitoredBy): they are rows that say Also monitored
// by it, and the same state and choice give back the same array for the same map.
export function excludeRows(
  s: NetworkAgentState,
  search: string,
  show: ExcludeShow,
  alsoBy: AlsoBy = NOT_SHARED,
): ReadonlyArray<Readonly<ExcludeRow>> {
  const table = tableOf(s, alsoBy)
  const needle = search.trim().toLowerCase()
  const choice = showOf(show)
  if (needle === '' && choice === 'all') return table.rows
  const key = `${choice}:${needle}`
  let answer = table.asked.find((known) => known.key === key)
  if (answer === undefined) {
    const keeps = SHOW_FILTERS[choice]
    const rows = table.rows.filter(
      (row) => keeps(row) && (needle === '' || searchFinds(row, needle)),
    )
    answer = { key, rows }
    table.asked.push(answer)
    if (table.asked.length > ANSWERS_KEPT) table.asked.shift()
  }
  return answer.rows
}

// How many devices each choice of "Show" has, whatever is searched. All is every device found, those
// that answer only ping too (Answer only ping counts those, chosen or not), and Monitored and Excluded
// are the devices to monitor and the devices excluded that the count line says: they leave out the
// devices that answer only ping and are not chosen. A device another agent monitors too is one of the
// monitored, and Shared counts those. Worked out once for the state and the map of shared devices, and
// shared, so it is read-only.
export function excludeShowCounts(
  s: NetworkAgentState,
  alsoBy: AlsoBy = NOT_SHARED,
): Readonly<Record<ExcludeShow, number>> {
  return tableOf(s, alsoBy).counts
}

// The ids of the devices that are monitored here, those whose row says Monitored or Also monitored
// by, to look them up in: the devices that can be selected and excluded. Worked out once for the
// state and the map of shared devices, and shared, so it is read-only.
export function monitoredIds(
  s: NetworkAgentState,
  alsoBy: AlsoBy = NOT_SHARED,
): ReadonlySet<string> {
  return tableOf(s, alsoBy).monitored
}

// The ids of the devices that can be selected: every row that nobody excludes, so a device that
// answers only ping can be selected to be chosen, as one monitored here can to be excluded or moved.
// Worked out once for the state and the map of shared devices, and shared, so it is read-only.
export function selectableIds(
  s: NetworkAgentState,
  alsoBy: AlsoBy = NOT_SHARED,
): ReadonlySet<string> {
  return tableOf(s, alsoBy).selectable
}

// The ids of the devices the customer moved to ping only, which answer SNMP and are not excluded: the
// rows that have "SNMP again". It is asked of the devices and not of the words of the row, since "Also
// monitored by …" says what the row says in place of "Ping only · moved by you". A device that is ping
// only by its profile has none, and neither has one that answers only ping, which was chosen and not
// moved. Worked out once for the state and the map of shared devices, and shared, so it is read-only.
export function movedIds(
  s: NetworkAgentState,
  alsoBy: AlsoBy = NOT_SHARED,
): ReadonlySet<string> {
  return tableOf(s, alsoBy).moved
}

// The ids of the devices monitored with ping only that nobody excludes: those the customer moved, those
// whose profile has SNMP off and those that answer only ping and were chosen. The rows that say "Ping
// only" in their Answered to cell. As with `movedIds`, it is asked of the devices and not of the words of
// the row, which may say "Also monitored by …" in their place. Worked out once for the state and the map of
// shared devices, and shared, so it is read-only.
export function pingOnlyIds(
  s: NetworkAgentState,
  alsoBy: AlsoBy = NOT_SHARED,
): ReadonlySet<string> {
  return tableOf(s, alsoBy).pingOnly
}

// The ids of the devices that answer only ping and that the customer chose to monitor with ping only, and
// that nobody excludes: the rows that have "Don't monitor". As with `movedIds`, it is asked of the
// devices and not of the words of the row, which may say "Also monitored by …" in their place. Worked out
// once for the state and the map of shared devices, and shared, so it is read-only.
export function chosenIds(
  s: NetworkAgentState,
  alsoBy: AlsoBy = NOT_SHARED,
): ReadonlySet<string> {
  return tableOf(s, alsoBy).chosen
}

// What a selection does, which the two buttons over the table count and act on. Exclude takes the devices
// selected that are monitored here and answer SNMP, since excluding is for the devices found by SNMP.
// Ping only takes every device selected that is not ping only yet: one that answers SNMP and is
// monitored with it, and one that answers only ping and is not chosen. One that is ping only already,
// by the customer's move, by its profile or by its choice, has nothing to move, and a device excluded
// has no box to select. Each list is in the order of the ids given.
export function selectionActions(
  s: NetworkAgentState,
  selected: Iterable<string>,
  alsoBy: AlsoBy = NOT_SHARED,
): { exclude: string[]; pingOnly: string[] } {
  const { byId, pingOnly: ping } = tableOf(s, alsoBy)
  const exclude: string[] = []
  const pingOnly: string[] = []
  for (const id of selected) {
    const row = byId.get(id)
    if (row === undefined || isLocked(row)) continue
    if (row.kind === 'snmp') exclude.push(id)
    if (!ping.has(id)) pingOnly.push(id)
  }
  return { exclude, pingOnly }
}

// The numbers behind step 4's two count lines, taken from the same rows as the choices of Show. `found`
// is every device found, which is the devices that answer SNMP and those that answer only ping; every
// row is one of the two, so they add up. `monitored` and `excluded` are what Show counts under those
// names, and `pingOnly` is how many of the monitored are monitored with ping only.
export interface ExcludeLineCounts {
  found: number
  answerSnmp: number
  answerPingOnly: number
  monitored: number
  excluded: number
  pingOnly: number
}

export function excludeLineCounts(
  s: NetworkAgentState,
  alsoBy: AlsoBy = NOT_SHARED,
): Readonly<ExcludeLineCounts> {
  const { counts, pingOnly } = tableOf(s, alsoBy)
  return {
    found: counts.all,
    answerSnmp: counts.all - counts['ping-only'],
    answerPingOnly: counts['ping-only'],
    monitored: counts.monitored,
    excluded: counts.excluded,
    pingOnly: pingOnly.size,
  }
}

// Of the devices step 4 reads Excluded, the two parts that neither a rule nor the customer explains:
// the devices that answer only ping and nobody has chosen to monitor (`pingOnlyNotChosen`), and the
// devices discovery cannot identify (`unidentified`). The rest of the excluded are a rule's or the
// customer's. The setup summary names them beside the same count as the count line (excluded, from
// excludeLineCounts), so the two agree and the count has no part nothing explains.
export function excludedWithoutChoice(
  s: NetworkAgentState,
  alsoBy: AlsoBy = NOT_SHARED,
): Readonly<{ pingOnlyNotChosen: number; unidentified: number }> {
  const { unchosen, unidentified } = tableOf(s, alsoBy)
  return { pingOnlyNotChosen: unchosen, unidentified }
}
