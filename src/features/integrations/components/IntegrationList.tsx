import type { ReactNode } from 'react'
import type { Integration } from '../types'
import { IntegrationRow } from './IntegrationRow'

// `leading` is whatever comes before the integrations, such as the Network Agent's row, which is not
// an Integration but is listed with them.
export function IntegrationList({
  integrations, onEdit, onDelete, leading,
}: {
  integrations: Integration[]; onEdit: (i: Integration) => void; onDelete: (i: Integration) => void
  leading?: ReactNode
}) {
  return (
    <div style={{ background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
      {leading}
      {integrations.map((i) => (
        <IntegrationRow key={i.id} integration={i} onEdit={onEdit} onDelete={onDelete} />
      ))}
    </div>
  )
}
