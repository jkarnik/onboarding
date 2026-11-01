import type { ReactNode } from 'react'

const PATHS: Record<string, ReactNode> = {
  // Three sources feeding one agent: SNMP polling, NetFlow and syslog all arrive at the same box.
  'network-agent': (
    <>
      <circle cx="4" cy="5" r="1.3" />
      <circle cx="4" cy="12" r="1.3" />
      <circle cx="4" cy="19" r="1.3" />
      <path d="M5.2 5.8L10.5 11.2" />
      <path d="M5.3 12H10.5" />
      <path d="M5.2 18.2L10.5 12.8" />
      <rect x="10.5" y="7.5" width="10" height="9" rx="1.8" />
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
