const MONOSPACE = 'ui-monospace, SFMono-Regular, Menlo, monospace'

export function TextArea({
  label, value, onChange, placeholder, rows = 5, hint, error, monospace = false,
}: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string
  rows?: number; hint?: string; error?: string; monospace?: boolean
}) {
  return (
    <label style={{ display: 'block', marginBottom: 12 }}>
      <span style={{ display: 'block', fontSize: 13, color: 'var(--muted)', marginBottom: 4 }}>{label}</span>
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
          resize: 'vertical',
        }}
      />
      {hint && !error && <small style={{ color: 'var(--muted)' }}>{hint}</small>}
      {error && <small style={{ color: 'var(--red)' }}>{error}</small>}
    </label>
  )
}
