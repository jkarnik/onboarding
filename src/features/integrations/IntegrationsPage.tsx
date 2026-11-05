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
import { NetworkAgentRow } from './components/NetworkAgentRow'
import { NetworkAgentDeleteDialog } from './components/NetworkAgentDeleteDialog'
import { CATALOG, WIZARD_SUPPORTED_TYPES } from './data/fixtures'
import { SetupComingSoon } from './catalog/SetupComingSoon'
import { resetNetworkAgent, updateAccount, useNetworkAgent } from '../network-agent/data/networkAgentStore'
import { SETUP_STEPS, setupPath } from '../network-agent/logic/setup'
import { startNewSetup } from '../network-agent/logic/setups'
import { agentIntegration } from '../network-agent/logic/summary'

type View =
  | { mode: 'list' }
  | { mode: 'catalog' }
  | { mode: 'wizard'; type: string; editing?: Integration }
  | { mode: 'placeholder'; type: string }

export function IntegrationsPage() {
  const [items, setItems] = useState<Integration[]>(() => listIntegrations())
  const [view, setView] = useState<View>({ mode: 'list' })
  const [deleteTarget, setDeleteTarget] = useState<Integration | null>(null)
  const [deletingAgent, setDeletingAgent] = useState(false)
  // The Network Agent's setup as a row, or null while there is none. There is one per account. It is
  // worked out here once, from the saved setup, and handed to the row and to the delete dialog.
  const agent = agentIntegration(useNetworkAgent())
  const navigate = useNavigate()
  // The empty state is for a page with nothing at all: no integration and no Network Agent setup.
  const nothingListed = items.length === 0 && agent === null

  const reload = () => setItems(listIntegrations())
  const openCatalog = () => setView({ mode: 'catalog' })

  const selectFromCatalog = (type: string) => {
    if (type === 'network-agent') {
      // The Network Agent has its own area instead of a wizard here. As the Meraki and Mist tiles do,
      // this tile always starts a new setup: the account's first when it has none yet, otherwise
      // another one, which becomes the picked setup. It is saved before the router moves, because
      // a step of a setup that has not started sends the customer back to the Overview.
      updateAccount(startNewSetup)
      setView({ mode: 'list' })
      navigate(setupPath(SETUP_STEPS[0].key))
      return
    }
    setView(WIZARD_SUPPORTED_TYPES.has(type) ? { mode: 'wizard', type } : { mode: 'placeholder', type })
  }

  const confirmDelete = () => {
    if (deleteTarget) { removeIntegration(deleteTarget.id); setDeleteTarget(null); reload() }
  }

  // The mock's delete: the Network Agent goes back to empty, so its row goes and the catalog's tile
  // starts a fresh setup.
  const confirmDeleteAgent = () => { resetNetworkAgent(); setDeletingAgent(false) }

  return (
    <div>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <h1 style={{ margin: 0 }}>Integrations</h1>
        {!nothingListed && <Button onClick={openCatalog}>+ Add integration</Button>}
      </header>

      {view.mode !== 'wizard' && (nothingListed
        ? <EmptyState onBrowse={openCatalog} />
        : <IntegrationList
            leading={agent && <NetworkAgentRow agent={agent} onDelete={() => setDeletingAgent(true)} />}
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
      {deletingAgent && agent && (
        <NetworkAgentDeleteDialog
          name={agent.name}
          message={agent.deleteMessage}
          onCancel={() => setDeletingAgent(false)}
          onConfirm={confirmDeleteAgent}
        />
      )}
    </div>
  )
}
