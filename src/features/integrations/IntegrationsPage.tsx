import { useState } from 'react'
import type { Integration } from './types'
import { listIntegrations, removeIntegration } from './data/integrationsStore'
import { IntegrationList } from './components/IntegrationList'
import { EmptyState } from './components/EmptyState'
import { Button } from '../../components/ui/Button'
import { CatalogModal } from './catalog/CatalogModal'
import { SetupWizard } from './wizard/SetupWizard'
import { DeleteDialog } from './components/DeleteDialog'
import { NetworkAgentRow } from './components/NetworkAgentRow'
import { NetworkAgentDeleteDialog } from './components/NetworkAgentDeleteDialog'
import { CATALOG, WIZARD_SUPPORTED_TYPES } from './data/fixtures'
import { SetupComingSoon } from './catalog/SetupComingSoon'
import { updateAccount, useNetworkAgentAccount } from '../network-agent/data/networkAgentStore'
import { deleteSetup } from '../network-agent/logic/setups'
import { agentIntegrations } from '../network-agent/logic/summary'
import { useAddSetup } from '../network-agent/useAddSetup'

type View =
  | { mode: 'list' }
  | { mode: 'catalog' }
  | { mode: 'wizard'; type: string; editing?: Integration }
  | { mode: 'placeholder'; type: string }

export function IntegrationsPage() {
  const [items, setItems] = useState<Integration[]>(() => listIntegrations())
  const [view, setView] = useState<View>({ mode: 'list' })
  const [deleteTarget, setDeleteTarget] = useState<Integration | null>(null)
  // The id of the Network Agent setup whose Delete is being confirmed, or null.
  const [deletingId, setDeletingId] = useState<string | null>(null)
  // The Network Agent's setups as rows, one each, none while the account has not started. They are
  // worked out here once, from the saved account, and handed to the rows and to the delete dialog.
  // The account is read, not the picked setup, because every row follows its own setup.
  const agents = agentIntegrations(useNetworkAgentAccount())
  const deleting = agents.find(({ setupId }) => setupId === deletingId)
  const addSetup = useAddSetup()
  // The empty state is for a page with nothing at all: no integration and no Network Agent setup.
  const nothingListed = items.length === 0 && agents.length === 0

  const reload = () => setItems(listIntegrations())
  const openCatalog = () => setView({ mode: 'catalog' })

  const selectFromCatalog = (type: string) => {
    if (type === 'network-agent') {
      // The Network Agent has its own area instead of a wizard here. As the Meraki and Mist tiles do,
      // this tile always starts a new setup, as the picker's Add a setup does (useAddSetup): the
      // account's first when it has none yet, otherwise another one, which becomes the picked setup.
      setView({ mode: 'list' })
      addSetup()
      return
    }
    setView(WIZARD_SUPPORTED_TYPES.has(type) ? { mode: 'wizard', type } : { mode: 'placeholder', type })
  }

  const confirmDelete = () => {
    if (deleteTarget) { removeIntegration(deleteTarget.id); setDeleteTarget(null); reload() }
  }

  // The mock's delete: only that setup goes, so its row goes, and the account picks another setup if
  // it was the picked one. Deleting the last one leaves the Network Agent empty, so the catalog's
  // tile starts a fresh setup (deleteSetup).
  const confirmDeleteAgent = () => {
    if (deleting) updateAccount((a) => deleteSetup(a, deleting.setupId))
    setDeletingId(null)
  }

  return (
    <div>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <h1 style={{ margin: 0 }}>Integrations</h1>
        {!nothingListed && <Button onClick={openCatalog}>+ Add integration</Button>}
      </header>

      {view.mode !== 'wizard' && (nothingListed
        ? <EmptyState onBrowse={openCatalog} />
        : <IntegrationList
            leading={agents.map((agent) => (
              <NetworkAgentRow key={agent.setupId} agent={agent} onDelete={() => setDeletingId(agent.setupId)} />
            ))}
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
      {deleting && (
        <NetworkAgentDeleteDialog
          name={deleting.name}
          message={deleting.deleteMessage}
          onCancel={() => setDeletingId(null)}
          onConfirm={confirmDeleteAgent}
        />
      )}
    </div>
  )
}
