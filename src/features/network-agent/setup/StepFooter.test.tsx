import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { setNotesOn } from '../../../components/notes/notesStore'
import type { Note } from '../../../components/notes/types'
import { BackLabelContext, StepFooter } from './StepFooter'

beforeEach(() => localStorage.clear())

const REASON = 'Waiting for the agent to connect.'

const back = () => screen.getByRole('button', { name: 'Back' })
const next = () => screen.getByRole('button', { name: 'Continue' })

test('is a row under a line, with Back on the left and Continue on the right', () => {
  render(<StepFooter onBack={() => {}} onContinue={() => {}} />)

  // Back is the ghost look and Continue the solid one, and Back comes first.
  expect(back()).toHaveStyle({ background: 'transparent', border: '1px solid var(--border)' })
  expect(next()).toHaveStyle({ background: 'var(--blue)' })
  expect(back().compareDocumentPosition(next()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  // The row sits under a line with room above and below it, and Continue's side is pushed to the right.
  const row = back().parentElement as HTMLElement
  expect(row).toHaveStyle({ marginTop: '24px', paddingTop: '16px', borderTop: '1px solid var(--border)' })
  expect(next().parentElement).toHaveStyle({ marginLeft: 'auto' })
})

test('Back and Continue do what they are given', async () => {
  const user = userEvent.setup()
  const onBack = vi.fn()
  const onContinue = vi.fn()
  render(<StepFooter onBack={onBack} onContinue={onContinue} />)

  await user.click(back())
  expect(onBack).toHaveBeenCalledTimes(1)
  expect(onContinue).not.toHaveBeenCalled()

  await user.click(next())
  expect(onContinue).toHaveBeenCalledTimes(1)
})

test('Continue is off with the reason beside it', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  render(<StepFooter onBack={() => {}} onContinue={onContinue} reason={REASON} />)

  expect(next()).toBeDisabled()
  // The reason is quiet words in the same box as the button, and the button points to it.
  expect(screen.getByText(REASON)).toHaveStyle({ color: 'var(--muted)', fontSize: '13px' })
  expect(screen.getByText(REASON).parentElement).toBe(next().parentElement)
  expect(next()).toHaveAccessibleDescription(REASON)
  await user.click(next())
  expect(onContinue).not.toHaveBeenCalled()
  // Back is never held back.
  expect(back()).toBeEnabled()
})

test('with no reason Continue is on and nothing is said beside it', () => {
  const { rerender } = render(<StepFooter onBack={() => {}} onContinue={() => {}} reason={REASON} />)
  expect(next()).toBeDisabled()

  // Null is what a step passes once its requirements are met.
  rerender(<StepFooter onBack={() => {}} onContinue={() => {}} reason={null} />)

  expect(next()).toBeEnabled()
  expect(screen.queryByText(REASON)).not.toBeInTheDocument()
  expect(next()).not.toHaveAttribute('aria-describedby')
})

test('the step can name the button for its main action', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  render(<StepFooter onBack={() => {}} onContinue={onContinue} continueLabel="Start discovery" />)

  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Start discovery' }))

  expect(onContinue).toHaveBeenCalledTimes(1)
})

test('a note shows beside Continue while it is on, and the reason takes its place while it is off', () => {
  const note = 'Applies at once.'
  const { rerender } = render(<StepFooter onBack={() => {}} onContinue={() => {}} note={note} />)

  expect(next()).toBeEnabled()
  expect(screen.getByText(note)).toHaveStyle({ color: 'var(--muted)', fontSize: '13px' })
  expect(next()).toHaveAccessibleDescription(note)

  // Both given: only the reason shows, because it is what is wrong.
  rerender(<StepFooter onBack={() => {}} onContinue={() => {}} note={note} reason={REASON} />)

  expect(next()).toBeDisabled()
  expect(screen.getByText(REASON)).toBeInTheDocument()
  expect(screen.queryByText(note)).not.toBeInTheDocument()
})

test('extra buttons come after Continue and the words beside it', () => {
  render(
    <StepFooter
      onBack={() => {}}
      onContinue={() => {}}
      reason={REASON}
      extra={<button>Do this later</button>}
    />,
  )

  const follows = (first: HTMLElement, second: HTMLElement) =>
    Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)
  expect(follows(next(), screen.getByText(REASON))).toBe(true)
  expect(follows(screen.getByText(REASON), screen.getByRole('button', { name: 'Do this later' }))).toBe(true)
  // The extra button is in Continue's side of the row, and does not take on its description.
  expect(screen.getByRole('button', { name: 'Do this later' }).parentElement).toBe(next().parentElement)
  expect(screen.getByRole('button', { name: 'Do this later' })).not.toHaveAccessibleDescription(REASON)
})

// Step 2 once live has three things to say beside its buttons: Back, the main button with Discard changes,
// and a line that can run to two or three lines of words. With the line beside the buttons the footer took
// three rows, Back, the button and its line, and Discard under them, so the line goes under the buttons.
test('with the line below, the buttons sit on one row and the line goes under them, on the right', () => {
  render(
    <StepFooter
      onBack={() => {}}
      onContinue={() => {}}
      reason={REASON}
      extra={<button>Do this later</button>}
      lineBelow
    />,
  )

  const row = back().parentElement as HTMLElement
  const later = screen.getByRole('button', { name: 'Do this later' })
  const line = screen.getByText(REASON)
  // Continue's side holds the two buttons and not the line, which is the row's own, after that side.
  expect(next().parentElement).toBe(later.parentElement)
  expect(next().parentElement).toHaveStyle({ marginLeft: 'auto' })
  expect(next().parentElement).not.toContainElement(line)
  expect(line.parentElement).toBe(row)
  expect([...row.children]).toEqual([back(), next().parentElement, line])
  // The line is a row of its own the width of the footer, in the same quiet words, its text on the right.
  expect(line).toHaveStyle({ flexBasis: '100%', textAlign: 'right', color: 'var(--muted)', fontSize: '13px' })
  // Back and the buttons share one row where they fit, with as little as 4 px between them (the rows keep 12).
  expect(row).toHaveStyle({ flexWrap: 'wrap' })
  expect(row.style.rowGap).toBe('12px')
  expect(row.style.columnGap).toBe('4px')
  expect(row.style.gap).toBe('')
  // The button still points to it, and the extra button does not take it on.
  expect(next()).toHaveAccessibleDescription(REASON)
  expect(later).not.toHaveAccessibleDescription(REASON)
  expect(next()).toBeDisabled()
})

test('with the line below, a note is the line while Continue is on, and with none there is no row for it', () => {
  const note = 'Applies at once.'
  const { rerender } = render(<StepFooter onBack={() => {}} onContinue={() => {}} note={note} lineBelow />)

  expect(next()).toBeEnabled()
  expect(screen.getByText(note)).toHaveStyle({ textAlign: 'right' })
  expect(next()).toHaveAccessibleDescription(note)

  rerender(<StepFooter onBack={() => {}} onContinue={() => {}} lineBelow />)

  // Back and Continue's side are all that is in the row, so there is no empty line to take up room.
  expect((back().parentElement as HTMLElement).children).toHaveLength(2)
  expect(next()).not.toHaveAttribute('aria-describedby')
})

// A step with nothing after it and no main action: the last step, once monitoring has started.
test('without onContinue there is no Continue', () => {
  render(<StepFooter onBack={() => {}} />)

  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
  expect(back()).toBeEnabled()
  // Back is all there is in the row.
  expect(screen.getAllByRole('button')).toHaveLength(1)
  expect((back().parentElement as HTMLElement).children).toHaveLength(1)
})

// Step 6 gives a link in its reason: with no devices to monitor, the way out is to choose again in step 5.
test('a reason can have a link in it, and Continue points to all of it', () => {
  const reason = <>There are no devices. Choose what to monitor in <a href="/review">Review</a>.</>
  render(<StepFooter onBack={() => {}} onContinue={() => {}} reason={reason} />)

  expect(next()).toBeDisabled()
  // Read from the attribute and not from the accessible description, because jsdom puts a space after a
  // link when it works one out, which a browser does not.
  const words = document.getElementById(next().getAttribute('aria-describedby') ?? '') as HTMLElement
  expect(words).toHaveTextContent('There are no devices. Choose what to monitor in Review.')
  expect(within(words).getByRole('link', { name: 'Review' })).toHaveAttribute('href', '/review')
})

test('an off Continue is disabled and cannot take the focus', () => {
  render(<StepFooter onBack={() => {}} onContinue={() => {}} reason={REASON} />)

  next().focus()

  expect(next()).not.toHaveFocus()
  expect(next()).not.toHaveAttribute('aria-disabled')
})

// A step that hands the focus to Continue, such as step 2 when Discard changes takes itself away, needs it
// to hold the focus while it is off.
test('a step can keep an off Continue able to hold the focus, and a press then does nothing', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  const { rerender } = render(<StepFooter onBack={() => {}} onContinue={onContinue} reason={REASON} holdFocus />)

  // Off and dimmed, with aria-disabled and not the disabled attribute, so the focus can rest on it.
  expect(next()).toHaveAttribute('aria-disabled', 'true')
  expect(next()).not.toBeDisabled()
  expect(next()).toHaveStyle({ opacity: '0.5' })
  expect(next()).toHaveAccessibleDescription(REASON)
  next().focus()
  expect(next()).toHaveFocus()
  await user.click(next())
  await user.keyboard('{Enter}')
  expect(onContinue).not.toHaveBeenCalled()

  // The same button once the reason goes: it keeps the focus, is on, and a press goes through.
  const held = next()
  rerender(<StepFooter onBack={() => {}} onContinue={onContinue} reason={null} holdFocus />)
  expect(next()).toBe(held)
  expect(next()).toHaveFocus()
  expect(next()).not.toHaveAttribute('aria-disabled')
  expect(next()).toHaveStyle({ opacity: '1' })
  await user.click(next())
  expect(onContinue).toHaveBeenCalledTimes(1)
})

// Step 6 pins a note on its main action. The note object is the screen's own, held in a constant so that
// it is the same object on every render.
const NOTE: Note = {
  id: 'footerTest',
  title: 'Start',
  kind: 'behaviour',
  parts: [{ label: 'What happens', text: 'It starts.' }],
}

test('a note for Continue is pinned just after the button, and the reason still describes it', () => {
  render(<StepFooter onBack={() => {}} onContinue={() => {}} reason={REASON} continueNote={NOTE} />)

  // A button is not a block, so the note is inline: the pin follows the button in a box of its own, and
  // the card comes under them.
  expect(next().nextElementSibling).toBe(screen.getByRole('img', { name: 'Note 1' }))
  expect(screen.getByRole('note', { name: 'Note 1: Start' })).toBeInTheDocument()
  expect(next()).toBeDisabled()
  expect(next()).toHaveAccessibleDescription(REASON)
  // Back is not noted: the one pin is Continue's.
  expect(screen.getAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(1)
})

test('notes off leave the same Continue with no pin and no card', () => {
  render(<StepFooter onBack={() => {}} onContinue={() => {}} continueNote={NOTE} />)
  const button = next()

  act(() => setNotesOn(false))

  expect(next()).toBe(button)
  expect(screen.queryByRole('img', { name: 'Note 1' })).not.toBeInTheDocument()
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
})

// With the notes on and the cards under their elements (a narrow page), Continue's card is in the box
// of its note, with the button. Its words would make Continue's side as wide as the row, which would
// push it under Back, and as tall as the card, so that a row that centres would put Back and the
// reason level with the middle of the card. So the row keeps Back and the side on one line, and both
// rows line up on the button's line. The side is still pushed to the right when there is room.
test('with a note on Continue, Back and the reason stay on the line of the button', () => {
  render(<StepFooter onBack={() => {}} onContinue={() => {}} reason={REASON} continueNote={NOTE} />)

  const row = back().parentElement as HTMLElement
  const side = next().parentElement!.parentElement as HTMLElement
  expect(row).toHaveStyle({ flexWrap: 'nowrap', alignItems: 'baseline' })
  expect(side).toContainElement(screen.getByText(REASON))
  expect(side).toHaveStyle({ alignItems: 'baseline', marginLeft: 'auto' })
})

// With the card under the button, the reason goes between them: in the button's box, under the button
// and over the card, and the button is still described by it. With the card in the rail (a layout wide
// enough) the reason follows the button's box, beside it, as it does with no note.
test('with a note on Continue and its card under it, the reason is between the button and the card', () => {
  render(<StepFooter onBack={() => {}} onContinue={() => {}} reason={REASON} continueNote={NOTE} />)

  const box = next().parentElement as HTMLElement
  const reason = within(box).getByText(REASON)
  const card = within(box).getByRole('note', { name: 'Note 1: Start' })
  expect(next().compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(reason.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(next()).toHaveAccessibleDescription(REASON)
  expect(next().getAttribute('aria-describedby')).toBe(reason.id)
})

test('with a note on Continue and its card in the rail, the reason follows the button as before', () => {
  render(
    <NotesLayout>
      <StepFooter onBack={() => {}} onContinue={() => {}} reason={REASON} continueNote={NOTE} />
    </NotesLayout>,
  )

  const box = next().parentElement as HTMLElement
  expect(screen.getByRole('group', { name: 'Notes' })).toBeInTheDocument()
  expect(box).not.toContainElement(screen.getByText(REASON))
  expect(box.nextElementSibling).toBe(screen.getByText(REASON))
  expect(next()).toHaveAccessibleDescription(REASON)
})

test('with a note on Continue and no reason, nothing is between the button and the card', () => {
  render(<StepFooter onBack={() => {}} onContinue={() => {}} continueNote={NOTE} />)

  const box = next().parentElement as HTMLElement
  expect(next()).not.toHaveAttribute('aria-describedby')
  expect(box.querySelectorAll('span')).toHaveLength(1) // the pin's own
})

test('a footer whose Continue has no note wraps and centres as before', () => {
  render(<StepFooter onBack={() => {}} onContinue={() => {}} reason={REASON} />)

  expect(back().parentElement).toHaveStyle({ flexWrap: 'wrap', alignItems: 'center' })
  expect(screen.getByText(REASON).parentElement).toHaveStyle({ alignItems: 'center' })
})

test('a step with no Continue has nothing for its note to pin to', () => {
  render(<StepFooter onBack={() => {}} continueNote={NOTE} />)

  expect(screen.queryByRole('img', { name: 'Note 1' })).not.toBeInTheDocument()
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
})

// The page names the Back button, because where it goes is the page's to say: once monitoring has started it
// returns to the setup summary. A footer with no page around it says plain "Back" (every test above).
test('Back is named by the page around the footer, and does what it is given', async () => {
  const user = userEvent.setup()
  const onBack = vi.fn()
  render(
    <BackLabelContext.Provider value="Back to setup summary">
      <StepFooter onBack={onBack} onContinue={() => {}} />
    </BackLabelContext.Provider>,
  )

  expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Back to setup summary' }))

  expect(onBack).toHaveBeenCalledTimes(1)
})
