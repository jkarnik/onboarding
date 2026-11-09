import type { CSSProperties, ReactElement } from 'react'
import { CopyButton } from '../../../components/ui/CopyButton'
import { useNetworkAgent } from '../data/networkAgentStore'
import { MOST_DRAWN, routing } from '../logic/routing'
import type { RoutedMachine } from '../logic/routing'
import { NO_VOLUME } from '../logic/sizing'
import type { DataKind } from '../logic/sizing'
import { countOf } from '../logic/targets'

// Step 6's diagram of one kind of data: the devices send it to one address, held by the first
// machine of the kind, which forwards each device's data to the machine that handles it, and the
// machines send it on to New Relic. The component works nothing out. The load, the address and who
// holds it, each machine's share, the one line for many machines together, how many machines are
// still missing and the volume at which one more would join all come from the saved demo through
// the logic (routing, logic/routing.ts), so the picture follows a machine that joins without being
// drawn again. A kind that is off draws nothing.

// What a device sends of each kind, in the words of the diagram.
const SENDS: Record<DataKind, string> = { flow: 'records', syslog: 'messages' }

const DNS_TIP =
  'Tip: give this address a DNS name or a virtual IP, so devices never need re-pointing.'

// Addresses are easier to read, and to read out, in a fixed-width face.
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace'

// The diagram is one element, so a note can pin on it. It may share a row with the other kind, and
// then it is only half the page's content wide, so it must be able to shrink (minWidth).
const ROOT: CSSProperties = { minWidth: 0 }

const TITLE: CSSProperties = { margin: '0 0 8px', fontSize: 14, fontWeight: 600 }

// The four boxes with an arrow between each, one under the other. On one line they take about
// 1,000 px, which a diagram has only when its kind is the only one on and the notes are off: the
// notes take room beside the content, and from 900 px of content the two kinds share a row. A row
// that wraps strands its arrows at the ends of its lines, so the boxes stand in a column that is as
// wide as the diagram, with the arrows pointing down.
const ROW: CSSProperties = {
  display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6, fontSize: 13,
}

// A box. The border is set in its three parts, so a dashed box changes only the style of it.
const BOX: CSSProperties = {
  padding: 12, background: 'var(--panel)', borderRadius: 'var(--radius)',
  borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--border)',
}

// A machine that is not here: one the plan needs now that has not joined, or one that would join
// only if volume grew. It has a dashed border, no fill and quiet words.
const NOT_HERE: CSSProperties = {
  background: 'transparent', borderStyle: 'dashed', color: 'var(--muted)',
}

const QUIET: CSSProperties = { color: 'var(--muted)' }

const BOLD: CSSProperties = { fontWeight: 600 }

// The machines one under the other, each in a box of its own.
const MACHINES: CSSProperties = {
  listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6,
}

// The address in its box, and under the picture once it is live.
const ADDRESS: CSSProperties = { display: 'block', fontFamily: MONO, fontWeight: 600 }

const COPY_ROW: CSSProperties = {
  marginTop: 12, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8,
}

const CODE_BOX: CSSProperties = {
  padding: '8px 12px', fontFamily: MONO, fontSize: 13,
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const TIP: CSSProperties = { margin: '8px 0 0', color: 'var(--muted)', fontSize: 13 }

// An arrow between two boxes, in the middle of the column. It only points on, and the order of the
// boxes says the same to a screen reader, so it is left out of what is read.
const ARROW: CSSProperties = { ...QUIET, alignSelf: 'center', lineHeight: 1 }

function Arrow() {
  return <span aria-hidden="true" style={ARROW}>↓</span>
}

// A share as the diagram says it: about that much, unless the volume was not entered, which has no
// number to be about.
const aboutShare = (share: string): string => (share === NO_VOLUME ? share : `~${share}`)

// Machines the plan needs now that have not joined, in the words of their dashed box: "Another flow
// machine · needed now" for one, and "7 more flow machines · needed now" for more.
const neededText = (kind: DataKind, count: number): string =>
  `${count === 1 ? `Another ${kind} machine` : countOf(count, `more ${kind} machine`)} · needed now`

// One slot of the kind's plan. The machine that holds it runs one container and takes its share. A
// slot the plan needs now that no machine holds yet is dashed and says so, with no share, because
// it takes none of the load until its machine is in. Either way it is this box, so the machine that
// joins takes the box where it stands.
function SlotBox({ kind, machine }: { kind: DataKind; machine: RoutedMachine | null }) {
  if (machine === null) return <li style={{ ...BOX, ...NOT_HERE }}>{neededText(kind, 1)}</li>
  return <li style={BOX}>{`${machine.name} · 1 container · ${aboutShare(machine.share)}`}</li>
}

// The dashed boxes for the slots the plan needs now that no machine holds, after the `held` slots
// that machines hold. A plan of up to MOST_DRAWN machines has a box for each slot, keyed by the
// slot. A bigger one is summed up while it fills, as its group line sums up the machines that are
// in: one box counts the machines still needed, however many, and keeps its key while the count
// goes down, until the last joins.
function neededBoxes(kind: DataKind, held: number, missing: number): ReactElement[] {
  if (held + missing <= MOST_DRAWN) {
    return Array.from({ length: missing }, (_, i) => (
      <SlotBox key={held + i} kind={kind} machine={null} />
    ))
  }
  if (missing === 0) return []
  return [<li key="needed" style={{ ...BOX, ...NOT_HERE }}>{neededText(kind, missing)}</li>]
}

// The diagram of one kind of data, and under it, once the machine that holds the address is
// connected, the address with Copy and the tip. That is when the kind starts to be received, so it
// is when devices can be pointed at it. Copy says which address it copies ("Copy the flow
// address"), because step 6 has three Copy buttons: this one, the other kind's and the command's.
// The machines that hold the kind's slots are one line when the plan has many, and otherwise a box
// each. The machines the plan needs now that have not joined follow, dashed (neededBoxes): one box
// that counts them when the plan has many, and otherwise a box each. The last box is the machine
// that would join only if volume grew. A box keeps its key while the plan fills, so a machine that
// joins fills its slot's box in place, and a count goes down in its box.
export function RoutingDiagram({ kind }: { kind: DataKind }) {
  const state = useNetworkAgent()
  const drawn = routing(state, kind)
  if (drawn === null) return null
  const { total, address, machines, group, missing, next } = drawn
  const heldBy = address.holder ?? `the first ${kind} machine to join`
  const held = group === null
    ? machines.map((machine, slot) => <SlotBox key={slot} kind={kind} machine={machine} />)
    : [<li key="group" style={BOX}>{group}</li>]
  const needed = neededBoxes(kind, machines.length, missing)

  return (
    <section aria-label={`How ${kind} reaches New Relic`} style={ROOT}>
      <p style={TITLE}>{`How ${kind} reaches New Relic · ${total}`}</p>
      <div style={ROW}>
        <div style={BOX}>
          <div style={BOLD}>Your devices</div>
          <div style={QUIET}>every device sends to one address</div>
        </div>
        <Arrow />
        <div style={BOX}>
          <code style={ADDRESS}>{address.address}</code>
          <div style={QUIET}>{`on ${heldBy}`}</div>
          <div style={QUIET}>{`forwards each device's ${SENDS[kind]}`}</div>
        </div>
        <Arrow />
        <ul style={MACHINES}>
          {[...held, ...needed]}
          <li style={{ ...BOX, ...NOT_HERE }}>
            <div>{`Another ${kind} machine`}</div>
            <div>{next}</div>
          </li>
        </ul>
        <Arrow />
        <div style={BOX}>New Relic</div>
      </div>
      {address.live && (
        <>
          <div style={COPY_ROW}>
            <code style={CODE_BOX}>{address.address}</code>
            <CopyButton text={address.address} label={`Copy the ${kind} address`} />
          </div>
          <p style={TIP}>{DNS_TIP}</p>
        </>
      )}
    </section>
  )
}
