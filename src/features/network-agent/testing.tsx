// Helpers that the Network Agent's test files share. Only tests import this file.
import { screen } from '@testing-library/react'
import { NETWORK_AGENT_KEY, getState, resetNetworkAgent } from './data/networkAgentStore'

// A reload: what the store saved is read again, as the store does when the page opens. Resetting first
// drops the copy the store keeps in memory, so the next read is a real load of the saved string.
export function reload() {
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  localStorage.setItem(NETWORK_AGENT_KEY, raw)
  return getState()
}

// The pin a `Noted` puts on a block, found by its number (null when there is none).
export const pin = (n: number) => screen.queryByRole('img', { name: `Note ${n}` })
// The box a `Noted` puts round a block: the pin is in a corner span, inside the box.
export const boxOfPin = (n: number) => pin(n)!.parentElement!.parentElement!

// userEvent.setup() puts a clipboard stub on navigator, and the tests that refuse the copy swap in their
// own with `setClipboard`. A test file that does so runs `afterEach(restoreClipboard)`, which puts
// navigator back the way it started: jsdom has no clipboard.
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

export function setClipboard(clipboard: unknown) {
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
}

export function restoreClipboard() {
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard)
  else Reflect.deleteProperty(navigator, 'clipboard')
}
