import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from './App'

beforeEach(() => localStorage.clear())

test('shows the Integrations nav link', () => {
  render(<MemoryRouter><App /></MemoryRouter>)
  expect(screen.getByRole('link', { name: 'Integrations' })).toBeInTheDocument()
})

// The shell mounts every registered feature's background and the shared Demo controls panel.
// The panel renders nothing until a feature in the real registry adds a demo section.
test('mounts the Demo controls from the real registry', () => {
  render(<MemoryRouter><App /></MemoryRouter>)
  expect(screen.getByRole('button', { name: /demo controls/i })).toBeInTheDocument()
})

test('navigates to the integrations route', () => {
  render(<MemoryRouter initialEntries={['/integrations']}><App /></MemoryRouter>)
  expect(screen.getByText(/connect your first integration/i)).toBeInTheDocument()
})
