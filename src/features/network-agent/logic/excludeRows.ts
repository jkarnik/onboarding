import type { NetworkAgentState } from '../types'
import { foundDevices } from './discovery'
import { exclusionOf, ruleText, type DeviceExclusion } from './exclusions'
import type { Device } from './inventory'
import { oncePerState } from './memo'

// Step 4's table of devices: a row for each device discovery has found, in the order it found them,
// searched and filtered by Show. Nothing here is saved. A row says who excludes its device by
// asking exclusionOf, the one place that says so, which the loads and the profiles ask too, so the
// table agrees with the plan on who is monitored. A device is monitored by one setup at most, so a
// device another setup monitors (the map monitoredElsewhere gives) is that setup's here, whatever
// this setup's rules and the customer say of it. The rows of a state and that map are built in one
// pass and kept for as long as both live, and a search or a filter only reads them. The screen
// pages the rows that come back (`pageOf`). Every function here is pure.

// The choices of "Show" above the table. A device is in exactly one of Monitored and Excluded,
// which together are All. Excluded is every device that is not monitored here, so a device another
// setup monitors is in it.
export type ExcludeShow = 'all' | 'monitored' | 'excluded'

// One row of the table. `status` is who excludes the device: nobody, the first rule that matches
// it, the customer, or `elsewhere` for a device that another setup monitors, which this setup
// can't. `statusText` is what the Status column says, "Monitored", "Excluded by rule: hostname
// contains printer", "Excluded by you" or "Monitored by Acme Retail – Lab". `vendorModel` is the
// vendor and the model in one column, like "Cisco ISR4451-X".
export interface ExcludeRow {
  id: string
  hostname: string
  ip: string
  vendorModel: string
  status: 'monitored' | 'rule' | 'you' | 'elsewhere'
  statusText: string
}

// The devices that other setups monitor, by id, each with the name of the setup that does: what
// monitoredElsewhere gives for the setup. A state with no other setup asks about none.
export type Elsewhere = ReadonlyMap<string, string>

const NOT_ELSEWHERE: Elsewhere = new Map()

// What the Status column says for a device, by who excludes it. A rule is named the way a rule
// reads after "Excluded by rule: ".
function statusTextOf(exclusion: DeviceExclusion): string {
  switch (exclusion.kind) {
    case 'monitored':
      return 'Monitored'
    case 'rule':
      return `Excluded by rule: ${ruleText(exclusion.rule)}`
    case 'you':
      return 'Excluded by you'
  }
}

// The status of a device and what the Status column says of it. A device another setup monitors is
// that setup's, named in the words "Monitored by Acme Retail – Lab", before anything else is asked:
// this setup can neither exclude nor include it. Any other is as exclusionOf says.
function statusOf(
  s: NetworkAgentState,
  device: Readonly<Device>,
  elsewhere: Elsewhere,
): Pick<ExcludeRow, 'status' | 'statusText'> {
  const owner = elsewhere.get(device.id)
  if (owner !== undefined) return { status: 'elsewhere', statusText: `Monitored by ${owner}` }
  const exclusion = exclusionOf(s, device)
  return { status: exclusion.kind, statusText: statusTextOf(exclusion) }
}

// The row of one device found.
function rowOf(s: NetworkAgentState, device: Readonly<Device>, elsewhere: Elsewhere): ExcludeRow {
  return {
    id: device.id,
    hostname: device.hostname,
    ip: device.ip,
    vendorModel: `${device.vendor} ${device.model}`,
    ...statusOf(s, device, elsewhere),
  }
}

// What each choice of "Show" keeps. Built as a record keyed by the type, so a choice added to the
// type and left out of the record fails to compile, and the choices are listed from it.
const SHOW_FILTERS: Record<ExcludeShow, (row: ExcludeRow) => boolean> = {
  all: () => true,
  monitored: (row) => row.status === 'monitored',
  excluded: (row) => row.status !== 'monitored',
}

const SHOWS = Object.keys(SHOW_FILTERS) as ExcludeShow[]

// How many rows each choice of "Show" keeps. These are the numbers beside the choices.
function countsOf(rows: readonly ExcludeRow[]): Record<ExcludeShow, number> {
  const counts: Record<ExcludeShow, number> = { all: 0, monitored: 0, excluded: 0 }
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

function buildTable(s: NetworkAgentState, elsewhere: Elsewhere): Table {
  const rows = foundDevices(s).map((device) => rowOf(s, device, elsewhere))
  const monitored = new Set<string>()
  for (const row of rows) if (SHOW_FILTERS.monitored(row)) monitored.add(row.id)
  return { rows, counts: countsOf(rows), monitored, asked: [] }
}

// The devices other setups monitor come from the account and not from the state, so what the rows
// of a state say depends on them too: one setup's step 4 changes when another setup's does, though
// its own state does not. So a table is kept for the state and then for the map of those devices.
// monitoredElsewhere gives the very map for the same account and setup while the account lasts, so
// a screen that asks on every render finds its table, and a table goes when its state or its map
// does. A state asked about with no map has the table of the empty one.
const tablesOf = oncePerState((s: NetworkAgentState) => {
  const known = new WeakMap<Elsewhere, Table>()
  return (elsewhere: Elsewhere): Table => {
    let table = known.get(elsewhere)
    if (table === undefined) {
      table = buildTable(s, elsewhere)
      known.set(elsewhere, table)
    }
    return table
  }
})

const tableOf = (s: NetworkAgentState, elsewhere: Elsewhere): Table => tablesOf(s)(elsewhere)

// The choice of "Show" that a value stands for: the value when it is one of the three, and All when
// it is not. A select hands over text, so the value can be anything. The three are looked up in
// their own list, and not on SHOW_FILTERS, because an object has names of its own, like
// "constructor", that are no choice.
function showOf(show: ExcludeShow): ExcludeShow {
  return SHOWS.includes(show) ? show : 'all'
}

// The rows to show: those of the devices found that the choice of "Show" keeps and the search
// finds, in the order the devices were found. A search is read without the spaces around it and in
// any case, and an empty one finds every row. A choice that is none of the three is read as All,
// and gets All's answer. The same state, search and choice give back the very same array while the
// state still keeps that answer: always for All with no search, and for any other until 8 newer
// answers have been made (see ANSWERS_KEPT). So a screen can ask on every render. The array and
// its rows are shared, so they are read-only. `elsewhere` is the devices that other setups
// monitor, with the name of the setup that does (see monitoredElsewhere): they are rows that say
// Monitored by it, and the same state and choice give back the same array for the same map.
export function excludeRows(
  s: NetworkAgentState,
  search: string,
  show: ExcludeShow,
  elsewhere: Elsewhere = NOT_ELSEWHERE,
): ReadonlyArray<Readonly<ExcludeRow>> {
  const table = tableOf(s, elsewhere)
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
// device another setup monitors is one of the excluded. Worked out once for the state and the
// devices elsewhere, and shared, so it is read-only.
export function excludeShowCounts(
  s: NetworkAgentState,
  elsewhere: Elsewhere = NOT_ELSEWHERE,
): Readonly<Record<ExcludeShow, number>> {
  return tableOf(s, elsewhere).counts
}

// The ids of the devices that are monitored here, those whose row says Monitored, to look them up
// in: the devices that can be selected and excluded. Worked out once for the state and the devices
// elsewhere, and shared, so it is read-only.
export function monitoredIds(
  s: NetworkAgentState,
  elsewhere: Elsewhere = NOT_ELSEWHERE,
): ReadonlySet<string> {
  return tableOf(s, elsewhere).monitored
}
