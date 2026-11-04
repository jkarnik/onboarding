import { useId } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { listenersInForce } from '../logic/discovery'
import { placement } from '../logic/machines'
import type { MachinePlan } from '../logic/machines'
import {
  FAILOVER_TEXT, FAILOVER_TITLE, machineLoadText, machineSizeText, machineTitle,
} from '../logic/planText'

// Step 6's machine cards: a card for each machine of the plan, in the order of the plan. A machine
// that has joined shows its name, its size, what it runs, and a bar for how full the plan makes it.
// A machine the customer still has to add is a dashed card that says what it needs and what it will
// run, with no bar, because nothing runs on it yet. While the plan recommends one more machine than
// it needs, a last dashed card explains the extra machine for failover. The cards keep nothing of
// their own and work nothing out. The machines, their loads and every word come from the saved demo
// through the logic, so the cards follow a machine that joins, and a new polling interval or
// metrics from step 4, which re-size the plan.

// The cards sit in a row that wraps. Each asks for 210 px and takes its share of what is left, up
// to 300 px. So four cards fit side by side on a laptop, and a fifth drops to a second row
// without stretching across it.
const ROW: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 12 }

// The border is set in its three parts, so a dashed card changes only the style of it.
const CARD: CSSProperties = {
  flex: '1 1 210px', maxWidth: 300, padding: '12px 14px',
  background: 'var(--panel)', borderRadius: 'var(--radius)',
  borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--border)',
}

// A machine that has not joined yet, and the failover machine, are not there: a dashed border and
// no fill.
const NOT_THERE: CSSProperties = { background: 'transparent', borderStyle: 'dashed' }

// A heading comes with margins of its own in the browser, and the card wants none.
const TITLE: CSSProperties = { margin: 0, fontSize: 14, fontWeight: 600 }

// What the machine runs.
const RUNS: CSSProperties = { marginTop: 6, fontSize: 13 }

// The quiet lines: the size of a machine, and the reason for the failover one.
const QUIET: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }

// The bar and its percent, side by side. The bar takes the room the percent leaves.
const BAR_ROW: CSSProperties = { marginTop: 10, display: 'flex', alignItems: 'center', gap: 8 }

const TRACK: CSSProperties = {
  flex: 1, height: 10, overflow: 'hidden',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 999,
}

// The fill's width eases when the plan changes, so the bar glides instead of jumping.
const FILL: CSSProperties = { height: '100%', background: 'var(--blue)', transition: 'width 0.4s' }

// Every digit the same width, so a percent that changes does not shift the bar beside it.
const PERCENT: CSSProperties = {
  minWidth: 36, textAlign: 'right', fontSize: 13, fontVariantNumeric: 'tabular-nums',
}

// How full the plan makes a machine, as a bar with its percent written beside it. The fill follows
// the whole percent that the plan works out for the machine, which is also what a screen reader is
// told. The track clips a fill that goes past the end.
function LoadBar({ percent }: { percent: number }) {
  return (
    <div style={BAR_ROW}>
      <div
        role="meter"
        aria-label="Planned load"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        style={TRACK}
      >
        <div style={{ ...FILL, width: `${percent}%` }} />
      </div>
      <span style={PERCENT}>{percent}%</span>
    </div>
  )
}

// A card: a region named by its title. The title is an h4, one level under step 6's "Machines"
// heading (an h3), so moving by heading lands on every machine. The region is named by pointing at
// that heading, so the words are on the page once and a screen reader says them once. A card for
// something that is not there yet is dashed.
function Card({ title, dashed, children }: { title: string; dashed: boolean; children: ReactNode }) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} style={dashed ? { ...CARD, ...NOT_THERE } : CARD}>
      <h4 id={titleId} style={TITLE}>{title}</h4>
      {children}
    </section>
  )
}

// One machine of the plan. One that has joined shows its size and a bar for its planned load. One
// the customer still has to add is dashed and has no bar, and its title already says the size it
// needs, so the size is not said again. What the machine runs comes from the caller, which has the
// saved demo that the words for it are worked out from.
function MachineCard({ machine, runs }: { machine: Readonly<MachinePlan>; runs: string }) {
  return (
    <Card title={machineTitle(machine)} dashed={!machine.joined}>
      {machine.joined && <div style={QUIET}>{machineSizeText(machine)}</div>}
      <div style={RUNS}>{runs}</div>
      {machine.joined && <LoadBar percent={machine.loadPercent} />}
    </Card>
  )
}

// The extra machine the plan recommends beyond the ones it needs, and why. It is not a machine
// yet, so it is dashed and has no bar.
function FailoverCard() {
  return (
    <Card title={FAILOVER_TITLE} dashed>
      <p style={QUIET}>{FAILOVER_TEXT}</p>
    </Card>
  )
}

// The cards of the plan's machines in a row that wraps: the machines that have joined, then the
// ones still needed, then the failover card while the plan recommends one more machine.
export function MachineCards() {
  const state = useNetworkAgent()
  const { machines, recommendFailover } = placement(state)
  const inForce = listenersInForce(state)

  return (
    <div style={ROW}>
      {machines.map((machine) => (
        <MachineCard key={machine.name} machine={machine} runs={machineLoadText(machine, inForce)} />
      ))}
      {recommendFailover && <FailoverCard />}
    </div>
  )
}
