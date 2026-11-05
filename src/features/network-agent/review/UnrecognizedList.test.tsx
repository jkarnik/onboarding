import { beforeEach, expect, test } from 'vitest'
import type { ComponentProps } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { updateState } from '../data/networkAgentStore'
import type { DraftModelId } from '../data/profiles'
import { advanceDiscovery, skipDiscovery, startDiscovery } from '../logic/discovery'
import { mergeDraftPr } from '../logic/drafts'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setTargetsText } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { advance } from '../logic/simulation'
import type { DraftStage } from '../types'
import { UnrecognizedList } from './UnrecognizedList'

beforeEach(() => localStorage.clear())

const RUCKUS: DraftModelId = 'ruckus-icx-8200-48pf'
const LTE: DraftModelId = 'northlink-lte-200'
const PDU: DraftModelId = 'voltrix-pdu-24'

// The page the list is on in these tests: the Profiles page, which is where the list lives.
const LIST_PAGE = '/network-agent/profiles'

// The first tick of the ticker starts the walks, and a walk and a draft take four ticks each: after
// this many, every model discovery found is monitoring with its draft.
const ALL_MONITORING = 9

// A demo in setup with the presenter's sample in step 2 (or just `targets` in place of its ranges)
// and discovery started.
function scanning(targets?: string) {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  if (targets !== undefined) updateState((s) => setTargetsText(s, targets))
  updateState(startDiscovery)
}

// The same scan run to its end by the presenter's skip, and `ticks` ticks of the ticker after that.
function discovered(ticks: number, targets?: string) {
  scanning(targets)
  updateState(skipDiscovery)
  for (let i = 0; i < ticks; i++) updateState(advance)
}

// Puts one model at a stage, whatever the drafts' own schedule would have it at by now. That
// schedule is drafts.test.ts's to test, so these tests set the stage they want to see.
function setStage(id: DraftModelId, stage: DraftStage) {
  updateState((s) => ({
    ...s, drafts: { ...s.drafts, [id]: { stage, ticksInStage: 0, merged: false } },
  }))
}

// Says where the router is, so that a test can see whether a click moved it, and what the router
// keeps with the address: the state of the history entry the customer is on, as text. "null" is an
// entry with none.
function Where() {
  const { pathname, search, state } = useLocation()
  return (
    <>
      <p data-testid="where">{pathname + search}</p>
      <p data-testid="carried">{JSON.stringify(state)}</p>
    </>
  )
}

const where = () => screen.getByTestId('where').textContent
const carried = () => screen.getByTestId('carried').textContent

// The editor's page, as far as these tests go: a marker, and a way back as the browser's Back button
// leads.
function EditorStandIn() {
  const navigate = useNavigate()
  return (
    <>
      <p>The editor</p>
      <button type="button" onClick={() => navigate(-1)}>Back</button>
    </>
  )
}

// The list on `at`, any address of the Network Agent, or one with the state the router carries to it,
// with a marker where the editor would be. `props` are the list's own, for the test that sets any.
function renderList(
  at: string | Partial<Location> = LIST_PAGE,
  props: ComponentProps<typeof UnrecognizedList> = {},
) {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <Where />
      <Routes>
        <Route path="/network-agent/profiles/:profileId/edit" element={<EditorStandIn />} />
        <Route path="*" element={<UnrecognizedList {...props} />} />
      </Routes>
    </MemoryRouter>,
  )
}

// A card is a section named after its model, so the sections are the models in the order shown.
const namesListed = () =>
  screen.queryAllByRole('region').map((section) => section.getAttribute('aria-label') as string)

const cardOf = (name: string) => screen.getByRole('region', { name })

// A card's three lines, each as its mark and its words.
function linesOf(name: string) {
  return within(cardOf(name)).getAllByRole('listitem').map((item) => ({
    mark: item.children[0] as HTMLElement,
    words: item.children[1] as HTMLElement,
  }))
}

const NOTICE_FIRST =
  '3 device models had no profile, so we built profiles from SNMP walks and opened pull requests ' +
  'to the New Relic profile repo. Until each pull request merges, its draft profile is stored in ' +
  'your New Relic account.'
const NOTICE_SECOND =
  'The pull requests contain only the profiles, never the walk data or anything that identifies you.'

const RUCKUS_NAME = 'RUCKUS ICX 8200-48PF'
const LTE_NAME = 'Northlink LTE-200'
const PDU_NAME = 'Voltrix PDU-24'

// What each card says under its model's name, and the number of its pull request.
const CARDS = [
  {
    id: RUCKUS, name: RUCKUS_NAME, pr: 482, oid: '1.3.6.1.4.1.1991.1.3.68.2.3',
    devices: '48 devices in 24 ranges: 10.64.18.128/26, 10.64.18.192/26, 10.64.19.0/26 and 21 more',
  },
  {
    id: LTE, name: LTE_NAME, pr: 483, oid: '1.3.6.1.4.1.65001.1.200',
    devices: '30 devices in 30 ranges: 10.64.0.0/26, 10.64.0.64/26, 10.64.0.128/26 and 27 more',
  },
  {
    id: PDU, name: PDU_NAME, pr: 484, oid: '1.3.6.1.4.1.65002.2.24',
    devices: '40 devices in 10.10.16.0/21', // all in one data center: one range and no list
  },
]

test('shows the notice and three cards', () => {
  discovered(ALL_MONITORING)
  renderList()

  // The notice is a panel of its own, with the two parts of what it says as its two paragraphs.
  const notice = screen.getByRole('note')
  expect([...notice.children].map((part) => part.textContent)).toEqual([NOTICE_FIRST, NOTICE_SECOND])

  // The cards follow in the order of the catalog, below the notice.
  expect(namesListed()).toEqual([RUCKUS_NAME, LTE_NAME, PDU_NAME])
  expect(notice.compareDocumentPosition(cardOf(RUCKUS_NAME))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)

  for (const { name, oid, devices } of CARDS) {
    const card = within(cardOf(name))
    expect(card.getByRole('heading', { level: 3, name })).toBeInTheDocument()
    expect(card.getByText(`sysObjectID ${oid}`)).toHaveStyle({ color: 'var(--muted)' })
    expect(card.getByText(devices)).toBeInTheDocument()
  }
})

test('each card has its three lines, with the marks of step 3', () => {
  discovered(ALL_MONITORING)
  renderList()

  const [walk, draft, monitoring] = linesOf(RUCKUS_NAME)
  expect(walk.words.textContent).toBe(
    'Pulling an SNMP walk from a RUCKUS ICX 8200-48PF at 10.64.21.14… 84 OIDs answered',
  )
  expect(draft.words.textContent).toBe(
    'Drafting a profile with the SNMP profile creation skill… 41 OIDs picked',
  )
  for (const { mark, words } of [walk, draft, monitoring]) {
    expect(mark).toHaveTextContent('✓')
    expect(mark).toHaveAttribute('role', 'img')
    expect(mark).toHaveAccessibleName('Done')
    expect(mark).toHaveStyle({ color: 'var(--green)' })
    expect(words).not.toHaveStyle({ color: 'var(--muted)' })
  }

  // The pull request is each model's own, and its number is inside the line's words.
  for (const { name, pr } of CARDS) {
    expect(linesOf(name)[2].words.textContent).toBe(
      `Monitoring now with the draft · PR #${pr} opened to the New Relic profile repo`,
    )
  }
})

test('a line has the mark of its stage, and a line not started has muted words', () => {
  discovered(0)
  setStage(RUCKUS, 'monitoring')
  setStage(LTE, 'walk')
  setStage(PDU, 'draft')
  renderList()

  const marks = (name: string) => linesOf(name).map(({ mark }) => mark.textContent)
  expect(marks(RUCKUS_NAME)).toEqual(['✓', '✓', '✓'])
  expect(marks(LTE_NAME)).toEqual(['●', '○', '○'])
  expect(marks(PDU_NAME)).toEqual(['✓', '●', '○'])

  const [walk, draft, monitoring] = linesOf(LTE_NAME)
  expect(walk.mark).toHaveAccessibleName('In progress')
  expect(walk.mark).toHaveStyle({ color: 'var(--blue)' })
  expect(draft.mark).toHaveAccessibleName('Not started')
  expect(draft.mark).toHaveStyle({ color: 'var(--muted)' })
  expect(draft.words).toHaveStyle({ color: 'var(--muted)' })
  expect(walk.words).not.toHaveStyle({ color: 'var(--muted)' })

  // No pull request is open before the model is monitoring, so no line has a link to one.
  expect(monitoring.words.textContent).toBe(
    'Monitor with the draft and open a pull request to the New Relic profile repo',
  )
  expect(within(cardOf(LTE_NAME)).queryByRole('link')).not.toBeInTheDocument()
  expect(within(cardOf(PDU_NAME)).queryByRole('link')).not.toBeInTheDocument()
})

test('the PR link goes nowhere', () => {
  discovered(ALL_MONITORING)
  renderList()
  const before = window.location.href

  for (const { name, pr } of CARDS) {
    const link = within(cardOf(name)).getByRole('link', { name: `PR #${pr}` })
    expect(link).toHaveAttribute('href', '#')
    expect(link).toHaveAttribute('title', 'The pull request in the New Relic profile repo')
    expect(linesOf(name)[2].words).toContainElement(link)

    // fireEvent gives back false when the click was cancelled, which is what keeps the browser
    // from following "#": nothing in the page moves, and the address keeps what it was.
    expect(fireEvent.click(link)).toBe(false)
  }
  expect(window.location.href).toBe(before)
  expect(where()).toBe(LIST_PAGE)
  expect(namesListed()).toEqual([RUCKUS_NAME, LTE_NAME, PDU_NAME])
})

const editorFor = (id: DraftModelId, back: string) =>
  `/network-agent/profiles/${id}/edit?back=${encodeURIComponent(back)}`

test('View draft opens the editor', async () => {
  discovered(ALL_MONITORING)
  renderList()

  expect(screen.getAllByRole('button', { name: 'View draft' })).toHaveLength(3) // one for each card

  await userEvent.click(within(cardOf(RUCKUS_NAME)).getByRole('button', { name: 'View draft' }))

  expect(where()).toBe(
    '/network-agent/profiles/ruckus-icx-8200-48pf/edit?back=%2Fnetwork-agent%2Fprofiles',
  )
  expect(screen.getByText('The editor')).toBeInTheDocument()
  expect(screen.queryByRole('region')).not.toBeInTheDocument() // the list has made way for it
})

test.each(CARDS)('the $name card opens its own draft, and back is the page it was on', async (card) => {
  discovered(ALL_MONITORING)
  // The address of the page is all of it: a query is part of where the editor goes back to.
  renderList('/network-agent/profiles?view=drafts')

  await userEvent.click(within(cardOf(card.name)).getByRole('button', { name: 'View draft' }))

  expect(where()).toBe(editorFor(card.id, '/network-agent/profiles?view=drafts'))
})

test('View draft is a ghost button', () => {
  discovered(ALL_MONITORING)
  renderList()

  const button = within(cardOf(RUCKUS_NAME)).getByRole('button', { name: 'View draft' })
  expect(button).toHaveStyle({ background: 'transparent', border: '1px solid var(--border)' })
})

// What the pointer finds on a View draft button that cannot be pressed yet.
const BUILDING = 'The draft profile is still being built'

// The View draft button on one model's card.
const viewOf = (name: string) => within(cardOf(name)).getByRole('button', { name: 'View draft' })

test('the button waits for the draft', async () => {
  discovered(1) // one tick in: every model is found and its walk has started
  renderList()

  // The buttons are there but cannot be pressed yet, and say why when the pointer rests on them.
  for (const name of [RUCKUS_NAME, LTE_NAME, PDU_NAME]) {
    expect(viewOf(name)).toBeDisabled()
    expect(viewOf(name)).toHaveAttribute('title', BUILDING)
  }
  await userEvent.click(viewOf(RUCKUS_NAME))
  expect(where()).toBe(LIST_PAGE) // the click went nowhere
  expect(namesListed()).toEqual([RUCKUS_NAME, LTE_NAME, PDU_NAME])

  // Still so through the walk and the draft, up to the tick before the models are monitoring.
  for (let i = 0; i < ALL_MONITORING - 2; i++) act(() => updateState(advance))
  expect(viewOf(RUCKUS_NAME)).toBeDisabled()

  // The next tick opens the pull requests: the buttons can be pressed, and the title is gone.
  act(() => updateState(advance))
  for (const name of [RUCKUS_NAME, LTE_NAME, PDU_NAME]) {
    expect(viewOf(name)).toBeEnabled()
    expect(viewOf(name)).not.toHaveAttribute('title')
  }

  await userEvent.click(viewOf(RUCKUS_NAME))
  expect(where()).toBe(editorFor(RUCKUS, LIST_PAGE))
  expect(screen.getByText('The editor')).toBeInTheDocument()
})

test('each card\'s button follows its own model', () => {
  discovered(0) // all three found and none started
  setStage(RUCKUS, 'monitoring')
  setStage(LTE, 'draft')
  renderList()

  expect(viewOf(RUCKUS_NAME)).toBeEnabled()
  expect(viewOf(LTE_NAME)).toBeDisabled() // its draft is being drafted
  expect(viewOf(PDU_NAME)).toBeDisabled() // its walk has not started
  expect(viewOf(LTE_NAME)).toHaveAttribute('title', BUILDING)
  expect(viewOf(PDU_NAME)).toHaveAttribute('title', BUILDING)
})

test('a merged model\'s card says so, and its button opens the profile', async () => {
  discovered(ALL_MONITORING)
  updateState((s) => mergeDraftPr(s, RUCKUS))
  renderList()

  const monitoring = linesOf(RUCKUS_NAME)[2]
  expect(monitoring.words.textContent).toBe('PR #482 merged · now a standard profile')
  expect(monitoring.mark).toHaveAccessibleName('Done')
  // The pull request stays a link to nowhere, now at the start of the line.
  const link = within(monitoring.words).getByRole('link', { name: 'PR #482' })
  expect(link).toHaveAttribute('href', '#')

  // Only the model that merged has "View profile". The others have a draft still.
  expect(within(cardOf(RUCKUS_NAME)).queryByRole('button', { name: 'View draft' })).toBeNull()
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
    'View profile', 'View draft', 'View draft',
  ])
  expect(linesOf(LTE_NAME)[2].words.textContent).toContain('opened to the New Relic profile repo')

  await userEvent.click(screen.getByRole('button', { name: 'View profile' }))

  expect(where()).toBe(editorFor(RUCKUS, LIST_PAGE))
})

test('the notice says the drafts were removed once every pull request has merged', () => {
  discovered(ALL_MONITORING)
  for (const id of [RUCKUS, LTE, PDU]) updateState((s) => mergeDraftPr(s, id))
  renderList()

  const [first, second] = [...screen.getByRole('note').children].map((part) => part.textContent)
  expect(first).toBe(
    '3 device models had no profile, so we built profiles from SNMP walks and opened pull requests ' +
      'to the New Relic profile repo. Each pull request has now merged, and the drafts were removed ' +
      'from your account.',
  )
  expect(second).toBe(NOTICE_SECOND) // what the pull requests held does not change
})

test('one model found: the notice in the singular, and one card', () => {
  // 10.10.0.0/16 holds the headquarters and the data centers: the PDUs and no other new model.
  discovered(ALL_MONITORING, '10.10.0.0/16')
  renderList()

  const notice = screen.getByRole('note')
  expect([...notice.children].map((part) => part.textContent)).toEqual([
    '1 device model had no profile, so we built a profile from an SNMP walk and opened a pull ' +
      'request to the New Relic profile repo. Until it merges, its draft profile is stored in ' +
      'your New Relic account.',
    'The pull request contains only the profile, never the walk data or anything that ' +
      'identifies you.',
  ])
  expect(namesListed()).toEqual([PDU_NAME])
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['View draft'])
})

test('a scan under way lists the models found, and the notice counts those with a pull request', () => {
  scanning()
  for (let i = 0; i < 20; i++) updateState(advanceDiscovery) // twenty ticks into the scan
  renderList()

  // The PDUs and the LTE routers come before the Ruckus switches in the inventory. No pull request is
  // open yet, so there is no notice: the cards' own lines say what is happening.
  expect(namesListed()).toEqual([LTE_NAME, PDU_NAME])
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
  expect(screen.queryByText(/nothing to do here/)).not.toBeInTheDocument()

  // One of the two gets as far as its pull request, and the notice is for that one model.
  act(() => setStage(LTE, 'monitoring'))

  expect(namesListed()).toEqual([LTE_NAME, PDU_NAME])
  expect(screen.getByRole('note').children[0]).toHaveTextContent(/^1 device model had no profile, /)

  act(() => updateState(skipDiscovery))

  expect(namesListed()).toEqual([RUCKUS_NAME, LTE_NAME, PDU_NAME])
  expect(screen.getByRole('note').children[0]).toHaveTextContent(/^1 device model had no profile, /)

  act(() => {
    setStage(RUCKUS, 'monitoring')
    setStage(PDU, 'monitoring')
  })

  expect(screen.getByRole('note').children[0]).toHaveTextContent(/^3 device models had no profile, /)
})

test('the cards follow the ticks of the demo', () => {
  discovered(0)
  renderList()
  const marks = () => namesListed().map((name) => linesOf(name).map(({ mark }) => mark.textContent))

  // Found, and nothing started yet. No pull request is open, so there is no notice either.
  expect(marks()).toEqual(Array(3).fill(['○', '○', '○']))
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  expect(screen.queryByRole('note')).not.toBeInTheDocument()

  act(() => updateState(advance))
  expect(marks()).toEqual(Array(3).fill(['●', '○', '○']))

  for (let i = 0; i < ALL_MONITORING - 2; i++) act(() => updateState(advance))
  expect(screen.queryByRole('note')).not.toBeInTheDocument() // one tick still to go

  act(() => updateState(advance))
  expect(marks()).toEqual(Array(3).fill(['✓', '✓', '✓']))
  expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'PR #482', 'PR #483', 'PR #484',
  ])
  // The pull requests are open, and the notice comes with them.
  expect(screen.getByRole('note').children[0]).toHaveTextContent(/^3 device models had no profile, /)
})

test('nothing to do with no model', () => {
  // A demo that has found no device: no model has no profile, so nothing was built.
  renderList()

  expect(screen.getByText("Every device discovery found matched a profile. There's nothing to do here."))
    .toBeInTheDocument()
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
  expect(screen.queryAllByRole('region')).toEqual([])
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

// The editor sends the customer back to the page with this in the router's state after a save.
const SAVED = 'Saved to your account'
const SAVED_ENTRY = { pathname: LIST_PAGE, state: { notice: SAVED } }

test('shows the saved notice above the list', () => {
  discovered(ALL_MONITORING)
  renderList(SAVED_ENTRY)

  const saved = screen.getByRole('status')
  expect(saved).toHaveTextContent(/^Saved to your account$/)
  expect(saved).toHaveStyle({ color: 'var(--green)' })
  // It comes before the notice about the drafts, and the cards after that.
  expect(saved.compareDocumentPosition(screen.getByRole('note'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(saved.compareDocumentPosition(cardOf(RUCKUS_NAME))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
})

test('leaves the saved notice to its page when the page shows it itself', () => {
  // The Profiles page: its table shows the notice from the router, so the list under it must not.
  discovered(ALL_MONITORING)
  renderList(SAVED_ENTRY, { showSavedNotice: false })

  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(namesListed()).toEqual([RUCKUS_NAME, LTE_NAME, PDU_NAME])
  expect(screen.getByRole('note')).toBeInTheDocument() // the rest of the list is as it was
})

test('has no saved notice unless the router carries one as text', () => {
  discovered(ALL_MONITORING)
  const { unmount } = renderList()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  unmount()

  renderList({ pathname: LIST_PAGE, state: { notice: 42 } })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('shows the saved notice with no model to list, too', () => {
  // A demo that has found no device, so there is no card. The notice is about the save, not the list.
  renderList(SAVED_ENTRY)

  expect(screen.getByRole('status')).toHaveTextContent(/^Saved to your account$/)
  expect(screen.getByText("Every device discovery found matched a profile. There's nothing to do here."))
    .toBeInTheDocument()
})

test('the saved notice shows once: not after a reload, nor after the editor and Back', async () => {
  const user = userEvent.setup()
  discovered(ALL_MONITORING)
  const { unmount } = renderList(SAVED_ENTRY)

  // It shows, and the history entry no longer holds it. The address is as it was.
  expect(screen.getByRole('status')).toHaveTextContent(/^Saved to your account$/)
  expect(carried()).toBe('null')
  expect(where()).toBe(LIST_PAGE)
  const entry = { pathname: LIST_PAGE, state: JSON.parse(carried() as string) }

  // The editor is a page of its own, so the list is gone from the page, and its notice with it. Back
  // leads to the same entry, which no longer has the notice.
  await user.click(within(cardOf(RUCKUS_NAME)).getByRole('button', { name: 'View draft' }))
  expect(screen.getByText('The editor')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Back' }))
  expect(namesListed()).toEqual([RUCKUS_NAME, LTE_NAME, PDU_NAME])
  expect(screen.queryByRole('status')).not.toBeInTheDocument()

  // A reload opens the page again at the entry as the router keeps it now: no notice there either.
  unmount()
  renderList(entry)
  expect(namesListed()).toEqual([RUCKUS_NAME, LTE_NAME, PDU_NAME])
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})
