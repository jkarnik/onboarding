import { useEffect, useState } from 'react'
import { Button } from './Button'

// How long "Copied" stays on the button.
const CONFIRM_MS = 2000

// A ghost button that copies `text` and says "Copied" for two seconds. Where there is no clipboard
// API, or the browser refuses the copy, a click does nothing: the label stays and nothing throws.
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  // How many copies have been confirmed, and "Copied" shows while it is above 0. Every copy
  // changes it, so the effect starts its two seconds over, and leaving the page stops the timer.
  const [confirmed, setConfirmed] = useState(0)

  useEffect(() => {
    if (confirmed === 0) return
    const timer = setTimeout(() => setConfirmed(0), CONFIRM_MS)
    return () => clearTimeout(timer)
  }, [confirmed])

  const copy = async () => {
    try {
      if (!navigator.clipboard) return
      await navigator.clipboard.writeText(text)
      setConfirmed((n) => n + 1)
    } catch {
      // The browser said no. Nothing was copied, so there is nothing to confirm.
    }
  }

  return (
    <Button variant="ghost" type="button" onClick={copy}>
      {confirmed > 0 ? 'Copied' : label}
    </Button>
  )
}
