import type { CSSProperties } from 'react'

const MONOSPACE = 'ui-monospace, SFMono-Regular, Menlo, monospace'

const LABEL_SHOWN: CSSProperties = { display: 'block', fontSize: 13, color: 'var(--muted)', marginBottom: 4 }

// A label that takes no room and shows nothing, but is still read out as the box's name. `clip` is
// written with commas: browsers take that and the space-separated form alike, and jsdom, which the
// tests run in, drops the second.
const LABEL_HIDDEN: CSSProperties = {
  position: 'absolute', width: 1, height: 1, overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap',
}

// `hideLabel` is for a box that sits right under a heading that already says the same thing.
export function TextArea({
  label, value, onChange, placeholder, rows = 5, hint, error, monospace = false, hideLabel = false,
}: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string
  rows?: number; hint?: string; error?: string; monospace?: boolean; hideLabel?: boolean
}) {
  return (
    <label style={{ display: 'block', marginBottom: 12 }}>
      <span style={hideLabel ? LABEL_HIDDEN : LABEL_SHOWN}>{label}</span>
      <textarea
        value={value}
        rows={rows}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: '100%', padding: '8px 10px', background: 'var(--panel-2)',
          border: `1px solid ${error ? 'var(--red)' : 'var(--border)'}`,
          borderRadius: 'var(--radius)', color: 'var(--text)',
          // theme.css makes input and select inherit the page font but not textarea, whose browser
          // default is a monospace face. Inherit here so the plain box looks like TextField.
          font: 'inherit',
          fontFamily: monospace ? MONOSPACE : 'inherit',
          // Inherited, a monospace box would render at the page's 16 px, larger than the 13-14 px text
          // around it. It comes after `font`, which sets the size too, so that the 14 px is the one
          // that applies.
          fontSize: monospace ? 14 : 'inherit',
          resize: 'vertical',
        }}
      />
      {hint && !error && <small style={{ color: 'var(--muted)' }}>{hint}</small>}
      {error && <small style={{ color: 'var(--red)' }}>{error}</small>}
    </label>
  )
}
