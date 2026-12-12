import { render, screen } from '@testing-library/react'
import { TestRouter } from '../test/router'
import { AppRoutes } from './AppRoutes'

beforeEach(() => localStorage.clear())

test('renders the dashboard at /', () => {
  render(<TestRouter initialEntries={['/']}><AppRoutes /></TestRouter>)
  expect(screen.getByRole('heading', { name: 'Juniper Mist' })).toBeInTheDocument()
})

test('renders the integrations page at /integrations', () => {
  render(<TestRouter initialEntries={['/integrations']}><AppRoutes /></TestRouter>)
  expect(screen.getByText(/connect your first integration/i)).toBeInTheDocument()
})
