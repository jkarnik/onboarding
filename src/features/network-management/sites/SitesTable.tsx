import type { CSSProperties } from 'react'
import type { SiteRow } from '../logic/topology'

const cellStyle: CSSProperties = {
  padding: '6px 10px', borderBottom: '1px solid var(--border)', textAlign: 'left', verticalAlign: 'top',
}

// The header stays in view while the rows scroll, so it needs a background of its own.
const headerStyle: CSSProperties = {
  ...cellStyle, position: 'sticky', top: 0, zIndex: 1, background: 'var(--panel-2)', color: 'var(--muted)',
  fontWeight: 600,
}

// A site name is one identifier, so a narrow window never breaks it across two lines.
const nameStyle: CSSProperties = { ...cellStyle, whiteSpace: 'nowrap' }

// Counts line up on their right edge.
const numberStyle: CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' }

// A site no rule could name and nobody has renamed yet.
function NameCell({ name }: { name: string | null }) {
  if (name === null) return <span style={{ color: 'var(--amber)' }}>Needs a name</span>
  return <>{name}</>
}

// The sites the topology job created. The list scrolls inside its own box, so the status strip
// above it stays in view however long the list is.
export function SitesTable({ rows }: { rows: SiteRow[] }) {
  return (
    <div
      role="region"
      aria-label="Sites list"
      tabIndex={0}
      style={{ maxHeight: 520, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}
    >
      <table
        aria-label="Sites"
        style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}
      >
        <thead>
          <tr>
            <th style={headerStyle}>Name</th>
            <th style={{ ...headerStyle, ...numberStyle }}>Devices</th>
            <th style={headerStyle}>Sources</th>
            <th style={headerStyle}>Last updated</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td style={nameStyle}><NameCell name={row.name} /></td>
              <td style={{ ...cellStyle, ...numberStyle }}>{row.devices.toLocaleString('en-US')}</td>
              <td style={cellStyle}>{row.sources}</td>
              <td style={cellStyle}>{row.lastUpdated}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
