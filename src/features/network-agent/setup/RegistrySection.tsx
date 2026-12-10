import { useId } from 'react'
import type { CSSProperties } from 'react'
import { Noted } from '../../../components/notes/Noted'
import { CopyButton } from '../../../components/ui/CopyButton'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { REGISTRY_EXAMPLE } from '../data/sampleData'
import {
  REGISTRY_ADDRESS_NEEDED, imageList, installVersion, setRegistryAddress, setRegistrySource,
} from '../logic/install'
import { SETUP_NOTES } from '../notes/setupNotes'
import type { ImageRegistry } from '../types'
import { InstallField } from './InstallField'

const HEADING = "Where machines get the agent's images"

// The two places, in the order they are shown. New Relic's is checked for a new setup.
const SOURCES: Array<{ source: ImageRegistry['source']; label: string }> = [
  { source: 'new-relic', label: "New Relic's registry" },
  { source: 'company', label: "Your company's registry" },
]

const VERSION_FIXED =
  'The version is fixed, so every machine runs exactly what your security team approved.'

const PANEL: CSSProperties = {
  margin: '0 0 20px', padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const OPTION: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '2px 0' }

const MUTED: CSSProperties = { margin: '0 0 8px', color: 'var(--muted)', fontSize: 13 }

// What a company has to do before its command works: copy the two images, at the version the command
// pins, into its registry. Shown once an address is typed, since the images go to that address.
function ImagesToCopy({ version }: { version: string }) {
  return (
    <div style={{ margin: '4px 0 0' }}>
      <p style={{ margin: '0 0 4px' }}>{`Copy these 2 images, version ${version}, into your registry first`}</p>
      <p style={MUTED}>{`Network Agent ${version} · kTranslate ${version}`}</p>
      <CopyButton text={imageList(version)} label="Copy the list" />
      <p style={{ ...MUTED, margin: '8px 0 0' }}>{VERSION_FIXED}</p>
    </div>
  )
}

// Step 1's registry choice, for an advanced setup only (a simple one shows nothing, not even folded
// away): the machines pull the agent's images from New Relic's registry, checked for a new setup, or from
// the company's own. With the company's, the address is typed here and, once it is, the two images to
// copy into it are listed, and the install command names the address with the version pinned. The
// choice and the address are saved as they are made (once the setup is live the address is saved when
// its field is left, InstallField, and a blank one is not saved, as the summary's Edit address has it),
// and the address stays when the choice goes back to New Relic's. Two notes are pinned here, both there
// whichever place is picked: the behaviour note on the heading, which says what the company's registry
// asks of the setup, and the engineering note on the choice itself, which says what the choice must hold
// to.
export function RegistrySection() {
  const state = useNetworkAgent()
  const id = useId()
  if (state.mode !== 'advanced') return null
  const { source, address } = state.install.registry
  return (
    <div style={PANEL}>
      <Noted note={SETUP_NOTES.installRegistry}>
        <h3 id={`${id}-heading`} style={{ margin: '0 0 8px', fontSize: 15 }}>{HEADING}</h3>
      </Noted>
      <Noted note={SETUP_NOTES.installRegistryScope}>
        <div role="radiogroup" aria-labelledby={`${id}-heading`} style={{ margin: '0 0 8px' }}>
          {SOURCES.map((option) => (
            <label key={option.source} style={OPTION}>
              <input
                type="radio"
                name={`${id}-source`}
                checked={source === option.source}
                onChange={() => updateState((s) => setRegistrySource(s, option.source))}
              />
              {option.label}
            </label>
          ))}
        </div>
      </Noted>
      {source === 'company' && (
        <>
          <InstallField
            label="Registry address"
            value={address}
            onSave={(text) => updateState((s) => setRegistryAddress(s, text))}
            placeholder={REGISTRY_EXAMPLE}
            saveOnLeave={state.golive.started}
            needed={REGISTRY_ADDRESS_NEEDED}
          />
          {address.trim() !== '' && <ImagesToCopy version={installVersion(state)} />}
        </>
      )}
    </div>
  )
}
