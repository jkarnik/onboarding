interface Step { key: string; label: string; optional?: boolean }

// `reachedIndex` is the furthest step the user has got to. It lets steps they have already passed
// show as done while an earlier step is open. Leave it out and only the steps before the open
// one are done.
export function ProgressSteps({
  steps, activeIndex, reachedIndex = activeIndex, onStepClick,
}: {
  steps: Step[]; activeIndex: number; reachedIndex?: number; onStepClick?: (i: number) => void
}) {
  return (
    <ol style={{ display: 'flex', gap: 16, listStyle: 'none', padding: 0, margin: 0 }}>
      {steps.map((s, i) => {
        const active = i === activeIndex
        const done = !active && i < reachedIndex
        return (
          <li
            key={s.key}
            data-active={active}
            onClick={onStepClick ? () => onStepClick(i) : undefined}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              color: active ? 'var(--text)' : done ? 'var(--green)' : 'var(--muted)',
              cursor: onStepClick ? 'pointer' : 'default',
            }}
          >
            <span style={{
              width: 22, height: 22, borderRadius: '50%',
              border: `1px solid ${active ? 'var(--blue)' : 'var(--border)'}`,
              display: 'grid', placeItems: 'center', fontSize: 12,
            }}>{i + 1}</span>
            <span>{s.label}{s.optional ? ' (optional)' : ''}</span>
          </li>
        )
      })}
    </ol>
  )
}
