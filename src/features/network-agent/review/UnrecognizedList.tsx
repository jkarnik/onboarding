import type { CSSProperties } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { noticeText, unrecognizedCards } from '../logic/unrecognized'
import type { UnrecognizedCard } from '../logic/unrecognized'
import { StageLine } from '../overview/StageLine'
import { useRoutedNotice } from './useRoutedNotice'

const NOTHING_TO_DO = "Every device discovery found matched a profile. There's nothing to do here."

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
