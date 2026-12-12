import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { setNotesOn } from '../../../components/notes/notesStore'
import { NETWORK_AGENT_KEY, getState, resetNetworkAgent, updateState } from '../data/networkAgentStore'
import type { DraftModelId } from '../data/profiles'
import {
  EXTRA_SCAN_TICKS, advanceDiscovery, advanceExtraScan, applyLiveMonitor, skipDiscovery, startDiscovery,
} from '../logic/discovery'
import { setTargetsText } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { connectInRegion, filledSample } from '../logic/testStates'
import { DraftedProfilePage } from '../review/DraftedProfilePage'
import { SetupPage } from './SetupPage'
import { StepDiscover } from './StepDiscover'

// Notes are on until someone turns them off, and their cards are notes too (role "note", like the separate
// network's callout), so the tests that are not about notes start with them off. The notes test turns them on.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

const LEAD = 'Finding the devices in your ranges and matching each one to a profile.'
const RUNNING_NOTE = 'Discovery keeps running if you leave this page. Come back any time to see where it is.'
const NOT_STARTED = "Discovery hasn't started yet."
const CONTINUE = 'Continue to Exclude devices'
// What the footer says beside its Continue while it is off.
const STILL_RUNNING = 'Discovery is still running.'
const START_FIRST = 'Start discovery in step 2 first.'
const BUILDING_SUMMARY =
  'Discovery finished: 10,756 devices found · 10,214 answer SNMP · 542 answer ping only. 3 device models are getting profiles drafted automatically'
const BUILT_SUMMARY =
  'Discovery finished: 10,756 devices found · 10,214 answer SNMP · 542 answer ping only. 3 device models got profiles drafted automatically'
const NOTHING_FOUND = 'No devices answered in these ranges.'
// The line under the list by model, by how many models found so far have no profile.
const RAISED = 'a pull request to the public profile library is raised automatically.'
const ONE_MODEL = `1 model has no profile. A profile is drafted for it from an SNMP walk and used at once, and ${RAISED}`
const TWO_MODELS =
  `2 models have no profile. For each, a profile is drafted from an SNMP walk and used at once, and ${RAISED}`
const THREE_MODELS =
  `3 models have no profile. For each, a profile is drafted from an SNMP walk and used at once, and ${RAISED}`

const MODELS: DraftModelId[] = ['ruckus-icx-8200-48pf', 'northlink-lte-200', 'voltrix-pdu-24']

// A demo in setup with the presenter's sample in step 2 (or just `targets` in place of its ranges),
// discovery started and `ticks` ticks in, on step 3 as Start discovery leaves it.
function discovering(ticks: number, targets?: string) {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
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

function renderStep(address = '/network-agent/setup/discover') {
  return render(
    <MemoryRouter initialEntries={[address]}>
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
const listOfModels = () => screen.getByRole('table', { name: 'Devices found, by model' })
// The banner's way on, which only a finished discovery has, and the footer's Continue, which is
// always there.
const continueButton = () => screen.queryByRole('button', { name: CONTINUE })
const footerContinue = () => screen.getByRole('button', { name: 'Continue' })
const heading = (name: string) => screen.queryByRole('heading', { level: 3, name })
// Whether `second` comes after `first` in the page.
const follows = (first: HTMLElement, second: HTMLElement) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)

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
  // The progress panel is there while the scan runs, with the devices found so far.
  expect(bar()).toBeInTheDocument()
  expect(heading('Found so far')).toBeInTheDocument()
})

// Nothing arrives before go live, so step 3 has no panel of flow and syslog senders. The panel of new device
// types, which listed each model with its three stages, is gone too: the list by model takes its place (below),
// and the stages show only on the Overview's New devices page, for a model that only a scheduled
// discovery finds. The mark and the line under that list say the profiles are drafted from an SNMP
// walk, so the walk is not among what the step leaves out.
test('no senders panel and no per-stage panel', () => {
  discovering(30)
  renderStep()
  // The drafts of the three models are at their last stage, where the old panel showed every line done.
  act(() => updateState(skipDiscovery))
  act(() => monitorEveryDraft())

  expect(heading('Flow and syslog senders')).not.toBeInTheDocument()
  expect(heading('New device types')).not.toBeInTheDocument()
  expect(screen.queryByText(/senders/)).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: /RUCKUS|Northlink|Voltrix/ })).not.toBeInTheDocument()
  expect(screen.queryByText(/profile creation skill/)).not.toBeInTheDocument()
  expect(screen.queryByText(/PR #/)).not.toBeInTheDocument()
})

// Advances the discovery on screen, a tick at a time, up to `ticks` ticks in.
function advanceTo(ticks: number) {
  act(() => {
    while (getState().discovery.ticks < ticks) updateState(advanceDiscovery)
  })
}

// The list of the devices found, by model, is under the progress panel, and under it the line about the models
// with no profile and what happens to them. The line is plain text and not in the status region, so that its
// count changing as models are found is not read out one by one.
test('the list by model is under the progress panel, with its line', () => {
  // The sample's first device with no profile is found on the 15th tick of 60, the second model on the 18th and
  // the third on the 41st.
  discovering(14)
  renderStep()
  const line = () => screen.queryByText(/ no profile\./)
  const table = () => screen.getByRole('table', { name: 'Devices found, by model' })
  // The list's heading is one level under step 3's own, and comes after it.
  expect(heading('Found so far')).toBeInTheDocument()
  expect(follows(screen.getByRole('heading', { level: 2, name: 'Discover' }), heading('Found so far')!)).toBe(true)
  expect(follows(bar() as HTMLElement, table())).toBe(true)
  expect(line()).not.toBeInTheDocument()

  advanceTo(15)
  expect(line()?.textContent).toBe(ONE_MODEL)
  advanceTo(17)
  expect(line()?.textContent).toBe(ONE_MODEL)
  advanceTo(18)
  expect(line()?.textContent).toBe(TWO_MODELS)
  advanceTo(40)
  expect(line()?.textContent).toBe(TWO_MODELS)
  advanceTo(41)
  expect(line()?.textContent).toBe(THREE_MODELS)
  expect(follows(table(), line() as HTMLElement)).toBe(true)
  expect(within(screen.getByRole('status')).queryByText(/no profile/)).not.toBeInTheDocument()

  // The end of the scan finds nothing more, so the line and its list stay as they were, headed Found.
  act(() => updateState(skipDiscovery))
  expect(line()?.textContent).toBe(THREE_MODELS)
  expect(heading('Found')).toBeInTheDocument()
  expect(within(table()).getAllByRole('button', { expanded: false })).toHaveLength(32)

  // The old list of the newest devices, and the line about drafts, are not on the step.
  expect(screen.queryByRole('table', { name: 'Devices found' })).not.toBeInTheDocument()
  expect(screen.queryByText(/is being drafted|are being drafted|you'll find/)).not.toBeInTheDocument()
})

// A model has the mark until its pull request merges, which the Demo menu does, so the profiles all
// being drafted changes the banner's words and not the line.
test('the line stays when the banner says the profiles got drafted', () => {
  discovering(10)
  renderStep()
  act(() => updateState(skipDiscovery))
  expect(within(screen.getByRole('status')).getByText(BUILDING_SUMMARY)).toBeInTheDocument()
  expect(screen.getByText(THREE_MODELS)).toBeInTheDocument()

  act(() => monitorEveryDraft())

  expect(within(screen.getByRole('status')).getByText(BUILT_SUMMARY)).toBeInTheDocument()
  expect(screen.getByText(THREE_MODELS)).toBeInTheDocument()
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

// The finished banner counts the devices found and the device models that get a profile drafted for them.
// It says the profiles are being drafted until every one of those drafts is monitoring.
test('the banner counts what was found', () => {
  discovering(10)
  renderStep()
  expect(screen.getByRole('status')).not.toHaveTextContent('Discovery finished')

  act(() => updateState(skipDiscovery))

  // The drafts have not started, so the three models are still getting their profiles.
  expect(within(screen.getByRole('status')).getByText(BUILDING_SUMMARY)).toBeInTheDocument()
  expect(screen.queryByText(RUNNING_NOTE)).not.toBeInTheDocument()

  // Once all three drafts are monitoring, the banner says they got their profiles.
  act(() => monitorEveryDraft())

  expect(within(screen.getByRole('status')).getByText(BUILT_SUMMARY)).toBeInTheDocument()
  expect(screen.queryByText(BUILDING_SUMMARY)).not.toBeInTheDocument()
})

test('the banner links to step 4', async () => {
  const user = userEvent.setup()
  discovering(10)
  renderStep()
  expect(screen.getByText(RUNNING_NOTE)).toBeInTheDocument()
  // While the scan runs the note is plain words, not the banner's card.
  expect(screen.getByRole('status').parentElement).not.toHaveStyle({ borderLeft: '3px solid var(--green)' })

  act(() => updateState(skipDiscovery))

  // The banner is the row around the status region and the button: a card with a green edge on the left.
  const status = screen.getByRole('status')
  const banner = status.parentElement as HTMLElement
  expect(within(status).getByText('✓')).toHaveStyle({ color: 'var(--green)' })
  expect(banner).toHaveStyle({ borderLeft: '3px solid var(--green)' })

  await user.click(within(banner).getByRole('button', { name: CONTINUE }))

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

  expect(
    within(screen.getByRole('status')).getByText('Discovery finished: 0 devices found'),
  ).toBeInTheDocument()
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
  expect(screen.queryByText(/no profile/)).not.toBeInTheDocument()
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
  expect(screen.getByText('About 45 min left')).toBeInTheDocument()
  expect(screen.getByText('98,304 of 196,608')).toBeInTheDocument()
  expect(within(screen.getByRole('status')).getByText(RUNNING_NOTE)).toBeInTheDocument()
})

// A drafted profile's screen leads back to this step with the model in the address, and step 3 opens that
// model's row. Any other address leaves every row closed.
test('Back from a drafted profile opens its model', () => {
  discovering(30)
  act(() => updateState(skipDiscovery))
  renderStep('/network-agent/setup/discover?model=ruckus-icx-8200-48pf')

  const button = (name: string) => within(listOfModels()).getByRole('button', { name: new RegExp(name) })
  expect(button('RUCKUS ICX 8200-48PF')).toHaveAttribute('aria-expanded', 'true')
  expect(
    screen.getByRole('list', { name: 'Devices of RUCKUS ICX 8200-48PF' }).textContent,
  ).toContain('10.64.18.138')
  // Only that row: the other drafts' rows and the standard profiles' are closed.
  expect(button('Northlink LTE-200')).toHaveAttribute('aria-expanded', 'false')
  expect(button('Poly VVX 450')).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getAllByRole('button', { expanded: true })).toHaveLength(1)
})

test('a model the address does not name for a draft opens no row', () => {
  discovering(30)
  act(() => updateState(skipDiscovery))
  renderStep('/network-agent/setup/discover?model=poly-vvx-450')

  expect(screen.queryByRole('button', { expanded: true })).not.toBeInTheDocument()
})

// The way there and back, through the screen: View drafted profile in an open row, then Back to Discover, which
// opens step 3 again with that row open, though the row was closed on the way.
test('View drafted profile and Back to Discover lead back to the open row', async () => {
  const user = userEvent.setup()
  discovering(30)
  act(() => updateState(skipDiscovery))
  // The screen is there once a draft's walk has started, which monitoring is far past.
  act(() => monitorEveryDraft())
  render(
    <MemoryRouter initialEntries={['/network-agent/setup/discover']}>
      <Routes>
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
        <Route path="/network-agent/profiles/:profileId/draft" element={<DraftedProfilePage />} />
      </Routes>
    </MemoryRouter>,
  )

  await user.click(within(listOfModels()).getByRole('button', { name: /RUCKUS ICX 8200-48PF/ }))
  await user.click(screen.getByRole('button', { name: 'View drafted profile' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Drafted profile: RUCKUS ICX 8200-48PF' })).toBeInTheDocument()

  await user.click(screen.getByRole('link', { name: /Back to Discover/ }))

  expect(screen.getByRole('heading', { level: 2, name: 'Discover' })).toBeInTheDocument()
  expect(within(listOfModels()).getByRole('button', { name: /RUCKUS ICX 8200-48PF/ })).toHaveAttribute(
    'aria-expanded', 'true',
  )
})

test('puts the banner and the callout above the progress panel, and the list by model under it', () => {
  discovering(30)
  renderStep()
  act(() => updateState(skipDiscovery))

  const banner = screen.getByRole('status').parentElement as HTMLElement
  const callout = screen.getByRole('note')
  const progress = bar() as HTMLElement
  const list = screen.getByRole('table', { name: 'Devices found, by model' })
  const line = screen.getByText(THREE_MODELS)

  expect(follows(banner, callout)).toBe(true)
  expect(follows(callout, progress)).toBe(true)
  expect(follows(progress, list)).toBe(true)
  expect(follows(list, line)).toBe(true)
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
  expect(region).toHaveTextContent('Discovery finished: 7,440 devices found · 7,190 answer SNMP · 250 answer ping only')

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
  expect(status).toHaveTextContent('Discovery finished: 7,440 devices found · 7,190 answer SNMP · 250 answer ping only')
  expect(within(status).getByText('Discovering new devices in 10.10.24.0/24…')).toBeInTheDocument()
  expect(continueButton()).toBeInTheDocument()

  // When it ends, its devices are counted, and the same region says what it found.
  act(() => {
    for (let i = 0; i < EXTRA_SCAN_TICKS; i++) updateState(advanceExtraScan)
  })
  expect(screen.getAllByRole('status')).toEqual([status])
  // The 255 new addresses are all taken by devices that answer SNMP, so no device answers only ping there.
  expect(status).toHaveTextContent('Discovery finished: 7,695 devices found · 7,445 answer SNMP · 250 answer ping only')
  expect(within(status).getByText('Found 255 new devices in 10.10.24.0/24.')).toBeInTheDocument()
})

// A scan of an added range has found and concluded nothing until it ends, so until then step 3 counts the
// addresses and calls out the ranges of the first discovery only, which covered two /16 ranges here.
test('an added range is neither counted nor called out until its scan has ended', () => {
  const answer = (range: string) =>
    `${range} didn't answer from nyc-netagent-01. It looks like a separate network. ` +
    'Install an agent inside it.'
  discovering(10, '10.64.0.0/16\n10.200.0.0/16')
  renderStep()
  act(() => updateState(skipDiscovery))
  expect(screen.getByText('131,072 of 131,072')).toBeInTheDocument()
  expect(screen.getAllByRole('note')).toHaveLength(1)
  expect(screen.getByText(answer('10.200.0.0/16'))).toBeInTheDocument()

  // 10.11.0.0/16 holds no device. While it is scanned the panel and the callouts stay as they were.
  act(() => {
    updateState((s) => applyLiveMonitor(setTargetsText(s, '10.64.0.0/16\n10.200.0.0/16\n10.11.0.0/16')))
  })
  const status = screen.getByRole('status')
  expect(within(status).getByText('Discovering new devices in 10.11.0.0/16…')).toBeInTheDocument()
  expect(screen.getByText('131,072 of 131,072')).toBeInTheDocument()
  expect(screen.getAllByRole('note')).toHaveLength(1)
  expect(screen.queryByText(answer('10.11.0.0/16'))).not.toBeInTheDocument()
  // The line under the bar is about the scan that runs, not the discovery that finished.
  expect(screen.getByText('Discovering 1 range · split across 4 containers to finish faster')).toBeInTheDocument()
  expect(screen.queryByText('Discovered 3 ranges')).not.toBeInTheDocument()

  // When the scan ends the range's addresses are counted, and nothing in it answered.
  act(() => {
    for (let i = 0; i < EXTRA_SCAN_TICKS; i++) updateState(advanceExtraScan)
  })
  expect(within(status).getByText('No new devices in 10.11.0.0/16.')).toBeInTheDocument()
  expect(screen.getByText('196,608 of 196,608')).toBeInTheDocument()
  expect(screen.getAllByRole('note')).toHaveLength(2)
  expect(screen.getByText(answer('10.11.0.0/16'))).toBeInTheDocument()
  expect(screen.getByText('Discovered 3 ranges')).toBeInTheDocument()
})

// The notes of step 3, in the notes layout the setup page puts the step in. jsdom does no layout and the layout
// counts a width it cannot measure as wide, so the cards are listed in its rail. The pins are found by their
// names ("Note 1") and the cards by their labels ("Note 1: Discovery progress"), and not by a role: the
// separate-network callout is a note too.
const pin = (n: number) => screen.queryByRole('img', { name: `Note ${n}` })
// The box a `Noted` puts round a block: the pin is in a corner span, inside the box.
const boxOfPin = (n: number) => pin(n)!.parentElement!.parentElement!
const cardNames = () =>
  screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))
// The callout for a range: the box with the role "note" round its message.
const calloutOf = (range: string) =>
  screen
    .getByText(new RegExp(`^${range.replace(/[./]/g, '\\$&')} didn't answer`))
    .closest<HTMLElement>('[role="note"]')

// The progress panel carries one note, the list by model one, and each separate-network callout one of its own.
// Numbers follow the order down the page, and the callouts come above the panel, so a callout's note is the first.
test('pins the progress, models and separate-network notes', () => {
  setNotesOn(true)
  // A quarter of the scan is the 15th tick of 60: until then no range is called out.
  discovering(14)
  renderStep()

  expect(cardNames()).toEqual(['Note 1: Discovery progress', 'Note 2: Devices by model'])
  expect(boxOfPin(1)).toContainElement(bar())
  expect(boxOfPin(1)).not.toContainElement(listOfModels())

  advanceTo(15)

  expect(cardNames()).toEqual([
    'Note 1: Separate network', 'Note 2: Discovery progress', 'Note 3: Devices by model',
  ])
  expect(boxOfPin(1)).toContainElement(calloutOf('10.200.0.0/16'))
  expect(boxOfPin(1)).not.toContainElement(bar())
  expect(boxOfPin(2)).toContainElement(bar())
  expect(boxOfPin(2)).not.toContainElement(calloutOf('10.200.0.0/16'))
  expect(boxOfPin(2)).not.toContainElement(listOfModels())
  // The first model with no profile is found on the same tick, and its line is in the models note's block.
  expect(boxOfPin(3)).toContainElement(listOfModels())
  expect(boxOfPin(3)).toContainElement(screen.getByText(ONE_MODEL))
  expect(boxOfPin(2)).not.toContainElement(screen.getByText(ONE_MODEL))
})

// In a narrow layout a note's card goes under its block, and so it does with no layout round the step, as here.
// The models note is pinned on the list, which is a block of its own: its heading, the table and the line under
// it, with the card after all three, and no pin inside the table.
test('the models note is pinned on the list', () => {
  setNotesOn(true)
  discovering(30)
  render(
    <MemoryRouter>
      <StepDiscover onBack={() => {}} onContinue={() => {}} />
    </MemoryRouter>,
  )

  const card = screen.getByLabelText(/^Note \d+: Devices by model$/)
  const box = card.parentElement!.parentElement!
  const line = screen.getByText(TWO_MODELS)

  expect(box).toContainElement(heading('Found so far'))
  expect(box).toContainElement(listOfModels())
  expect(box).toContainElement(line)
  expect(box).not.toContainElement(bar())
  expect(follows(line, card)).toBe(true)
  expect(within(listOfModels()).queryByRole('img', { name: /^Note/ })).not.toBeInTheDocument()
  // The heading row's margin stays inside the note's box, so the pin at the box's corner clears the count.
  expect(box.firstElementChild).toHaveStyle({ display: 'flow-root' })
  expect(box.firstElementChild).toContainElement(heading('Found so far'))
})

test('pins a note on each separate-network callout', () => {
  setNotesOn(true)
  discovering(0, '10.64.0.0/16\n10.200.0.0/16\n172.16.5.0/24')
  updateState(skipDiscovery)
  renderStep()

  expect(cardNames()).toEqual([
    'Note 1: Separate network', 'Note 2: Separate network', 'Note 3: Discovery progress',
    'Note 4: Devices by model',
  ])
  expect(boxOfPin(1)).toContainElement(calloutOf('10.200.0.0/16'))
  expect(boxOfPin(1)).not.toContainElement(calloutOf('172.16.5.0/24'))
  expect(boxOfPin(2)).toContainElement(calloutOf('172.16.5.0/24'))
  expect(boxOfPin(3)).toContainElement(bar())
  expect(boxOfPin(4)).toContainElement(listOfModels())
})

// Notes off takes the pins and the cards away and leaves the step as it was: the elements are the same ones,
// not new ones mounted in their place.
test('notes off takes the step 3 notes away and leaves the step as it was', () => {
  setNotesOn(true)
  discovering(16)
  renderStep()
  const progress = bar()
  const list = listOfModels()
  const callout = calloutOf('10.200.0.0/16')
  expect(cardNames()).toHaveLength(3)

  act(() => setNotesOn(false))

  expect(cardNames()).toEqual([])
  expect([1, 2, 3].map(pin)).toEqual([null, null, null])
  expect(bar()).toBe(progress)
  expect(listOfModels()).toBe(list)
  expect(calloutOf('10.200.0.0/16')).toBe(callout)
})

// A step 3 with no discovery shows no panel and no callout, so no note is pinned either.
test('pins no note before discovery has started', () => {
  setNotesOn(true)
  updateState(startSetup)
  updateState((s) => ({ ...s, currentStep: 'discover' }))
  renderStep()

  expect(screen.getByText(NOT_STARTED)).toBeInTheDocument()
  expect(cardNames()).toEqual([])
  expect(pin(1)).not.toBeInTheDocument()
})
