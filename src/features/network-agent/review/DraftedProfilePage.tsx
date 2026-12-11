import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { Noted } from '../../../components/notes/Noted'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { NotesSwitch } from '../../../components/notes/NotesSwitch'
import { Button, buttonLinkStyle } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { VISUALLY_HIDDEN } from '../../../components/ui/visuallyHidden'
import { useNetworkAgent } from '../data/networkAgentStore'
import { draftedProfileView } from '../logic/draftedProfile'
import type { DraftedProfileView } from '../logic/draftedProfile'
import { backLabelFor, backPathFrom, editorPath } from '../logic/profileEditor'
import { SETUP_NOTES } from '../notes/setupNotes'
import { useRoutedNotice } from './useRoutedNotice'

// The drafted profile screen, /network-agent/profiles/:profileId/draft: what a profile drafted for a
// device model that had none says about itself. It is opened from step 3's list of models, from step 5
// and from the Profiles table, and its Back leads to the page it was opened from, named for it (the
// `back` of its address, read by backPathFrom and named by backLabelFor, as the editor's is). It is a page
// beside the editor, under a top bar with the Back link, the title and the Notes switch, and has no link
// of its own in the nav, so Profiles stays lit while it is open.
//
// The first panel is the walk: where the profile was drafted from and what the walk found. The box under
// it says where the profile is used, and the second panel is the pull request that proposes it to the
// public profile library, with the stages of its way and what happens, or happened, when it merges. All of
// it is worked out from the state (draftedProfileView), so it follows the Demo's ticks and the merge of the
// pull request as they happen. Once the draft is in use, Edit in profile builder opens the editor, which
// leads back here, and View pull request opens the pull request in a dialog: there is no real pull request,
// and a made-up address could be someone's. Customizing a profile is advanced only, so a simple setup's
// screen has no Edit in profile builder, folded away or off, and View pull request is its one action. The
// editor sends the customer back here with "Saved to your account" in the router's state, which shows once
// (useRoutedNotice). A draft that does not exist, or whose walk has not started, has no screen: the address
// says so, under the Back link.
// The second panel carries the page's one note. The title row and the notice are above the notes layout
// and keep the whole width, so the Notes switch stays where it is.

const NO_DRAFT = "There's no drafted profile at this address."

const TOP_BAR: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px', margin: '0 0 16px',
}

const TITLE: CSSProperties = { margin: 0, fontSize: 18 }

// The Notes switch at the end of the bar, and on a narrow window under the rest and not off the page.
const SWITCH_END: CSSProperties = { marginLeft: 'auto' }

// The way back is a link that looks like a ghost Button, as the editor's is.
const BACK_LINK = buttonLinkStyle('ghost')

const MUTED: CSSProperties = { margin: 0, color: 'var(--muted)' }

// The notice the editor sent the customer back with, in the green of the Profiles table's.
const NOTICE: CSSProperties = { margin: '0 0 12px', color: 'var(--green)' }

// The panels in a column. 720px is the width of step 3's cards, and the column is no wider so that the
// notes' rail has room beside it.
const COLUMN: CSSProperties = { maxWidth: 720, display: 'grid', gap: 16 }

const CARD: CSSProperties = {
  padding: '16px 20px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const HEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

const LINE: CSSProperties = { margin: '0 0 8px' }

// The box that says where the profile is used: an info panel with a blue edge on the left, as the
// notice of the review of new devices has. The left border comes after the shorthand so that it wins on
// that side.
const IN_USE: CSSProperties = {
  margin: 0, padding: '12px 20px', fontWeight: 600,
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
  borderLeft: '3px solid var(--blue)',
}

const ACTIONS: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }

const TABLE_BOX: CSSProperties = {
  margin: '12px 0 0', overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const TABLE: CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 13 }

const HEAD_CELL: CSSProperties = {
  padding: '6px 10px', textAlign: 'left', fontWeight: 600, color: 'var(--muted)', background: 'var(--panel-2)',
}

const CELL: CSSProperties = { padding: '6px 10px', textAlign: 'left', borderTop: '1px solid var(--border)' }

const MORE: CSSProperties = { margin: '8px 0 0', color: 'var(--muted)', fontSize: 13 }

// The stages in a row, every one bold. A stage that is done is blue, one that is not is muted, and a line joins each
// to the next. Each stage is `position: relative` for the words that are only read out.
const STAGES: CSSProperties = {
  margin: '12px 0', padding: 0, listStyle: 'none', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8,
}

const STAGE: CSSProperties = {
  position: 'relative', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600,
}

const JOIN: CSSProperties = { width: 24, borderTop: '2px solid var(--border)' }

// The first panel: where the profile was drafted from, and the walk's own line of what is happening or
// what it found, with the first of its metrics in a table and how many more there are.
function WalkPanel({ view }: { view: DraftedProfileView }) {
  return (
    <div style={CARD}>
      <h2 style={HEADING}>Drafted automatically</h2>
      <p style={LINE}>{view.from}</p>
      {view.working !== null && <p style={{ ...LINE, color: 'var(--muted)' }}>{view.working}</p>}
      {view.found !== null && (
        <>
          <p style={LINE}>{view.found}</p>
          <div style={TABLE_BOX}>
            <table aria-label="Metrics from the walk" style={TABLE}>
              <thead>
                <tr>
                  <th scope="col" style={HEAD_CELL}>Metric</th>
                  <th scope="col" style={HEAD_CELL}>MIB</th>
                </tr>
              </thead>
              <tbody>
                {view.metrics.map(({ name, mib }) => (
                  <tr key={name}>
                    <td style={CELL}>{name}</td>
                    <td style={CELL}>{mib}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {view.moreMetrics !== null && <p style={MORE}>{view.moreMetrics}</p>}
        </>
      )}
    </div>
  )
}

// The four stages of the pull request's way. The tick or the circle is for the eye, and the words that
// follow say the same to a screen reader.
function Stages({ stages }: { stages: DraftedProfileView['stages'] }) {
  return (
    <ol aria-label="Pull request stages" style={STAGES}>
      {stages.map(({ label, done }, i) => (
        <li key={label} style={{ ...STAGE, color: done ? 'var(--blue)' : 'var(--muted)' }}>
          <span>
            {label} <span aria-hidden="true">{done ? '✓' : '○'}</span>
            <span style={VISUALLY_HIDDEN}>{done ? ', done' : ', not yet'}</span>
          </span>
          {i < stages.length - 1 && <span aria-hidden="true" style={JOIN} />}
        </li>
      ))}
    </ol>
  )
}

// The second panel: the pull request, the stages of its way and what happens when it merges.
function PullRequestPanel({ view }: { view: DraftedProfileView }) {
  return (
    <div style={CARD}>
      <h2 style={HEADING}>Pull request to the public profile library</h2>
      <p style={LINE}>{view.pullRequest}</p>
      <Stages stages={view.stages} />
      <p style={{ ...MUTED, fontSize: 13 }}>{view.outcome}</p>
    </div>
  )
}

// Keyed by the profile, so a move to another profile's address starts the page afresh.
export function DraftedProfilePage() {
  const { profileId = '' } = useParams()
  return <DraftedProfile key={profileId} profileId={profileId} />
}

function DraftedProfile({ profileId }: { profileId: string }) {
  const state = useNetworkAgent()
  const [params] = useSearchParams()
  const { pathname, search } = useLocation()
  const [notice] = useRoutedNotice()
  const [requestOpen, setRequestOpen] = useState(false)
  const back = backPathFrom(params.get('back'))
  const view = draftedProfileView(state, profileId)

  return (
    <div>
      <div style={TOP_BAR}>
        <Link to={back} style={BACK_LINK}><span aria-hidden="true">←</span> {backLabelFor(back)}</Link>
        {view !== null && <h1 style={TITLE}>{view.title}</h1>}
        {view !== null && <span style={SWITCH_END}><NotesSwitch /></span>}
      </div>
      {notice !== null && <p role="status" style={NOTICE}>{notice}</p>}
      {view === null ? (
        <p style={MUTED}>{NO_DRAFT}</p>
      ) : (
        <NotesLayout>
          <div style={COLUMN}>
            <WalkPanel view={view} />
            {view.inUse !== null && <p style={IN_USE}>{view.inUse}</p>}
            <Noted note={SETUP_NOTES.discoverDraftedProfile}>
              <PullRequestPanel view={view} />
            </Noted>
            {view.inUseNow && (
              <div style={ACTIONS}>
                {state.mode === 'advanced' && (
                  <Link to={editorPath(view.model, pathname + search)} style={buttonLinkStyle('ghost')}>
                    Edit in profile builder
                  </Link>
                )}
                <Button variant="ghost" onClick={() => setRequestOpen(true)}>View pull request</Button>
              </div>
            )}
          </div>
          <Modal
            open={requestOpen && view.inUseNow}
            title={view.dialog.title}
            onClose={() => setRequestOpen(false)}
            footer={<Button onClick={() => setRequestOpen(false)}>Close</Button>}
          >
            {view.dialog.lines.map((line) => <p key={line} style={LINE}>{line}</p>)}
          </Modal>
        </NotesLayout>
      )}
    </div>
  )
}
