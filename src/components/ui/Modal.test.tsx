import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { Modal } from './Modal'

test('does not render when closed', () => {
  render(<Modal open={false} title="Hidden" onClose={() => {}}>content</Modal>)
  expect(screen.queryByText('content')).not.toBeInTheDocument()
})

test('renders title, children, and footer when open', () => {
  render(
    <Modal open title="Example" onClose={() => {}} footer={<button>Done</button>}>
      body text
    </Modal>,
  )
  expect(screen.getByText('Example')).toBeInTheDocument()
  expect(screen.getByText('body text')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
})

test('applies a custom width when provided', () => {
  const { container } = render(
    <Modal open title="Wide" onClose={() => {}} width="min(920px, 92vw)">content</Modal>,
  )
  const dialogBox = container.querySelector('[role="dialog"] > div')
  expect(dialogBox).toHaveStyle({ width: 'min(920px, 92vw)' })
})

const button = (name: string) => screen.getByRole('button', { name })

// A dialog with two buttons in its footer, between a button before it and one after it in the page,
// so a Tab that leaves the dialog has somewhere to land.
function renderBetweenButtons(onClose: () => void = () => {}) {
  return render(
    <>
      <button>Before</button>
      <Modal open title="Example" onClose={onClose} footer={<><button>Cancel</button><button>Done</button></>}>
        body text
      </Modal>
      <button>After</button>
    </>,
  )
}

test('focus moves into the dialog when it opens', () => {
  renderBetweenButtons()

  const dialog = screen.getByRole('dialog', { name: 'Example' })
  expect(dialog).toHaveAttribute('aria-modal', 'true')
  // The panel inside the overlay has the focus. It can be focused, but Tab does not stop at it.
  expect(dialog.firstElementChild).toHaveFocus()
  expect(dialog.firstElementChild).toHaveAttribute('tabindex', '-1')
})

test('Escape closes it', async () => {
  const user = userEvent.setup()
  const onClose = vi.fn()
  renderBetweenButtons(onClose)

  await user.keyboard('{Escape}')

  expect(onClose).toHaveBeenCalledTimes(1)
})

test('Tab stays inside', async () => {
  const user = userEvent.setup()
  renderBetweenButtons()

  // From the last button Tab goes round to the first thing in the dialog, the ✕, not out to the page.
  button('Done').focus()
  await user.tab()
  expect(button('Close')).toHaveFocus()
  // Shift+Tab goes round the other way, from the ✕ to the last button.
  await user.tab({ shift: true })
  expect(button('Done')).toHaveFocus()
  // Between the two ends, Tab moves from one button to the next as it does anywhere.
  await user.tab({ shift: true })
  expect(button('Cancel')).toHaveFocus()
})

test('Shift+Tab from the dialog itself goes to its last button', async () => {
  const user = userEvent.setup()
  renderBetweenButtons()

  // Just opened, the panel has the focus, and a browser would go back to the button before the dialog.
  await user.tab({ shift: true })

  expect(button('Done')).toHaveFocus()
})

// A button that opens a dialog, which the ✕ and Escape close. Some screens close a dialog by taking
// it out of the page (`takenOut`), and some by turning `open` off.
function Opener({ takenOut = false }: { takenOut?: boolean }) {
  const [asked, setAsked] = useState(false)
  const close = () => setAsked(false)
  return (
    <>
      <button onClick={() => setAsked(true)}>Open</button>
      {takenOut
        ? asked && <Modal open title="Example" onClose={close}>body text</Modal>
        : <Modal open={asked} title="Example" onClose={close}>body text</Modal>}
    </>
  )
}

test('focus returns to the opener', async () => {
  const user = userEvent.setup()
  render(<Opener />)

  await user.click(button('Open'))
  expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)
  await user.click(button('Close'))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(button('Open')).toHaveFocus()
})

test('focus returns to the opener when the dialog is taken out of the page', async () => {
  const user = userEvent.setup()
  render(<Opener takenOut />)

  await user.click(button('Open'))
  await user.keyboard('{Escape}')

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(button('Open')).toHaveFocus()
})

// A dialog that asks a question over another one, as the setup wizard asks "Discard setup?".
function Stacked({ onCloseLower }: { onCloseLower: () => void }) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Modal open title="Lower" onClose={onCloseLower} footer={<button onClick={() => setAsking(true)}>Ask</button>}>
        lower body
      </Modal>
      {asking && <Modal open title="Upper" onClose={() => setAsking(false)}>upper body</Modal>}
    </>
  )
}

test('Escape closes only the dialog on top, and focus goes back into the one under it', async () => {
  const user = userEvent.setup()
  const onCloseLower = vi.fn()
  render(<Stacked onCloseLower={onCloseLower} />)

  await user.click(button('Ask'))
  expect(screen.getByRole('dialog', { name: 'Upper' })).toContainElement(document.activeElement as HTMLElement)
  await user.keyboard('{Escape}')

  expect(screen.queryByRole('dialog', { name: 'Upper' })).not.toBeInTheDocument()
  expect(onCloseLower).not.toHaveBeenCalled()
  expect(button('Ask')).toHaveFocus()
  // With the question answered, the lower dialog is the one on top.
  await user.keyboard('{Escape}')
  expect(onCloseLower).toHaveBeenCalledTimes(1)
})
