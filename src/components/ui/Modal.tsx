import { useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

// What the Tab key can land on inside a dialog: links, buttons and fields that are not switched off,
// and anything with a tabindex, except the ones set to -1, which can be focused but are skipped.
const TAB_STOPS = ['a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea', '[tabindex]']
  .map((kind) => `${kind}:not([disabled]):not([tabindex="-1"])`)
  .join(', ')

// A dialog over the page, shown while `open`. It holds the keyboard. The panel takes the focus when
// the dialog opens, and the element that had it before gets it back when the dialog closes, by `open`
// turning off or by the dialog leaving the page, if that element is still in the page. Escape closes
// the dialog, and Tab goes round inside it. The panel is no control, so Tab does not stop at it and it
// shows no ring when it has the focus. The keys are heard where the focus is, which is in the dialog:
// one opened over another has the focus, so the keys go to it alone, and the one under it hears
// nothing until the top one closes. If the control that has the focus leaves the page, the focus falls
// to the page behind, and the dialog hears no key until the customer clicks or tabs into it again.
export function Modal({
  open, title, onClose, children, footer, width = 'min(720px, 92vw)',
}: {
  open: boolean; title: string; onClose: () => void; children: ReactNode
  footer?: ReactNode; width?: string
}) {
  const panel = useRef<HTMLDivElement>(null)

  // The element that has the focus when the dialog opens is kept, and gets it back when the dialog
  // closes. Only `open` runs this again, so a dialog that renders again while it is open does not take
  // the focus again.
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement
    panel.current?.focus()
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [open])

  // Escape closes the dialog. Tab goes from the last stop in the panel to the first, and Shift+Tab
  // from the first stop, or from the panel itself, where the focus starts, to the last. Anywhere
  // between, the browser moves the focus as it always does.
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      onClose()
      return
    }
    // A held Alt, Ctrl or Cmd isn't ours: Ctrl+Tab and Cmd+Tab are the browser's and the system's.
    const box = panel.current
    if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey || box === null) return
    const stops = Array.from(box.querySelectorAll<HTMLElement>(TAB_STOPS))
    const first = stops[0] ?? box
    const last = stops[stops.length - 1] ?? box
    const at = document.activeElement
    if (e.shiftKey && (at === first || at === box)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && at === last) {
      e.preventDefault()
      first.focus()
    }
  }

  if (!open) return null
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
        display: 'grid', placeItems: 'center', zIndex: 50,
      }}
      onClick={onClose}
      onKeyDown={onKeyDown}
    >
      <div
        ref={panel}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--panel)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius)', width, outline: 'none',
          maxHeight: '88vh', display: 'flex', flexDirection: 'column',
        }}
      >
        <header style={{ padding: 16, borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between' }}>
          <strong>{title}</strong>
          <button aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--muted)' }}>✕</button>
        </header>
        <div style={{ padding: 16, overflow: 'auto' }}>{children}</div>
        {footer && <footer style={{ padding: 16, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>{footer}</footer>}
      </div>
    </div>
  )
}
