import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { setNotesOn } from '../../../components/notes/notesStore'
import { updateState } from '../data/networkAgentStore'
import { changeDeviceCredentials } from '../logic/credentialAlerts'
import { failMachine } from '../logic/failover'
import { cutSecretAccess, secretAlerts } from '../logic/secretAccess'
import { secretLive } from '../logic/testStates'
import type { NetworkAgentState } from '../types'
import { FleetOverview } from './FleetOverview'
import { SecretAlerts } from './SecretAlerts'

// secretAlerts is the real one, wrapped so that the test of the second row can hand the page two alerts:
// a state with two secrets that cut-off machines' devices answered to takes a fixture of its own.
vi.mock('../logic/secretAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../logic/secretAccess')>()
  return { ...actual, secretAlerts: vi.fn(actual.secretAlerts) }
})

// The Overview's alert for a machine that can't read a secret: one row for each secret, its lines and the
// link to the credentials. The words are the logic's (secretAlerts), so these tests check what the page
// does with them: the rows, the link, its place among the alerts and the problem beside them.

beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

// The fleet of secretLive() and the same after the Demo's cut, each built on first use and shared: no
// test changes a state in place.
let built: NetworkAgentState | undefined
const secretLived = (): NetworkAgentState => (built ??= secretLive())
let cutBuilt: NetworkAgentState | undefined
const cutOff = (): NetworkAgentState => (cutBuilt ??= cutSecretAccess(secretLived()))

const HEADLINE = "nyc-netagent-01 can't read snmp/acme-retail-v3 from AWS Secrets Manager."
const CHECK = 'Check that the machine can reach AWS Secrets Manager and may read the secret, ' +
  'and that the secret still exists.'
const CREDENTIALS_PATH = '/network-agent/setup/monitor'

// The alert at the Overview's address, with a stand-in for step 2, which has tests of its own: here it
// only shows that the link opened it.
function renderAlerts() {
  return render(
    <TestRouter initialEntries={['/network-agent']}>
      <Routes>
        <Route path="/network-agent" element={<SecretAlerts />} />
        <Route path={CREDENTIALS_PATH} element={<p>Step 2, What to monitor</p>} />
      </Routes>
    </TestRouter>,
  )
}

// The whole Overview, in the router its links need.
const renderOverview = () => render(<TestRouter><FleetOverview /></TestRouter>)

// The paragraphs of the page that say a line of the alert, as they read: a machine's name stands in a
// span of its own, so a line is the paragraph's whole text.
const paragraphs = (root: HTMLElement = document.body) =>
  Array.from(root.querySelectorAll('p')).map((p) => p.textContent)

test('with every machine reading the secret there is no row, and so no room taken', () => {
  updateState(() => secretLived())
  const { container } = renderAlerts()

  expect(container).toBeEmptyDOMElement()
})

test('a machine cut off from the secret has one row, with its three lines and a link', () => {
  updateState(() => cutOff())
  renderAlerts()

  const [alert] = secretAlerts(cutOff())
  expect(alert.lines).toHaveLength(3)
  expect(alert.lines[0]).toBe(HEADLINE)
  expect(alert.lines[2]).toBe(CHECK)
  expect(paragraphs()).toEqual(alert.lines)
  // The link is the one way on from the row, to the credentials, and the headline describes it since a
  // page can have more than one of them.
  const link = screen.getByRole('link', { name: 'Edit credentials' })
  expect(screen.getAllByRole('link')).toHaveLength(1)
  expect(link).toHaveAttribute('href', CREDENTIALS_PATH)
  expect(link).toHaveAccessibleDescription(HEADLINE)
})

test('the link opens step 2, where the credentials are', async () => {
  const user = userEvent.setup()
  updateState(() => cutOff())
  renderAlerts()

  await user.click(screen.getByRole('link', { name: 'Edit credentials' }))

  expect(screen.getByText('Step 2, What to monitor')).toBeInTheDocument()
})

test('a machine name stays on one line in the lines', () => {
  updateState(() => cutOff())
  renderAlerts()

  const name = screen.getByText('nyc-netagent-01')
  expect(name.tagName).toBe('SPAN')
  expect(name).toHaveStyle({ whiteSpace: 'nowrap' })
})

test('one row for each secret, however many machines are cut off, and each keeps its own link', () => {
  // A second machine is cut off by hand: the alert names both, and it stays one row.
  const s = cutOff()
  const second = s.fleet.roles.snmp.find((name) => name !== s.fleet.secretUnreadable[0])!
  const two = { ...s, fleet: { ...s.fleet, secretUnreadable: [...s.fleet.secretUnreadable, second] } }
  updateState(() => two)
  renderAlerts()

  expect(secretAlerts(two)).toHaveLength(1)
  expect(screen.getAllByRole('link', { name: 'Edit credentials' })).toHaveLength(1)
  expect(paragraphs()[0]).toMatch(/^nyc-netagent-01 and nyc-netagent-02 can't read /)
})

test('the Overview shows the row among the alerts, and the headline as an agent or machine problem', () => {
  updateState(() => cutOff())
  renderOverview()

  // The headline is said twice, once by the row and once as the problem, whose chip is beside it.
  const problem = screen.getByText(HEADLINE)
  expect(within(problem.parentElement!).getByText('Agent or machine issue')).toBeInTheDocument()
  expect(paragraphs().filter((text) => text === HEADLINE)).toHaveLength(1)
  expect(screen.getAllByRole('link', { name: 'Edit credentials' })).toHaveLength(1)
})

test('the row comes after the credentials alerts and before the machines to run their command again', () => {
  const s = changeDeviceCredentials(cutOff())
  updateState(() => ({ ...s, fleet: { ...s.fleet, commandRerun: { 'nyc-netagent-02': '' } } }))
  renderOverview()

  const follows = (a: Node, b: Node) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
  const credential = screen.getByText(/^NY-NYC-HQ01-SW1 stopped answering to SNMPv3 secret/)
  const secret = screen.getByText(CHECK)
  const rerun = screen.getByText(/^Run the install command/)
  const problem = screen.getByText(HEADLINE)
  expect(follows(credential, secret)).toBe(true)
  expect(follows(secret, rerun)).toBe(true)
  expect(follows(rerun, problem)).toBe(true)
})

test('once the machine has failed the failover machine reads the secret, and the row goes', () => {
  updateState(() => cutOff())
  const { unmount } = renderOverview()
  expect(screen.getByText(CHECK)).toBeInTheDocument()
  unmount()

  // The cut stays on the machine that failed, which the failover machine has stood in for.
  const failed = failMachine(cutOff(), 'nyc-netagent-01')
  expect(failed.fleet.secretUnreadable).toEqual(['nyc-netagent-01'])
  updateState(() => failed)
  renderOverview()

  expect(screen.queryByText(CHECK)).not.toBeInTheDocument()
  expect(screen.queryByText(HEADLINE)).not.toBeInTheDocument()
})

// The note on the alert (phase 16, Task 13): "A machine can't read a secret", on the first row only.
const NOTE_TITLE = "A machine can't read a secret"
const cardTitles = () => screen.queryAllByLabelText(/^Note \d+: /)
  .map((card) => card.getAttribute('aria-label')!.replace(/^Note \d+: /, ''))
const pinOfCard = (title: string) => {
  const name = screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label')!)
    .find((label) => label.endsWith(`: ${title}`))!
  return screen.getByRole('img', { name: name.match(/^Note \d+/)![0] })
}

test("with notes on, the Overview after the cut has the note on the alert's row, and before it none", () => {
  updateState(() => secretLived())
  setNotesOn(true)
  const { unmount } = renderOverview()
  expect(cardTitles()).not.toContain(NOTE_TITLE)
  unmount()

  updateState(() => cutOff())
  renderOverview()
  expect(cardTitles().filter((title) => title === NOTE_TITLE)).toHaveLength(1)
  // The pin is in the box round the row, which holds the row's three lines and its link.
  const box = pinOfCard(NOTE_TITLE).parentElement!.parentElement!
  expect(box).toContainElement(screen.getByText(CHECK))
  expect(box).toContainElement(screen.getByRole('link', { name: 'Edit credentials' }))
  // The problem list's own row of the same headline is outside it.
  expect(box).not.toContainElement(screen.getByText(HEADLINE))
})

test('with two rows the note is on the first only, and the rows keep their order', () => {
  const [alert] = secretAlerts(cutOff())
  const second = {
    credentialId: 'cred-9', machines: ['nyc-netagent-02'],
    lines: ["nyc-netagent-02 can't read snmp/other-v3 from AWS Secrets Manager.", 'Check the machine.'],
  }
  const real = vi.mocked(secretAlerts).getMockImplementation()!
  vi.mocked(secretAlerts).mockImplementation(() => [alert, second])
  try {
    setNotesOn(true)
    render(<TestRouter><NotesLayout><SecretAlerts /></NotesLayout></TestRouter>)

    expect(cardTitles()).toEqual([NOTE_TITLE])
    const first = screen.getByText(CHECK)
    const other = screen.getByText('Check the machine.')
    expect(first.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const box = pinOfCard(NOTE_TITLE).parentElement!.parentElement!
    expect(box).toContainElement(first)
    expect(box).not.toContainElement(other)
    expect(screen.getAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(1)
  } finally {
    vi.mocked(secretAlerts).mockImplementation(real)
  }
})

test('with notes off the row has no pin and no card, and the same words and link', () => {
  updateState(() => cutOff())
  renderOverview()

  expect(screen.queryAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(0)
  expect(cardTitles()).toEqual([])
  expect(screen.getByText(CHECK)).toBeInTheDocument()
  expect(screen.getAllByRole('link', { name: 'Edit credentials' })).toHaveLength(1)
})
