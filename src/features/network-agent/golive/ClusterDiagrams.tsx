import type { CSSProperties } from 'react'
import { Noted } from '../../../components/notes/Noted'
import type { Note } from '../../../components/notes/types'
import { useNetworkAgent } from '../data/networkAgentStore'
import { keepsKind } from '../logic/clusterPlan'
import { clustersInForce, possessive } from '../logic/clusters'
import type { DataKind } from '../logic/sizing'
import { clusterTrapAddress } from '../logic/trapAddresses'
import { RoutingDiagram, TrapAddress } from './RoutingDiagram'

// The diagrams of the clusters that keep flow or syslog on machines of their own, under the setup's:
// a row for each such cluster, in the order of step 2's list, with its flow and its syslog (the one it
// keeps, when it keeps one). The component works nothing out: which clusters are in force and which
// kinds each keeps are the logic's (clustersInForce, keepsKind), and each diagram is the cluster's
// RoutingDiagram. It draws nothing when no cluster keeps either kind. Step 6 shows it right after the
// setup's diagrams and its trap address, and the component brings its own spacing so another page can
// show it the same way.
// With `withTraps` (step 6 gives it) a cluster's row has its trap address under it once that is live: the
// cluster that keeps flow or syslog has an address of its own for its SNMP traps (clusterTrapAddress), in
// its range with its other addresses.
// With `note` (step 6 gives it) the rows are one block with the note, which is there only while a
// cluster keeps flow or syslog and so has diagrams to pin it to.

// The kinds a cluster may keep on machines of its own, flow first.
const KINDS: readonly DataKind[] = ['flow', 'syslog']

// The rows one under the other, 24 px below whatever comes before them, as far apart as the diagrams
// of the setup's row are from each other when they stand one under the other.
const ROWS: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 24, marginTop: 24 }

// A cluster's two diagrams in a row of columns counted by what fits (auto-fit), as step 6 lays out the
// setup's: each takes at least 442 px, so two of them and the 16 px between them make 900, the content
// width from which they stand side by side, and under it they stand one under the other. A kind the
// cluster doesn't keep leaves the other the whole row. The `min` keeps a column narrower than 442 px
// from overflowing.
const ROW: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 442px), 1fr))',
  gap: '24px 16px',
}

export function ClusterDiagrams({ withTraps = false, note }: { withTraps?: boolean; note?: Note }) {
  const state = useNetworkAgent()
  const keeping = clustersInForce(state).filter(
    (cluster) => KINDS.some((kind) => keepsKind(state, cluster, kind)),
  )
  if (keeping.length === 0) return null
  const rows = (
    <div style={ROWS}>
      {keeping.map(({ id, name }) => (
        <div key={id}>
          <div style={ROW}>
            {KINDS.map((kind) => <RoutingDiagram key={kind} kind={kind} clusterId={id} />)}
          </div>
          {withTraps && (
            <TrapAddress whose={possessive(name)} address={clusterTrapAddress(state, id)} />
          )}
        </div>
      ))}
    </div>
  )
  return note ? <Noted note={note}>{rows}</Noted> : rows
}
