import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppErrorBoundary } from './AppErrorBoundary'

// vi.mock is hoisted above the imports, so the spies it uses are hoisted with it.
const { resetFirst, resetSecond } = vi.hoisted(() => ({ resetFirst: vi.fn(), resetSecond: vi.fn() }))
vi.mock('./registry', () => ({
  allDemoSections: [
    { label: 'First', Controls: () => null, reset: resetFirst },
    { label: 'Second', Controls: () => null, reset: resetSecond },
  ],
}))

// The screen throws until something mends it, the way a bad saved demo does until it is cleared.
let broken = true

function Screen() {
  if (broken) throw new Error('This screen cannot show the saved demo')
  return <p>The screen</p>
}

let consoleError: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  broken = true
  resetFirst.mockReset()
  resetSecond.mockReset()
  // Resetting the demo is what mends the screen.
  resetFirst.mockImplementation(() => {
    broken = false
  })
  // React logs the error it hands to the boundary; that log is expected here.
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => consoleError.mockRestore())

const renderScreen = () => render(<AppErrorBoundary><Screen /></AppErrorBoundary>)

const fallbackHeading = () =>
  screen.queryByRole('heading', { level: 1, name: 'Something went wrong on this screen' })

test('passes its children through while nothing throws', () => {
  broken = false
  renderScreen()

  expect(screen.getByText('The screen')).toBeInTheDocument()
  expect(fallbackHeading()).not.toBeInTheDocument()
})

test('replaces a child that throws with the fallback, and replaces nothing outside it', () => {
  render(
    <>
      <AppErrorBoundary><Screen /></AppErrorBoundary>
      <p>Outside the boundary</p>
    </>,
  )

  expect(fallbackHeading()).toBeInTheDocument()
  expect(screen.getByText('The demo data may be from an older version of these mocks.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Reset demo to empty' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  expect(screen.queryByText('The screen')).not.toBeInTheDocument()
  expect(screen.getByText('Outside the boundary')).toBeInTheDocument()
})

test('Reset demo to empty resets every section, then shows the screen again', async () => {
  const user = userEvent.setup()
  renderScreen()

  await user.click(screen.getByRole('button', { name: 'Reset demo to empty' }))

  expect(resetFirst).toHaveBeenCalledTimes(1)
  expect(resetSecond).toHaveBeenCalledTimes(1)
  expect(fallbackHeading()).not.toBeInTheDocument()
  expect(screen.getByText('The screen')).toBeInTheDocument()
})

test('Try again shows the screen again without resetting the demo', async () => {
  const user = userEvent.setup()
  renderScreen()

  // The screen is still broken, so it throws again and the fallback comes back.
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(fallbackHeading()).toBeInTheDocument()

  broken = false
  await user.click(screen.getByRole('button', { name: 'Try again' }))

  expect(fallbackHeading()).not.toBeInTheDocument()
  expect(screen.getByText('The screen')).toBeInTheDocument()
  expect(resetFirst).not.toHaveBeenCalled()
  expect(resetSecond).not.toHaveBeenCalled()
})
