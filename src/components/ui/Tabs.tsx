import { useRef } from 'react'
import type { KeyboardEvent } from 'react'

interface Tab { id: string; label: string }

// A row of tabs, controlled by the caller: `active` is the open tab's id and `onChange` hears the id
// of the one picked, by click or by the Left and Right arrows (which wrap round the row). Only the
// open tab is a stop for the Tab key; the arrows move between the rest. If `active` is none of the
// tabs, none is open and the first is the stop, so the row can still be reached by keyboard. The
// row has a line along its foot and a 16px margin under that, so the panel starts clear of it. The
// caller renders the open panel itself: role="tabpanel", id "panel-<id>" and aria-labelledby
// "tab-<id>".
export function Tabs({
  label, tabs, active, onChange,
}: { label: string; tabs: Tab[]; active: string; onChange: (id: string) => void }) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const stop = tabs.some((t) => t.id === active) ? active : tabs[0]?.id

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, from: number) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    // A held modifier isn't ours: Alt+Left is the browser's Back.
    if (step === 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    const to = (from + step + tabs.length) % tabs.length
    buttons.current[to]?.focus()
    onChange(tabs[to].id)
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border)', marginBottom: 16 }}
    >
      {tabs.map((t, i) => {
        const selected = t.id === active
        return (
          <button
            key={t.id}
            ref={(el) => { buttons.current[i] = el }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={selected}
            aria-controls={`panel-${t.id}`}
            tabIndex={t.id === stop ? 0 : -1}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            style={{
              background: 'none', border: 'none',
              // The open tab's line sits over the row's own line, hence the -1 margin.
              borderBottom: `2px solid ${selected ? 'var(--blue)' : 'transparent'}`,
              color: selected ? 'var(--text)' : 'var(--muted)',
              padding: '8px 14px', marginBottom: -1,
            }}
          >
            {t.label}
          </button>
        )
      })}
    </div>
  )
}
