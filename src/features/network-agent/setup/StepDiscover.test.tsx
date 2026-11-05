import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { NETWORK_AGENT_KEY, getState, resetNetworkAgent, updateState } from '../data/networkAgentStore'
import type { DraftModelId } from '../data/profiles'
import {
  EXTRA_SCAN_TICKS, advanceDiscovery, advanceExtraScan, skipDiscovery, startDiscovery,
} from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setTargetsText } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { SetupPage } from './SetupPage'

beforeEach(() => localStorage.clear())

const LEAD = 'Finding the devices in your ranges and matching each one to a profile.'
const RUNNING_NOTE = 'Discovery keeps running if you leave this page. Come back any time to see where it is.'
const NOT_STARTED = "Discovery hasn't started yet."
const CONTINUE = 'Continue to Exclude devices'
// What the footer says beside its Continue while it is off.
const STILL_RUNNING = 'Discovery is still running.'
const START_FIRST = 'Start discovery in step 2 first.'
const BUILDING_SUMMARY =
  'Discovery finished: 10,214 devices. 3 new device types are getting profiles automatically'
const BUILT_SUMMARY = 'Discovery finished: 10,214 devices. 3 new device types got profiles automatically'
const NOTHING_FOUND = 'No devices answered in these ranges.'

const MODELS: DraftModelId[] = ['ruckus-icx-8200-48pf', 'northlink-lte-200', 'voltrix-pdu-24']

// A demo in setup with the presenter's sample in step 2 (or just `targets` in place of its ranges),
// discovery started and `ticks` ticks in, on step 3 as Start discovery leaves it.
function discovering(ticks: number, targets?: string) {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  if (targets !== undefined) updateState((s) => setTargetsText(s, targets))
  updateState(startDiscovery)
  for (let i = 0; i < ticks; i++) updateState(advanceDiscovery)
  updateState((s) => ({ ...s, currentStep: 'discover' }))
}

// Puts every model with no profile at monitoring, whatever the drafts' own schedule would have them
// at by now. That schedule is drafts.test.ts's to test.
function monitorEveryDraft() {
  updateState((s) => {
    const drafts = { ...s.drafts }
    for (const id of MODELS) drafts[id] = { stage: 'monitoring', ticksInStage: 0, merged: false }
    return { ...s, drafts }
  })
}

function renderStep() {
  return render(
    <MemoryRouter initialEntries={['/network-agent/setup/discover']}>
      <Routes>
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

// A reload: what the store saved is read again, as it is when the page opens. Resetting first drops
// the copy the store keeps in memory, so the next read is a real load of the saved string. This is
// logic/discovery.test.ts's helper of the same name.
function reload() {
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  localStorage.setItem(NETWORK_AGENT_KEY, raw)
  return getState()
}

const bar = () => screen.queryByRole('progressbar', { name: 'Discovery progress' })
// The banner's way on, which only a finished discovery has, and the footer's Continue, which is
// always there.
const continueButton = () => screen.queryByRole('button', { name: CONTINUE })
const footerContinue = () => screen.getByRole('button', { name: 'Continue' })
const heading = (name: string) => screen.queryByRole('heading', { level: 3, name })

// An item of the progress indicator, found by its data-active marker because the steps have lists of
// their own.
const stepItem = (label: string) =>
  screen
    .getAllByRole('listitem')
    .find((li) => li.hasAttribute('data-active') && li.textContent?.endsWith(label))!

test('runs in the background and says so', () => {
  discovering(10)
  renderStep()

  expect(screen.getByRole('heading', { level: 2, name: 'Discover' })).toBeInTheDocument()
  expect(screen.getByText(LEAD)).toHaveStyle({ color: 'var(--muted)' })
  // The note is in the status region, in muted words. Nothing has finished, so no way on to step 4.
  expect(within(screen.getByRole('status')).getByText(RUNNING_NOTE)).toHaveStyle({ color: 'var(--muted)' })
  expect(continueButton()).not.toBeInTheDocument()
  // The bar and the two side panels are there while the scan runs, even before a new type is found.
  expect(bar()).toBeInTheDocument()
  expect(heading('Flow and syslog senders')).toBeInTheDocument()
  expect(heading('New device types')).toBeInTheDocument()
})

test('one status region holds the note, then the summary, and the way on is beside it', () => {
  discovering(10)
  renderStep()

  // The region is on the page from the start, because a region that arrives already filled is not
  // announced by a screen reader. It holds the note, and nothing else is a status.
  const region = screen.getByRole('status')
  expect(screen.getAllByRole('status')).toHaveLength(1)
  expect(region).toHaveTextContent(RUNNING_NOTE)
  expect(within(region).queryByText('✓')).not.toBeInTheDocument()

  act(() => updateState(skipDiscovery))

  // It is the same element, now holding the mark and the summary in place of the note.
  expect(screen.getAllByRole('status')).toHaveLength(1)
  expect(screen.getByRole('status')).toBe(region)
  expect(region.isConnected).toBe(true)
  expect(region).toHaveTextContent(BUILDING_SUMMARY)
  expect(within(region).getByText('✓')).toBeInTheDocument()
  expect(region).not.toHaveTextContent(RUNNING_NOTE)

  // Continue is next to the region in the banner row, and not in the region, so it is not read out
  // with the summary.
  const button = screen.getByRole('button', { name: CONTINUE })
  expect(region).not.toContainElement(button)
  expect(button.parentElement).toBe(region.parentElement)
})

test('shows the banner and moves on to step 4', async () => {
  const user = userEvent.setup()
  discovering(10)
  renderStep()
  expect(screen.getByText(RUNNING_NOTE)).toBeInTheDocument()
  // While the scan runs the note is plain words, not the banner's card.
  expect(screen.getByRole('status').parentElement).not.toHaveStyle({ borderLeft: '3px solid var(--green)' })

  act(() => updateState(skipDiscovery))

  // The drafts have not started, so the new types are still getting their profiles. The banner is
  // the row around the status region and the button: a card with a green edge on the left.
  const status = screen.getByRole('status')
  const banner = status.parentElement as HTMLElement
  expect(within(status).getByText(BUILDING_SUMMARY)).toBeInTheDocument()
  expect(within(status).getByText('✓')).toHaveStyle({ color: 'var(--green)' })
  expect(banner).toHaveStyle({ borderLeft: '3px solid var(--green)' })
  expect(within(banner).getByRole('button', { name: CONTINUE })).toBeInTheDocument()
  expect(screen.queryByText(RUNNING_NOTE)).not.toBeInTheDocument()

  // Once all three drafts are monitoring, the banner says they got their profiles.
  act(() => monitorEveryDraft())

  expect(within(screen.getByRole('status')).getByText(BUILT_SUMMARY)).toBeInTheDocument()
  expect(screen.queryByText(BUILDING_SUMMARY)).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: CONTINUE }))

  expect(screen.getByText(/^Step 4 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Exclude devices' })).toBeInTheDocument()
  expect(getState().currentStep).toBe('exclude')
})

// The footer's Continue is the second way on to step 4, beside the banner's. It waits for the
// discovery to finish, and says so.
test('Continue waits for discovery', async () => {
  const user = userEvent.setup()
  discovering(10)
  renderStep()

  expect(footerContinue()).toBeDisabled()
  expect(screen.getByText(STILL_RUNNING)).toBeInTheDocument()
  expect(footerContinue()).toHaveAccessibleDescription(STILL_RUNNING)
  expect(continueButton()).not.toBeInTheDocument()

  act(() => updateState(skipDiscovery))

  expect(footerContinue()).toBeEnabled()
  expect(screen.queryByText(STILL_RUNNING)).not.toBeInTheDocument()
  // The banner still has its own button, and the footer's does the same.
  expect(continueButton()).toBeInTheDocument()
  await user.click(footerContinue())

  expect(screen.getByText(/^Step 4 of 6/)).toBeInTheDocument()
  expect(getState().currentStep).toBe('exclude')
})

test('before discovery has started, Continue says to start it in step 2', () => {
  updateState(startSetup)
  updateState((s) => ({ ...s, currentStep: 'discover' }))
  renderStep()

  expect(footerContinue()).toBeDisabled()
  expect(screen.getByText(START_FIRST)).toBeInTheDocument()
  expect(screen.queryByText(STILL_RUNNING)).not.toBeInTheDocument()
})

test('calls out a separate network once a quarter is scanned', () => {
  // The sample scan takes 60 ticks, and the range nothing answers in is flagged at a quarter of it.
  discovering(14)
  renderStep()

  expect(screen.queryByRole('note')).not.toBeInTheDocument()

  act(() => updateState(advanceDiscovery))

  const note = screen.getByRole('note')
  expect(
    within(note).getByText(
      "10.200.0.0/16 didn't answer from nyc-netagent-01. It looks like a separate network. Install an agent inside it.",
    ),
  ).toBeInTheDocument()
  // It offers the same command as step 1, with a Copy button of its own.
  expect(within(note).getByRole('button', { name: 'Copy' })).toBeInTheDocument()
  expect(screen.getAllByRole('note')).toHaveLength(1)
})

test('shows a scan that found nothing', async () => {
  const user = userEvent.setup()
  discovering(0, '10.200.0.0/16')
  renderStep()

  act(() => updateState(skipDiscovery))

  expect(within(screen.getByRole('status')).getByText('Discovery finished: 0 devices')).toBeInTheDocument()
  expect(screen.getAllByRole('note')).toHaveLength(1)
  expect(screen.getByText(NOTHING_FOUND)).toBeInTheDocument()
  expect(heading('Found')).toBeInTheDocument()

  // Nothing found is still a finished discovery, so the customer can go on.
  await user.click(screen.getByRole('button', { name: CONTINUE }))

  expect(screen.getByText(/^Step 4 of 6/)).toBeInTheDocument()
  expect(getState().currentStep).toBe('exclude')
})

test('sends an idle discovery back to step 2', async () => {
  const user = userEvent.setup()
  // Only a state that was edited by hand gets here: a saved step 3 with no snapshot is sent back to
  // step 2 when it loads. So the step is put on 3 here, with discovery never started.
  updateState(startSetup)
  updateState((s) => ({ ...s, currentStep: 'discover' }))
  renderStep()

  expect(screen.getByText(/^Step 3 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Discover' })).toBeInTheDocument()
  expect(screen.getByText(LEAD)).toBeInTheDocument()
  expect(screen.getByText(NOT_STARTED)).toBeInTheDocument()
  // Zeros would be misleading, so no panel shows, and there is no banner with a way on (the footer's
  // Continue is off). The live list's heading reads "Found so far" while the scan runs and "Found" once
  // it is done.
  expect(bar()).not.toBeInTheDocument()
  expect(heading('Found so far')).not.toBeInTheDocument()
  expect(heading('Found')).not.toBeInTheDocument()
  expect(heading('Flow and syslog senders')).not.toBeInTheDocument()
  expect(heading('New device types')).not.toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(continueButton()).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Back to What to monitor' }))

  expect(screen.getByText(/^Step 2 of 6/)).toBeInTheDocument()
  // Going back only opens the step. The saved place to resume stays where it was.
  expect(getState().currentStep).toBe('discover')
})

test('reopens half way through with half the counts', () => {
  // A reload shows the saved tick: 30 of the sample's 60. It is saved, then read back from storage
  // as the page does when it opens, before the step is rendered.
  discovering(30)
  const saved = getState()

  expect(reload()).not.toBe(saved) // a new object, parsed from the saved string
  renderStep()

  expect(bar()).toHaveAttribute('aria-valuenow', '50')
  expect(screen.getByText('About 45 min left · 96 workers in use')).toBeInTheDocument()
  expect(screen.getByText('98,304 of 196,608')).toBeInTheDocument()
  expect(within(screen.getByRole('status')).getByText(RUNNING_NOTE)).toBeInTheDocument()
})

test('puts the banner and the notes above the panels, and senders above new device types', () => {
  discovering(30)
  renderStep()
  act(() => updateState(skipDiscovery))

  const follows = (first: HTMLElement, second: HTMLElement) =>
    Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)
  const banner = screen.getByRole('status').parentElement as HTMLElement
  const note = screen.getByRole('note')
  const progress = bar() as HTMLElement
  const senders = heading('Flow and syslog senders') as HTMLElement
  const newTypes = heading('New device types') as HTMLElement

  expect(follows(banner, note)).toBe(true)
  expect(follows(note, progress)).toBe(true)
  expect(follows(progress, senders)).toBe(true)
  expect(follows(senders, newTypes)).toBe(true)
})

// Going back to step 2 after the first discovery is done: an added range is discovered on its own, and
// step 3 shows that scan in its status region, as the setup summary does once live. The first discovery
// is not run again, so step 4 stays open.
test('after finishing and going on, an added range is scanned on its own and step 3 shows the scan', async () => {
  const user = userEvent.setup()
  discovering(10, '10.64.0.0/16')
  renderStep()
  act(() => updateState(skipDiscovery))
  const region = screen.getByRole('status')
  expect(region).toHaveTextContent('Discovery finished: 7,190 devices')

  // Continue opens step 4 and saves it as the place to resume.
  await user.click(screen.getByRole('button', { name: CONTINUE }))
  expect(getState().currentStep).toBe('exclude')

  // Step 2 opens from the progress steps. A range added to it is discovered by the footer's button.
  await user.click(stepItem('What to monitor'))
  expect(screen.getByText(/^Step 2 of 6/)).toBeInTheDocument()
  act(() => updateState((s) => setTargetsText(s, '10.64.0.0/16\n10.10.24.0/24')))
  await user.click(screen.getByRole('button', { name: 'Discover the new ranges' }))

  // Step 3 opens on the first discovery, still done, with the new range's scan under its banner.
  expect(screen.getByText(/^Step 3 of 6/)).toBeInTheDocument()
  expect(getState()).toMatchObject({ currentStep: 'exclude', discovery: { status: 'done' } })
  const status = screen.getByRole('status')
  expect(status).toHaveTextContent('Discovery finished: 7,190 devices')
  expect(within(status).getByText('Discovering new devices in 10.10.24.0/24…')).toBeInTheDocument()
  expect(continueButton()).toBeInTheDocument()

  // When it ends, its devices are counted, and the same region says what it found.
  act(() => {
    for (let i = 0; i < EXTRA_SCAN_TICKS; i++) updateState(advanceExtraScan)
  })
  expect(screen.getAllByRole('status')).toEqual([status])
  expect(status).toHaveTextContent('Discovery finished: 7,445 devices')
  expect(within(status).getByText('Found 255 new devices in 10.10.24.0/24.')).toBeInTheDocument()
})
