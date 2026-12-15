import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, FormEvent, RefObject } from 'react'
import { Noted } from '../../../components/notes/Noted'
import { useNotesOn } from '../../../components/notes/notesStore'
import { Button } from '../../../components/ui/Button'
import { Checkbox } from '../../../components/ui/Checkbox'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { VISUALLY_HIDDEN } from '../../../components/ui/visuallyHidden'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { clustersInForce } from '../logic/clusters'
import { pageOf } from '../logic/deviceRows'
import { devicesInRange } from '../logic/devices'
import {
  chosenIds, excludeRows, excludeShowCounts, monitoredIds, movedIds, pingOnlyIds, selectableIds,
  selectionActions,
} from '../logic/excludeRows'
import type { ExcludeRow, ExcludeShow } from '../logic/excludeRows'
import {
  dontMonitor, excludeDevices, includeDevice, moveToPingOnly, snmpAgain,
} from '../logic/exclusions'
import { MONITORED_BY_SEVERAL } from '../logic/sharedDevices'
import type { AlsoBy } from '../logic/sharedDevices'
import { countOf, formatCount } from '../logic/targets'
import { SETUP_NOTES } from '../notes/setupNotes'
import type { NetworkAgentState } from '../types'
import { useAlsoMonitoredBy } from '../useAlsoMonitoredBy'

// Step 4's table of the devices discovery found, with what is needed to work on it. The toolbar
// over the table searches it, keeps the devices with one status, and selects the monitored devices
// in a range. "Exclude N selected" takes the devices selected out of monitoring, and an excluded
// device has an Include beside its status to bring it back. "Ping only N selected" moves the devices
// selected to ping only: a device that answers SNMP then has "SNMP again" in its row to be polled over
// SNMP once more, and a device that answers only ping, which is listed after the others and is not
// monitored until it is chosen, has "Monitor with ping only" and a box to be chosen in a selection, and
// "Don't monitor" once it is chosen, to take it back.
// A device that another agent monitors too is monitored here like any other, with its box and no
// Include, and its status says who else monitors it, "Also monitored by Acme Retail – Lab", in amber:
// excluding it here is the customer's to do, and leaves the other agent as it is. Which rows there are
// and what each says is worked out by the logic from the saved setup and, for who else monitors a
// device, from the account, and what is excluded, included or moved here is saved to the setup. What
// is searched, shown, paged and selected, and what is typed in the range box, is not saved. It belongs
// to the screen, and lasts as long as the table stays on it.
//
// A device can be selected unless it is excluded, since an excluded one is out already. The selection
// is a pick made against the list as it was searched and shown, though a range pick takes the
// monitored devices of the range that the search or Show hides. So a new search or Show clears it: what
// was picked might be hidden by the new list, and Exclude would take it by surprise. A device that is
// excluded while it is selected, as it is when a rule added since takes it, leaves the selection.
// Otherwise it would become a device excluded by the customer, and the rule that took it would remove
// fewer devices than it said it would. Another agent starting or ending its own monitoring of a device
// changes what the row says and nothing else, so the selection stays.

const NOTHING = 'No devices match.'

// The widths are fixed, so the columns stay where they are however long the rows turn out to be,
// and with the box's they add up to 100%. The box has a column before the others, just wide enough
// for a checkbox. The cut depends on the room the step has and on whether the setup has clusters, which
// add a Cluster column: four tables, each with a cut of its own and the text size and padding that fit it
// (see DENSITIES). The room is the step's column, 581px for the table at a 1280px window with the notes on
// (633px at 1366px) and about 990px with them off (1038px). Each cut gives every column the width of its
// longest unbreakable word at that size and the padding of its cells, and shares what is left. The
// longest words in the sample, as the browser measures them at 13px, are the Lab's hostname
// "lab_camera_02" (92.6px), the address "10.64.28.204" (79.7px), the vendor "Cradlepoint" (70.4px), the
// model "SMT1500RM2U" in "Smart-UPS SMT1500RM2U" (94.8px), "snmp/acme-" in the credential "SNMPv3 secret
// snmp/acme-retail-v3" (76.2px), the cluster "Stores" (39.1px) and the status "Monitored" (61.6px). A
// word wider than its column is broken, so none is. Status has the Include or the button beside the words,
// which goes under them when the cell is too narrow for both, so its words never give up room to it, and
// the button's own longest word ("Monitor", 68px with the button's room) sets what Status needs at least.
// A hostname, a model, a vendor, the credential a device answered to or a cluster's name longer than its
// column goes on to a second line.
const BOX_WIDTH = '4.9%'
const COLUMN_NAMES = ['Hostname', 'IP', 'Vendor', 'Model', 'Answered to', 'Status']
const CUTS = {
  // With the notes on, then with clusters.
  narrow: {
    plain: ['17.7%', '15.6%', '14.2%', '18%', '15%', '14.6%'],
    clusters: ['16.1%', '14.2%', '12.8%', '16.3%', '13.6%', '14%'],
    cluster: '8.1%',
  },
  // With the notes off, then with clusters.
  wide: {
    plain: ['16.7%', '13.8%', '13%', '16.7%', '19.1%', '15.8%'],
    clusters: ['15.4%', '12.7%', '12%', '15.4%', '17.4%', '14.4%'],
    cluster: '7.8%',
  },
}

// How much a table says in a cell: the size of its text, the padding at the sides of a cell, and the width
// of "Monitored", the longest word of a status, at that size, which the words of Status are given as
// their least (see STATUS_ACTION_TEXT). Three tables are set smaller so that their columns have the room the
// cut gives them. The 13px table is the one with the notes off. With the notes on and no Cluster column
// the six columns need about 540px of the 581px they have at 1280px, which a 12px font and 6px of
// padding at each side of a cell give. With a Cluster column the seven need about 558px at 11px and 5px,
// where 12px would ask for 589px.
type Density = 'normal' | 'tight' | 'tighter'
const DENSITIES: Record<Density, { font: number; padding: string; word: number }> = {
  normal: { font: 13, padding: '6px 10px', word: 62 },
  tight: { font: 12, padding: '6px 6px', word: 58 },
  tighter: { font: 11, padding: '6px 5px', word: 54 },
}

const densityOf = (withClusters: boolean, notesOn: boolean): Density =>
  !notesOn ? 'normal' : withClusters ? 'tighter' : 'tight'

// The columns a table has: Cluster comes before Status, and only when the setup has clusters.
function columnsOf(withClusters: boolean, notesOn: boolean) {
  const cut = CUTS[notesOn ? 'narrow' : 'wide']
  const widths = withClusters ? cut.clusters : cut.plain
  const columns = COLUMN_NAMES.map((name, i) => ({ name, width: widths[i] }))
  if (withClusters) columns.splice(columns.length - 1, 0, { name: 'Cluster', width: cut.cluster })
  return columns
}

// A table narrower than this scrolls sideways, rather than squeezing every cell into a few letters
// to a line. It is the width down to which each cut keeps every value whole: the widest column's
// need over its share. Each is under the room the table has with the notes on (581px at 1280px), and
// under the 990px it has with them off.
const TABLE_MIN_WIDTHS: Record<Density, { plain: number; clusters: number }> = {
  normal: { plain: 725, clusters: 790 },
  tight: { plain: 560, clusters: 560 },
  tighter: { plain: 565, clusters: 565 },
}

const TABLE_BOX: CSSProperties = {
  overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const TABLE: CSSProperties = {
  width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: 13,
}

const HEAD_CELL: CSSProperties = {
  padding: '6px 10px', textAlign: 'left', fontWeight: 600,
  color: 'var(--muted)', background: 'var(--panel-2)',
}

// A body cell goes on to another line for what does not fit, and breaks inside a word only if the
// word alone is wider than the cell, so no value is cut short. The row is as tall as its tallest
// cell. The text sits in the middle of the row's height, level with the box.
const CELL: CSSProperties = {
  padding: '6px 10px', textAlign: 'left', verticalAlign: 'middle',
  borderTop: '1px solid var(--border)',
  overflowWrap: 'anywhere',
}

// An IP address has no place to break, and half an address is of no use, so it stays on one line.
const IP_CELL: CSSProperties = { ...CELL, whiteSpace: 'nowrap' }

// The cells that hold a box have no room to spare on the right, so the box fits its narrow column.
const BOX_PADDING = '6px 0 6px 10px'

// The head of the column of boxes. Its name is read out and not shown, so that it is not an empty
// head to a screen reader. The words are placed absolutely, so the head that holds them is
// positioned (see VISUALLY_HIDDEN).
const BOX_HEAD: CSSProperties = {
  ...HEAD_CELL, width: BOX_WIDTH, padding: BOX_PADDING, position: 'relative',
}

// A device that is excluded is not monitored here, so its whole row goes quiet.
const MUTED_ROW: CSSProperties = { color: 'var(--muted)' }

// The height of the box a monitored row has in its first cell (the 13px checkbox and its 3px
// margins above and below). The Status cell keeps that height, so the rows are as tall as each
// other.
const BOX_HEIGHT = 19

// The Status cell: the words, which wrap beside the Include when they do not fit, and the Include
// after them, which keeps its size and its place at the end of the line. A status with no Include,
// like "Also monitored by Acme Retail – Lab", is as tall as one with it: in the browser the rows stand
// level, 32px with the notes off and 45px with them on, where the narrower table wraps the hostname
// and the model (61px where a longer model wraps further).
const STATUS: CSSProperties = {
  display: 'flex', alignItems: 'center', columnGap: 8, minHeight: BOX_HEIGHT,
}

const STATUS_TEXT: CSSProperties = { flex: '1 1 auto', minWidth: 0 }

// The words of a device that another agent monitors too are a warning, in amber.
const STATUS_ALSO: CSSProperties = { ...STATUS_TEXT, color: 'var(--amber)' }

// A status with a button, Include or one that moves the device ("SNMP again", "Monitor with ping only"),
// has the button beside the words when the cell has room for both, and under them when it has not, as it
// hasn't with the notes on. The words keep their size, so a button is never squeezed, and a word is never
// broken to make room for it.
const STATUS_ACTION: CSSProperties = { ...STATUS, flexWrap: 'wrap', rowGap: 2 }

// The words start from the width of the longest word a status has, "Monitored" (62px at 13px, 58px at 12px
// and 54px at 11px: DENSITIES), and take what the line has beyond that and the button. So the button
// stands beside them when the cell has room for both, the words wrapping on as many lines as they need
// ("Not monitored"), and goes under them when it has not, and the words are never narrower than their
// longest word.
const statusActionText = (density: Density): CSSProperties => ({
  flex: '1 1 0', minWidth: DENSITIES[density].word,
})

// The slot of such a button may be narrower than the button's words, as it is in a cell with the notes
// on, so the button gives way and its words go on to a second line, rather than run past the cell.
const ACTION: CSSProperties = { flex: '0 1 auto', display: 'flex', minWidth: 0, maxWidth: '100%' }

// A button's words don't wrap by themselves (the browser's own style for a button keeps them on one line),
// so they wrap in a span of their own.
const ACTION_WORDS: CSSProperties = { whiteSpace: 'normal' }

// A device that answers SNMP and not ping is marked under its address, which stays on one line above it,
// and the mark goes to a second line of its own if the column is narrow. It is a warning, in amber.
const NO_PING: CSSProperties = { fontSize: 12, color: 'var(--amber)', whiteSpace: 'normal' }

// A cell with nothing to say, such as the credential of a device that answers only ping.
const NONE: CSSProperties = { color: 'var(--muted)' }

// What a device monitored with ping only says under the credential it answered to, in its Answered to
// cell, as the mark under the IP of a device that doesn't answer ping stands under the address.
const PING_ONLY_MARK: CSSProperties = { fontSize: 12, color: 'var(--muted)' }

// The Include stands in a slot as tall as the box it takes the place of. That makes an excluded row
// as tall as a monitored one, so the rows don't shift when a device changes from one to the other.
// The button is a little taller than the slot and runs over into the cell's padding, which has room
// for it.
const INCLUDE: CSSProperties = {
  flex: '0 0 auto', display: 'flex', alignItems: 'center', height: BOX_HEIGHT,
}

const PAGER: CSSProperties = {
  marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16,
}

const MUTED: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// Every digit the same width, so the range does not shift as the pages go by.
const SHOWING: CSSProperties = { ...MUTED, fontVariantNumeric: 'tabular-nums' }

const PAGER_BUTTONS: CSSProperties = { display: 'flex', gap: 8 }

// The toolbar: the search, Show and the range side by side, wrapping on a narrow screen. Their
// fields stand level at the top, and the line under the range hangs from its own field.
export const TOOLBAR_GAP = 12
const TOOLBAR: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: TOOLBAR_GAP, marginBottom: 4,
}

// The search takes what the line leaves and starts from 260px, so that the three fields and their gaps
// (260 + 360 + 340 + 2 x 12 = 984px) fit the 992px the step has at 1280px with the notes off, on one line.
export const SEARCH_BASIS = 260
const SEARCH_FIELD: CSSProperties = { flex: `1 1 ${SEARCH_BASIS}px` }

// Show's field has room for its longest choice whole, once chosen and with the largest count: "Monitored
// by more than one agent (10,214)" is 351px in the browser, its words, the list's padding and its
// arrow (at 16px; SHOW_PX_PER_CHAR is that over its 41 letters). The 360px leaves a few for a font that
// sets wider. Where the toolbar has no room for the field beside the search it goes to a line of its
// own, and the toolbar wraps as it always could.
export const SHOW_PX_PER_CHAR = 8.6
export const SHOW_BASIS = 360
const SHOW_FIELD: CSSProperties = { flex: `0 1 ${SHOW_BASIS}px` }

// The range: its box and button side by side, and the line under them. The fields have a margin
// under them of their own, so the button has the same one to stand level with the box.
export const RANGE_BASIS = 340
const RANGE: CSSProperties = { flex: `0 1 ${RANGE_BASIS}px` }

const RANGE_ROW: CSSProperties = {
  display: 'flex', alignItems: 'flex-end', columnGap: 8, margin: 0,
}

const RANGE_FIELD: CSSProperties = { flex: '1 1 160px', minWidth: 0 }

const SELECT_BUTTON: CSSProperties = { marginBottom: 12 }

// The line under the range keeps its height while it is empty, so the toolbar does not jump when
// the first character is typed. It is drawn up into the margin under the field, close to what it is
// about. A problem is in red.
const RANGE_LINE: CSSProperties = {
  margin: '-8px 0 0', minHeight: 20, lineHeight: '20px', fontSize: 13,
}

const PROBLEM_LINE: CSSProperties = { ...RANGE_LINE, color: 'var(--red)' }

// The row under the toolbar holds the buttons that act on the devices selected.
const BAR: CSSProperties = { margin: '0 0 12px', display: 'flex', flexWrap: 'wrap', gap: 8 }

// The choices of Show, by the words the customer reads, in the order they are listed. Built as a
// record keyed by the type, so a choice added to the type and left out here fails to compile.
const SHOW_LABELS: Record<ExcludeShow, string> = {
  all: 'All',
  monitored: 'Monitored',
  excluded: 'Excluded',
  shared: MONITORED_BY_SEVERAL,
  'ping-only': 'Answer only ping',
}

// The choices, in the order of the record above.
const SHOWS = Object.keys(SHOW_LABELS) as ExcludeShow[]

// The list of Show: each choice with how many devices it has. The counts don't follow the search.
export function showOptions(counts: Readonly<Record<ExcludeShow, number>>) {
  return SHOWS.map((show) => ({
    value: show, label: `${SHOW_LABELS[show]} (${formatCount(counts[show])})`,
  }))
}

// The choice that a value of the list stands for, or undefined if it stands for none. A list only
// gives back one of its own options, so this is a check for the types, not a filter.
const showNamed = (value: string) => SHOWS.find((show) => show === value)

// What a table starts with: no one selected. It is shared and never changed, as a selection is
// changed by making a new one.
const NOBODY: ReadonlySet<string> = new Set()

// The selection with these devices put in, or taken out. The set it starts from is left as it is,
// so the screen draws again from the new one. If they are all as wanted already, the set it starts
// from is given back, so a set that is new is always a selection that has changed.
function changed(selected: ReadonlySet<string>, ids: readonly string[], on: boolean) {
  if (ids.every((id) => selected.has(id) === on)) return selected
  const next = new Set(selected)
  for (const id of ids) {
    if (on) next.add(id)
    else next.delete(id)
  }
  return next
}

// The selection less the devices that nobody could select in this state, such as one that a rule has
// excluded since it was selected. The very set comes back when every device in it can be selected,
// and an empty selection does not ask who can.
function selectableOnly(selected: ReadonlySet<string>, s: NetworkAgentState, alsoBy: AlsoBy) {
  if (selected.size === 0) return selected
  const selectable = selectableIds(s, alsoBy)
  for (const id of selected) {
    if (!selectable.has(id)) return new Set([...selected].filter((other) => selectable.has(other)))
  }
  return selected
}

const NOT_A_RANGE = 'Enter one range like 10.64.60.0/24 or one IP'

// The devices found in a range: how many there are, and which of them are monitored, in the order
// they were found. The monitored ones are what the range can select.
interface InRange {
  found: number
  ids: string[]
}

// What a range holds, or null for text that is no range, which an empty box is as well.
function inRange(s: NetworkAgentState, entry: string, alsoBy: AlsoBy): InRange | null {
  const found = devicesInRange(s, entry)
  if (found === null) return null
  const monitored = monitoredIds(s, alsoBy)
  return { found: found.length, ids: found.filter((id) => monitored.has(id)) }
}

// What the line under the range box says. An empty box has nothing to say, and text that is no
// range says what a range looks like. A range with no device found in it says so, and so does one
// whose devices are all excluded already, as neither has anything to select. A range with devices
// to select says how many they are before Select is pressed, and once every one of them is
// selected, whether the button or the boxes in the table did it, it says they are, so it never
// says more than is so.
function rangeLine(range: InRange | null, entry: string, selected: ReadonlySet<string>) {
  if (entry === '') return null
  if (range === null) return NOT_A_RANGE
  if (range.found === 0) return `No devices found in ${entry}`
  if (range.ids.length === 0) return `No monitored devices in ${entry}`
  const found = `${countOf(range.ids.length, 'monitored device')} in ${entry}`
  return range.ids.every((id) => selected.has(id)) ? `Selected ${found}` : found
}

// "Select by range": a box for one range (a CIDR such as 10.64.60.0/24, one IP address or a
// start–end range), a button that adds the monitored devices found in it to the selection, and
// the line under them. A bad entry is pointed out as it is typed, and the button waits for a range
// that has a device to select. The row is a form, so Enter in the box does what the button does
// when it is on, and nothing when it is off. Every monitored device found in the range is added,
// including those that the search or Show hides from the table, and one that another agent
// monitors too (`alsoBy`), which is monitored here like any other. The text in the box is held
// here. `fieldRef` is given the box's holder, so the table can move the focus to the box.
function RangeSelect({
  selected, alsoBy, onPick, fieldRef,
}: {
  selected: ReadonlySet<string>
  alsoBy: AlsoBy
  onPick: (ids: string[]) => void
  fieldRef: RefObject<HTMLDivElement>
}) {
  const state = useNetworkAgent()
  const [text, setText] = useState('')
  const entry = text.trim()
  const range = useMemo(() => inRange(state, entry, alsoBy), [state, entry, alsoBy])
  const problem = range === null && entry !== ''
  // What the button and Enter can pick: the monitored devices of a range that has some, and else
  // nothing.
  const pickable = range !== null && range.ids.length > 0 ? range.ids : null
  const pick = (event: FormEvent) => {
    event.preventDefault()
    if (pickable !== null) onPick(pickable)
  }
  return (
    <div style={RANGE}>
      <form style={RANGE_ROW} onSubmit={pick}>
        <div ref={fieldRef} style={RANGE_FIELD}>
          <TextField
            label="Select by range"
            value={text}
            onChange={setText}
            placeholder="e.g. 10.64.60.0/24"
          />
        </div>
        <div style={SELECT_BUTTON}>
          <Button type="submit" variant="ghost" disabled={pickable === null}>
            Select
          </Button>
        </div>
      </form>
      <p aria-live="polite" style={problem ? PROBLEM_LINE : RANGE_LINE}>
        {rangeLine(range, entry, selected)}
      </p>
    </div>
  )
}

// "Showing 1–50 of 9,870" with Previous and Next. Previous has nowhere to go from the first page
// and Next from the last. The line is a polite live region, read whole, so a screen reader says the
// new range after a page turn. A button that is disabled can't keep the focus, so when the one in
// focus runs out of pages, the other takes it. Button takes no ref, so the two are found in the
// box that holds them, Previous first.
function Pager({
  from, to, total, page, pages, onPage,
}: {
  from: number; to: number; total: number; page: number; pages: number
  onPage: (page: number) => void
}) {
  const range = `${formatCount(from)}–${formatCount(to)}`
  const atStart = page <= 1
  const atEnd = page >= pages
  const buttons = useRef<HTMLDivElement>(null)

  // A layout effect, so it runs as soon as the buttons are updated, before the browser can drop the
  // focus.
  useLayoutEffect(() => {
    const [previous, next] = Array.from(buttons.current?.querySelectorAll('button') ?? [])
    const inFocus = document.activeElement
    if (inFocus === previous && atStart) next.focus()
    else if (inFocus === next && atEnd) previous.focus()
  }, [atStart, atEnd])

  return (
    <div style={PAGER}>
      <span style={SHOWING} aria-live="polite" aria-atomic="true">
        {`Showing ${range} of ${formatCount(total)}`}
      </span>
      <div ref={buttons} style={PAGER_BUTTONS}>
        <Button type="button" variant="ghost" disabled={atStart} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button type="button" variant="ghost" disabled={atEnd} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  )
}

// One device: its box when nobody excludes it, then a cell for each column. An excluded device has no
// box, since it can't be selected, and an Include after its status instead. A device that another
// agent monitors too is monitored here, so it has its box and no Include, and its status is amber. A
// device discovery cannot identify is as muted as an excluded one, with no box and no Include: no profile
// can be built for it, so it cannot be monitored. A device that answers SNMP and not ping has "Doesn't answer ping" under its address. A device that
// answers only ping has no hostname, and no vendor or model, so those cells are the muted "–" as the
// credential's and the cluster's are for none (its row keeps the address as its hostname, for the search
// and the rules). It says "Answers ping, not SNMP" in its Answered to cell, where the others say the
// credential they answered to, and that is enough to say it is ping only once it is chosen. A device
// monitored with ping only that answers SNMP says "Ping only" under its credential (`pingOnly`).
// The Status cell says Monitored or Excluded and nothing more, as its words (`statusWord`), with the
// reason behind them (`statusText`: the rule, "Also monitored by …", "Ping only · moved by you") as the
// cell's tooltip. A device that answers only ping and nobody chose is neither, and its word is "Not
// monitored", with a "Monitor with
// ping only" until the customer chooses it, and "Don't monitor" after, to take it back. A device the
// customer moved to ping only has "SNMP again" after its status, whatever the reason behind it is. The
// Include is named for its device, like "Include
// printer-hq-01", so a screen reader can tell the buttons apart, and it is marked `data-include`, so the
// table finds the Includes and not any other button in the rows. The buttons that move a device are
// named by what they do, so each is described by its device (aria-describedby: the hostname cell, and for
// a device with none the IP cell), and the one that takes a device back is marked `data-dont-monitor` for
// the same reason as Include. The click hands over the button itself, so the table can move the focus off
// it before it goes, and the buttons that move a device hand it over too, so the table can put the focus
// on the row's box, since the button is gone from the row once the device is moved.
function BodyRow({
  row, selected, moved, chosen, pingOnly, withCluster, density, onSelect, onInclude, onPingOnly, onSnmpAgain,
  onDontMonitor,
}: {
  row: Readonly<ExcludeRow>
  selected: boolean
  moved: boolean
  chosen: boolean
  pingOnly: boolean
  withCluster: boolean
  density: Density
  onSelect: (id: string, on: boolean) => void
  onInclude: (id: string, button: HTMLButtonElement) => void
  onPingOnly: (id: string, button: HTMLButtonElement) => void
  onSnmpAgain: (id: string, button: HTMLButtonElement) => void
  onDontMonitor: (id: string, button: HTMLButtonElement) => void
}) {
  const cellId = useId()
  // Only a device a rule or the customer excludes is muted and can be included, and a device discovery
  // cannot identify is muted without an Include: it has no profile, so nothing the customer presses would
  // monitor it. Any other has its box, one that answers only ping and is not chosen as well: it is
  // selected to be chosen.
  const unidentified = row.status === 'unidentified'
  const excluded = row.status === 'rule' || row.status === 'you' || unidentified
  const canInclude = excluded && !unidentified
  const responder = row.kind === 'ping-responder'
  const action = row.status === 'not-monitored'
    ? { label: 'Monitor with ping only', onClick: onPingOnly, mark: {} }
    : moved
      ? { label: 'SNMP again', onClick: onSnmpAgain, mark: {} }
      : chosen
        ? { label: "Don't monitor", onClick: onDontMonitor, mark: { 'data-dont-monitor': row.id } }
        : null
  const withButton = action !== null || canInclude
  const actionText = statusActionText(density)
  const textStyle = row.alsoBy !== null ? STATUS_ALSO : withButton ? actionText : STATUS_TEXT
  const { padding } = DENSITIES[density]
  const cell = { ...CELL, padding }
  const ipCell = { ...IP_CELL, padding }
  return (
    <tr style={excluded ? MUTED_ROW : undefined}>
      <td style={{ ...CELL, padding: BOX_PADDING }}>
        {!excluded && (
          <Checkbox
            checked={selected}
            onChange={(on) => onSelect(row.id, on)}
            ariaLabel={`Select ${row.hostname}`}
          />
        )}
      </td>
      <td id={`${cellId}-host`} style={cell}>
        {responder ? <span style={NONE}>–</span> : row.hostname}
      </td>
      <td id={`${cellId}-ip`} style={ipCell}>
        {row.ip}
        {row.kind === 'snmp' && !row.answersPing && <div style={NO_PING}>Doesn't answer ping</div>}
      </td>
      <td style={cell}>{row.vendor === '' ? <span style={NONE}>–</span> : row.vendor}</td>
      <td style={cell}>{row.model === '' ? <span style={NONE}>–</span> : row.model}</td>
      <td style={cell}>
        {responder ? (
          'Answers ping, not SNMP'
        ) : (
          <>
            {row.answeredTo === null ? (pingOnly ? null : <span style={NONE}>–</span>) : row.answeredTo}
            {pingOnly && (
              row.answeredTo === null ? 'Ping only' : <div style={PING_ONLY_MARK}>Ping only</div>
            )}
          </>
        )}
      </td>
      {withCluster && (
        <td style={cell}>{row.cluster === null ? <span style={NONE}>–</span> : row.cluster}</td>
      )}
      <td style={cell} title={row.statusText}>
        <div style={withButton ? STATUS_ACTION : STATUS}>
          <span style={textStyle}>{row.statusWord}</span>
          {action !== null && (
            <span style={ACTION}>
              <Button
                type="button"
                variant="ghost"
                size="small"
                aria-describedby={`${cellId}-${responder ? 'ip' : 'host'}`}
                {...action.mark}
                onClick={(event) => action.onClick(row.id, event.currentTarget)}
              >
                <span style={ACTION_WORDS}>{action.label}</span>
              </Button>
            </span>
          )}
          {canInclude && (
            <span style={INCLUDE}>
              <Button
                type="button"
                variant="ghost"
                size="small"
                data-include={row.id}
                aria-label={`Include ${row.hostname}`}
                onClick={(event) => onInclude(row.id, event.currentTarget)}
              >
                Include
              </Button>
            </span>
          )}
        </div>
      </td>
    </tr>
  )
}

// One page of `rows` as a table, with the pager under it. `rows` is every row that matches, and
// `page` the page asked for, where a page past the end shows the last one. `selected` holds the
// devices selected on any page. With no rows, a line says so in place of the table and the pager.
// `labelledBy` is the id of the heading over the table, which gives the table its name.
function Devices({
  rows, page, onPage, selected, moved, chosen, pingOnly, withCluster, onSelect, onInclude, onPingOnly,
  onSnmpAgain, onDontMonitor, labelledBy,
}: {
  rows: ReadonlyArray<Readonly<ExcludeRow>>
  page: number
  onPage: (page: number) => void
  selected: ReadonlySet<string>
  moved: ReadonlySet<string>
  chosen: ReadonlySet<string>
  pingOnly: ReadonlySet<string>
  withCluster: boolean
  onSelect: (id: string, on: boolean) => void
  onInclude: (id: string, button: HTMLButtonElement) => void
  onPingOnly: (id: string, button: HTMLButtonElement) => void
  onSnmpAgain: (id: string, button: HTMLButtonElement) => void
  onDontMonitor: (id: string, button: HTMLButtonElement) => void
  labelledBy: string
}) {
  // The room the step has depends on the notes, so the cut of the columns does (see CUTS).
  const notesOn = useNotesOn()
  if (rows.length === 0) return <p style={{ ...MUTED, margin: 0 }}>{NOTHING}</p>
  const density = densityOf(withCluster, notesOn)
  const { font, padding } = DENSITIES[density]
  const minWidth = TABLE_MIN_WIDTHS[density][withCluster ? 'clusters' : 'plain']

  const view = pageOf(rows, page)
  return (
    <>
      <div style={TABLE_BOX}>
        <table aria-labelledby={labelledBy} style={{ ...TABLE, fontSize: font, minWidth }}>
          <thead>
            <tr>
              <th scope="col" style={BOX_HEAD}>
                <span style={VISUALLY_HIDDEN}>Select</span>
              </th>
              {columnsOf(withCluster, notesOn).map(({ name, width }) => (
                <th
                  key={name}
                  scope="col"
                  style={{ ...HEAD_CELL, padding, width }}
                >
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.rows.map((row) => (
              <BodyRow
                key={row.id}
                row={row}
                selected={selected.has(row.id)}
                moved={moved.has(row.id)}
                chosen={chosen.has(row.id)}
                pingOnly={pingOnly.has(row.id)}
                withCluster={withCluster}
                density={density}
                onSelect={onSelect}
                onInclude={onInclude}
                onPingOnly={onPingOnly}
                onSnmpAgain={onSnmpAgain}
                onDontMonitor={onDontMonitor}
              />
            ))}
          </tbody>
        </table>
      </div>
      <Pager
        from={view.from}
        to={view.to}
        total={rows.length}
        page={view.page}
        pages={view.pages}
        onPage={onPage}
      />
    </>
  )
}

// The toolbar, the two buttons that act on the selection, and the table with its pager, top to bottom.
// The search, Show, page and selection are held here. The table is told what to show and reports
// what is clicked. A new search or Show value sends the table back to page 1 and clears the
// selection. When the rows run short of the page held, the last page is held instead, so the table
// does not go back to the page on its own when the rows grow. The selection holds the devices of
// every page, including those a search or Show hides. "Exclude N selected" takes the selected devices
// that answer SNMP and are monitored, and "Ping only N selected" moves every selected device that is not
// ping only yet, those that answer only ping among them, which is how they are chosen; each counts
// what it will do (selectionActions), and either clears the selection. The focus is moved off a
// button that is about to be off or gone: after Exclude or Ping only it goes to the range box. A
// "Monitor with ping only" and "SNMP again" in a row leave the row where it is, so the focus goes to the
// row's box once the table is drawn again. After Include and "Don't monitor" it depends on whether the
// row stays. With Show = All it does, and so it does with Show = Answer only ping, which an excluded
// device that answers only ping is in: the focus goes to its own box once the table is drawn again. With
// another Show the row leaves (an included device with Show = Excluded, a device taken back from ping
// only with Show = Monitored), so the focus goes to the next button of its kind in the table, or else
// the one before it, or else the search, which is always there. The Includes are found by their
// `data-include`, and the "Don't monitor" buttons by their `data-dont-monitor`.
// The table is named by the heading over it, the id of which the step gives as `labelledBy`. The
// heading is the one name for the list, so the table has no label of its own to read out again.
// Who else monitors a device is asked of the account and not of the picked setup, which knows
// nothing of the others, so the rows follow a change in another setup as well.
// Two notes are pinned here, both outside the table: the devices that answer only ping on Show, inside its
// field so that the field keeps its size in the toolbar, and ping only on its button, inline, which stands
// with the pin after it. A pin in a cell would stand inside a row.
export function ExcludeTable({ labelledBy }: { labelledBy: string }) {
  const state = useNetworkAgent()
  const alsoBy = useAlsoMonitoredBy()
  const [search, setSearch] = useState('')
  const [show, setShow] = useState<ExcludeShow>('all')
  const [page, setPage] = useState(1)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(NOBODY)
  const searchField = useRef<HTMLDivElement>(null)
  const rangeField = useRef<HTMLDivElement>(null)
  // The row that a button was pressed on, when the row stays in the list and the button is gone from
  // it: Include, which gives the row a box, and the buttons that move a device to ping only, back or off.
  // The focus waits for the table to be drawn again. A layout effect runs as soon as the row is
  // updated, before the browser can drop the focus from the button that is gone.
  const actedRow = useRef<HTMLTableRowElement | null>(null)
  useLayoutEffect(() => {
    const row = actedRow.current
    if (row === null) return
    actedRow.current = null
    row.querySelector('input')?.focus()
  })

  const rows = excludeRows(state, search, show, alsoBy)
  // The page held is the page shown, unless it is past the last one: then the last is held.
  const shown = pageOf(rows, page).page
  if (shown !== page) setPage(shown)
  // What is selected is only what nobody excludes now. Setting the state while drawing is allowed for
  // a component's own state when the condition holds, and draws again at once.
  const selected = selectableOnly(chosen, state, alsoBy)
  if (selected !== chosen) setChosen(selected)
  const { exclude: toExclude, pingOnly: toPingOnly } = selectionActions(state, selected, alsoBy)
  const withCluster = clustersInForce(state).length > 0

  const searchFor = (text: string) => {
    setSearch(text)
    setPage(1)
    setChosen(NOBODY)
  }
  const showOnly = (value: string) => {
    const choice = showNamed(value)
    if (choice === undefined) return
    setShow(choice)
    setPage(1)
    setChosen(NOBODY)
  }
  const select = (id: string, on: boolean) => {
    setChosen((was) => changed(was, [id], on))
  }
  const pickRange = (ids: readonly string[]) => {
    setChosen((was) => changed(was, ids, true))
  }
  const exclude = () => {
    rangeField.current?.querySelector('input')?.focus()
    updateState((s) => excludeDevices(s, toExclude))
    setChosen(NOBODY)
  }
  const pingOnlySelected = () => {
    rangeField.current?.querySelector('input')?.focus()
    updateState((s) => moveToPingOnly(s, toPingOnly))
    setChosen(NOBODY)
  }
  // After a button in a row is pressed: when the row stays in the list the button is gone from it and
  // the focus waits for the table to be drawn again, to go to the row's box. When the row leaves the list
  // the focus goes to the next button of its kind in the table (found by `marker`, its data attribute),
  // or else the one before it, or else the search, which is always there.
  const focusAfter = (button: HTMLButtonElement, marker: string, rowStays: boolean) => {
    if (rowStays) {
      actedRow.current = button.closest('tr')
      return
    }
    const buttons = Array.from(button.closest('table')?.querySelectorAll<HTMLElement>(`[${marker}]`) ?? [])
    const at = buttons.indexOf(button)
    const searchBox = searchField.current?.querySelector('input')
    const beside = buttons[at + 1] ?? buttons[at - 1] ?? searchBox
    beside?.focus()
  }
  // A device moved by the button in its own row, and moved back: the row stays, and the focus goes to its
  // box, since the button is gone.
  const moveOne = (move: (s: NetworkAgentState, id: string) => NetworkAgentState) =>
    (id: string, button: HTMLButtonElement) => {
      actedRow.current = button.closest('tr')
      updateState((s) => move(s, id))
    }
  const pingOnlyOne = moveOne((s, id) => moveToPingOnly(s, [id]))
  const again = moveOne(snmpAgain)
  // The rows stay with Show = All, and with Show = Answer only ping, which every device that answers only
  // ping is in. With another Show the row leaves, as an included device does with Show = Excluded, and a
  // device taken back from ping only does with Show = Monitored.
  const staysInList = show === 'all' || show === 'ping-only'
  const dontMonitorOne = (id: string, button: HTMLButtonElement) => {
    focusAfter(button, 'data-dont-monitor', staysInList)
    updateState((s) => dontMonitor(s, id))
  }
  const include = (id: string, button: HTMLButtonElement) => {
    focusAfter(button, 'data-include', staysInList)
    updateState((s) => includeDevice(s, id))
  }

  return (
    <div>
      <div style={TOOLBAR}>
        <div ref={searchField} style={SEARCH_FIELD}>
          <TextField
            label="Search devices"
            value={search}
            onChange={searchFor}
            placeholder="Hostname, IP, vendor or model"
          />
        </div>
        <div style={SHOW_FIELD}>
          <Noted note={SETUP_NOTES.excludePingResponders}>
            <Select
              label="Show"
              value={show}
              onChange={showOnly}
              options={showOptions(excludeShowCounts(state, alsoBy))}
            />
          </Noted>
        </div>
        <RangeSelect
          selected={selected}
          alsoBy={alsoBy}
          onPick={pickRange}
          fieldRef={rangeField}
        />
      </div>
      <div style={BAR}>
        <Button type="button" variant="ghost" disabled={toExclude.length === 0} onClick={exclude}>
          {toExclude.length === 0
            ? 'Exclude selected'
            : `Exclude ${formatCount(toExclude.length)} selected`}
        </Button>
        <Noted note={SETUP_NOTES.excludePingOnly} inline>
          <Button type="button" variant="ghost" disabled={toPingOnly.length === 0} onClick={pingOnlySelected}>
            {toPingOnly.length === 0
              ? 'Ping only selected'
              : `Ping only ${formatCount(toPingOnly.length)} selected`}
          </Button>
        </Noted>
      </div>
      <Devices
        rows={rows}
        page={page}
        onPage={setPage}
        selected={selected}
        moved={movedIds(state, alsoBy)}
        chosen={chosenIds(state, alsoBy)}
        pingOnly={pingOnlyIds(state, alsoBy)}
        withCluster={withCluster}
        onSelect={select}
        onInclude={include}
        onPingOnly={pingOnlyOne}
        onSnmpAgain={again}
        onDontMonitor={dontMonitorOne}
        labelledBy={labelledBy}
      />
    </div>
  )
}
