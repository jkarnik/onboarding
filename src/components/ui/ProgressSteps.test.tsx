import { render, screen } from '@testing-library/react'
import { ProgressSteps } from './ProgressSteps'

const steps = [
  { key: 'a', label: 'Connect' },
  { key: 'b', label: 'Scope' },
  { key: 'c', label: 'Tags', optional: true },
]

test('marks active step and shows optional badge', () => {
  render(<ProgressSteps steps={steps} activeIndex={1} />)
  expect(screen.getByText('Scope').closest('[data-active="true"]')).not.toBeNull()
  expect(screen.getByText(/optional/i)).toBeInTheDocument()
})

test('marks steps before the furthest reached as done', () => {
  render(<ProgressSteps steps={steps} activeIndex={0} reachedIndex={2} />)

  const [first, second, third] = screen.getAllByRole('listitem')
  // The open step stays the open step, even though it comes before the furthest reached.
  expect(first).toHaveStyle({ color: 'var(--text)' })
  // A step between the open one and the furthest reached is done.
  expect(second).toHaveStyle({ color: 'var(--green)' })
  // The furthest reached step is where the user got to, so it isn't finished yet.
  expect(third).toHaveStyle({ color: 'var(--muted)' })
})

test('keeps the old behaviour without reachedIndex', () => {
  render(<ProgressSteps steps={steps} activeIndex={1} />)

  const [first, second, third] = screen.getAllByRole('listitem')
  expect(first).toHaveStyle({ color: 'var(--green)' })
  expect(second).toHaveStyle({ color: 'var(--text)' })
  expect(third).toHaveStyle({ color: 'var(--muted)' })
})
