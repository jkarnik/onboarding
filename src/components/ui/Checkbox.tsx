import { useEffect, useRef } from 'react'

// `label` is written beside the box. A box with no visible label, such as one in a table row,
// takes `ariaLabel` instead, so a screen reader still hears what it is for.
export function Checkbox({
  checked, indeterminate, onChange, label, ariaLabel,
}: {
  checked: boolean; indeterminate?: boolean; onChange: (c: boolean) => void
  label?: string; ariaLabel?: string
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminate && !checked }, [indeterminate, checked])
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <input
        ref={ref}
        type="checkbox"
        aria-label={ariaLabel}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label && <span>{label}</span>}
    </label>
  )
}
