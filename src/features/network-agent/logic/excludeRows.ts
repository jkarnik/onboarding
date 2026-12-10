import type { NetworkAgentState } from '../types'
import { foundDevices } from './discovery'
import { exclusionOf, ruleText, type DeviceExclusion } from './exclusions'
import type { Device } from './inventory'
import { oncePerState } from './memo'
import type { AlsoBy } from './sharedDevices'

// Step 4's table of devices: a row for each device discovery has found, in the order it found them,
// searched and filtered by Show. Nothing here is saved. A row says who excludes its device by
// asking exclusionOf, the one place that says so, which the loads and the profiles ask too, so the
// table agrees with the plan on who is monitored. Another setup that monitors a device does not
// take it from this one: the device is monitored here all the same, and its row says who else
// monitors it (the map alsoMonitoredBy gives). The rows of a state and that map are built in one
// pass and kept for as long as both live, and a search or a filter only reads them. The screen
// pages the rows that come back (`pageOf`). Every function here is pure.

// The choices of "Show" above the table. A device is in exactly one of Monitored and Excluded,
// which together are All. Shared is a part of Monitored: the devices monitored here that another
// agent monitors too.
export type ExcludeShow = 'all' | 'monitored' | 'excluded' | 'shared'

// One row of the table. `status` is who excludes the device: nobody, the first rule that matches
// it, or the customer. `alsoBy` is who else monitors a device that is monitored here, "Acme Retail –
// Lab" or "an agent outside your setups", and null for any other row. `statusText` is what the
// Status column says, "Monitored", "Excluded by rule: hostname contains printer", "Excluded in step
// 2: 10.10.30.0/24", "Excluded by you" or "Also monitored by Acme Retail – Lab". `vendorModel` is
// the vendor and the model in one column, like "Cisco ISR4451-X".
export interface ExcludeRow {
  id: string
  hostname: string
  ip: string
  vendorModel: string
  status: 'monitored' | 'rule' | 'you'
  statusText: string
  alsoBy: string | null
}

// Asked with no map, nothing is shared.
const NOT_SHARED: AlsoBy = new Map()

// What the Status column says for a device, by who excludes it. A rule of step 4 is named the way
// a rule reads after "Excluded by rule: ". An IP exclusion is step 2's, so its row says where it
// was set, with its value as typed. The status of both stays 'rule'.
function statusTextOf(exclusion: DeviceExclusion): string {
  switch (exclusion.kind) {
    case 'monitored':
      return 'Monitored'
    case 'rule':
      return exclusion.rule.kind === 'range'
        ? `Excluded in step 2: ${exclusion.rule.value}`
        : `Excluded by rule: ${ruleText(exclusion.rule)}`
    case 'you':
      return 'Excluded by you'
  }
}

// The status of a device, what the Status column says of it, and who else monitors it. exclusionOf
// says who excludes it, and that is all that decides the status. A device that is monitored here
// and that the map holds is also monitored by whoever the map names, in the words "Also monitored
// by Acme Retail – Lab". A device excluded here carries no warning, whatever the map says of it.
function statusOf(
  s: NetworkAgentState,
  device: Readonly<Device>,
  alsoBy: AlsoBy,
): Pick<ExcludeRow, 'status' | 'statusText' | 'alsoBy'> {
  const exclusion = exclusionOf(s, device)
  const others = exclusion.kind === 'monitored' ? alsoBy.get(device.id) : undefined
  if (others !== undefined) {
    return { status: 'monitored', statusText: `Also monitored by ${others}`, alsoBy: others }
  }
  return { status: exclusion.kind, statusText: statusTextOf(exclusion), alsoBy: null }
}

// The row of one device found.
function rowOf(s: NetworkAgentState, device: Readonly<Device>, alsoBy: AlsoBy): ExcludeRow {
  return {
    id: device.id,
    hostname: device.hostname,
    ip: device.ip,
    vendorModel: `${device.vendor} ${device.model}`,
    ...statusOf(s, device, alsoBy),
  }
}

// What each choice of "Show" keeps. Built as a record keyed by the type, so a choice added to the
// type and left out of the record fails to compile, and the choices are listed from it.
const SHOW_FILTERS: Record<ExcludeShow, (row: ExcludeRow) => boolean> = {
  all: () => true,
  monitored: (row) => row.status === 'monitored',
  excluded: (row) => row.status !== 'monitored',
  shared: (row) => row.alsoBy !== null,
}

const SHOWS = Object.keys(SHOW_FILTERS) as ExcludeShow[]

// How many rows each choice of "Show" keeps. These are the numbers beside the choices.
function countsOf(rows: readonly ExcludeRow[]): Record<ExcludeShow, number> {
  const counts: Record<ExcludeShow, number> = { all: 0, monitored: 0, excluded: 0, shared: 0 }
  for (const row of rows) {
    for (const show of SHOWS) if (SHOW_FILTERS[show](row)) counts[show]++
  }
  return counts
}

// Whether a search finds a row: its text, already trimmed and in lower case, is in the hostname,
// the IP address, or the vendor and model of the row, in any case. Each column is looked at on its
// own, so a search never runs from the end of one column into the start of the next, and the status
// is not looked at.
function searchFinds(row: ExcludeRow, needle: string): boolean {
  return (
    row.hostname.toLowerCase().includes(needle) ||
    row.ip.toLowerCase().includes(needle) ||
    row.vendorModel.toLowerCase().includes(needle)
  )
}

// What is kept for a state: its rows, the counts of its rows, the ids of the rows that are
// monitored, and the last answers given for it. Everyone who asks about the state is handed the
// same rows, counts and ids, so none of them can be changed. `asked` is the cache of answers, each
// under the choice and search text it was asked for, with the one made first at the front. Only
// `excludeRows` changes it.
interface Table {
  readonly rows: ReadonlyArray<Readonly<ExcludeRow>>
  readonly counts: Readonly<Record<ExcludeShow, number>>
  readonly monitored: ReadonlySet<string>
  readonly asked: Array<{ key: string; rows: ReadonlyArray<Readonly<ExcludeRow>> }>
}

// How many answers a state keeps. The cache is first in, first out: a new answer goes in at the
// back, and when that makes more than 8 the one made first goes, however lately it was asked for,
// because asking for an answer that is kept does not move it. A screen asks for the same answer on
// every render and the search box asks for a new one with every key, so what stays is the last 8
// answers made. All with no search is none of them: it is the rows, kept as long as the state is.
const ANSWERS_KEPT = 8

function buildTable(s: NetworkAgentState, alsoBy: AlsoBy): Table {
  const rows = foundDevices(s).map((device) => rowOf(s, device, alsoBy))
  const monitored = new Set<string>()
  for (const row of rows) if (SHOW_FILTERS.monitored(row)) monitored.add(row.id)
  return { rows, counts: countsOf(rows), monitored, asked: [] }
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

// The choice of "Show" that a value stands for: the value when it is one of the four, and All when
// it is not. A select hands over text, so the value can be anything. The four are looked up in
// their own list, and not on SHOW_FILTERS, because an object has names of its own, like
// "constructor", that are no choice.
function showOf(show: ExcludeShow): ExcludeShow {
  return SHOWS.includes(show) ? show : 'all'
}

// The rows to show: those of the devices found that the choice of "Show" keeps and the search
// finds, in the order the devices were found. A search is read without the spaces around it and in
// any case, and an empty one finds every row. A choice that is none of the four is read as All,
// and gets All's answer. The same state, search and choice give back the very same array while the
// state still keeps that answer: always for All with no search, and for any other until 8 newer
// answers have been made (see ANSWERS_KEPT). So a screen can ask on every render. The array and
// its rows are shared, so they are read-only. `alsoBy` is the devices this setup monitors that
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

// How many devices each choice of "Show" has, whatever is searched. Monitored and Excluded add up
// to All, and are the devices to monitor and the devices excluded that the count line says. A
// device another agent monitors too is one of the monitored, and Shared counts those. Worked out
// once for the state and the map of shared devices, and shared, so it is read-only.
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
