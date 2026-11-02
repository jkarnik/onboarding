import type { CSSProperties } from 'react'

const LABEL_SHOWN: CSSProperties = { display: 'block', fontSize: 13, color: 'var(--muted)', marginBottom: 4 }

// A label that takes no room and shows nothing, but is still read out as the list's name. It hides
// the way TextArea's hidden label does. `clip` is written with commas: browsers take that and the
// space-separated form alike, and jsdom, which the tests run in, drops the second.
const LABEL_HIDDEN: CSSProperties = {
  position: 'absolute', width: 1, height: 1, overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap',
}

// `hideLabel` is for a list in a row of a table or a toolbar, where the column heading or the words
// around it already say what the list is for. It also drops the 12px that a field in a form leaves
// under it, which would only push the row apart.
export function Select({
  label, value, onChange, options, hideLabel = false,
}: {
  label: string; value: string; onChange: (v: string) => void
  options: { value: string; label: string }[]; hideLabel?: boolean
}) {
  return (
    <label style={{ display: 'block', marginBottom: hideLabel ? 0 : 12 }}>
      <span style={hideLabel ? LABEL_HIDDEN : LABEL_SHOWN}>{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: '100%', padding: '8px 10px', background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text)' }}
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}
