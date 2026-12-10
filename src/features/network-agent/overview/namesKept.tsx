import type { CSSProperties, ReactNode } from 'react'

// A machine's name in a span that does not wrap, so a name is never broken at a hyphen ("nyc-" and
// "netagent-19" on two lines).
const NAME: CSSProperties = { whiteSpace: 'nowrap' }

// The text with each of these machines in such a span. The text is the logic's, unchanged. The longest
// names are matched first, so a name that starts another is not cut short.
export function namesKept(text: string, machines: string[]): ReactNode {
  if (machines.length === 0) return text
  const escaped = [...machines].sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return text.split(new RegExp(`(${escaped.join('|')})`)).map((part, i) =>
    i % 2 === 1 ? <span key={i} style={NAME}>{part}</span> : part,
  )
}
