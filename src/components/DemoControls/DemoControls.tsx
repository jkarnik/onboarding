import { useState, type CSSProperties } from 'react'
import type { DemoSection } from '../../app/types'
import { Button } from '../ui/Button'

const CONFIRM_TEXT = 'This clears all demo data and returns to the start.'

const CARD_STYLE: CSSProperties = {
  width: 280, padding: 12,
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
  // Features add controls over time; scroll rather than push the card off-screen.
  maxHeight: 'calc(100vh - 96px)', overflowY: 'auto',
}

// Same small-caps look as the section labels in AppNav.
function SectionLabel({ children }: { children: string }) {
  return (
    <div style={{ fontSize: 11, letterSpacing: 1, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 6 }}>
      {children}
    </div>
  )
}

function ResetRow({ onReset }: { onReset: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const confirmReset = () => {
    onReset()
    setConfirming(false)
  }
  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
      {confirming ? (
        <>
          <p style={{ margin: '0 0 8px', fontSize: 13 }}>{CONFIRM_TEXT}</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="danger" onClick={confirmReset}>Reset</Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
          </div>
        </>
      ) : (
        <Button variant="ghost" onClick={() => setConfirming(true)}>Reset demo to empty</Button>
      )}
    </div>
  )
}

// One shared, collapsed-by-default panel; each feature contributes a section.
export function DemoControls({ sections }: { sections: DemoSection[] }) {
  const [open, setOpen] = useState(false)
  if (sections.length === 0) return null

  return (
    <div
      style={{
        position: 'fixed', right: 16, bottom: 16, zIndex: 40,
        display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8,
      }}
    >
      {open && (
        <div style={CARD_STYLE}>
          {sections.map(({ label, Controls }) => (
            <section key={label} style={{ marginBottom: 16 }}>
              <SectionLabel>{label}</SectionLabel>
              <Controls />
            </section>
          ))}
          <ResetRow onReset={() => sections.forEach((s) => s.reset())} />
        </div>
      )}
      <Button variant="ghost" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {`Demo controls ${open ? '▾' : '▸'}`}
      </Button>
    </div>
  )
}
