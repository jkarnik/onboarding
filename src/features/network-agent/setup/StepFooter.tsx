import { createContext, useContext, useId } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Noted } from '../../../components/notes/Noted'
import type { Note } from '../../../components/notes/types'
import { Button } from '../../../components/ui/Button'

// The row at the foot of a step, under a line so the step's content ends above it: Back on the left,
// and on the right Continue with its words beside it, then any other buttons the step has. It wraps
// on a narrow screen, so a long line of words goes under the buttons.
const FOOTER: CSSProperties = {
  display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12,
  marginTop: 24, paddingTop: 16, borderTop: '1px solid var(--border)',
}

// Continue's side of the row, pushed to the right.
const ONWARD: CSSProperties = {
  marginLeft: 'auto', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12,
}

// The two rows when Continue carries a note, as step 6's start does. With the notes on and the cards
// under their elements (a narrow page), the card is in the box of the note, with the button, and the
// reason is in that box too, between them (the note's `after`), so the card does not come between the
// button and the words that say why it is off. Its words would make Continue's side as wide as the row,
// so that the side went under Back, and as tall as the card, so that a row that centres put Back and the
// reason level with the middle of the card. So the row keeps Back and the side on one line, the side
// narrowing to the room beside Back (the reason then goes under the button, on the left), and both rows
// line up on the button's line, its baseline. With room to spare the side is pushed to the right as it
// always is. With the card in the rail the reason is beside the button, as with no note.
const FOOTER_NOTED: CSSProperties = { ...FOOTER, flexWrap: 'nowrap', alignItems: 'baseline' }
const ONWARD_NOTED: CSSProperties = { ...ONWARD, alignItems: 'baseline' }

// The reason or the note beside Continue, in the same quiet words as the line beside Start discovery
// in step 2.
const MESSAGE: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// The same words as a row of their own under the buttons, for a step whose words can run long: the whole
// width of the footer, so they wrap there and not in the room beside Back, and their text on the right,
// under Continue's side.
const MESSAGE_BELOW: CSSProperties = { ...MESSAGE, flexBasis: '100%', textAlign: 'right' }

// The row for that: Back and the buttons share one row where they fit, with at least 4 px between them, and
// where they don't the footer wraps into three clean rows: Back, the buttons pushed to the right, and the
// line. In step 2 with the notes on, Back to setup summary (201 px), the gap and the two buttons (372 px) need
// 577 px. The section is 583 px at a 1280 px screen and 635 px at 1366; a classic 17 px scrollbar takes 10 px
// of that (573 px and 625 px). So the two rows hold from about 1270 px of screen with overlay scrollbars and
// from about 1286 px with classic ones, and at 1280 px with a classic scrollbar the buttons go under Back.
// Fitting there too would take narrower buttons or other words, and the shared Button has no narrower size.
const { gap: FOOTER_GAP, ...FOOTER_FRAME } = FOOTER
const FOOTER_LINE_BELOW: CSSProperties = { ...FOOTER_FRAME, rowGap: FOOTER_GAP, columnGap: 4 }

// What the Back button says. The page chooses it and the steps don't know of it: once monitoring has
// started, Back returns to the setup summary and not to the step before, and a button that goes somewhere
// other than back one step says where. A footer with no page around it says plain "Back".
export const BackLabelContext = createContext('Back')

interface Props {
  onBack: () => void
  // Without it there is no Continue: the step has nothing after it and no main action.
  onContinue?: () => void
  // The step's main action in place of "Continue", such as "Start discovery".
  continueLabel?: string
  // Why Continue is unavailable. While it is set Continue is off and these words show beside it. They can
  // hold a link, such as the one step 6 gives to the step where the customer chooses again.
  reason?: ReactNode
  // What to say beside Continue while it is on. A reason takes its place, because it is what is wrong.
  note?: ReactNode
  // Other buttons, after Continue and the words beside it.
  extra?: ReactNode
  // A note to pin on Continue, as step 6 does on its start. The pin goes just after the button, which is
  // not a block, so the note is inline. With no Continue there is nothing to pin it to.
  continueNote?: Note
  // Whether Continue can hold the focus while it is off. It is then aria-disabled and not disabled, which
  // would take the focus away, and a press does nothing. A step needs this when it hands the focus to
  // Continue, as step 2 does once the first discovery is done: Discard changes takes itself off the page,
  // and the focus with it, at a moment when Continue may be off.
  holdFocus?: boolean
  // Put the words beside Continue (the reason or the note) on a row under the buttons, right-aligned, in
  // place of beside them. Step 2 once live asks for it: with Continue and Discard changes on one row, the
  // line under them keeps the footer to two rows. A step that pins a note on Continue does not use it.
  lineBelow?: boolean
}

// Back and Continue for every setup step, so each step ends the same way. Back is never held back.
// Continue carries the step's main action where it has one, and while the step's requirements are
// not met it is off with the reason beside it, because a button that is off and says nothing leaves
// the customer guessing. The button points to those words, so a screen reader reads them with it.
// The words are plain text and not a status region: Install and Discover have a status region of
// their own, and rely on it being the only one on the page. Continue carries a `data-continue` mark,
// so a step that hands it the focus finds it by what it is and not by where it stands.
export function StepFooter({
  onBack, onContinue, continueLabel = 'Continue', reason, note, continueNote, extra, holdFocus = false,
  lineBelow = false,
}: Props) {
  const messageId = useId()
  const backLabel = useContext(BackLabelContext)
  const message = reason || note
  const off = Boolean(reason)
  const noted = Boolean(onContinue && continueNote)
  const words = message && (
    <span id={messageId} style={lineBelow ? MESSAGE_BELOW : MESSAGE}>{message}</span>
  )
  const button = (
    <Button
      data-continue=""
      disabled={off && !holdFocus}
      aria-disabled={off && holdFocus ? true : undefined}
      aria-describedby={message ? messageId : undefined}
      onClick={off ? undefined : onContinue}
    >
      {continueLabel}
    </Button>
  )

  return (
    <div style={noted ? FOOTER_NOTED : lineBelow ? FOOTER_LINE_BELOW : FOOTER}>
      <Button variant="ghost" onClick={onBack}>{backLabel}</Button>
      {(onContinue || extra) && (
        <div style={noted ? ONWARD_NOTED : ONWARD}>
          {onContinue && (
            <>
              {continueNote
                ? <Noted note={continueNote} inline after={!lineBelow ? words : undefined}>{button}</Noted>
                : button}
              {!continueNote && !lineBelow && words}
            </>
          )}
          {extra}
        </div>
      )}
      {onContinue && lineBelow && words}
    </div>
  )
}
