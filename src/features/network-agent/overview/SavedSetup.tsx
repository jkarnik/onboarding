import { useId, type CSSProperties } from 'react'
import { Checkbox } from '../../../components/ui/Checkbox'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { setupHistory } from '../logic/history'
import { setShareWithSupport } from '../logic/recovery'

// The Overview's saved setup (step 8): where the customer's setup is kept, the versions it has been
// through and the switch that lets New Relic Support read it. From top to bottom: a sentence saying
// the setup is saved in the customer's New Relic account and what it holds; the versions, newest
// first, one line each ("Version 10 · Added 14 devices · 2 days ago"), with a line under them that
// says they are view-only; and the Support switch. The versions are for reading only, and nothing on a
// line can be pressed. The section keeps nothing of its own and works nothing out. The versions come
// from the saved demo through the logic (setupHistory), and the switch is the saved choice
// (recovery.shareWithSupport), so both follow the demo.

// What is saved and where, in the words the customer knows their account by.
const WHAT_IS_SAVED =
  'Your setup is saved in your New Relic account: ranges, credentials (encrypted), device choices, ' +
  'exclusion rules, profiles, the deployment plan and the discovery schedule.'

// What stands in place of the list while the setup has no version.
const NO_VERSIONS = 'No versions are saved yet.'

// What stands under the list, so nobody looks for a way to restore a version from it.
const VIEW_ONLY = 'Versions are view-only.'

// The switch's words: its name, and what turning it on does.
const SUPPORT_LABEL = 'Share with New Relic Support'
const SUPPORT_NOTE = 'Gives New Relic Support read-only access to your saved setup.'

// The sentence over the list, with a gap under it.
const SAYS: CSSProperties = { margin: '0 0 12px' }

// The versions are a list in a bordered box, in the look of the Overview's tables. Its bullets and
// indent are taken off, and the box clips the lines to its rounded corners.
const LIST: CSSProperties = {
  margin: 0, padding: 0, listStyle: 'none', overflow: 'hidden',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// A line of the list, in the size of the tables' cells. Every line but the first has a line above it
// that divides it from the one before.
const LINE: CSSProperties = { padding: '8px 12px', fontSize: 13 }
const DIVIDED: CSSProperties = { ...LINE, borderTop: '1px solid var(--border)' }

// The line that stands in place of the list, in the quiet grey.
const QUIET: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }

// The switch stands under the list, a little clear of it. The note under the list and the sentence
// under the box stand in the grey of a hint, as the hints of the other sections do.
const SUPPORT: CSSProperties = { margin: '16px 0 0' }
const HINT: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }

// The versions of the saved setup, newest first, one line each: its number, what changed and when,
// such as "Version 10 · Added 14 devices · 2 days ago". They are for reading: a line is plain text,
// so a version can't be restored or changed from here. The history comes oldest first and is the one
// list everyone who asks about the state is given, so it is copied before it is turned around. A line
// under the list says the versions are view-only. A setup with no version has a line that says so, not
// an empty box, and nothing under it to explain.
function Versions() {
  const state = useNetworkAgent()
  const newestFirst = [...setupHistory(state)].reverse()
  if (newestFirst.length === 0) return <p style={QUIET}>{NO_VERSIONS}</p>
  return (
    <>
      <ul aria-label="Saved setup versions" style={LIST}>
        {newestFirst.map(({ version, what, when }, i) => (
          <li key={version} style={i === 0 ? LINE : DIVIDED}>
            {`Version ${version} · ${what} · ${when}`}
          </li>
        ))}
      </ul>
      <p style={HINT}>{VIEW_ONLY}</p>
    </>
  )
}

// "Share with New Relic Support": a box that is off until the customer turns it on. On, it gives New
// Relic Support read-only access to the saved setup, and the sentence under the box says so. The choice
// is saved the moment it is made, so a reload finds it as it was left. Sharing changes nothing in the
// setup, so it adds no version. The sentence is tied to the box (by its id) as the box's description, so
// a screen reader reads what turning the box on does along with its name.
function SupportSwitch() {
  const { shareWithSupport } = useNetworkAgent().recovery
  const noteId = useId()
  return (
    <div style={SUPPORT}>
      <Checkbox
        checked={shareWithSupport}
        onChange={(on) => updateState((s) => setShareWithSupport(s, on))}
        label={SUPPORT_LABEL}
        ariaDescribedBy={noteId}
      />
      <p id={noteId} style={HINT}>{SUPPORT_NOTE}</p>
    </div>
  )
}

// The saved setup: what is saved and where, the versions and the Support switch, in that order.
export function SavedSetup() {
  return (
    <>
      <p style={SAYS}>{WHAT_IS_SAVED}</p>
      <Versions />
      <SupportSwitch />
    </>
  )
}
