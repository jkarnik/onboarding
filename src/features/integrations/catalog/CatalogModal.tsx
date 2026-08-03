import { CATALOG, PANEL_LABELS } from '../data/fixtures'
import type { CatalogEntry } from '../types'
import { CatalogCard } from './CatalogCard'
import { Modal } from '../../../components/ui/Modal'

const PANEL_ORDER: CatalogEntry['panel'][] = ['vendor', 'agent', 'cloudflow']

export function CatalogModal({
  open, onClose, onSelect,
}: { open: boolean; onClose: () => void; onSelect: (type: string) => void }) {
  return (
    <Modal open={open} title="Add an integration" onClose={onClose} width="min(920px, 92vw)">
      {PANEL_ORDER.map((panel) => {
        const entries = CATALOG.filter((entry) => entry.panel === panel)
        return (
          <section key={panel} style={{ marginBottom: 24 }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--muted)' }}>
              {PANEL_LABELS[panel]}
            </h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              {entries.map((entry) => (
                <CatalogCard key={entry.type} entry={entry} onSelect={onSelect} />
              ))}
            </div>
          </section>
        )
      })}
    </Modal>
  )
}
