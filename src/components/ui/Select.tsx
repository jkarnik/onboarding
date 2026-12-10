import type { CSSProperties } from 'react'
import { VISUALLY_HIDDEN } from './visuallyHidden'

const LABEL_SHOWN: CSSProperties = { display: 'block', fontSize: 13, color: 'var(--muted)', marginBottom: 4 }

// `hideLabel` is for a list in a row of a table or a toolbar, where the column heading or the words
// around it already say what the list is for. The label then takes no room and shows nothing, but is
// still read out as the list's name. It also drops the 12px that a field in a form leaves under it,
// which would only push the row apart. The label is `position: relative` whether or not it is
// hidden, so that the hidden words, which are placed absolutely, stay inside it.
//
// `disabled` turns the list off: it still shows its value, but it can't be opened or changed.
//
// Words elsewhere on the page that say more about the list, such as why it can't be turned off, are tied
// to it by their `id`, which `ariaDescribedBy` takes, as the Checkbox's does, so a screen reader reads
// them after its name.
//
// `title` is the tooltip of the list, for a list that is given less room than its longest option and
// cuts the value it shows: the browser draws the cut value with an ellipsis, and the title says the
// whole of it.
export function Select({
  label, value, onChange, options, hideLabel = false, disabled = false, ariaDescribedBy, title,
}: {
  label: string; value: string; onChange: (v: string) => void
  options: { value: string; label: string }[]; hideLabel?: boolean; disabled?: boolean
  ariaDescribedBy?: string; title?: string
}) {
  return (
    <label style={{ display: 'block', position: 'relative', marginBottom: hideLabel ? 0 : 12 }}>
      <span style={hideLabel ? VISUALLY_HIDDEN : LABEL_SHOWN}>{label}</span>
      <select
        value={value}
        disabled={disabled}
        aria-describedby={ariaDescribedBy}
        title={title}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: '100%', textOverflow: 'ellipsis', padding: '8px 10px', background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text)' }}
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}
