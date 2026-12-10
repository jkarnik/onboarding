import { useState } from 'react'
import { TextField } from '../../../components/ui/TextField'

// A text field of step 1 that holds a setting of the setup: the proxy, and the address of the company's
// registry. Until monitoring has started it saves at each key, so the install command follows the typing.
// Once the setup is live each save is a version of its history, so the field keeps what is typed and saves
// it when the field is left or Enter is pressed: one edit is one version. Text that is typed and put back
// as it was is no edit. A field given `needed` is one whose setting a live setup can't be without, the
// registry's address, as the summary's Edit address has it: once live, a blank text is not saved. The
// field says `needed` under it while it is blank, keeps the blank text while Enter is pressed, and goes
// back to the saved text when it is left.
export function InstallField({ label, value, onSave, placeholder, saveOnLeave, needed }: {
  label: string
  value: string
  onSave: (text: string) => void
  placeholder?: string
  saveOnLeave: boolean
  needed?: string
}) {
  // What is typed and not saved yet, or null when the field shows the saved text.
  const [typed, setTyped] = useState<string | null>(null)
  if (!saveOnLeave) {
    return <TextField label={label} value={value} onChange={onSave} placeholder={placeholder} />
  }
  const blank = needed !== undefined && typed !== null && typed.trim() === ''
  const save = (leaving: boolean) => {
    if (typed !== null && typed !== value && !blank) onSave(typed)
    if (leaving || !blank) setTyped(null)
  }
  // The blur and the key press of the input reach the wrapper, so TextField needs no handlers of its own.
  return (
    <div onBlur={() => save(true)} onKeyDown={(event) => { if (event.key === 'Enter') save(false) }}>
      <TextField
        label={label}
        value={typed ?? value}
        onChange={setTyped}
        placeholder={placeholder}
        error={blank ? needed : undefined}
      />
    </div>
  )
}
