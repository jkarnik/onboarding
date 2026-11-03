import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import {
  REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN, failMachine, failureBanner, restoredText, startReplacement,
} from '../logic/recovery'
import { advance } from '../logic/simulation'
import { running } from '../logic/testStates'
import { RecoveryPanel } from './RecoveryPanel'

beforeEach(() => localStorage.clear())

const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `nyc-netagent-0${n}`)

// `count` ticks of the demo, with the panel on the page.
function tick(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(advance))
}

// The presenter's sample on `machines` machines with `name` stopped responding, one tick later: the
// tick drops the collectors that were saved under its name, as it does in the app.
const failed = (machines: number, name: string) => advance(failMachine(running(machines), name))

// The same with "Replace machine" pressed for it.
const replacing = (machines: number, name: string) =>
  startReplacement(failed(machines, name), name)

// True when `later` comes after `earlier` on the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

const BANNER =
  'nyc-netagent-02 stopped responding. Its 3 collectors moved to nyc-netagent-03 and nyc-netagent-04.'
const WAITING = 'Waiting for the new machine…'
const CREDENTIALS =
  'Credentials come from your New Relic account, stored encrypted, so the new machine gets them ' +
  'automatically. Nothing needs re-entering.'
const RESTORED =
  'Restored from your saved setup (version 6, saved 2 days ago). No re-discovery needed.'

test('a fleet whose machines all respond shows nothing at all', () => {
  updateState(() => running())
  const { container } = render(<RecoveryPanel />)

  expect(container).toBeEmptyDOMElement()
})

test('covered failure: four machines and the second stops, the banner says where its collectors went', () => {
  updateState(() => failed(4, TWO))
  render(<RecoveryPanel />)

  // The banner is a status, so a screen reader says it when it comes.
  expect(screen.getByRole('status')).toHaveTextContent(BANNER)
  expect(failureBanner(getState())).toBe(BANNER)
  // Nothing else to say: the machine has not been asked to be replaced, and the first machine, which
  // holds the listeners, still responds.
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
  expect(screen.queryByText(CREDENTIALS)).not.toBeInTheDocument()
  expect(screen.queryByText(/Your devices send/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Restored from/)).not.toBeInTheDocument()
})

test('covered failure: the banner stays while the machine is down, through the ticks', () => {
  updateState(() => failed(4, TWO))
  render(<RecoveryPanel />)

  tick(12)

  expect(screen.getByRole('status')).toHaveTextContent(BANNER)
})

// What the note about the listeners says when `what` is what the devices send.
const noteFor = (what: string) =>
  `Your devices send ${what} to 10.20.0.15. Give the new machine this IP or point your DNS name at it.`

test('the listener note: the first machine holds the listeners, so its failure names the address', () => {
  updateState(() => failed(3, ONE))
  render(<RecoveryPanel />)

  expect(screen.getByText(noteFor('flow and syslog'))).toBeInTheDocument()
})

test('the listener note names only the listeners that are on', () => {
  updateState(() => advance(failMachine(running(3, { syslog: false }), ONE)))
  const { unmount } = render(<RecoveryPanel />)
  expect(screen.getByText(noteFor('flow'))).toBeInTheDocument()
  unmount()

  updateState(() => advance(failMachine(running(3, { flow: false }), ONE)))
  render(<RecoveryPanel />)
  expect(screen.getByText(noteFor('syslog'))).toBeInTheDocument()
})

test('there is no listener note when another machine fails, or when no listener is on', () => {
  updateState(() => failed(3, TWO))
  const { unmount } = render(<RecoveryPanel />)
  expect(screen.queryByText(/Your devices send/)).not.toBeInTheDocument()
  unmount()

  updateState(() => advance(failMachine(running(3, { flow: false, syslog: false }), ONE)))
  render(<RecoveryPanel />)
  expect(screen.queryByText(/Your devices send/)).not.toBeInTheDocument()
})

test('offline: a replacement that is asked for shows its command, the wait and where the credentials come from', () => {
  updateState(() => replacing(3, TWO))
  render(<RecoveryPanel />)

  expect(screen.getByText(/^Replacing nyc-netagent-02\./)).toBeInTheDocument()
  expect(screen.getByText(WAITING)).toBeInTheDocument()
  expect(screen.getByText(CREDENTIALS)).toBeInTheDocument()
  // Nothing has joined yet, so there is nothing restored to tell.
  expect(screen.queryByText(/Restored from/)).not.toBeInTheDocument()
})

test('the command is masked as step 1 masks its own, and Copy puts the real one on the clipboard', async () => {
  const user = userEvent.setup()
  updateState(() => replacing(3, TWO))
  const { container } = render(<RecoveryPanel />)

  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))
  expect(container).not.toHaveTextContent(REPLACEMENT_TOKEN)

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  // The command is the first install's with the new token: not the one the first machine joined with.
  const copied = await navigator.clipboard.readText()
  expect(copied).toBe(installCommand(REPLACEMENT_TOKEN))
  expect(copied).not.toContain(JOIN_TOKEN)
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  expect(container).not.toHaveTextContent(REPLACEMENT_TOKEN)
})

test('the box keeps waiting until the last tick of the wait, and says nothing else meanwhile', () => {
  updateState(() => replacing(3, TWO))
  render(<RecoveryPanel />)

  tick(REPLACE_WAIT_TICKS - 1)

  expect(screen.getByText(WAITING)).toBeInTheDocument()
  expect(getState().recovery.replacing).toMatchObject({ name: TWO })
  expect(screen.queryByText(/Restored from/)).not.toBeInTheDocument()
})

test('restored: once the new machine joins, the box goes and the screen says what it restored from', () => {
  updateState(() => replacing(3, TWO))
  render(<RecoveryPanel />)

  tick(REPLACE_WAIT_TICKS)

  expect(screen.getByText(RESTORED)).toBeInTheDocument()
  expect(restoredText(getState())).toBe(RESTORED)
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
  expect(screen.queryByText(CREDENTIALS)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument()
  // The machine is back, so it has not stopped responding any more: no banner either.
  expect(screen.queryByText(/stopped responding/)).not.toBeInTheDocument()
})

test('restored: the message stays through the ticks, until the next failure takes it away', () => {
  updateState(() => replacing(4, TWO))
  render(<RecoveryPanel />)
  tick(REPLACE_WAIT_TICKS + 8)
  expect(screen.getByText(/^Restored from your saved setup \(version \d+, saved 2 days ago\)/))
    .toBeInTheDocument()

  act(() => updateState((s) => failMachine(s, THREE)))

  expect(screen.queryByText(/Restored from/)).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent(`${THREE} stopped responding.`)
})

test('the first machine fails with room on the others: the banner, the note, then the box', () => {
  updateState(() => replacing(4, ONE))
  render(<RecoveryPanel />)

  const banner = screen.getByRole('status')
  const note = screen.getByText(noteFor('flow and syslog'))
  const box = screen.getByText(WAITING)
  expect(banner).toHaveTextContent('nyc-netagent-01 stopped responding. Its 3 collectors moved to')
  expect(follows(banner, note)).toBe(true)
  expect(follows(note, box)).toBe(true)
})
