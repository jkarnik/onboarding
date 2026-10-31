import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { deleteRule, nmStore, useNetworkManagement } from '../data/networkManagementStore'
import type { NmRule } from '../types'
import { RuleCard } from './RuleCard'
import { RuleModal } from './RuleModal'

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <div style={{ textAlign: 'center', padding: '80px 16px', color: 'var(--muted)' }}>
      <h2 style={{ color: 'var(--text)', marginBottom: 8 }}>No tagging rules yet</h2>
      <p style={{ maxWidth: 420, margin: '0 auto 20px' }}>
        Rules turn hostname parts into tags and add custom tags to devices and metrics, across every source.
      </p>
      <Button onClick={onAdd}>+ Add rule</Button>
    </div>
  )
}

export function TaggingRulesPage() {
  const { rules } = useNetworkManagement()
  // Null while the modal is closed; otherwise `editing` is the rule being edited, or absent when adding.
  const [modal, setModal] = useState<{ editing?: NmRule } | null>(null)

  const handleAdd = () => setModal({})
  const handleEdit = (rule: NmRule) => setModal({ editing: rule })
  const handleDelete = (rule: NmRule) => nmStore.update((s) => deleteRule(s, rule.id))

  return (
    <div>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Tagging rules</h1>
        {rules.length > 0 && <Button onClick={handleAdd}>+ Add rule</Button>}
      </header>
      <p style={{ margin: '0 0 6px' }}>
        One set of rules for devices from every source: Network Agent, Cisco Meraki and Juniper Mist.
        Rules tag existing devices and new ones from discovery or vendor sync.
      </p>
      <p style={{ color: 'var(--muted)', fontSize: 13, margin: '0 0 20px' }}>
        Tags inside an SNMP profile are edited in the Network Agent's profile editor.{' '}
        <Link to="/network-agent/profiles" style={{ color: 'var(--blue)', textDecoration: 'none' }}>
          Go to profiles
        </Link>
      </p>
      {rules.length === 0 ? (
        <EmptyState onAdd={handleAdd} />
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 10 }}>
          {rules.map((rule) => (
            <li key={rule.id}>
              <RuleCard rule={rule} onEdit={handleEdit} onDelete={handleDelete} />
            </li>
          ))}
        </ul>
      )}
      {/* The key makes the modal start over for each rule, so one rule's form is never saved onto another. */}
      {modal && (
        <RuleModal key={modal.editing?.id ?? 'new'} editing={modal.editing} onClose={() => setModal(null)} />
      )}
    </div>
  )
}
