import type { CSSProperties } from 'react'
import type { Integration } from '../types'
import { StatusPill } from '../../../components/ui/StatusPill'
import { Button } from '../../../components/ui/Button'
import { VendorIcon } from './VendorIcon'

// One layout for every row of the Integrations page, the Network Agent's too, so their columns line
// up down the list. Each row is its own grid, so no column may be sized by what is in its row: the
// status pill, last updated and buttons have fixed widths (the pill's fits "Setting up · step 3 of
// 6" and the buttons' fit the Network Agent's Resume, Edit and Delete together), and the name and
// summary share what is left. The summary gets at least the 156px that its longest text needs to
// fit on two lines, so at narrow widths it is the name that gives way.
export const ROW_STYLE: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) 152px minmax(156px, 1fr) 72px 248px',
  alignItems: 'center', gap: 12, padding: 14,
  borderBottom: '1px solid var(--border)',
}

// The pill stays on one line, whatever its label. As a flex box the cell is only as tall as the pill.
export const PILL_CELL: CSSProperties = { display: 'flex', whiteSpace: 'nowrap' }

// The buttons sit at the right end of their column, so Edit and Delete line up from row to row
// whether or not Resume is beside them.
export const ACTIONS_CELL: CSSProperties = { display: 'flex', gap: 8, justifyContent: 'flex-end' }

export function IntegrationRow({
  integration, onEdit, onDelete,
}: { integration: Integration; onEdit: (i: Integration) => void; onDelete: (i: Integration) => void }) {
  return (
    <div style={ROW_STYLE}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
        <VendorIcon type={integration.type} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{integration.name}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{integration.type}</div>
        </div>
      </div>
      <div style={PILL_CELL}><StatusPill status={integration.status} /></div>
      <div style={{ color: 'var(--muted)', fontSize: 13 }}>{integration.scopeSummary}</div>
      <div style={{ color: 'var(--muted)', fontSize: 13 }}>2 min ago</div>
      <div style={ACTIONS_CELL}>
        <Button variant="ghost" onClick={() => onEdit(integration)} aria-label={`Edit ${integration.name}`}>Edit</Button>
        <Button variant="ghost" onClick={() => onDelete(integration)} aria-label={`Delete ${integration.name}`}>Delete</Button>
      </div>
    </div>
  )
}
