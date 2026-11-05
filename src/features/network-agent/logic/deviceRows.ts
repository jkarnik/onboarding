import type { MonitorMode, NetworkAgentState } from '../types'
import { settingOf } from './devices'
import { BUILDING_PROFILE, foundDevices, profileNameOf } from './discovery'
import { exclusionOf, ruleLabel, type DeviceExclusion } from './exclusions'
import type { Device } from './inventory'
import { oncePerState } from './memo'
import { profileIdOf, profilePolling } from './profiles'

// Step 4's table of devices: a row for each device discovery has found, searched, filtered and
// paged. Nothing here is saved. A row is worked out from the device, what the customer chose for
// it, the exclusion rules and the devices the customer excluded or included, and the drafts of the
// new device types, so the same state always gives the same table. The rows of a state are built in
// one pass and kept for as long as the state lives, and a search or a filter only reads them. Every
// function here is pure.

// What a row says about a device, the first of these that applies: a rule removes it or the
// customer excluded it, the customer ignores it, its profile is still being built, or none of that
// and it is ready.
export type DeviceStatus = 'Excluded' | 'Ignored' | 'Building profile' | 'Ready'

// One row of the table. A device that is excluded or ignored is not monitored, so its `monitoring`
// and `polling` read "—". Otherwise `polling` is "60 s" for a device that polls at the interval of
// its profile, which is 60 s unless the customer set another for the profile in the Profiles table,
// and "120 s · device" for one with an interval of its own. Both columns are written from
// `effectiveMonitoring`. `excludedBy` is the label of the rule that removes the device, like
// "Range 10.64.60.0/24", "you" for a device the customer excluded in step 4, and null when neither
// does.
export interface DeviceRow {
  id: string
  hostname: string
  ip: string
  vendorModel: string
  profileName: string
  monitoring: 'SNMP' | 'Ping only' | '—'
  polling: string
  status: DeviceStatus
  excludedBy: string | null
}

// The choices of "Show" above the table. SNMP and Ping only keep rows by their monitoring column,
// and the others by their status. So a device is in exactly one of SNMP, Ping only, Ignored and
// Excluded, which together are All, and Building profile is a part of SNMP and Ping only.
export type DeviceShow = 'all' | 'snmp' | 'ping' | 'ignored' | 'excluded' | 'building'

// How a device is monitored once the rules and the customer's choices are applied. `mode` is
// `none` for a device that is not monitored, which is one a rule removes, the customer excluded or
// the customer ignores, and its `pollingSeconds` is null. Otherwise `mode` is the way the customer
// chose to monitor it, and `pollingSeconds` the seconds between its polls: the interval chosen for
// the device, or else that of its profile.
export interface EffectiveMonitoring {
  mode: 'snmp' | 'ping' | 'none'
  pollingSeconds: number | null
}

// Shown where a device has nothing to say for a column.
const NONE = '—'

// What the monitoring column says for each way a device is monitored. A device that is not
// monitored shows "—" whatever was chosen for it, so the table never says it is monitored.
const MONITORING_TEXT: Record<EffectiveMonitoring['mode'], DeviceRow['monitoring']> = {
  snmp: 'SNMP',
  ping: 'Ping only',
  none: NONE,
}

// How a device is really monitored, and the one place that says so. A rule outranks the customer's
// choice, and a device a rule removes, the customer excluded (exclusionOf) or the customer ignores
// is not monitored, so it is not polled either, whatever interval was chosen for it. Those choices
// are kept: with the rule gone, or the device included again or back on SNMP or Ping only, the
// device is monitored as they say. The table is written from this, and whatever else needs to know
// what is polled should ask this and not work it out again.
export function effectiveMonitoring(
  s: NetworkAgentState,
  device: Readonly<Device>,
): EffectiveMonitoring {
  const { mode, pollingSeconds } = settingOf(s, device.id)
  if (mode === 'ignored' || exclusionOf(s, device).kind !== 'monitored') {
    return { mode: 'none', pollingSeconds: null }
  }
  return { mode, pollingSeconds: pollingSeconds ?? profilePolling(s, profileIdOf(device)) }
}

// How a device polls: "—" when it is not polled, "60 s" at the interval of its profile, or "120 s ·
// device" at an interval chosen for the device. An interval of 60 that was chosen is still the
// device's own and reads so, though the profile may poll at 60 too, because it stays at 60 when the
// interval of the profile changes.
function pollingText(seconds: number | null, chosen: boolean): string {
  if (seconds === null) return NONE
  return chosen ? `${seconds} s · device` : `${seconds} s`
}

// The status of a device, the first of these that applies. A rule, or the customer excluding the
// device, outranks the customer's choice to ignore it, so taking the rule away, or including the
// device again, shows the device as ignored again. A device is building its profile for as long as
// its profile reads "Building a profile automatically", which is how the list of devices just found
// tells it too.
function statusOf(
  exclusion: DeviceExclusion,
  mode: MonitorMode,
  profileName: string,
): DeviceStatus {
  if (exclusion.kind !== 'monitored') return 'Excluded'
  if (mode === 'ignored') return 'Ignored'
  return profileName === BUILDING_PROFILE ? 'Building profile' : 'Ready'
}

// Who excludes a device, as a row says it: the label of the rule, "you" for the customer, or null
// for a device nobody excludes.
function excludedByOf(exclusion: DeviceExclusion): string | null {
  switch (exclusion.kind) {
    case 'rule':
      return ruleLabel(exclusion.rule)
    case 'you':
      return 'you'
    case 'monitored':
      return null
  }
}

// The row of one device found.
function rowOf(s: NetworkAgentState, device: Readonly<Device>): DeviceRow {
  const exclusion = exclusionOf(s, device)
  const { mode, pollingSeconds: chosen } = settingOf(s, device.id)
  const profileName = profileNameOf(device, s.drafts)
  const effective = effectiveMonitoring(s, device)
  return {
    id: device.id,
    hostname: device.hostname,
    ip: device.ip,
    vendorModel: `${device.vendor} ${device.model}`,
    profileName,
    monitoring: MONITORING_TEXT[effective.mode],
    polling: pollingText(effective.pollingSeconds, chosen !== null),
    status: statusOf(exclusion, mode, profileName),
    excludedBy: excludedByOf(exclusion),
  }
}

// What each choice of "Show" keeps. Built as a record keyed by the type, so a choice added to the
// type and left out of the record fails to compile, and the choices are listed from it.
const SHOW_FILTERS: Record<DeviceShow, (row: DeviceRow) => boolean> = {
  all: () => true,
  snmp: (row) => row.monitoring === 'SNMP',
  ping: (row) => row.monitoring === 'Ping only',
  ignored: (row) => row.status === 'Ignored',
  excluded: (row) => row.status === 'Excluded',
  building: (row) => row.status === 'Building profile',
}

const SHOWS = Object.keys(SHOW_FILTERS) as DeviceShow[]

// How many rows each choice of "Show" keeps. These are the numbers beside the choices.
function countsOf(rows: readonly DeviceRow[]): Record<DeviceShow, number> {
  const counts: Record<DeviceShow, number> = {
    all: 0, snmp: 0, ping: 0, ignored: 0, excluded: 0, building: 0,
  }
  for (const row of rows) {
    for (const show of SHOWS) if (SHOW_FILTERS[show](row)) counts[show]++
  }
  return counts
}

// Whether a search finds a row: its text, already trimmed and in lower case, is in the name, the
// IP address, the vendor and model, or the profile of the row, in any case. Each column is looked
// at on its own, so a search never runs from the end of one column into the start of the next.
function searchFinds(row: DeviceRow, needle: string): boolean {
  return (
    row.hostname.toLowerCase().includes(needle) ||
    row.ip.toLowerCase().includes(needle) ||
    row.vendorModel.toLowerCase().includes(needle) ||
    row.profileName.toLowerCase().includes(needle)
  )
}

// What is kept for a state: its rows, the counts of its rows, and the last answers given for it.
// Everyone who asks about the state is handed the same rows and counts, so neither can be changed.
// `asked` is the cache of answers, each under the filter and search text it was asked for, with the
// one made first at the front. Only `deviceRows` changes it.
interface Table {
  readonly rows: ReadonlyArray<Readonly<DeviceRow>>
  readonly counts: Readonly<Record<DeviceShow, number>>
  readonly asked: Array<{ key: string; rows: ReadonlyArray<Readonly<DeviceRow>> }>
}

// How many answers a state keeps. The cache is first in, first out: a new answer goes in at the
// back, and when that makes more than 8 the one made first goes, however lately it was asked for,
// because asking for an answer that is kept does not move it. A screen asks for the same answer on
// every render and the search box asks for a new one with every key, so what stays is the last 8
// answers made. All with no search is none of them: it is the rows, kept as long as the state is.
const ANSWERS_KEPT = 8

function buildTable(s: NetworkAgentState): Table {
  const rows = foundDevices(s).map((device) => rowOf(s, device))
  return { rows, counts: countsOf(rows), asked: [] }
}

const tableOf = oncePerState(buildTable)

// The choice of "Show" that a value stands for: the value when it is one of the six, and All when
// it is not. A select hands over text, so the value can be anything. The six are looked up in
// their own list, and not on SHOW_FILTERS, because an object has names of its own, like
// "constructor", that are no choice.
function showOf(show: DeviceShow): DeviceShow {
  return SHOWS.includes(show) ? show : 'all'
}

// The rows to show: those of the devices found that the choice of "Show" keeps and the search
// finds, in the order the devices were found. A search is read without the spaces around it and in
// any case, and an empty one finds every row. A choice that is none of the six is read as All, and
// gets All's answer. The same state, search and choice give back the very same array while the
// state still keeps that answer: always for All with no search, and for any other until 8 newer
// answers have been made (see ANSWERS_KEPT). So a screen can ask on every render. The array and its
// rows are shared, so they are read-only.
export function deviceRows(
  s: NetworkAgentState,
  search: string,
  show: DeviceShow,
): ReadonlyArray<Readonly<DeviceRow>> {
  const table = tableOf(s)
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

// How many devices each choice of "Show" has, whatever is searched. SNMP and Ping only count the
// devices by the monitoring column, so the devices Ignored and Excluded are in neither, and the
// four add up to All. Building profile is a part of SNMP and Ping only. Worked out once for the
// state, and shared, so it is read-only.
export function deviceCounts(s: NetworkAgentState): Readonly<Record<DeviceShow, number>> {
  return tableOf(s).counts
}

// Rows to a page of the table.
export const PAGE_SIZE = 50

// One page of rows. A page number outside the pages there are, or one that is not a whole number,
// gives the nearest page there is, and a list with no rows has one page, which is empty. `from` and
// `to` are the places of the first and last row of the page in the whole list, counting from 1, and
// both are 0 when there are no rows.
export function pageOf<T>(
  rows: readonly T[],
  page: number,
): { rows: T[]; page: number; pages: number; from: number; to: number } {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const shown = Math.min(pages, Math.max(1, Math.floor(page) || 1))
  const start = (shown - 1) * PAGE_SIZE
  const onPage = rows.slice(start, start + PAGE_SIZE)
  return {
    rows: onPage,
    page: shown,
    pages,
    from: onPage.length === 0 ? 0 : start + 1,
    to: start + onPage.length,
  }
}
