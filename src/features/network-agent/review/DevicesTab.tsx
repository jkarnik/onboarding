import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { deviceCounts, deviceRows } from '../logic/deviceRows'
import type { DeviceShow } from '../logic/deviceRows'
import { POLLING_CHOICES, devicesInRange, setMonitorMode, setPolling } from '../logic/devices'
import { formatCount } from '../logic/targets'
import type { MonitorMode } from '../types'
import { DevicesTable } from './DevicesTable'
import { ExclusionRules } from './ExclusionRules'

// Step 4's Devices tab: the exclusion rules card, then the table of the devices discovery found and
// what is needed to work on it. The toolbar over the table searches it, keeps the devices with one
// status, and selects the devices in a range. While any device is selected, a bar offers what can
// be done to all of them: ignore them, monitor them with ping only or with SNMP, or give them a
// polling interval. Which rows there are and what each says is worked out by the logic from the
// saved demo, and the rules and the choices made here are saved there too. What is searched, shown,
// paged and selected, and what is typed in the range box or picked for polling, is not saved. It
// belongs to the screen, and is gone when the tab leaves it.

// The choices of Show, by the words the customer reads, in the order they are listed. Built as a
// record keyed by the type, so a choice added to the type and left out here fails to compile.
const SHOW_LABELS: Record<DeviceShow, string> = {
  all: 'All devices',
  snmp: 'SNMP',
  ping: 'Ping only',
  ignored: 'Ignored',
  excluded: 'Excluded',
  building: 'Building profile',
}

// The choices, in the order of the record above.
const SHOWS = Object.keys(SHOW_LABELS) as DeviceShow[]

// The list of Show: each choice with how many devices it has. The counts don't follow the search.
function showOptions(counts: Readonly<Record<DeviceShow, number>>) {
  return SHOWS.map((show) => ({
    value: show, label: `${SHOW_LABELS[show]} (${formatCount(counts[show])})`,
  }))
}

// The choice that a value of the list stands for, or undefined if it stands for none. A list only
// gives back one of its own options, so this is a check for the types, not a filter.
const showNamed = (value: string) => SHOWS.find((show) => show === value)

// The polling intervals to pick from, after the choice that gives a device back to its profile,
// which has the empty value.
const POLLING_OPTIONS = [
  { value: '', label: 'Profile default' },
  ...POLLING_CHOICES.map((seconds) => ({ value: String(seconds), label: `${seconds} s` })),
]

// The interval that a value of the polling list stands for: null for the profile default.
const secondsOf = (value: string) =>
  POLLING_CHOICES.find((seconds) => String(seconds) === value) ?? null

// A number of devices written out: "1 device", "232 devices".
const deviceCount = (n: number) => `${formatCount(n)} ${n === 1 ? 'device' : 'devices'}`

// What a tab starts with: no one selected. It is shared and never changed, as a selection is
// changed by making a new one.
const NOBODY: ReadonlySet<string> = new Set()

// The selection with these devices put in, or taken out. The set it starts from is left as it is,
// so the screen draws again from the new one.
function changed(selected: ReadonlySet<string>, ids: readonly string[], on: boolean) {
  const next = new Set(selected)
  for (const id of ids) {
    if (on) next.add(id)
    else next.delete(id)
  }
  return next
}

// The toolbar: the search, Show and the range side by side, wrapping on a narrow screen. Their
// fields stand level at the top, and the line under the range hangs from its own field.
const TOOLBAR: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: 12, marginBottom: 4,
}

const SEARCH_FIELD: CSSProperties = { flex: '1 1 280px' }

const SHOW_FIELD: CSSProperties = { flex: '0 1 220px' }

// The range: its box and button side by side, and the line under them. The fields have a margin
// under them of their own, so the button has the same one to stand level with the box.
const RANGE: CSSProperties = { flex: '0 1 340px' }

const RANGE_ROW: CSSProperties = { display: 'flex', alignItems: 'flex-end', columnGap: 8 }

const RANGE_FIELD: CSSProperties = { flex: '1 1 160px', minWidth: 0 }

const SELECT_BUTTON: CSSProperties = { marginBottom: 12 }

// The line under the range keeps its height while it is empty, so the toolbar does not jump when
// the first character is typed. It is drawn up into the margin under the field, close to what it is
// about. A problem is in red.
const RANGE_LINE: CSSProperties = {
  margin: '-8px 0 0', minHeight: 20, lineHeight: '20px', fontSize: 13,
}

const PROBLEM_LINE: CSSProperties = { ...RANGE_LINE, color: 'var(--red)' }

const NOT_A_RANGE = 'Enter one range like 10.64.60.0/24 or one IP'

// What the line under the range box says. An empty box has nothing to say, and text that is no
// range says what a range looks like. A range with no device found in it says so, as there is
// nothing to select. Once every device of a range is selected, the line says how many they are,
// whether the button or the boxes in the table did it, so it never says more than is so.
function rangeLine(
  ids: readonly string[] | null,
  entry: string,
  selected: ReadonlySet<string>,
): string | null {
  if (entry === '') return null
  if (ids === null) return NOT_A_RANGE
  if (ids.length === 0) return `No devices found in ${entry}`
  if (!ids.every((id) => selected.has(id))) return null
  return `Selected ${deviceCount(ids.length)} in ${entry}`
}

// "Select by range": a box for one range (a CIDR such as 10.64.60.0/24, one IP address or a
// start–end range), a button that adds the devices found in it to the selection, and the line under
// them. A bad entry is pointed out as it is typed, and the button waits for a range that has a
// device in it. Every device found in the range is added, including those that the search or Show
// hides from the table. The text in the box is held here.
function RangeSelect({
  selected, onPick,
}: { selected: ReadonlySet<string>; onPick: (ids: string[]) => void }) {
  const state = useNetworkAgent()
  const [text, setText] = useState('')
  const entry = text.trim()
  // Null for text that is no range, which an empty box is as well.
  const ids = useMemo(() => devicesInRange(state, entry), [state, entry])
  const problem = ids === null && entry !== ''
  const pick = () => {
    if (ids !== null) onPick(ids)
  }
  return (
    <div style={RANGE}>
      <div style={RANGE_ROW}>
        <div style={RANGE_FIELD}>
          <TextField
            label="Select by range"
            value={text}
            onChange={setText}
            placeholder="10.64.60.0/24"
          />
        </div>
        <div style={SELECT_BUTTON}>
          <Button
            type="button"
            variant="ghost"
            disabled={ids === null || ids.length === 0}
            onClick={pick}
          >
            Select
          </Button>
        </div>
      </div>
      <p aria-live="polite" style={problem ? PROBLEM_LINE : RANGE_LINE}>
        {rangeLine(ids, entry, selected)}
      </p>
    </div>
  )
}

// The bar over the table while anything is selected: how many, the actions, the polling interval
// and Clear selection, side by side and wrapping on a narrow screen. The picker has its label above
// it, so everything stands on the bottom edge, with the margin under it that a field has to stand
// level with the picker's box. The bar has no padding under it for that reason.
const BAR: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 12,
  margin: '0 0 12px', padding: '10px 12px 0',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The count is as tall as a button, so its words are level with theirs. Every digit is the same
// width, so the bar does not shift as the number changes.
const COUNT: CSSProperties = {
  marginBottom: 12, padding: '9px 0', fontWeight: 600, fontVariantNumeric: 'tabular-nums',
}

const ACTIONS: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }

const POLLING: CSSProperties = { display: 'flex', alignItems: 'flex-end', columnGap: 8 }

const POLLING_FIELD: CSSProperties = { flex: '0 0 170px' }

const SET_BUTTON: CSSProperties = { marginBottom: 12 }

// Clear selection stands at the right end of the bar, away from the actions.
const CLEAR_BUTTON: CSSProperties = { marginLeft: 'auto', marginBottom: 12 }

// The bar over the table: "312 selected", then Ignore, Monitor with Ping only and Monitor with SNMP
// for the devices selected, and a polling interval with Set, which gives them the interval picked,
// or back to their profile's. Clear selection empties the selection and takes the bar away. An
// action leaves the selection as it is, ready for the next. The devices are all those selected, on
// any page and whether the table lists them now or not, and one that a rule excludes is changed as
// well: its choice is kept, and shows once the rule is gone. The interval picked is held here.
function BulkBar({ selected, onClear }: { selected: ReadonlySet<string>; onClear: () => void }) {
  const [polling, pickPolling] = useState('')
  const monitor = (mode: MonitorMode) => updateState((s) => setMonitorMode(s, [...selected], mode))
  const poll = () => updateState((s) => setPolling(s, [...selected], secondsOf(polling)))
  return (
    <div role="group" aria-label="Bulk actions" style={BAR}>
      <span aria-live="polite" style={COUNT}>{`${formatCount(selected.size)} selected`}</span>
      <div style={ACTIONS}>
        <Button type="button" variant="ghost" onClick={() => monitor('ignored')}>
          Ignore
        </Button>
        <Button type="button" variant="ghost" onClick={() => monitor('ping')}>
          Monitor with Ping only
        </Button>
        <Button type="button" variant="ghost" onClick={() => monitor('snmp')}>
          Monitor with SNMP
        </Button>
      </div>
      <div style={POLLING}>
        <div style={POLLING_FIELD}>
          <Select
            label="Polling interval"
            value={polling}
            onChange={pickPolling}
            options={POLLING_OPTIONS}
          />
        </div>
        <div style={SET_BUTTON}>
          <Button type="button" variant="ghost" onClick={poll}>Set</Button>
        </div>
      </div>
      <div style={CLEAR_BUTTON}>
        <Button type="button" variant="ghost" onClick={onClear}>Clear selection</Button>
      </div>
    </div>
  )
}

// The Devices tab, top to bottom: the exclusion rules, the toolbar, the bar for the selection when
// there is one, and the table with its pager. The search, Show, page and selection are held here.
// The table and the bar are told what to show, and report what is clicked. A new search or Show
// value, and a range selected, send the table back to page 1. The table keeps a page past the end
// from showing empty, but never moves a page on its own. The selection holds the devices of every
// page, including those that a search, Show or rule hides, and is kept through all of them.
export function DevicesTab() {
  const state = useNetworkAgent()
  const [search, setSearch] = useState('')
  const [show, setShow] = useState<DeviceShow>('all')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<ReadonlySet<string>>(NOBODY)

  const searchFor = (text: string) => {
    setSearch(text)
    setPage(1)
  }
  const showOnly = (value: string) => {
    const choice = showNamed(value)
    if (choice === undefined) return
    setShow(choice)
    setPage(1)
  }
  const select = (ids: readonly string[], on: boolean) => {
    setSelected((was) => changed(was, ids, on))
  }
  const pickRange = (ids: readonly string[]) => {
    select(ids, true)
    setPage(1)
  }

  return (
    <div>
      <ExclusionRules />
      <div style={TOOLBAR}>
        <div style={SEARCH_FIELD}>
          <TextField
            label="Search devices"
            value={search}
            onChange={searchFor}
            placeholder="Name, IP, vendor, model or profile"
          />
        </div>
        <div style={SHOW_FIELD}>
          <Select
            label="Show"
            value={show}
            onChange={showOnly}
            options={showOptions(deviceCounts(state))}
          />
        </div>
        <RangeSelect selected={selected} onPick={pickRange} />
      </div>
      {selected.size > 0 && <BulkBar selected={selected} onClear={() => setSelected(NOBODY)} />}
      <DevicesTable
        rows={deviceRows(state, search, show)}
        page={page}
        onPage={setPage}
        selected={selected}
        onSelect={select}
      />
    </div>
  )
}
