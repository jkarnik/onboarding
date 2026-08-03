import type { ReactNode } from 'react'

const PATHS: Record<string, ReactNode> = {
  'snmp-metrics': (
    <>
      <path d="M3 3v18h18" />
      <path d="M7 16l4-6 3 4 5-8" />
    </>
  ),
  'netflow-logs': (
    <>
      <path d="M4 7h11a4 4 0 0 1 4 4v0a4 4 0 0 1-4 4H9" />
      <polyline points="12 4 4 7 12 10" />
      <polyline points="12 18 20 15 12 12" />
    </>
  ),
  syslogs: (
    <>
      <line x1="4" y1="6" x2="20" y2="6" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <line x1="4" y1="18" x2="14" y2="18" />
    </>
  ),
}

export function ProtocolIcon({ type, size = 28 }: { type: string; size?: number }) {
  const body = PATHS[type]
  if (!body) return null
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden style={{ color: 'var(--muted)', flexShrink: 0 }}
    >
      {body}
    </svg>
  )
}
