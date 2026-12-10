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

test('the dot keeps its size when the label wraps', () => {
  const { container } = render(<StatusPill status="syncing" label="Standing in for nyc-netagent-04" />)
  const dot = container.querySelector('span > span')
  expect(dot).toHaveStyle({ width: '8px', height: '8px', flexShrink: '0' })
})

test('a label of marked-up words stays one block beside the dot, so it wraps as one', () => {
  const label = <>Standing in for <span>nyc-netagent-04</span></>
  const { container } = render(<StatusPill status="syncing" label={label} />)

  const [dot, words] = Array.from((container.firstElementChild as HTMLElement).children)
  expect(dot).toHaveStyle({ width: '8px' })
  expect(words).toHaveTextContent('Standing in for nyc-netagent-04')
  expect(words.querySelector('span')).toHaveTextContent('nyc-netagent-04')
})
