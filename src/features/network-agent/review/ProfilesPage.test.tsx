import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { updateState } from '../data/networkAgentStore'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { completeStep, setupPath, startSetup } from '../logic/setup'
import { SetupPage } from '../setup/SetupPage'
import { ProfilesPage } from './ProfilesPage'

beforeEach(() => localStorage.clear())

const EMPTY_MESSAGE = 'Profiles appear here after discovery matches your devices.'

// A demo in setup with the presenter's sample in step 2 and discovery started: it is running, and
// has found nothing yet.
function discovering() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
}

// The same demo with discovery run to the end, so all 9,870 devices are found, and the 31 profiles
// they use.
function discovered() {
  discovering()
  updateState(skipDiscovery)
}

// A discovered demo with the saved step moved up to Review, as the three Continue buttons before it
// would leave it, so that step 4 opens.
function atReview() {
  discovered()
  for (const step of ['install', 'monitor', 'discover'] as const) {
    updateState((s) => completeStep(s, step))
  }
}

// Where the router has taken the customer: the address with its query.
function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${pathname}${search}`}</p>
}

// The Profiles page at an address (a path, or a path with the state the router carries to it), with
// step 4 and a stand-in for the editor at theirs, for the tests that leave the page.
function renderAt(entry: string | Partial<Location> = '/network-agent/profiles') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/network-agent/profiles" element={<ProfilesPage />} />
        <Route path="/network-agent/profiles/:profileId/edit" element={<p>The editor</p>} />
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
}

const profilesTable = () => screen.getByRole('table', { name: 'Profiles' })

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

test('shows the profiles once discovery is done', () => {
  discovered()
  renderAt()

  expect(screen.getByRole('heading', { level: 1, name: 'Profiles' })).toBeInTheDocument()
  expect(screen.queryByText(EMPTY_MESSAGE)).not.toBeInTheDocument()
  // The table of the 31 profiles in use, the drafts first. Profiles is a page of its own, so it has
  // no tabs.
  const rows = bodyRows()
  expect(rows).toHaveLength(31)
  expect(within(rows[0]).getAllByRole('cell')[0]).toHaveTextContent('RUCKUS ICX 8200-48PF (draft)')
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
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
  const follows = (a: Element, b: Element) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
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

test('shows the notice from the editor over the table when it leads back here', () => {
  atReview()
  renderAt({
    pathname: '/network-agent/profiles', search: '?tab=profiles', state: { notice: 'Saved to your account' },
  })

  expect(screen.getByRole('status')).toHaveTextContent('Saved to your account')
  expect(bodyRows()).toHaveLength(31)
})
