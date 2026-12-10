import type { CSSProperties, MouseEvent } from 'react'
import { Noted } from '../../../components/notes/Noted'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { clusterLine, removeCluster } from '../logic/clusterEdits'
import { clusterOverlaps, overlapMessage } from '../logic/clusters'
import { SETUP_NOTES } from '../notes/setupNotes'

// The 20px under the section is on a box outside the note, and not on the section, so that the note's
// card sits 8px under the section and the 20px comes after the card (as in FlowSyslogSection).
const SPACE: CSSProperties = { margin: '0 0 20px' }

const PANEL: CSSProperties = {
  padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

const LEAD: CSSProperties = { margin: '0 0 12px', color: 'var(--muted)', fontSize: 13 }

const LIST: CSSProperties = { listStyle: 'none', margin: '0 0 12px', padding: 0 }

const ROW: CSSProperties = {
  margin: '0 0 8px', padding: '8px 12px',
  border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The line on the left and its two buttons on the right. The buttons wrap under the line when there is
// no room for both, and a long line wraps inside its own space instead of widening the column.
const LINE: CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8,
}

const TEXT: CSSProperties = { flex: '1 1 240px', minWidth: 0, overflowWrap: 'anywhere' }

const OVERLAP: CSSProperties = { margin: '8px 0 0', color: 'var(--red)', fontSize: 13 }

// Step 2's clusters, advanced only: one line for each (clusterLine) with Edit and Remove, and under the
// later of two clusters that overlap, in red, what it overlaps; then Add cluster. Edit and Add cluster
// don't edit anything here: they ask step 2 to open the cluster screen (`onOpen`, with the cluster's id,
// or null for a new one), so step 2 can put the focus back on the button that opened it. Edit carries the
// cluster's id as `data-cluster-open`, and Add cluster carries `data-cluster-add` instead, a mark of its own
// (a cluster named "New" has the id `new`, so no value of `data-cluster-open` is safe for Add cluster).
// Button can't take a ref, so these marks are what step 2 and Remove find the buttons by.
// Remove takes the cluster out at once, as step 2's other lists do (a cluster that is
// removed after the first discovery is done is not brought back by Discard changes: logic/clusters.ts).
// The button that was pressed goes with the cluster, so the focus goes to Add cluster. The note about
// clusters is pinned round the whole section.
export function ClustersSection({ onOpen }: { onOpen: (clusterId: string | null) => void }) {
  const state = useNetworkAgent()
  const { clusters } = state.monitor
  const overlaps = clusterOverlaps(clusters)

  const remove = (event: MouseEvent<HTMLButtonElement>, id: string) => {
    const add = event.currentTarget.closest('section')?.querySelector<HTMLElement>('[data-cluster-add]')
    updateState((s) => removeCluster(s, id))
    add?.focus()
  }

  return (
    <div style={SPACE}>
      <Noted note={SETUP_NOTES.monitorClusters}>
        <section style={PANEL}>
          <h3 style={SUBHEADING}>Clusters (optional)</h3>
          <p style={LEAD}>
            Group the ranges of a site or a team. Each cluster is polled by the machines you set up for it.
          </p>
          {clusters.length > 0 && (
            <ul style={LIST}>
              {clusters.map((c) => {
                const overlap = overlaps.find((o) => o.clusterId === c.id)
                return (
                  <li key={c.id} style={ROW}>
                    <div style={LINE}>
                      <span style={TEXT}>{clusterLine(state, c)}</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Button variant="ghost" aria-label={`Edit ${c.name}`} data-cluster-open={c.id} onClick={() => onOpen(c.id)}>
                          Edit
                        </Button>
                        <Button variant="ghost" aria-label={`Remove ${c.name}`} onClick={(event) => remove(event, c.id)}>
                          Remove
                        </Button>
                      </div>
                    </div>
                    {overlap !== undefined && <p style={OVERLAP}>{overlapMessage(overlap)}</p>}
                  </li>
                )
              })}
            </ul>
          )}
          <Button variant="ghost" data-cluster-add onClick={() => onOpen(null)}>+ Add cluster</Button>
        </section>
      </Noted>
    </div>
  )
}
