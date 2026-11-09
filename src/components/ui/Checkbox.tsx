import { useEffect, useRef } from 'react'

// `label` is written beside the box. A box with no visible label, such as one in a table row,
// takes `ariaLabel` instead, so a screen reader still hears what it is for. Words elsewhere on the
// page that say more about the box, such as what turning it on does, are tied to it by their `id`,
// which `ariaDescribedBy` takes, so a screen reader reads them after its name.
//
// `disabled` turns the box off: it still shows whether it is checked, but it can't be changed.
export function Checkbox({
  checked, indeterminate, onChange, label, ariaLabel, ariaDescribedBy, disabled,
}: {
  checked: boolean; indeterminate?: boolean; onChange: (c: boolean) => void
  label?: string; ariaLabel?: string; ariaDescribedBy?: string; disabled?: boolean
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminate && !checked }, [indeterminate, checked])
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <input
        ref={ref}
        type="checkbox"
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label && <span>{label}</span>}
    </label>
  )
}
