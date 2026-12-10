import type { CSSProperties } from 'react'
import { Noted } from '../../components/notes/Noted'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { updateAccount, useNetworkAgentAccount } from './data/networkAgentStore'
import { pickSetup } from './logic/setups'
import { LIVE_NOTES } from './notes/liveNotes'
import { useAddSetup } from './useAddSetup'

// The list and the button stand in a row, 8px apart, that never wraps: the title row it stands in
// decides where the whole row goes, and the setup's name, in the list, is what gives way.
const CONTROLS: CSSProperties = { display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: 8, minWidth: 0 }

// The list is 220px wide, as wide as the name of the sample's setups needs ("Acme Retail – Production"),
// and no wider whatever the name of a setup is, so a long name can't make the row wider than a title
// row has room for. Where the row is short of room the list narrows with it. The name it can't show
// whole is cut with an ellipsis, and the list's title says it whole.
const LIST: CSSProperties = { flex: '0 1 220px', minWidth: 0 }

// Add a setup keeps its size and its words on one line, so the list is what narrows.
const ADD: CSSProperties = { flex: '0 0 auto', whiteSpace: 'nowrap' }

// The setup picker for the title row of the Network Agent's pages. Overview, Profiles and Flow show
// the picked setup, so choosing one in the list is all it takes to switch, and the page stays where it
// is. Add a setup adds one, which picks it, and opens its step 1 (useAddSetup). The second setup is
// added from the Integrations catalog, so with one setup the header has neither the list nor the
// button, and the picker draws nothing. The list's label is hidden, as in a toolbar, because the names
// in the list and the button beside it say what it is; it is still the list's name for a screen
// reader. The note is pinned `inline` on the two together, after the button, because a pin at the
// corner of a block would cover the end of the row. A page with a `NotesLayout` draws the picker inside
// it, with the title row, so the pin is numbered with the page's notes and the card goes to its rail; a
// page with none shows the note as number 1, its card under the picker.
export function SetupPicker() {
  const account = useNetworkAgentAccount()
  const add = useAddSetup()

  if (account.setups.length < 2) return null

  return (
    <Noted note={LIVE_NOTES.headerPicker} inline>
      <div style={CONTROLS}>
        <div style={LIST}>
          <Select
            label="Setup"
            hideLabel
            value={account.pickedId}
            onChange={(id) => updateAccount((a) => pickSetup(a, id))}
            options={account.setups.map(({ id, name }) => ({ value: id, label: name }))}
            title={account.setups.find(({ id }) => id === account.pickedId)?.name}
          />
        </div>
        <span style={ADD}><Button variant="ghost" onClick={add}>Add a setup</Button></span>
      </div>
    </Noted>
  )
}
