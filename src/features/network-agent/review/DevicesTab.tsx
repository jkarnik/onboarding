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
// polling interval, and a line in the bar says what was done. While none is, the bar's place holds
// a hint of what it is for. Which rows there are and what each says is worked out by the logic from
// the saved demo, and the rules and the choices made here are saved there too. What is searched,
// shown, paged and selected, and what is typed in the range box or picked for polling, is not
// saved. It belongs to the screen, and lasts as long as the tab stays mounted.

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
// so the screen draws again from the new one. If they are all as wanted already, nothing changes
// and the set it starts from is given back, so a new set always means a selection that is not the
// one before it, which the line of the bar relies on.
function changed(selected: ReadonlySet<string>, ids: readonly string[], on: boolean) {
  if (ids.every((id) => selected.has(id) === on)) return selected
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

// The bar over the table is a panel with one row in it, and under the row the line that says what
// the last action did. The panel has no padding under it: the parts of the row have the margin
// under them that a field has to stand level with the picker's box.
const BAR: CSSProperties = {
  margin: '0 0 12px', padding: '10px 12px 0',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The row is as high with the hint as with the actions, so the table under the bar does not move
// as the first device is selected or the last is cleared. This is the height of the row of the
// actions as the browser draws it, 70px, and the tallest part of it is the picker of the polling
// interval, with its label over it and the margin under it.
const BAR_ROW_HEIGHT = 70

// With a selection: how many are selected, the actions, the polling interval and Clear selection,
// side by side and wrapping on a narrow screen. The picker has its label above it, so everything
// stands on the bottom edge.
const ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 12,
  minHeight: BAR_ROW_HEIGHT,
}

// With none selected: the hint is level with the middle of the row, without the margin under it
// that the parts of the row of actions have. The count has no words in it and no gap beside it.
const ROW_HINT: CSSProperties = {
  display: 'flex', alignItems: 'center', minHeight: BAR_ROW_HEIGHT, paddingBottom: 12,
}

// The hint is quiet, in the size of the other notes on the screen.
const HINT_TEXT: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

const HINT =
  'Select devices in the table or by range to ignore them, monitor them with Ping only or SNMP, or set their polling interval.'

// The count is as tall as a button, so its words are level with theirs. Every digit is the same
// width, so the bar does not shift as the number changes. It is in the page with nothing in it
// while none is selected, so it is a live region from the start: what is put in it is read out,
// which a region that appears with its words in it may not be.
const COUNT: CSSProperties = {
  marginBottom: 12, padding: '9px 0', fontWeight: 600, fontVariantNumeric: 'tabular-nums',
}

// The line at the foot of the bar says what the last action did. It is drawn up into the margin
// under the row, to stand as far from the actions as from the edge of the bar. It has no height
// while it has nothing to say, so the bar is as high as its row until an action is done, and no
// room is kept for it. It is a live region that is in the page from the start.
const STATUS_LINE: CSSProperties = { margin: '-2px 0 10px', lineHeight: '20px', fontSize: 13 }

const STATUS_NONE: CSSProperties = { margin: 0 }

const ACTIONS: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }

const POLLING: CSSProperties = { display: 'flex', alignItems: 'flex-end', columnGap: 8 }

const POLLING_FIELD: CSSProperties = { flex: '0 0 170px' }

const SET_BUTTON: CSSProperties = { marginBottom: 12 }

// Clear selection stands at the right end of the bar, away from the actions.
const CLEAR_BUTTON: CSSProperties = { marginLeft: 'auto', marginBottom: 12 }

// What the last action said, with the selection it said it of. A selection is never changed, only
// replaced by another set, so the words are of the selection only while that set is the selection.
interface Said {
  text: string
  of: ReadonlySet<string>
}

// The bar over the table. With a selection it has "312 selected", then Ignore, Monitor with Ping
// only and Monitor with SNMP for the devices selected, and a polling interval with Set, which gives
// them the interval picked, or back to their profile's. Clear selection empties the selection. An
// action leaves the selection as it is, ready for the next, and a line at the foot of the bar says
// what it did. With none selected the bar holds a hint of what it is for, in a row as high as the
// actions', so the table does not move. The devices are all those selected, on any page and
// whether the table lists them now or not, and one that a rule excludes is changed as well: its
// choice is kept, and shows once the rule is gone. The bar is always in the page, and so is its
// count, which has nothing in it while none is selected. The line says what was done to a
// selection, so it is shown only while that is the selection: it goes as soon as a device is taken
// off or put on, a range is added, or the selection is cleared. The interval picked goes when the
// selection is emptied. Both are held here.
function BulkBar({ selected, onClear }: { selected: ReadonlySet<string>; onClear: () => void }) {
  const [polling, pickPolling] = useState('')
  const [said, say] = useState<Said | null>(null)
  const some = selected.size > 0
  // A bar that comes back starts afresh: the interval picked was for a selection that is gone.
  // This sets the state while drawing, which React allows for a component's own state when the
  // condition holds, and draws again at once.
  if (!some && polling !== '') pickPolling('')
  const line = said !== null && said.of === selected ? said.text : ''
  const monitor = (mode: MonitorMode) => {
    updateState((s) => setMonitorMode(s, [...selected], mode))
    say({ text: `${deviceCount(selected.size)} ${MODE_DONE[mode]}`, of: selected })
  }
  const poll = () => {
    const seconds = secondsOf(polling)
    updateState((s) => setPolling(s, [...selected], seconds))
    say({ text: pollingDone(seconds, selected.size), of: selected })
  }
  return (
    <div role="group" aria-label="Bulk actions" style={BAR}>
      <div style={some ? ROW : ROW_HINT}>
        <span aria-live="polite" style={COUNT}>
          {some ? `${formatCount(selected.size)} selected` : ''}
        </span>
        {some ? (
          <>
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
          </>
        ) : (
          <span style={HINT_TEXT}>{HINT}</span>
        )}
      </div>
      <p aria-live="polite" style={line === '' ? STATUS_NONE : STATUS_LINE}>{line}</p>
    </div>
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
// focus to the range box, as the button it was on leaves the page with the bar's actions.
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
