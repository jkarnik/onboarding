import { useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, RefObject } from 'react'
import { Button } from '../../../components/ui/Button'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { PAGE_SIZE, deviceCounts, deviceRows, pageOf } from '../logic/deviceRows'
import type { DeviceShow } from '../logic/deviceRows'
import { POLLING_CHOICES, devicesInRange, setMonitorMode, setPolling } from '../logic/devices'
import { formatCount } from '../logic/targets'
import type { MonitorMode, PollingSeconds } from '../types'
import { DevicesTable } from './DevicesTable'
import { ExclusionRules } from './ExclusionRules'

// Step 4's Devices tab: the exclusion rules card, then the table of the devices discovery found and
// what is needed to work on it. The toolbar over the table searches it, keeps the devices with one
// status, and selects the devices in a range. While any device is selected, a bar offers what can
// be done to all of them: ignore them, monitor them with ping only or with SNMP, or give them a
// polling interval, and a line under it says what was done. Which rows there are and what each says
// is worked out by the logic from the saved demo, and the rules and the choices made here are saved
// there too. What is searched, shown, paged and selected, and what is typed in the range box or
// picked for polling, is not saved. It belongs to the screen, and lasts as long as the tab stays
// mounted.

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

// What follows the number of devices once they are given a way of monitoring: "232 devices
// ignored". Built as a record keyed by the type, so a way added to the type and left out here fails
// to compile.
const MODE_DONE: Record<MonitorMode, string> = {
  ignored: 'ignored',
  ping: 'set to Ping only',
  snmp: 'set to SNMP',
}

// What is said once these many devices are given an interval, or given back to their profile's
// when it is null: "Polling set to 120 s for 232 devices".
function pollingDone(seconds: PollingSeconds | null, n: number): string {
  return seconds === null
    ? `Polling back to the profile default for ${deviceCount(n)}`
    : `Polling set to ${seconds} s for ${deviceCount(n)}`
}

// The page of the table that holds the first of these devices among the rows listed, and page 1 if
// none of them is listed, as a search or Show can leave them out.
function pageOfFirst(rows: readonly { id: string }[], ids: readonly string[]): number {
  const wanted = new Set(ids)
  const at = rows.findIndex((row) => wanted.has(row.id))
  return at < 0 ? 1 : Math.floor(at / PAGE_SIZE) + 1
}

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
// nothing to select. A range with devices says how many they are before Select is pressed, and
// once every one of them is selected, whether the button or the boxes in the table did it, it says
// they are, so it never says more than is so.
function rangeLine(
  ids: readonly string[] | null,
  entry: string,
  selected: ReadonlySet<string>,
): string | null {
  if (entry === '') return null
  if (ids === null) return NOT_A_RANGE
  if (ids.length === 0) return `No devices found in ${entry}`
  const found = `${deviceCount(ids.length)} in ${entry}`
  return ids.every((id) => selected.has(id)) ? `Selected ${found}` : found
}

// "Select by range": a box for one range (a CIDR such as 10.64.60.0/24, one IP address or a
// start–end range), a button that adds the devices found in it to the selection, and the line under
// them. A bad entry is pointed out as it is typed, and the button waits for a range that has a
// device in it. Enter in the box does what the button does, and waits for the same. Every device
// found in the range is added, including those that the search or Show hides from the table. The
// text in the box is held here. `fieldRef` is given the box's holder, so the tab can reach the box.
function RangeSelect({
  selected, onPick, fieldRef,
}: {
  selected: ReadonlySet<string>
  onPick: (ids: string[]) => void
  fieldRef: RefObject<HTMLDivElement>
}) {
  const state = useNetworkAgent()
  const [text, setText] = useState('')
  const entry = text.trim()
  // Null for text that is no range, which an empty box is as well.
  const ids = useMemo(() => devicesInRange(state, entry), [state, entry])
  const problem = ids === null && entry !== ''
  // What the button and Enter can pick: the devices of a range that has some, and else nothing.
  const pickable = ids !== null && ids.length > 0 ? ids : null
  const pick = () => {
    if (pickable !== null) onPick(pickable)
  }
  const pickOnEnter = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    pick()
  }
  return (
    <div style={RANGE}>
      <div style={RANGE_ROW}>
        <div ref={fieldRef} onKeyDown={pickOnEnter} style={RANGE_FIELD}>
          <TextField
            label="Select by range"
            value={text}
            onChange={setText}
            placeholder="e.g. 10.64.60.0/24"
          />
        </div>
        <div style={SELECT_BUTTON}>
          <Button type="button" variant="ghost" disabled={pickable === null} onClick={pick}>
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

// The bar over the table: how many are selected, the actions, the polling interval and Clear
// selection, side by side and wrapping on a narrow screen. The picker has its label above it, so
// everything stands on the bottom edge, with the margin under it that a field has to stand level
// with the picker's box. The bar has no padding under it for that reason.
const BAR: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 12,
  margin: '0 0 12px', padding: '10px 12px 0',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// With nothing selected the bar stays where it is with everything in it, only hidden. It keeps its
// height, so the table under it does not move as the bar comes and goes, and nothing in it can be
// seen, reached with Tab or clicked.
const BAR_HIDDEN: CSSProperties = { ...BAR, visibility: 'hidden' }

// The count is as tall as a button, so its words are level with theirs. Every digit is the same
// width, so the bar does not shift as the number changes. It is shown even in a hidden bar, and has
// nothing in it then, so it is a live region from the start: what is put in it is read out, which
// a region that appears with its words in it may not be.
const COUNT: CSSProperties = {
  marginBottom: 12, padding: '9px 0', fontWeight: 600, fontVariantNumeric: 'tabular-nums',
  visibility: 'visible',
}

// The line under the bar says what the last action did. It keeps its height while it is empty, so
// the table does not jump when the first action is done. It is drawn up into the margin under the
// bar, close to what it is about.
const STATUS_LINE: CSSProperties = {
  margin: '-8px 0 8px', minHeight: 20, lineHeight: '20px', fontSize: 13,
}

const ACTIONS: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }

const POLLING: CSSProperties = { display: 'flex', alignItems: 'flex-end', columnGap: 8 }

const POLLING_FIELD: CSSProperties = { flex: '0 0 170px' }

const SET_BUTTON: CSSProperties = { marginBottom: 12 }

// Clear selection stands at the right end of the bar, away from the actions.
const CLEAR_BUTTON: CSSProperties = { marginLeft: 'auto', marginBottom: 12 }

// The bar over the table: "312 selected", then Ignore, Monitor with Ping only and Monitor with SNMP
// for the devices selected, and a polling interval with Set, which gives them the interval picked,
// or back to their profile's. Clear selection empties the selection. An action leaves the selection
// as it is, ready for the next, and a line under the bar says what it did. The devices are all
// those selected, on any page and whether the table lists them now or not, and one that a rule
// excludes is changed as well: its choice is kept, and shows once the rule is gone. The bar is
// always in the page, hidden while nothing is selected, and so is its count, which has nothing in
// it then. The line says what was done to a selection, so it goes with the selection, however that
// is emptied, and so does the interval picked. Both are held here.
function BulkBar({ selected, onClear }: { selected: ReadonlySet<string>; onClear: () => void }) {
  const [polling, pickPolling] = useState('')
  const [said, say] = useState('')
  const some = selected.size > 0
  // A bar that comes back starts afresh: what was said, and the interval picked, were for a
  // selection that is gone. This sets the state while drawing, which React allows for a
  // component's own state when the condition holds, and draws again at once.
  if (!some && (said !== '' || polling !== '')) {
    say('')
    pickPolling('')
  }
  const monitor = (mode: MonitorMode) => {
    updateState((s) => setMonitorMode(s, [...selected], mode))
    say(`${deviceCount(selected.size)} ${MODE_DONE[mode]}`)
  }
  const poll = () => {
    const seconds = secondsOf(polling)
    updateState((s) => setPolling(s, [...selected], seconds))
    say(pollingDone(seconds, selected.size))
  }
  return (
    <>
      <div role="group" aria-label="Bulk actions" style={some ? BAR : BAR_HIDDEN}>
        <span aria-live="polite" style={COUNT}>
          {some ? `${formatCount(selected.size)} selected` : ''}
        </span>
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
      <p aria-live="polite" style={STATUS_LINE}>{said}</p>
    </>
  )
}

// The Devices tab, top to bottom: the exclusion rules, the toolbar, the bar for the selection, and
// the table with its pager. The search, Show, page and selection are held here. The table and the
// bar are told what to show, and report what is clicked. A new search or Show value sends the table
// back to page 1, and a range selected opens the page with the first of its devices among the rows
// listed, so the selection is seen at once, or page 1 if none of them is listed. When the rows run
// short of the page held, the last page is held instead, so the table does not go back to the page
// on its own when the rows grow. The selection holds the devices of every page, including those
// that a search, Show or rule hides, and is kept through all of them. Clear selection moves the
// focus to the range box, as the bar it was on is hidden with it.
export function DevicesTab() {
  const state = useNetworkAgent()
  const [search, setSearch] = useState('')
  const [show, setShow] = useState<DeviceShow>('all')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<ReadonlySet<string>>(NOBODY)
  const rangeField = useRef<HTMLDivElement>(null)

  const rows = deviceRows(state, search, show)
  // The page held is the page shown, unless it is past the last one: then the last is held.
  const shown = pageOf(rows, page).page
  if (shown !== page) setPage(shown)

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
    setPage(pageOfFirst(rows, ids))
  }
  const clear = () => {
    setSelected(NOBODY)
    rangeField.current?.querySelector('input')?.focus()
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
        <RangeSelect selected={selected} onPick={pickRange} fieldRef={rangeField} />
      </div>
      <BulkBar selected={selected} onClear={clear} />
      <DevicesTable
        rows={rows}
        page={page}
        onPage={setPage}
        selected={selected}
        onSelect={select}
      />
    </div>
  )
}
