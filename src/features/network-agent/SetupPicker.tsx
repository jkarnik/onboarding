import type { CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { Noted } from '../../components/notes/Noted'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { updateAccount, useNetworkAgentAccount } from './data/networkAgentStore'
import { SETUP_STEPS, setupPath } from './logic/setup'
import { pickSetup, startNewSetup } from './logic/setups'
import { LIVE_NOTES } from './notes/liveNotes'

// The list and the button stand in a row, 8px apart, and the button drops under the list where there
// is no room beside it. The row is as wide as the two of them and no wider, so the title row it stands
// in decides where it goes.
const CONTROLS: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }

// The setup picker for the title row of the Network Agent's pages. Overview, Profiles and Devices show
// the picked setup, so choosing one in the list is all it takes to switch, and the page stays where it
// is. Add a setup adds one, which startNewSetup also picks, and opens its step 1. The second setup is
// added from the Integrations catalog, so with one setup the header has neither the list nor the
// button, and the picker draws nothing. The list's label is hidden, as in a toolbar, because the names
// in the list and the button beside it say what it is; it is still the list's name for a screen
// reader. The note is pinned `inline` on the two together, after the button, because a pin at the
// corner of a block would cover the end of the row. A page draws the picker inside its `NotesLayout`,
// with the title row, so the pin is numbered with the page's notes.
export function SetupPicker() {
  const account = useNetworkAgentAccount()
  const navigate = useNavigate()

  if (account.setups.length < 2) return null

  // Pushes and does not replace, as Start setup does, so the browser's Back from step 1 returns to
  // the page the customer was on. startNewSetup picks the setup it adds, so step 1 opens on it.
  const add = () => {
    updateAccount(startNewSetup)
    navigate(setupPath(SETUP_STEPS[0].key))
  }

  return (
    <Noted note={LIVE_NOTES.headerPicker} inline>
      <div style={CONTROLS}>
        <Select
          label="Setup"
          hideLabel
          value={account.pickedId}
          onChange={(id) => updateAccount((a) => pickSetup(a, id))}
          options={account.setups.map(({ id, name }) => ({ value: id, label: name }))}
        />
        <Button variant="ghost" onClick={add}>Add a setup</Button>
      </div>
    </Noted>
  )
}
