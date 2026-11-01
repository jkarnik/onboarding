import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Integration } from './types'
import { listIntegrations, removeIntegration } from './data/integrationsStore'
import { IntegrationList } from './components/IntegrationList'
import { EmptyState } from './components/EmptyState'
import { Button } from '../../components/ui/Button'
import { CatalogModal } from './catalog/CatalogModal'
import { SetupWizard } from './wizard/SetupWizard'
import { DeleteDialog } from './components/DeleteDialog'
import { CATALOG, WIZARD_SUPPORTED_TYPES } from './data/fixtures'
import { SetupComingSoon } from './catalog/SetupComingSoon'

type View =
  | { mode: 'list' }
  | { mode: 'catalog' }
  | { mode: 'wizard'; type: string; editing?: Integration }
  | { mode: 'placeholder'; type: string }

export function IntegrationsPage() {
  const [items, setItems] = useState<Integration[]>(() => listIntegrations())
  const [view, setView] = useState<View>({ mode: 'list' })
  const [deleteTarget, setDeleteTarget] = useState<Integration | null>(null)
  const navigate = useNavigate()

  const reload = () => setItems(listIntegrations())
  const openCatalog = () => setView({ mode: 'catalog' })

  const selectFromCatalog = (type: string) => {
    if (type === 'network-agent') {
      // The Network Agent has its own area instead of a wizard here. Its overview offers to start
      // the setup, resumes one in progress, or shows the fleet once it is live.
      setView({ mode: 'list' })
      navigate('/network-agent')
      return
    }
    setView(WIZARD_SUPPORTED_TYPES.has(type) ? { mode: 'wizard', type } : { mode: 'placeholder', type })
  }

  const confirmDelete = () => {
    if (deleteTarget) { removeIntegration(deleteTarget.id); setDeleteTarget(null); reload() }
  }

  return (
    <div>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <h1 style={{ margin: 0 }}>Integrations</h1>
        {items.length > 0 && <Button onClick={openCatalog}>+ Add integration</Button>}
      </header>

      {view.mode !== 'wizard' && (items.length === 0
        ? <EmptyState onBrowse={openCatalog} />
        : <IntegrationList
            integrations={items}
            onEdit={(i) => setView({ mode: 'wizard', type: i.type, editing: i })}
            onDelete={(i) => setDeleteTarget(i)}
          />)}

      <CatalogModal
        open={view.mode === 'catalog'}
        onClose={() => setView({ mode: 'list' })}
        onSelect={selectFromCatalog}
      />
      {view.mode === 'wizard' && (
        <SetupWizard
          type={view.type}
          editing={view.editing}
          onClose={() => setView({ mode: 'list' })}
          onComplete={reload}
        />
      )}
      {view.mode === 'placeholder' && (
        <SetupComingSoon
          name={CATALOG.find((c) => c.type === view.type)?.name ?? view.type}
          onClose={() => setView({ mode: 'list' })}
        />
      )}

      {deleteTarget && (
        <DeleteDialog
          integration={deleteTarget}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  )
}
