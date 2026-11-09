import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { updateState } from '../data/networkAgentStore'
import { advanceDiscovery, skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setTargetsText } from '../logic/monitor'
import { backPathFrom } from '../logic/profileEditor'
import { completeStep, setupPath, startSetup } from '../logic/setup'
import { advance } from '../logic/simulation'
import { SetupPage } from '../setup/SetupPage'
import { ProfilesPage } from './ProfilesPage'

beforeEach(() => localStorage.clear())

const EMPTY_MESSAGE = 'Profiles appear here after discovery matches your devices.'
const NOTHING_TO_DO = "Every device discovery found matched a profile. There's nothing to do here."

// What the editor sends the customer back with after a save.
const SAVED = 'Saved to your account'

// A demo in setup with the presenter's sample in step 2 and discovery started: it is running, and
// has found nothing yet.
function discovering() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
}

// The same demo with discovery run to the end, so all 10,214 devices are found, and the 31 profiles
// the 9,870 the sample's rules leave use.
function discovered() {
  discovering()
  updateState(skipDiscovery)
}

// The first tick of the ticker starts the walks, and a walk and a draft take four ticks each: after
// this many, every model discovery found is monitoring with its draft, so its View draft can be pressed.
const ALL_MONITORING = 9

// The discovered demo, and the ticks that build the three drafts.
function draftsBuilt() {
  discovered()
  for (let i = 0; i < ALL_MONITORING; i++) updateState(advance)
}

// A discovered demo with the saved step moved up to Review, as the four Continue buttons before it
// would leave it, so that Review and customize opens.
function atReview() {
  discovered()
  for (const step of ['install', 'monitor', 'discover', 'exclude'] as const) {
    updateState((s) => completeStep(s, step))
  }
}

// Where the router has taken the customer: the address with its query.
function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${pathname}${search}`}</p>
}

const where = () => screen.getByTestId('where').textContent

// The editor, as far as these tests go: a marker, and a Save that leads back the way the real
// editor's does, to the page it was opened from (see backPathFrom) with the notice.
function EditorStandIn() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const save = () => navigate(backPathFrom(params.get('back')), { state: { notice: SAVED } })
  return (
    <>
      <p>The editor</p>
      <button type="button" onClick={save}>Save</button>
    </>
  )
}

// The Profiles page at an address (a path, or a path with the state the router carries to it), with
// the setup steps and a stand-in for the editor at theirs, for the tests that leave the page.
function renderAt(entry: string | Partial<Location> = '/network-agent/profiles') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/network-agent/profiles" element={<ProfilesPage />} />
        <Route path="/network-agent/profiles/:profileId/edit" element={<EditorStandIn />} />
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
}

const profilesTable = () => screen.getByRole('table', { name: 'Profiles' })

// Whether `b` comes after `a` on the page.
const follows = (a: Element, b: Element) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING

// The list's cards: a section named after its model, so the sections are the models in the order
// shown. Nothing else on the page is a section.
const modelsListed = () =>
  screen.queryAllByRole('region').map((card) => card.getAttribute('aria-label'))

const cardOf = (name: string) => screen.getByRole('region', { name })

const MODELS = ['RUCKUS ICX 8200-48PF', 'Northlink LTE-200', 'Voltrix PDU-24']

// The rows of the table's body: its first row group holds the header.
function bodyRows() {
  const [, body] = within(profilesTable()).getAllByRole('rowgroup')
  return within(body).getAllByRole('row')
}

test('shows the empty state before discovery is done', () => {
  discovering()
  renderAt()

  expect(screen.getByRole('heading', { level: 1, name: 'Profiles' })).toBeInTheDocument()
  expect(screen.getByText(EMPTY_MESSAGE)).toBeInTheDocument()
  // Setup is under way, so the way on leads back to it. The table is not in the page.
  expect(screen.getByRole('button', { name: 'Resume setup' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Back to setup' })).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

test('lists no model while discovery is still running, even with models found', () => {
  discovering()
  for (let i = 0; i < 20; i++) updateState(advanceDiscovery) // twenty ticks into the scan

  renderAt()

  // The page is still the empty state: the list waits for discovery to be done, as the table does.
  expect(screen.getByText(EMPTY_MESSAGE)).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
  expect(modelsListed()).toEqual([])
})

test('shows the profiles once discovery is done', () => {
  discovered()
  renderAt()

  expect(screen.getByRole('heading', { level: 1, name: 'Profiles' })).toBeInTheDocument()
  expect(screen.queryByText(EMPTY_MESSAGE)).not.toBeInTheDocument()
  // The table of the 31 profiles in use, the drafts first, which are Local profiles. Profiles is a
  // page of its own, so it has no tabs.
  const rows = bodyRows()
  expect(rows).toHaveLength(31)
  expect(within(rows[0]).getAllByRole('cell')[0]).toHaveTextContent(/^RUCKUS ICX 8200-48PF/)
  expect(within(rows[0]).getAllByRole('cell')[1]).toHaveTextContent(/^Local$/)
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
})

test('the Profiles page lists the unrecognized models', () => {
  draftsBuilt()
  renderAt()

  // The list of models with no profile, under the table and a heading of its own: the notice about the
  // draft profiles and then a card for each of the three models, in the order of the catalog.
  const heading = screen.getByRole('heading', { level: 2, name: 'Unrecognized devices' })
  const notice = screen.getByRole('note')
  expect(follows(profilesTable(), heading)).toBeTruthy()
  expect(follows(heading, notice)).toBeTruthy()
  expect(notice.children[0]).toHaveTextContent(/^3 device models had no profile, /)
  expect(modelsListed()).toEqual(MODELS)
  expect(follows(notice, cardOf(MODELS[0]))).toBeTruthy()
  // Each card opens its draft: the three drafts are built.
  for (const name of MODELS) {
    expect(within(cardOf(name)).getByRole('button', { name: 'View draft' })).toBeEnabled()
  }
})

test('keeps the list once setup is over', () => {
  draftsBuilt()
  updateState((s) => ({ ...s, status: 'live' }))
  renderAt()

  // The list is not only for setup: the page has it after go live, with no way back to setup.
  expect(screen.queryByRole('link', { name: 'Back to setup' })).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Unrecognized devices' })).toBeInTheDocument()
  expect(modelsListed()).toEqual(MODELS)
})

test('says there is nothing to do, under its heading, when the scan found no model without a profile', () => {
  // The HQ holds only devices that already have a profile, so a scan of it meets no new model.
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState((s) => setTargetsText(s, '10.10.24.0/22'))
  updateState(startDiscovery)
  updateState(skipDiscovery)
  renderAt()

  const heading = screen.getByRole('heading', { level: 2, name: 'Unrecognized devices' })
  const nothing = screen.getByText(NOTHING_TO_DO)
  expect(follows(profilesTable(), heading)).toBeTruthy()
  expect(follows(heading, nothing)).toBeTruthy()
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
  expect(modelsListed()).toEqual([])
})

test('links back to setup, under the h1, while setup is under way', async () => {
  const user = userEvent.setup()
  atReview()
  renderAt()

  const back = screen.getByRole('link', { name: 'Back to setup' })
  expect(back).toHaveAttribute('href', setupPath('review'))
  // A ghost button's look: an outline on the page, in the text colour.
  expect(back.style.background).toBe('transparent')
  expect(back).toHaveStyle({ color: 'var(--text)' })
  // Between the h1 and the table.
  expect(follows(screen.getByRole('heading', { level: 1 }), back)).toBeTruthy()
  expect(follows(back, profilesTable())).toBeTruthy()

  await user.click(back)

  expect(screen.getByRole('heading', { level: 2, name: 'Review and customize' })).toBeInTheDocument()
})

test('links back to the step that setup is saved on', () => {
  discovered()
  updateState((s) => ({ ...s, currentStep: 'discover' }))
  renderAt()

  expect(screen.getByRole('link', { name: 'Back to setup' })).toHaveAttribute('href', setupPath('discover'))
})

test('has no link back to setup once setup is over', () => {
  atReview()
  updateState((s) => ({ ...s, status: 'live' }))
  renderAt()

  expect(screen.getByRole('heading', { level: 1, name: 'Profiles' })).toBeInTheDocument()
  expect(bodyRows()).toHaveLength(31)
  expect(screen.queryByRole('link', { name: 'Back to setup' })).not.toBeInTheDocument()
})

// The editor leads back to the page it was opened from, and the page names itself with the Profiles
// tab of the address, which the page itself takes no notice of.
test('opens the editor and asks it to lead back to the page', async () => {
  const user = userEvent.setup()
  atReview()
  renderAt()
  const row = within(profilesTable()).getByText('Ruckus ICX switches').closest('tr') as HTMLElement

  await user.click(within(row).getByRole('button', { name: 'Customize' }))

  const back = encodeURIComponent('/network-agent/profiles?tab=profiles')
  expect(screen.getByTestId('where').textContent).toBe(`/network-agent/profiles/ruckus-icx/edit?back=${back}`)
  expect(screen.getByText('The editor')).toBeInTheDocument()
})

// The list builds the editor's way back from the page it is on, so a card opened here leads back here.
test('View draft opens the draft in the editor, which leads back to the Profiles page', async () => {
  const user = userEvent.setup()
  draftsBuilt()
  renderAt()

  await user.click(within(cardOf(MODELS[0])).getByRole('button', { name: 'View draft' }))

  const back = encodeURIComponent('/network-agent/profiles')
  expect(where()).toBe(`/network-agent/profiles/ruckus-icx-8200-48pf/edit?back=${back}`)
  expect(screen.getByText('The editor')).toBeInTheDocument()

  // A save leads back to the page, with the table and the list on it and the notice shown once.
  await user.click(screen.getByRole('button', { name: 'Save' }))

  expect(where()).toBe('/network-agent/profiles')
  expect(screen.getByRole('heading', { level: 1, name: 'Profiles' })).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent(/^Saved to your account$/)
  expect(bodyRows()).toHaveLength(31)
  expect(modelsListed()).toEqual(MODELS)
})

test('shows the notice from the editor once, over the table, and not again over the list', () => {
  atReview()
  renderAt({
    pathname: '/network-agent/profiles', search: '?tab=profiles', state: { notice: SAVED },
  })

  // The table and the list under it both read the notice from the router, and the table's is the
  // one shown: there is one notice, and it comes before the table.
  const notice = screen.getByRole('status')
  expect(notice).toHaveTextContent(/^Saved to your account$/)
  expect(follows(notice, profilesTable())).toBeTruthy()
  expect(bodyRows()).toHaveLength(31)
  expect(modelsListed()).toEqual(MODELS)
})
