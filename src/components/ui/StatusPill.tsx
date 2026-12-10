import type { ReactNode } from 'react'

const MAP = {
  connected: { label: 'Connected', color: 'var(--green)' },
  syncing: { label: 'Syncing', color: 'var(--muted)' },
  error: { label: 'Error', color: 'var(--red)' },
} as const

// `label` puts other words in the pill, such as "Setting up · step 3 of 6", and the status still
// picks the colour. A label of marked-up words, such as a machine's name that must not wrap, goes in a
// span of its own: the pill is a row, and its words would otherwise stand as separate boxes in it.
export function StatusPill({ status, label }: { status: keyof typeof MAP; label?: ReactNode }) {
  const { label: statusLabel, color } = MAP[status]
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      fontSize: 12, color,
    }}>
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />
      {label === undefined ? statusLabel : typeof label === 'string' ? label : <span>{label}</span>}
    </span>
  )
}
