import { render, screen } from '@testing-library/react'
import { StatusPill } from './StatusPill'

test('renders human label for each status', () => {
  const { rerender } = render(<StatusPill status="connected" />)
  expect(screen.getByText('Connected')).toBeInTheDocument()
  rerender(<StatusPill status="error" />)
  expect(screen.getByText('Error')).toBeInTheDocument()
})

test('a label replaces the status text and keeps the status colour', () => {
  render(<StatusPill status="syncing" label="Setting up · step 3 of 6" />)
  expect(screen.getByText('Setting up · step 3 of 6')).toHaveStyle({ color: 'var(--muted)' })
  expect(screen.queryByText('Syncing')).not.toBeInTheDocument()
})
