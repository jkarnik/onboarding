import type { CSSProperties, ReactElement } from 'react'
import { Noted } from '../../../components/notes/Noted'
import type { Note } from '../../../components/notes/types'
import { CopyButton } from '../../../components/ui/CopyButton'
import { useNetworkAgent } from '../data/networkAgentStore'
import { keepsKind } from '../logic/clusterPlan'
import { clustersInForce, possessive } from '../logic/clusters'
import { MOST_DRAWN, routing } from '../logic/routing'
import type { AddressInfo, RoutedMachine } from '../logic/routing'
import { NO_VOLUME } from '../logic/sizing'
import type { DataKind } from '../logic/sizing'
import { countOf } from '../logic/targets'
import type { Cluster, NetworkAgentState } from '../types'

// Step 6's diagram of one kind of data: each device sends it to one of the kind's machines, at the
// address of the slot that machine holds, and the machines send it on to New Relic. No machine
// forwards to another. Under the picture the addresses are listed, to copy. The component works
// nothing out. The load, each machine's address and share, the span of the addresses, the one line
// for many machines together, how many machines are still missing and the volume at which one more
// would join all come from the saved demo through the logic (routing, logic/routing.ts), so the
// picture follows a machine that joins without being drawn again. A kind that is off draws nothing.
// With a cluster's id it is the cluster's diagram, of the machines it keeps the kind on, drawn the
// same way: it is named for the cluster, its devices are the cluster's, and nothing is drawn for a
// kind the cluster doesn't keep. The setup's own diagram, while a cluster keeps the kind, is for the
// devices in no cluster, which its first box says.

// What the lists of a kind are named for: "Flow machines", "Flow addresses".
const KIND_NAME: Record<DataKind, string> = { flow: 'Flow', syslog: 'Syslog' }

const LEAD_TEXT =
  'Point each device at one of these addresses. Spread the devices so no machine gets more than it can take.'

const DNS_TIP =
  'Tip: give each address a DNS name or a virtual IP, so devices never need re-pointing.'

// Addresses are easier to read, and to read out, in a fixed-width face.
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace'

// The diagram is one element, so a note can pin on it. It may share a row with the other kind, and
// then it is only half the page's content wide, so it must be able to shrink (minWidth).
const ROOT: CSSProperties = { minWidth: 0 }

const TITLE: CSSProperties = { margin: '0 0 8px', fontSize: 14, fontWeight: 600 }

// The boxes with an arrow between each, one under the other. On one line they need more room than
// a column has when the two kinds share a row (from 900 px of content, with the notes taking room
// beside it). A row that wraps strands its arrows at the ends of its lines, so the boxes stand in a
// column that is as wide as the diagram, with the arrows pointing down.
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

// An address in the box of its machine, or the span of the machines' addresses in the group's.
const ADDRESS: CSSProperties = { display: 'block', fontFamily: MONO, fontWeight: 600 }

// The addresses under the picture, one under the other. They are outside the diagram's ROW, so the
// size is set here to match the address, the lead and the tip around them.
const ADDRESSES: CSSProperties = {
  listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6,
  fontSize: 13,
}

// One address: the address, the machine and, while it is live, Copy, in a row that wraps to fit the
// 442 px a diagram can be as narrow as. The address does not wrap, so it is never cut in two.
const ADDRESS_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8,
}

const CODE_BOX: CSSProperties = {
  padding: '8px 12px', fontFamily: MONO, fontSize: 13, whiteSpace: 'nowrap',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const LEAD: CSSProperties = { margin: '12px 0 8px', fontSize: 13 }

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

// One slot of the kind's plan. The machine that holds it runs one container and takes its share,
// and its box says the address it receives at. A slot the plan needs now that no machine holds yet
// is dashed and says so, with no share and no address, because it takes none of the load until its
// machine is in. Either way it is this box, so the machine that joins takes the box where it
// stands.
function SlotBox({ kind, machine }: { kind: DataKind; machine: RoutedMachine | null }) {
  if (machine === null) return <li style={{ ...BOX, ...NOT_HERE }}>{neededText(kind, 1)}</li>
  return (
    <li style={BOX}>
      <div>{`${machine.name} · 1 container · ${aboutShare(machine.share)}`}</div>
      <code style={ADDRESS}>{machine.address.address}</code>
    </li>
  )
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

// The addresses under the picture, one item for each machine that holds a slot, in slot order: the
// address, the machine it is on and, while that machine is connected, Copy. A machine that is down
// keeps its address, which says it is offline and has nothing to copy until the machine is back.
// Copy names the address it copies ("Copy 10.20.0.31"), because step 6 has one for each address,
// the other kind's and the command's.
function AddressList({ kind, machines }: { kind: DataKind; machines: RoutedMachine[] }) {
  return (
    <ul aria-label={`${KIND_NAME[kind]} addresses`} style={ADDRESSES}>
      {machines.map(({ name, address }) => (
        <li key={address.slot} style={ADDRESS_ROW}>
          <code style={CODE_BOX}>{address.address}</code>
          <span>{`on ${name}${address.live ? '' : ' · offline'}`}</span>
          {address.live && <CopyButton text={address.address} label={`Copy ${address.ip}`} />}
        </li>
      ))}
    </ul>
  )
}

// What the first box calls the devices that send to the diagram's machines: the cluster's, the
// setup's own, or, while a cluster keeps the kind, the setup's other devices, the ones in no cluster.
function devicesText(s: NetworkAgentState, kind: DataKind, cluster: Cluster | undefined): string {
  if (cluster !== undefined) return `${possessive(cluster.name)} devices`
  return clustersInForce(s).some((c) => keepsKind(s, c, kind)) ? 'Your other devices' : 'Your devices'
}

// The diagram of one kind of data, and under it, once a machine holds a slot, the lead and the
// addresses with Copy, and once any of them is connected the tip. That is when the kind starts to
// be received, so it is when devices can be pointed at it. The machines that hold the kind's slots
// are one box when the plan has many, over the span of their addresses, and otherwise a box each,
// at its own address. The machines the plan needs now that have not joined follow, dashed
// (neededBoxes): one box that counts them when the plan has many, and otherwise a box each. The
// last box is the machine that would join only if volume grew. A box keeps its key while the plan
// fills, so a machine that joins fills its slot's box in place, and a count goes down in its box.
export function RoutingDiagram({ kind, clusterId }: { kind: DataKind; clusterId?: string }) {
  const state = useNetworkAgent()
  const drawn = routing(state, kind, clusterId ?? null)
  if (drawn === null) return null
  const { total, machines, span, group, missing, next } = drawn
  const cluster = clustersInForce(state).find(({ id }) => id === clusterId)
  const whose = cluster === undefined ? '' : `${possessive(cluster.name)} `
  const held = group === null
    ? machines.map((machine, slot) => <SlotBox key={slot} kind={kind} machine={machine} />)
    : [(
      <li key="group" style={BOX}>
        <div>{group}</div>
        {span !== null && <code style={ADDRESS}>{span}</code>}
      </li>
    )]
  const needed = neededBoxes(kind, machines.length, missing)

  return (
    <section aria-label={`How ${whose}${kind} reaches New Relic`} style={ROOT}>
      <p style={TITLE}>{`How ${whose}${kind} reaches New Relic · ${total}`}</p>
      <div style={ROW}>
        <div style={BOX}>
          <div style={BOLD}>{devicesText(state, kind, cluster)}</div>
          <div style={QUIET}>{`each device sends to one ${kind} machine's address`}</div>
        </div>
        <Arrow />
        <ul aria-label={`${KIND_NAME[kind]} machines`} style={MACHINES}>
          {[...held, ...needed]}
          <li style={{ ...BOX, ...NOT_HERE }}>
            <div>{`Another ${kind} machine`}</div>
            <div>{next}</div>
          </li>
        </ul>
        <Arrow />
        <div style={BOX}>New Relic</div>
      </div>
      {machines.length > 0 && (
        <>
          <p style={LEAD}>{LEAD_TEXT}</p>
          <AddressList kind={kind} machines={machines} />
        </>
      )}
      {machines.some(({ address }) => address.live) && <p style={TIP}>{DNS_TIP}</p>}
    </section>
  )
}

// The two notes of a trap address: one on its block and one on the row that gives the address.
export interface TrapNotes {
  block: Note
  row: Note
}

// Where devices send their SNMP traps: the setup's address or a cluster's that keeps flow or syslog on
// machines of its own, drawn as the diagrams draw an address (the address, the SNMP polling machine that
// holds it and Copy) with the same DNS-name tip. `whose` says whose traps these are: "your devices'" for
// the setup's, and the cluster's name with its 's for a cluster's, as in "Point your devices' SNMP traps
// here (UDP 162)". Nothing is drawn until the address is live: traps are received once the machine that
// holds the address is connected, and a null address, or one with no holder, has nothing to point at.
// With `notes` (step 6 gives them to the setup's) the block has the first note and its address row the
// second; with none, no note is pinned and nothing else changes. The notes are pinned here, and not round
// the component, because the block is not there until its address is live.
export function TrapAddress({ whose, address, notes }: {
  whose: string; address: AddressInfo | null; notes?: TrapNotes
}) {
  if (address === null || address.holder === null || !address.live) return null
  const title = `Point ${whose} SNMP traps here (UDP ${address.port})`
  const row = (
    <div style={ADDRESS_ROW}>
      <code style={CODE_BOX}>{address.address}</code>
      <span>{`on ${address.holder}`}</span>
      <CopyButton text={address.address} label={`Copy ${address.ip}`} />
    </div>
  )
  const block = (
    <section aria-label={title} style={{ ...ROOT, marginTop: 24 }}>
      <p style={TITLE}>{title}</p>
      {notes ? <Noted note={notes.row}>{row}</Noted> : row}
      <p style={TIP}>{DNS_TIP}</p>
    </section>
  )
  return notes ? <Noted note={notes.block}>{block}</Noted> : block
}
