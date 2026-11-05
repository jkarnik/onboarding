import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StepFooter } from './StepFooter'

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

// A step with nothing after it and no main action: the last step, once monitoring has started.
test('without onContinue there is no Continue', () => {
  render(<StepFooter onBack={() => {}} />)

  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
  expect(back()).toBeEnabled()
  // Back is all there is in the row.
  expect(screen.getAllByRole('button')).toHaveLength(1)
  expect((back().parentElement as HTMLElement).children).toHaveLength(1)
})
