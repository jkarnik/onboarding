import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { Button, buttonLinkStyle } from '../../../components/ui/Button'
import { useNetworkManagement } from '../../network-management/data/networkManagementStore'
import { applyRegexRule } from '../../network-management/logic/regexRules'
import type { NmRule } from '../../network-management/types'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  UNEXPECTED_TEXT, addScheduled, ignoreScheduled, pendingDevices, scheduledAlert,
} from '../logic/scheduled'
import type { PendingDevice } from '../logic/scheduled'
import { noticeText, unrecognizedCards } from '../logic/unrecognized'
import type { UnrecognizedCard } from '../logic/unrecognized'
import { StageLine } from '../review/UnrecognizedList'
import type { NetworkAgentState } from '../types'

const NOTHING = 'No new devices to review.'

// What the Tags column says of a device that no tagging rule gives a tag.
const NO_TAGS = '—'

// The sources a tagging rule can be set for whose tags these devices take: all of them, and the
// Network Agent, which found the devices. A rule set for Cisco Meraki or Juniper Mist leaves them alone.
const TAGGING_SOURCES: ReadonlySet<string> = new Set(['all', 'network-agent'])

// The widths are fixed, so the columns stay where they are as rows leave the list, and with the last
// column's they add up to 100%. Model has room for the chip under a model's name, and a long list of
// tags wraps and is never cut off. The last column holds the two buttons of a row.
const COLUMNS = [
  { name: 'Hostname', width: '17%' },
  { name: 'Address', width: '10%' },
  { name: 'Model', width: '24%' },
  { name: 'Range', width: '12%' },
  { name: 'Tags', width: '23%' },
]
const ACTIONS_WIDTH = '14%'

// A table narrower than this scrolls sideways, rather than squeezing every cell.
const TABLE_MIN_WIDTH = 1000

const TABLE_BOX: CSSProperties = {
  overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const TABLE: CSSProperties = {
  width: '100%', minWidth: TABLE_MIN_WIDTH, tableLayout: 'fixed',
  borderCollapse: 'collapse', fontSize: 13,
}

const HEAD_CELL: CSSProperties = {
  padding: '6px 10px', textAlign: 'left', fontWeight: 600,
  color: 'var(--muted)', background: 'var(--panel-2)',
}

// The text starts at the top of the row's height, so the first lines of a row stand level when one
// cell, like the tags of a device that has many, takes more lines than the rest.
const CELL: CSSProperties = {
  padding: '8px 10px', textAlign: 'left', verticalAlign: 'top',
  borderTop: '1px solid var(--border)',
}

// The note under a model that is new to the customer, in the amber of a warning.
const CHIP: CSSProperties = {
  display: 'inline-block', marginTop: 4, padding: '1px 8px', borderRadius: 999,
  fontSize: 12, color: 'var(--amber)', border: '1px solid var(--amber)',
}

const BUTTONS: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8 }

// The way back under the h1: a link that looks like a ghost Button.
const GHOST_LINK: CSSProperties = buttonLinkStyle('ghost')

// The alert with Add all and Ignore all beside it; the buttons drop under it where the page is narrow.
const BAR: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
  gap: 12, margin: '0 0 16px',
}

const MUTED: CSSProperties = { margin: 0, color: 'var(--muted)' }

// The notice: an info panel with a blue edge on the left, as on step 5. The left border comes after
// the shorthand so that it wins on that side. Its two paragraphs are the only things in it.
const NOTICE: CSSProperties = {
  margin: '0 0 16px', padding: '12px 20px', display: 'grid', gap: 8,
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
  borderLeft: '3px solid var(--blue)',
}

const NOTICE_PART: CSSProperties = { margin: 0 }

// The new models one under the other, each in a card like step 5's.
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

// The cards step 5 shows for the device models that are new to the customer (see `unexpected` in
// PendingDevice) and have a device waiting in the list. Step 5 has no card for a model until one of its
// devices is added, so they are worked out for the state as it would be with those waiting devices
// added: a state that is only looked at and never saved. That gives the lines and the notice the very
// words step 5 uses. There is none while no waiting device is of a new model.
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

// One device waiting for a decision: a cell for each column, and Add and Ignore at the end. The model
// carries the chip when the device is of a type new to the customer. Every row has the same words on
// its buttons, so each points to the row's hostname as its description, which says whose they are. The
// buttons are the quiet look, so that Add all, over the table, is the one solid button on the page.
function Row({
  row, tags, onAdd, onIgnore,
}: { row: PendingDevice; tags: string; onAdd: () => void; onIgnore: () => void }) {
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
        <div style={BUTTONS}>
          <Button type="button" variant="ghost" aria-describedby={nameId} onClick={onAdd}>Add</Button>
          <Button type="button" variant="ghost" aria-describedby={nameId} onClick={onIgnore}>
            Ignore
          </Button>
        </div>
      </td>
    </tr>
  )
}

// The table of the devices waiting, in the order of the data, in a box that scrolls sideways where the
// page is too narrow for it. The last column has no heading to show, so it is named for a screen reader.
function DeviceTable({
  rows, rules, onAdd, onIgnore,
}: {
  rows: ReadonlyArray<PendingDevice>
  rules: ReadonlyArray<NmRule>
  onAdd: (ids: string[]) => void
  onIgnore: (ids: string[]) => void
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
              tags={tagsText(rules, row.device.hostname)}
              onAdd={() => onAdd([row.device.id])}
              onIgnore={() => onIgnore([row.device.id])}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Under the table, for the models new to the customer that have a device waiting: the notice of step 5,
// which says a profile was built from an SNMP walk and where the draft is kept, and a card for each
// model with the three lines of its profile being built. As on step 5, the notice comes once the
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

// The page the Overview's alert opens: the devices a scheduled discovery found that the customer has
// neither added nor ignored. A row has the hostname, the address, the model, the range the plan keeps
// the address in and the tags the saved tagging rules of Network management give the hostname, with
// Add and Ignore. Add all and Ignore all decide about every device in the list. A device leaves the
// list when it is decided about, and the alert over the table counts the ones left. An added device is
// monitored with the defaults, so it joins the Devices page and the collector that polls its range, and
// an ignored one is never monitored. A device of a type new to the customer carries a chip, and under
// the table the page shows what step 5 shows for such a model (see NewTypes). Which devices there are,
// the alert and every sentence come from the logic, and the saved demo holds the decisions: the page
// only shows them. With nothing waiting, which is until the scheduled discovery has run and again once
// every device is decided about, the page says so, and the way back is there all the same.
export function NewDevicesPage() {
  const state = useNetworkAgent()
  const { rules } = useNetworkManagement()
  const pending = pendingDevices(state)
  const alert = scheduledAlert(state)

  const add = (ids: string[]) => updateState((s) => addScheduled(s, ids))
  const ignore = (ids: string[]) => updateState((s) => ignoreScheduled(s, ids))
  const everyId = pending.map(({ device }) => device.id)

  return (
    <div>
      <h1 style={{ margin: '0 0 16px' }}>New devices</h1>
      <div style={{ margin: '0 0 16px' }}>
        <Link to="/network-agent" style={GHOST_LINK}>Back to overview</Link>
      </div>
      {alert === null ? (
        <p style={MUTED}>{NOTHING}</p>
      ) : (
        <>
          <div style={BAR}>
            <p style={{ margin: 0 }}>{alert}</p>
            <div style={BUTTONS}>
              <Button type="button" onClick={() => add(everyId)}>Add all</Button>
              <Button type="button" variant="ghost" onClick={() => ignore(everyId)}>Ignore all</Button>
            </div>
          </div>
          <DeviceTable rows={pending} rules={rules} onAdd={add} onIgnore={ignore} />
          <NewTypes cards={newTypeCards(state, pending)} />
        </>
      )}
    </div>
  )
}
