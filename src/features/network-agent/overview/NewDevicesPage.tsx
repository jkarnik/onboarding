import { useRef, useState } from 'react'
import type { CSSProperties, MouseEventHandler } from 'react'
import { Link } from 'react-router-dom'
import { Button, buttonLinkStyle } from '../../../components/ui/Button'
import { useNetworkManagement } from '../../network-management/data/networkManagementStore'
import { applyRegexRule } from '../../network-management/logic/regexRules'
import type { NmRule } from '../../network-management/types'
import { updateState, useNetworkAgent, useNetworkAgentAccount } from '../data/networkAgentStore'
import { extraScanView } from '../logic/discovery'
import {
  UNEXPECTED_TEXT, addScheduled, ignoreScheduled, pendingDevices, scheduledAlert,
} from '../logic/scheduled'
import type { PendingDevice } from '../logic/scheduled'
import {
  NEVER_SCAN_REASON, SENDER_ADD_BLOCKED, addSender, ignoreSender, senderAddBlocked, trapSenders, trapsLine,
} from '../logic/traps'
import type { TrapSender } from '../logic/traps'
import { noticeText, unrecognizedCards } from '../logic/unrecognized'
import type { UnrecognizedCard } from '../logic/unrecognized'
import type { NetworkAgentState, ScheduledDecision } from '../types'
import { StageLine } from './StageLine'
import { CELL, HEAD_CELL, TABLE_BOX, tableStyle } from './tableStyles'

const NOTHING = 'No new devices to review.'

// What the Tags column says of a device that no tagging rule gives a tag.
const NO_TAGS = '—'

// The sources a tagging rule can be set for whose tags these devices take: all of them, and the
// Network Agent, which found the devices. A rule set for Cisco Meraki or Juniper Mist leaves them alone.
const TAGGING_SOURCES: ReadonlySet<string> = new Set(['all', 'network-agent'])

// The widths are fixed, so the columns stay where they are when a row's buttons give way to a word, and
// with the last column's they add up to 100%. They are sized for the narrowest the table gets (see
// TABLE_MIN_WIDTH): Hostname for the longest hostname on one line, and Address and Range for their
// figures, which cannot be broken across lines. Model has room for the vendor and model, and the chip
// under it wraps onto a second line, as does a long list of tags, which is never cut off. The last column
// has room for the two buttons of a row side by side, so the row is as tall with them as with the word
// that takes their place.
const COLUMNS = [
  { name: 'Hostname', width: '18%' },
  { name: 'Address', width: '12%' },
  { name: 'Model', width: '19%' },
  { name: 'Range', width: '12%' },
  { name: 'Tags', width: '21%' },
]
const ACTIONS_WIDTH = '18%'

// A table narrower than this scrolls sideways, rather than squeezing every cell. A window 1,200 px wide
// leaves the page 912 px, after the nav's 240 px and the page's padding, so from about that width the
// table fits without scrolling.
const TABLE_MIN_WIDTH = 900

const TABLE = tableStyle(TABLE_MIN_WIDTH)

// The note under a model that is new to the customer, in the amber of a warning. It wraps where the
// column is narrow. The corners are rounded to a size that makes a pill of one line and does not cut
// into the words of two.
const CHIP: CSSProperties = {
  display: 'inline-block', marginTop: 4, padding: '1px 8px', borderRadius: 10,
  fontSize: 12, color: 'var(--amber)', border: '1px solid var(--amber)',
}

const BUTTONS: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8 }

// What a row says in place of its two buttons once its device is decided about. The record is keyed by
// the type, so a decision added to the type and left out of it fails to compile.
const DECISION_WORDS: Record<ScheduledDecision, string> = { added: 'Added', ignored: 'Ignored' }

// The word, in the quiet grey. It is as tall as a button: it has the same space above and below it and
// a border of the same width, which shows nothing. So the row keeps its height when the word takes the
// place of the buttons, and the rows below it do not move.
const DECIDED: CSSProperties = { padding: '8px 0', border: '1px solid transparent', color: 'var(--muted)' }

// Which of the two buttons of a row. The button of the same kind in another row is the one the focus
// moves to after a decision, and the page finds it by its id.
type Action = 'add' | 'ignore'

const buttonId = (deviceId: string, action: Action) => `new-device-${deviceId}-${action}`

// The way back under the h1: a link that looks like a ghost Button.
const GHOST_LINK: CSSProperties = buttonLinkStyle('ghost')

// The alert with Add all and Ignore all beside it; the buttons drop under it where the page is narrow.
const BAR: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
  gap: 12, margin: '0 0 16px',
}

const MUTED: CSSProperties = { margin: 0, color: 'var(--muted)' }

// The line that says there is nothing to review, when a table stands under it: every device in the table
// has been decided about since the page opened. It has the room under it that the bar with the alert has.
const ALL_DECIDED: CSSProperties = { ...MUTED, margin: '0 0 16px' }

// The notice: an info panel with a blue edge on the left. The left border comes after the shorthand
// so that it wins on that side. Its two paragraphs are the only things in it.
const NOTICE: CSSProperties = {
  margin: '0 0 16px', padding: '12px 20px', display: 'grid', gap: 8,
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
  borderLeft: '3px solid var(--blue)',
}

const NOTICE_PART: CSSProperties = { margin: 0 }

// The new models one under the other, each in a card.
const MODELS: CSSProperties = { display: 'grid', gap: 16 }

const MODEL: CSSProperties = {
  padding: '16px 20px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const NAME: CSSProperties = { margin: 0, fontSize: 15 }

const STAGES: CSSProperties = {
  margin: '12px 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: 6,
}

// What the Tags column says of a device: the tags the saved tagging rules of Network management give
// its hostname, like "state: NJ · city: SEC · site: DC02 · type: Switch", or a dash when none does.
// Only a regex rule reads a hostname, and only one set for a source these devices come from counts
// (see TAGGING_SOURCES). The rules apply in the order they were saved. When two give the same tag the
// later rule's value wins, and the tag stays where the earlier rule put it. The tags come from
// applyRegexRule, the function that fills the rule's own preview in Network management.
function tagsText(rules: ReadonlyArray<NmRule>, hostname: string): string {
  const tags = new Map<string, string>()
  for (const rule of rules) {
    if (rule.kind !== 'regex' || !TAGGING_SOURCES.has(rule.source)) continue
    const given = applyRegexRule(rule, hostname)
    if (given === null) continue
    for (const [key, value] of Object.entries(given)) tags.set(key, value)
  }
  if (tags.size === 0) return NO_TAGS
  return Array.from(tags, ([key, value]) => `${key}: ${value}`).join(' · ')
}

// The cards for the device models that are new to the customer (see `unexpected` in PendingDevice)
// and have a device waiting in the list. A model has no card until one of its devices is added, so
// they are worked out for the state as it would be with those waiting devices added: a state that is
// only looked at and never saved. That gives the lines and the notice the very words a card has once
// the devices are added. There is none while no waiting device is of a new model.
function newTypeCards(
  state: NetworkAgentState,
  pending: ReadonlyArray<PendingDevice>,
): ReadonlyArray<Readonly<UnrecognizedCard>> {
  const unexpected = pending.filter((row) => row.unexpected)
  if (unexpected.length === 0) return []
  const models = new Set(unexpected.map(({ device }) => device.draftModelId))
  const asAdded = addScheduled(state, unexpected.map(({ device }) => device.id))
  return unrecognizedCards(asAdded).filter(({ id }) => models.has(id))
}

// The click handler of a button that acts on the first click of a double click and not on the second. A
// browser counts the clicks of a double click by where the pointer is, so the second one has a `detail` of
// 2 even when it lands on another button, such as the one of a row that moved up under the pointer. A key
// press clicks a button with a `detail` of 0, so it acts.
function onFirstClick(act: () => void): MouseEventHandler<HTMLButtonElement> {
  return (e) => {
    if (e.detail <= 1) act()
  }
}

// One device of the list: a cell for each column, and Add and Ignore at the end while nobody has decided
// about it. Once the device is decided about, the buttons give way to a word, "Added" or "Ignored", and
// the rest of the row stays as it was. The model carries the chip when the device is of a type new to
// the customer. Every row has the same words on its buttons, so each points to the row's hostname as
// its description, which says whose they are. The buttons are the quiet look, so that Add all, over the
// table, is the one solid button on the page. They act on the first click of a double click only (see
// onFirstClick).
function Row({
  row, decision, tags, onAdd, onIgnore,
}: {
  row: PendingDevice
  decision: ScheduledDecision | undefined
  tags: string
  onAdd: () => void
  onIgnore: () => void
}) {
  const { device, range, unexpected } = row
  const nameId = `new-device-${device.id}`
  return (
    <tr>
      <td id={nameId} style={CELL}>{device.hostname}</td>
      <td style={CELL}>{device.ip}</td>
      <td style={CELL}>
        <div>{`${device.vendor} ${device.model}`}</div>
        {unexpected && <span style={CHIP}>{UNEXPECTED_TEXT}</span>}
      </td>
      <td style={CELL}>{range}</td>
      <td style={CELL}>{tags}</td>
      <td style={CELL}>
        {decision === undefined ? (
          <div style={BUTTONS}>
            <Button
              id={buttonId(device.id, 'add')} type="button" variant="ghost"
              aria-describedby={nameId} onClick={onFirstClick(onAdd)}
            >
              Add
            </Button>
            <Button
              id={buttonId(device.id, 'ignore')} type="button" variant="ghost"
              aria-describedby={nameId} onClick={onFirstClick(onIgnore)}
            >
              Ignore
            </Button>
          </div>
        ) : (
          <div style={DECIDED}>{DECISION_WORDS[decision]}</div>
        )}
      </td>
    </tr>
  )
}

// The table of the devices the page lists, in the order of the data, in a box that scrolls sideways
// where the page is too narrow for it. Each row shows what has been decided about its device, if
// anything. The last column has no heading to show, so it is named for a screen reader.
function DeviceTable({
  rows, decisions, rules, onAdd, onIgnore,
}: {
  rows: ReadonlyArray<PendingDevice>
  decisions: Readonly<Partial<Record<string, ScheduledDecision>>>
  rules: ReadonlyArray<NmRule>
  onAdd: (id: string) => void
  onIgnore: (id: string) => void
}) {
  return (
    <div style={TABLE_BOX}>
      <table aria-label="New devices" style={TABLE}>
        <thead>
          <tr>
            {COLUMNS.map(({ name, width }) => (
              <th key={name} scope="col" style={{ ...HEAD_CELL, width }}>{name}</th>
            ))}
            <th scope="col" aria-label="Actions" style={{ ...HEAD_CELL, width: ACTIONS_WIDTH }} />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Row
              key={row.device.id}
              row={row}
              decision={decisions[row.device.id]}
              tags={tagsText(rules, row.device.hostname)}
              onAdd={() => onAdd(row.device.id)}
              onIgnore={() => onIgnore(row.device.id)}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

// The devices that sent traps and that the setup does not monitor, under the new devices (see Senders).
// The widths add up to 100%, as the other table's do. The last column has the most, for the two buttons
// of a row side by side and for the words that take their place, which fit on a line where the page is
// wide, so a row is as tall with the words as with the buttons. A table narrower than the minimum
// scrolls sideways, as the other does.
const SENDER_COLUMNS = [
  { name: 'Address', width: '22%' },
  { name: 'Reason', width: '18%' },
]
const SENDER_ACTIONS_WIDTH = '60%'
const SENDER_TABLE_MIN_WIDTH = 720
const SENDER_TABLE = tableStyle(SENDER_TABLE_MIN_WIDTH)

// What marks each sender: the reason it is on the page. It is the shape of the chip under a new model, in
// the blue of the page's notice and not the amber of a warning, as a sender is nothing to warn about.
const REASON = 'Sent traps'
const MARK: CSSProperties = {
  display: 'inline-block', padding: '1px 8px', borderRadius: 10,
  fontSize: 12, color: 'var(--blue)', border: '1px solid var(--blue)',
}

// What a sender's row says in place of its buttons once Add has put its address in What to monitor: that
// it is added, and while the scan Add started is still running, that it is being scanned.
const ADDED_WORDS = 'Added to What to monitor.'
const SCANNING_WORDS = "It's being scanned now."

// The line over the table that says why Add is off, in the quiet grey, with the room of a heading's gap.
const BLOCKED: CSSProperties = { ...MUTED, margin: '0 0 12px' }
const BLOCKED_ID = 'new-devices-sender-blocked'
const HEADING_ID = 'new-devices-senders'

// A cell of a sender's row. What is in it sits level with the row's buttons, as the row is all one line
// and the buttons are taller than the words.
const SENDER_CELL: CSSProperties = { ...CELL, verticalAlign: 'middle' }

const senderButtonId = (address: string, action: Action) => `new-sender-${address}-${action}`

// One sender of the list: its address, the mark that says it sent traps, and Add and Ignore while it has
// not been added. Once it is added the buttons give way to the words, and the row stays (see Senders).
// The buttons are the quiet look and act on the first click of a double click only, as a device's do.
// While Add is off it is disabled and points to the words that say why: the line over the table while step 2
// has changes that are not saved, or, for an address on the setup's Never scan list, a reason beside the
// buttons (Never scan wins, so Add would mark the address added and the device would never be scanned). Each
// button points to the row's address as its description, which says whose it is.
function SenderRow({
  sender, scanning, blocked, onAdd, onIgnore,
}: {
  sender: TrapSender
  scanning: boolean
  blocked: boolean
  onAdd: () => void
  onIgnore: () => void
}) {
  const { address, added, neverScan } = sender
  const nameId = `new-sender-${address}`
  const reasonId = `new-sender-${address}-reason`
  return (
    <tr>
      <td id={nameId} style={SENDER_CELL}>{address}</td>
      <td style={SENDER_CELL}><span style={MARK}>{REASON}</span></td>
      <td style={SENDER_CELL}>
        {added ? (
          <div style={DECIDED}>{scanning ? `${ADDED_WORDS} ${SCANNING_WORDS}` : ADDED_WORDS}</div>
        ) : (
          <div style={BUTTONS}>
            <Button
              id={senderButtonId(address, 'add')} type="button" variant="ghost" disabled={blocked || neverScan}
              aria-describedby={
                neverScan ? `${nameId} ${reasonId}` : blocked ? `${nameId} ${BLOCKED_ID}` : nameId
              }
              onClick={onFirstClick(onAdd)}
            >
              Add
            </Button>
            <Button
              id={senderButtonId(address, 'ignore')} type="button" variant="ghost"
              aria-describedby={nameId} onClick={onFirstClick(onIgnore)}
            >
              Ignore
            </Button>
            {neverScan && <span id={reasonId} style={DECIDED}>{NEVER_SCAN_REASON}</span>}
          </div>
        )}
      </td>
    </tr>
  )
}

// Under the new devices, the devices that sent traps and that the setup does not monitor, one row for
// each address, in the order they sent. The Overview's Traps line counts the ones that are not added, and
// its Review link opens this page. A sender another setup monitors is not listed (see trapSenders). A
// sender that is added keeps its row, with words in place of its buttons, so the rows below it do not move
// under the pointer; one that is ignored goes from the list, and the Overview stops counting it. While
// Add is off, because step 2 has changes that are not saved, one line says so, once, over the table.
// `first` is for a page with nothing above it, which needs no room over the heading.
function Senders({
  senders, scanning, blocked, first, onAdd, onIgnore,
}: {
  senders: ReadonlyArray<TrapSender>
  scanning: boolean
  blocked: boolean
  first: boolean
  onAdd: (address: string) => void
  onIgnore: (address: string) => void
}) {
  if (senders.length === 0) return null
  const addOff = blocked && senders.some(({ added }) => !added)
  return (
    <div>
      <h2 id={HEADING_ID} style={{ margin: first ? '0 0 12px' : '32px 0 12px' }}>Not monitored yet</h2>
      {addOff && <p id={BLOCKED_ID} style={BLOCKED}>{SENDER_ADD_BLOCKED}</p>}
      <div style={TABLE_BOX}>
        <table aria-labelledby={HEADING_ID} style={SENDER_TABLE}>
          <thead>
            <tr>
              {SENDER_COLUMNS.map(({ name, width }) => (
                <th key={name} scope="col" style={{ ...HEAD_CELL, width }}>{name}</th>
              ))}
              <th scope="col" aria-label="Actions" style={{ ...HEAD_CELL, width: SENDER_ACTIONS_WIDTH }} />
            </tr>
          </thead>
          <tbody>
            {senders.map((sender) => (
              <SenderRow
                key={sender.address}
                sender={sender}
                scanning={scanning}
                blocked={blocked}
                onAdd={() => onAdd(sender.address)}
                onIgnore={() => onIgnore(sender.address)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// Under the table, for the models new to the customer that have a device waiting: the notice of the
// unrecognized devices, which says a profile was built from an SNMP walk and where the draft is kept,
// and a card for each model with the three lines of its profile being built. The notice comes once the
// model's pull request is open, and until then the lines say what is happening. Nothing is shown while
// no waiting device is of a new model.
function NewTypes({ cards }: { cards: ReadonlyArray<Readonly<UnrecognizedCard>> }) {
  if (cards.length === 0) return null
  const notice = noticeText(cards)
  return (
    <div>
      <h2 style={{ margin: '32px 0 12px' }}>New device types</h2>
      {notice !== null && (
        <div role="note" style={NOTICE}>
          <p style={NOTICE_PART}>{notice.first}</p>
          <p style={NOTICE_PART}>{notice.second}</p>
        </div>
      )}
      <div style={MODELS}>
        {cards.map((card) => (
          <section key={card.id} aria-label={card.name} style={MODEL}>
            <h3 style={NAME}>{card.name}</h3>
            <ol style={STAGES}>
              {card.lines.map((line, i) => <StageLine key={i} line={line} pr={card.pr} />)}
            </ol>
          </section>
        ))}
      </div>
    </div>
  )
}

// The page the Overview's alert opens: the devices a scheduled discovery found that the customer had
// neither added nor ignored when the page opened. A row has the hostname, the address, the model, the
// range the plan keeps the address in and the tags the saved tagging rules of Network management give
// the hostname, with Add and Ignore. Add all and Ignore all decide about the devices still waiting. A
// decision is saved at once and is final. The row of a device that is decided about stays where it is,
// with "Added" or "Ignored" in place of the buttons, until the customer leaves the page: no row moves
// under the pointer, and the buttons act on the first click of a double click only (see onFirstClick),
// so a double click cannot decide about two devices. The alert over the table counts the devices still
// waiting. An added device is monitored with the defaults, so it joins the Devices page and the
// collector that polls its range, and an ignored one is excluded: step 4 lists it as "Excluded by you",
// where the customer can include it again, and it is not monitored until then. A device of a type new
// to the customer carries a chip, and under the table the page shows the notice and the card of such a
// model while one of them waits (see NewTypes). Which devices there are, the alert and every sentence come
// from the logic, and the saved demo holds the decisions: the page only shows them. With nothing to
// list, which is until the scheduled discovery has run and when every device was decided about before
// the page opened, the page says so, and the way back is there all the same. Under the devices it lists
// those that sent traps and that the setup does not monitor, with Add and Ignore (see Senders), while the
// Overview's Traps line shows; the page says there is nothing to review only while none of them waits for
// a decision either.
export function NewDevicesPage() {
  const state = useNetworkAgent()
  const account = useNetworkAgentAccount()
  const { rules } = useNetworkManagement()
  const { decisions } = state.scheduled
  const pending = pendingDevices(state)
  const alert = scheduledAlert(state)
  // The senders are listed only while the Overview's Traps line shows (traps in force and monitoring
  // started), so the line and the list agree.
  const senders = trapsLine(account, state) === null ? [] : trapSenders(account, state)

  // The devices the page lists: those that waited for a decision when it opened, kept for as long as it
  // stays open. A device that is decided about keeps its row and shows the decision. A device that is no
  // longer waiting and that nobody decided about, which is what a reset of the demo under the open page
  // leaves, drops out. The list is taken afresh only when none of it is left to show and a device waits:
  // when the scheduled discovery runs while the page is open, and when it runs again after a reset.
  const [opened, setOpened] = useState(pending)
  const waiting = new Set(pending.map(({ device }) => device.id))
  const rows = opened.filter(({ device }) => waiting.has(device.id) || decisions[device.id] !== undefined)
  if (rows.length === 0 && pending.length > 0) setOpened(pending)

  // The rows that wait are the ones with buttons. Saving a decision takes the buttons of its rows away,
  // and a focus that is on one of them would fall to the page's body, so the focus is moved first. After
  // a row's own button it goes to the same button of the next row below that waits, and when no row
  // below waits, to the way back. After Add all and Ignore all, which leave no row waiting, it goes to
  // the way back.
  const back = useRef<HTMLAnchorElement>(null)
  const sendersWaiting = senders.some(({ added }) => !added)
  const tablesBelow = rows.length > 0 || senders.length > 0
  const waitingRows = rows.filter(({ device }) => decisions[device.id] === undefined)
  const decide = (action: Action, ids: string[]) =>
    updateState((s) => (action === 'add' ? addScheduled(s, ids) : ignoreScheduled(s, ids)))
  const decideRow = (action: Action, id: string) => {
    const below = rows.slice(rows.findIndex(({ device }) => device.id === id) + 1)
    const next = below.find(({ device }) => decisions[device.id] === undefined)
    const target = next === undefined ? back.current : document.getElementById(buttonId(next.device.id, action))
    target?.focus()
    decide(action, [id])
  }
  const decideAll = (action: Action) => {
    back.current?.focus()
    decide(action, waitingRows.map(({ device }) => device.id))
  }

  // The senders follow the same way for the focus: after a sender's own button it goes to the same button of
  // the next sender below that has not been added, and when none is, to the way back.
  const decideSender = (action: Action, address: string) => {
    const below = senders.slice(senders.findIndex((sender) => sender.address === address) + 1)
    const next = below.find(({ added }) => !added)
    const target = next === undefined ? back.current : document.getElementById(senderButtonId(next.address, action))
    target?.focus()
    updateState((s) => (action === 'add' ? addSender(s, address) : ignoreSender(s, address)))
  }

  return (
    <div>
      <h1 style={{ margin: '0 0 16px' }}>New devices</h1>
      <div style={{ margin: '0 0 16px' }}>
        <Link ref={back} to="/network-agent" style={GHOST_LINK}>Back to overview</Link>
      </div>
      {alert === null ? (
        !sendersWaiting && <p style={tablesBelow ? ALL_DECIDED : MUTED}>{NOTHING}</p>
      ) : (
        <div style={BAR}>
          <p style={{ margin: 0 }}>{alert}</p>
          <div style={BUTTONS}>
            <Button type="button" onClick={() => decideAll('add')}>Add all</Button>
            <Button type="button" variant="ghost" onClick={() => decideAll('ignore')}>Ignore all</Button>
          </div>
        </div>
      )}
      {rows.length > 0 && (
        <>
          <DeviceTable
            rows={rows}
            decisions={decisions}
            rules={rules}
            onAdd={(id) => decideRow('add', id)}
            onIgnore={(id) => decideRow('ignore', id)}
          />
          <NewTypes cards={newTypeCards(state, pending)} />
        </>
      )}
      <Senders
        senders={senders}
        scanning={extraScanView(state)?.running === true}
        blocked={senderAddBlocked(state)}
        first={rows.length === 0}
        onAdd={(address) => decideSender('add', address)}
        onIgnore={(address) => decideSender('ignore', address)}
      />
    </div>
  )
}
