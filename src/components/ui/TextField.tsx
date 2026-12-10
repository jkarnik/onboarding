import type { CSSProperties } from 'react'
import { VISUALLY_HIDDEN } from './visuallyHidden'

const LABEL_SHOWN: CSSProperties = { display: 'block', fontSize: 13, color: 'var(--muted)', marginBottom: 4 }

// `hideLabel` is for a box that sits right under a heading that already says the same thing, as
// TextArea's is. The label then takes no room and shows nothing, but is still read out as the box's name.
// The label is `position: relative` whether or not it is hidden, so that the hidden words, which are
// placed absolutely, stay inside it.
export function TextField({
  label, value, onChange, placeholder, type = 'text', error, hint, hideLabel = false,
}: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string
  error?: string; hint?: string; hideLabel?: boolean
}) {
  return (
    <label style={{ display: 'block', position: 'relative', marginBottom: 12 }}>
      <span style={hideLabel ? VISUALLY_HIDDEN : LABEL_SHOWN}>{label}</span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: '100%', padding: '8px 10px', background: 'var(--panel-2)',
          border: `1px solid ${error ? 'var(--red)' : 'var(--border)'}`,
          borderRadius: 'var(--radius)', color: 'var(--text)',
        }}
      />
      {hint && !error && <small style={{ color: 'var(--muted)' }}>{hint}</small>}
      {error && <small style={{ color: 'var(--red)' }}>{error}</small>}
    </label>
  )
}
