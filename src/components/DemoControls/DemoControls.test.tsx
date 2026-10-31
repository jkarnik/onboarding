import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { DemoSection } from '../../app/types'
import { DemoControls } from './DemoControls'

const CONFIRM = 'This clears all demo data and returns to the start.'

const makeSection = (reset = vi.fn()): DemoSection => ({
  label: 'Network Agent',
  Controls: () => <button>Do thing</button>,
  reset,
})

const toggle = () => screen.getByRole('button', { name: /demo controls/i })

test('is collapsed by default and expands to show each section', async () => {
  const user = userEvent.setup()
  render(<DemoControls sections={[makeSection()]} />)
  expect(toggle()).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('Do thing')).not.toBeInTheDocument()

  await user.click(toggle())

  expect(toggle()).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('Network Agent')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Do thing' })).toBeInTheDocument()
})

test('reset asks for confirmation, then resets every section', async () => {
  const user = userEvent.setup()
  const reset = vi.fn()
  render(<DemoControls sections={[makeSection(reset)]} />)
  await user.click(toggle())

  await user.click(screen.getByRole('button', { name: 'Reset demo to empty' }))
  expect(reset).not.toHaveBeenCalled()
  expect(screen.getByText(CONFIRM)).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(reset).not.toHaveBeenCalled()
  expect(screen.queryByText(CONFIRM)).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Reset demo to empty' }))
  await user.click(screen.getByRole('button', { name: 'Reset' }))
  expect(reset).toHaveBeenCalledTimes(1)
  expect(screen.queryByText(CONFIRM)).not.toBeInTheDocument()
})

test('renders nothing when no feature has demo controls', () => {
  const { container } = render(<DemoControls sections={[]} />)
  expect(container).toBeEmptyDOMElement()
})

test('shows and resets every contributing section, not just the first', async () => {
  const user = userEvent.setup()
  const resetAgent = vi.fn()
  const resetDevices = vi.fn()
  const devices: DemoSection = {
    label: 'Devices', Controls: () => <button>Add device</button>, reset: resetDevices,
  }
  render(<DemoControls sections={[makeSection(resetAgent), devices]} />)
  await user.click(toggle())
  expect(screen.getByText('Network Agent')).toBeInTheDocument()
  expect(screen.getByText('Devices')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add device' })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Reset demo to empty' }))
  await user.click(screen.getByRole('button', { name: 'Reset' }))
  expect(resetAgent).toHaveBeenCalledTimes(1)
  expect(resetDevices).toHaveBeenCalledTimes(1)
})

test('collapses on a second click and forgets a pending reset confirmation', async () => {
  const user = userEvent.setup()
  render(<DemoControls sections={[makeSection()]} />)
  await user.click(toggle())
  await user.click(screen.getByRole('button', { name: 'Reset demo to empty' }))
  expect(screen.getByText(CONFIRM)).toBeInTheDocument()

  await user.click(toggle())
  expect(toggle()).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('Do thing')).not.toBeInTheDocument()

  await user.click(toggle())
  expect(screen.queryByText(CONFIRM)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Reset demo to empty' })).toBeInTheDocument()
})
