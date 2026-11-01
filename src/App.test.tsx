import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import App from './App'
import { NETWORK_AGENT_KEY, updateState } from './features/network-agent/data/networkAgentStore'
import type { Machine } from './features/network-agent/types'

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

// Loading a save repairs a slice of the wrong shape, so a bad save no longer crashes a screen. What
// a reducer hands to updateState is kept as it is, with no repair, so a bug that saves machines of
// null still reaches the install step this way, and crashes it the moment it renders.
function renderCrashedInstallStep() {
  updateState((s) => ({ ...s, status: 'setup', machines: null as unknown as Machine[] }))
  return render(
    <MemoryRouter initialEntries={['/network-agent/setup/install']}><App /></MemoryRouter>,
  )
}

const fallbackHeading = () =>
  screen.queryByRole('heading', { level: 1, name: 'Something went wrong on this screen' })

describe('when a screen crashes', () => {
  // React logs the error it hands to the boundary; that log is expected here.
  let consoleError: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    // The Network Agent's ticker runs `advance` on the broken save too, and throws in a timer,
    // outside React, if a slow run lets one tick fire. These tests are about the screen, so the
    // interval is faked and never advanced.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  })
  afterEach(() => {
    vi.useRealTimers()
    consoleError.mockRestore()
  })

  test('only the screen is replaced, so the nav and the Demo controls stay reachable', () => {
    renderCrashedInstallStep()

    expect(fallbackHeading()).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Integrations' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /demo controls/i })).toBeInTheDocument()
  })

  test('Reset demo to empty clears the saved demo and lands on the overview', async () => {
    const user = userEvent.setup()
    renderCrashedInstallStep()

    await user.click(screen.getByRole('button', { name: 'Reset demo to empty' }))

    expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
    expect(fallbackHeading()).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Deploy the Network Agent' })).toBeInTheDocument()
  })

  test('moving to another page leaves the fallback behind', async () => {
    const user = userEvent.setup()
    renderCrashedInstallStep()

    // Not Integrations: that page lists the Network Agent's setup, so it reads the same broken save.
    await user.click(screen.getByRole('link', { name: 'Tagging rules' }))

    expect(fallbackHeading()).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Tagging rules' })).toBeInTheDocument()
  })
})
