import { useState } from 'react'
import { TextField } from '../../../components/ui/TextField'

// A text field of step 1 that holds a setting of the setup: the proxy, and the address of the company's
// registry. Until monitoring has started it saves at each key, so the install command follows the typing.
// Once the setup is live each save is a version of its history, so the field keeps what is typed and saves
// it when the field is left or Enter is pressed: one edit is one version. Text that is typed and put back
// as it was is no edit.
export function InstallField({ label, value, onSave, placeholder, saveOnLeave }: {
  label: string
  value: string
  onSave: (text: string) => void
  placeholder?: string
  saveOnLeave: boolean
}) {
  // What is typed and not saved yet, or null when the field shows the saved text.
  const [typed, setTyped] = useState<string | null>(null)
  if (!saveOnLeave) {
    return <TextField label={label} value={value} onChange={onSave} placeholder={placeholder} />
  }
  const save = () => {
    if (typed !== null && typed !== value) onSave(typed)
    setTyped(null)
  }
  // The blur and the key press of the input reach the wrapper, so TextField needs no handlers of its own.
  return (
    <div onBlur={save} onKeyDown={(event) => { if (event.key === 'Enter') save() }}>
      <TextField label={label} value={typed ?? value} onChange={setTyped} placeholder={placeholder} />
    </div>
  )
}
