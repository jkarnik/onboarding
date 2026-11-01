import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { SetupComingSoon } from './SetupComingSoon'

test('shows the integration name in the message', () => {
  render(<SetupComingSoon name="AWS VPC Flow Logs" onClose={() => {}} />)
  expect(screen.getByText(/setup for aws vpc flow logs is coming soon/i)).toBeInTheDocument()
})

test('clicking Close calls onClose', async () => {
  const onClose = vi.fn()
  render(<SetupComingSoon name="AWS VPC Flow Logs" onClose={onClose} />)
  const closeButtons = screen.getAllByRole('button', { name: /close/i })
  await userEvent.click(closeButtons[closeButtons.length - 1])
  expect(onClose).toHaveBeenCalled()
})
