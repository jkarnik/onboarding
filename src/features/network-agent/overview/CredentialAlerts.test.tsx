import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { setNotesOn } from '../../../components/notes/notesStore'
import { updateState } from '../data/networkAgentStore'
import { changeDeviceCredentials, credentialAlerts } from '../logic/credentialAlerts'
import { failMachine } from '../logic/failover'
import { removeCredential } from '../logic/monitor'
import { advance } from '../logic/simulation'
import { live } from '../logic/testStates'
import type { NetworkAgentState } from '../types'
import { CredentialAlerts } from './CredentialAlerts'
import { FleetOverview } from './FleetOverview'

beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

// The fleet of live(), built on first use and shared: no test changes a state in place.
let built: NetworkAgentState | undefined
function lived(): NetworkAgentState {
  if (built === undefined) built = live()
  return built
}

const SWITCHED = 'NY-NYC-HQ01-SW1 stopped answering to SNMPv3 user nr-poller. ' +
  'It answers to SNMPv2c community 1, which polling now uses.'
const NONE = "NY-NYC-HQ01-UPS1 no longer answers to any of the setup's credentials."
const CREDENTIALS_PATH = '/network-agent/setup/monitor'

// The alerts at the Overview's address, with a stand-in for step 2, which has tests of its own: here it
// only shows that the link opened it.
function renderAlerts() {
  return render(
    <TestRouter initialEntries={['/network-agent']}>
      <Routes>
        <Route path="/network-agent" element={<CredentialAlerts />} />
        <Route path={CREDENTIALS_PATH} element={<p>Step 2, What to monitor</p>} />
      </Routes>
    </TestRouter>,
  )
}

test('a device that switched has its alert, and one that answers none has its alert with a link', () => {
  updateState(() => changeDeviceCredentials(lived()))
  renderAlerts()

  expect(screen.getByText(SWITCHED)).toBeInTheDocument()
  expect(screen.getByText(NONE)).toBeInTheDocument()
  // The link is on the alert of the device that answers none only, and the sentence describes it.
  const link = screen.getByRole('link', { name: 'Edit credentials' })
  expect(screen.getAllByRole('link')).toHaveLength(1)
  expect(link).toHaveAttribute('href', CREDENTIALS_PATH)
  expect(link).toHaveAccessibleDescription(NONE)
})

test('the link opens step 2, where the credentials are', async () => {
  const user = userEvent.setup()
  updateState(() => changeDeviceCredentials(lived()))
  renderAlerts()

  await user.click(screen.getByRole('link', { name: 'Edit credentials' }))

  expect(screen.getByText('Step 2, What to monitor')).toBeInTheDocument()
})

test('with no credential changed there is no row, and the rows come when the Demo changes one', () => {
  updateState(() => lived())
  const { container } = renderAlerts()
  expect(container).toBeEmptyDOMElement()

  act(() => updateState(changeDeviceCredentials))

  expect(screen.getByText(SWITCHED)).toBeInTheDocument()
  expect(screen.getByText(NONE)).toBeInTheDocument()
})

// On the Overview the alerts stand after the banner of a machine that stopped responding and before the
// problems, so the device that answers none is told of twice: by its alert, and by the problem that
// follows. nyc-netagent-02 fails and the failover machine takes its work.
test('on the Overview the alerts follow the recovery panel, and a device that answers none is told once', () => {
  updateState(() => advance(failMachine(changeDeviceCredentials(lived()), 'nyc-netagent-02')))
  render(
    <TestRouter initialEntries={['/network-agent']}>
      <Routes>
        <Route path="/network-agent" element={<FleetOverview />} />
      </Routes>
    </TestRouter>,
  )

  const banner = screen.getByText((_, element) =>
    element?.getAttribute('role') === 'status' && /nyc-netagent-02 stopped responding/.test(element.textContent ?? ''))
  // Once: the alert, with its link to the credentials, and no problem that repeats it.
  const alert = screen.getByText(NONE)
  expect(screen.getAllByText(NONE)).toHaveLength(1)
  expect(screen.getByRole('link', { name: 'Edit credentials' })).toHaveAccessibleDescription(NONE)
  const follows = (earlier: HTMLElement, later: HTMLElement) =>
    Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)
  expect(follows(banner, screen.getByText(SWITCHED))).toBe(true)
  expect(follows(screen.getByText(SWITCHED), alert)).toBe(true)
})

// Removing cred-1 leaves thousands of devices with no answer: one row for them with their count, "See them"
// to open the list of their hostnames (the first 50), and the link to the credentials.
test('an alert for several devices has See them, which lists the first hostnames, and the link', async () => {
  const user = userEvent.setup()
  const removed = removeCredential(lived(), 'cred-1')
  const [alert] = credentialAlerts(removed)
  updateState(() => removed)
  renderAlerts()

  expect(screen.getAllByRole('link', { name: 'Edit credentials' })).toHaveLength(1)
  expect(screen.getByText(alert.text)).toBeInTheDocument()
  expect(screen.queryByRole('listitem')).not.toBeInTheDocument()

  const see = screen.getByRole('button', { name: 'See them' })
  expect(see).toHaveAccessibleDescription(alert.text)
  await user.click(see)

  expect(screen.getAllByRole('listitem')).toHaveLength(50)
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent(alert.devices![0])
  expect(screen.getByText(/^Showing 50 of [\d,]+\.$/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Hide them' }))
  expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
})

test('an alert for one device has no list to open', () => {
  updateState(() => changeDeviceCredentials(lived()))
  renderAlerts()
  expect(screen.queryByRole('button', { name: 'See them' })).not.toBeInTheDocument()
})
