import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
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
