import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import App from '../../../App'
import { setNotesOn } from '../../../components/notes/notesStore'
import { updateState } from '../data/networkAgentStore'
import { draftedProfilePath } from '../logic/draftedProfile'
import { discovered } from '../logic/testStates'

beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})
// The spy on scrollIntoView goes back to the setup's stub.
afterEach(() => vi.restoreAllMocks())

const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true }
const NORTHLINK = 'northlink-lte-200'

// Back to Discover, through the real shell: AppShell puts <main> back at the top whenever the path
// changes, in an effect that runs after the new step's own, so the row the list reopens has to be
// scrolled into view after that reset, or the reset scrolls it away again.
test('Back to Discover scrolls the reopened row into view after the shell resets main to the top', async () => {
  const user = userEvent.setup()
  // Step 3, as the customer is on it when they open the draft's screen from its list.
  updateState(() => ({ ...discovered(), currentStep: 'discover' }))
  const back = `/network-agent/setup/discover?model=${NORTHLINK}`
  render(
    <MemoryRouter initialEntries={[draftedProfilePath(NORTHLINK, back)]} future={ROUTER_FUTURE}>
      <App />
    </MemoryRouter>,
  )
  // What happens to <main>'s scroll and to the row, in order, from the click on.
  const log: string[] = []
  const main = screen.getByRole('main')
  Object.defineProperty(main, 'scrollTop', {
    configurable: true,
    get: () => 0,
    set: (top: number) => { log.push(`main scrollTop=${top}`) },
  })
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
    log.push(`scrollIntoView on ${this.textContent}`)
  })

  await user.click(screen.getByRole('link', { name: 'Back to Discover' }))

  await waitFor(() => expect(scroll).toHaveBeenCalled())
  expect(log).toEqual(['main scrollTop=0', 'scrollIntoView on ▾Northlink LTE-200'])
  // Once only: no further call comes after the next frames.
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(scroll).toHaveBeenCalledTimes(1)
})
