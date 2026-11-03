import type { CSSProperties } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import type { DraftLineStatus, DraftStageLine } from '../logic/drafts'
import { noticeText, unrecognizedCards } from '../logic/unrecognized'
import type { UnrecognizedCard } from '../logic/unrecognized'
import { useRoutedNotice } from './useRoutedNotice'

const NOTHING_TO_DO = "Every device discovery found matched a profile. There's nothing to do here."

// What the pull request link says when the pointer rests on it. The link goes nowhere: there is no
// repo behind it in this demo.
const PR_TITLE = 'The pull request in the New Relic profile repo'

// What the pointer finds on a card's button while it cannot be pressed: the model's draft profile is
// not there to open yet.
const BUILDING_TITLE = 'The draft profile is still being built'

// The notice: an info panel, like step 3's callout but with a blue edge on the left. The left border
// comes after the shorthand so that it wins on that side. Its two paragraphs are the only things in it.
const NOTICE: CSSProperties = {
  margin: '0 0 20px', padding: '12px 20px', display: 'grid', gap: 8,
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
  borderLeft: '3px solid var(--blue)',
}

const NOTICE_PART: CSSProperties = { margin: 0 }

// "Saved to your account", over the list when the editor has just saved: a line of green words, the
// same as the Profiles tab shows it (see ProfilesTab.tsx).
const SAVED: CSSProperties = { margin: '0 0 12px', color: 'var(--green)' }

const NOTHING: CSSProperties = { margin: 0, color: 'var(--muted)' }

// The cards one under the other.
const CARDS: CSSProperties = { display: 'grid', gap: 16 }

const CARD: CSSProperties = {
  padding: '16px 20px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const NAME: CSSProperties = { margin: 0, fontSize: 15 }

// Under the name: the model's sysObjectID, which is what its devices answer with, in muted words.
const SYS_OBJECT_ID: CSSProperties = { margin: '2px 0 0', color: 'var(--muted)', fontSize: 13 }

const DEVICES: CSSProperties = { margin: '8px 0 0' }

const STAGES: CSSProperties = {
  margin: '12px 0', padding: 0, listStyle: 'none', display: 'grid', gap: 6,
}

const STAGE: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 13 }

// Every mark is the same width, so the words of the three lines start at the same place.
const MARK: CSSProperties = { flex: 'none', width: 14, textAlign: 'center', fontWeight: 600 }

const PENDING_TEXT: CSSProperties = { color: 'var(--muted)' }

const PR_LINK: CSSProperties = { color: 'var(--blue)' }

// The mark for a line that is done, under way or yet to start, its color, and what it means in
// words, which a screen reader says in place of the mark. These are step 3's marks (see
// setup/NewDeviceTypesPanel.tsx), so that a model looks the same in both places.
const MARKS: Record<DraftLineStatus, { mark: string; label: string; color: string }> = {
  done: { mark: '✓', label: 'Done', color: 'var(--green)' },
  running: { mark: '●', label: 'In progress', color: 'var(--blue)' },
  pending: { mark: '○', label: 'Not started', color: 'var(--muted)' },
}

// The words of a line, with the model's pull request, "PR #482", made a link that goes nowhere: a
// click is cancelled, so the page and its address stay as they are. Only the line that says a pull
// request is open or merged has one in it. The rest of the words are as they came.
function LineWords({ label, pr }: { label: string; pr: number }) {
  const request = `PR #${pr}`
  const at = label.indexOf(request)
  if (at < 0) return <>{label}</>
  return (
    <>
      {label.slice(0, at)}
      <a href="#" title={PR_TITLE} style={PR_LINK} onClick={(event) => event.preventDefault()}>
        {request}
      </a>
      {label.slice(at + request.length)}
    </>
  )
}

// One of a model's three lines: the mark in front, then the words, which are muted until the line
// has started. The mark is an image with a name, so that it is read as "Done", "In progress" or "Not
// started" and not as the shape it is drawn as. The page that reviews the devices a scheduled
// discovery found shows a new model's lines with this, so they look the same there as here.
export function StageLine({ line, pr }: { line: Readonly<DraftStageLine>; pr: number }) {
  const { mark, label, color } = MARKS[line.status]
  return (
    <li style={STAGE}>
      <span role="img" aria-label={label} style={{ ...MARK, color }}>{mark}</span>
      <span style={line.status === 'pending' ? PENDING_TEXT : undefined}>
        <LineWords label={line.label} pr={pr} />
      </span>
    </li>
  )
}

// One model: its name, its sysObjectID, how many devices it has and the ranges they sit in, its three
// lines, and the button that opens its profile in the editor. The card is there as soon as a device
// of the model is found, but the profile is not: the button cannot be pressed until the draft is
// built (the model is monitoring with it), and says so when the pointer rests on it. A line keeps its
// place as its words grow, so the lines are keyed by position.
function ModelCard({ card, onView }: { card: Readonly<UnrecognizedCard>; onView: () => void }) {
  return (
    <section aria-label={card.name} style={CARD}>
      <h3 style={NAME}>{card.name}</h3>
      <p style={SYS_OBJECT_ID}>{`sysObjectID ${card.sysObjectId}`}</p>
      <p style={DEVICES}>{card.rangesText}</p>
      <ol style={STAGES}>
        {card.lines.map((line, i) => <StageLine key={i} line={line} pr={card.pr} />)}
      </ol>
      <Button
        type="button" variant="ghost" onClick={onView}
        disabled={!card.canView} title={card.canView ? undefined : BUILDING_TITLE}
      >
        {card.viewLabel}
      </Button>
    </section>
  )
}

// Step 5's list of the device models that had no profile: the notice about the draft profiles built
// automatically, then a card for each model discovery has found a device of, in the order of the
// catalog. The cards and the notice come from the logic, and the demo's ticks move the stages along:
// the list only shows them. The notice comes once a pull request is open, and until then the cards'
// own lines say what is happening. With no model it says there is nothing to do and has no notice,
// because nothing was built. A card's button opens the model's profile in the editor once the draft
// is built, and sends the customer back to the page they were on, with its query, when they leave it.
// The editor sends them back with a notice after a save ("Saved to your account"), which the list
// shows once at the very top, with a model to list or without (see useRoutedNotice). A page that
// shows that notice itself turns the list's off with `showSavedNotice={false}`, so the customer sees
// it once: the Profiles page does, as its table above the list shows it.
export function UnrecognizedList({ showSavedNotice = true }: { showSavedNotice?: boolean }) {
  const cards = unrecognizedCards(useNetworkAgent())
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [saved] = useRoutedNotice()
  const notice = noticeText(cards)

  const view = (id: string) =>
    navigate(`/network-agent/profiles/${id}/edit?back=${encodeURIComponent(pathname + search)}`)

  return (
    <div>
      {showSavedNotice && saved !== null && <p role="status" style={SAVED}>{saved}</p>}
      {cards.length === 0 ? (
        <p style={NOTHING}>{NOTHING_TO_DO}</p>
      ) : (
        <>
          {notice !== null && (
            <div role="note" style={NOTICE}>
              <p style={NOTICE_PART}>{notice.first}</p>
              <p style={NOTICE_PART}>{notice.second}</p>
            </div>
          )}
          <div style={CARDS}>
            {cards.map((card) => <ModelCard key={card.id} card={card} onView={() => view(card.id)} />)}
          </div>
        </>
      )}
    </div>
  )
}
