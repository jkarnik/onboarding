import { vi } from 'vitest'
// vi.mock is hoisted above the imports, so keep JSX out of the factory.
vi.mock('./registry', () => ({
  allBackgrounds: [() => 'bg running'],
  allDemoSections: [{ label: 'Fake', Controls: () => null, reset: () => {} }],
}))
import { render, screen } from '@testing-library/react'
import { AppBackground } from './AppBackground'

test('mounts every feature background and the demo controls panel', () => {
  render(<AppBackground />)
  expect(screen.getByText('bg running')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /demo controls/i })).toBeInTheDocument()
})
