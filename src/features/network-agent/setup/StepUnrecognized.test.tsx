import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { ProfileEditorPage } from '../editor/ProfileEditorPage'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { mergeDraftPr } from '../logic/drafts'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { completeStep, startSetup } from '../logic/setup'
import { advance } from '../logic/simulation'
import { SetupPage } from './SetupPage'

beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const STEP_5 = '/network-agent/setup/unrecognized'

const LEAD =
  'Nothing to do here: every device model with no profile gets one automatically, and nothing here blocks go live.'

// The first tick of the ticker starts the walks, and a walk and a draft take four ticks each: after
// this many, every model discovery found is monitoring with its draft.
const ALL_MONITORING = 9

// A demo on step 5: the presenter's sample in step 2, discovery run to the end, the four steps before
// this one finished as their Continue buttons would, and `ticks` ticks of the ticker after that.
function atUnrecognized(ticks = ALL_MONITORING) {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  for (const step of ['install', 'monitor', 'discover', 'review'] as const) {
    updateState((s) => completeStep(s, step))
  }
  for (let i = 0; i < ticks; i++) updateState(advance)
}

// Says where the router is (path and query), so a test can read where a click took it, and what the
// router keeps with the address: the state of the history entry the customer is on, as text. "null"
// is an entry with none.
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

// The browser's Back button, which the editor's own link back is not: it goes to the entry before.
function BrowserBack() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate(-1)}>Browser Back</button>
}

// The setup page at its address, with the editor's page beside it for View draft to open.
function renderAt(path = STEP_5) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
        <Route path="/network-agent/profiles/:profileId/edit" element={<ProfileEditorPage />} />
      </Routes>
      <Where />
      <BrowserBack />
    </MemoryRouter>,
  )
}

const card = (name: string) => screen.getByRole('region', { name })

test('step 5 shows the list and moves on', async () => {
  const user = userEvent.setup()
  atUnrecognized()
  renderAt()

  expect(screen.getByText(/^Step 5 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Unrecognized devices' })).toBeInTheDocument()
  expect(screen.getByText(LEAD)).toHaveStyle({ color: 'var(--muted)' })

  // The list: the notice for three models, then a card for each of them.
  expect(screen.getByRole('note')).toHaveTextContent(/^3 device models had no profile, /)
  for (const name of ['RUCKUS ICX 8200-48PF', 'Northlink LTE-200', 'Voltrix PDU-24']) {
    expect(within(card(name)).getByRole('heading', { level: 3, name })).toBeInTheDocument()
  }

  // Continue is the one solid button, below the list.
  const solid = screen.getAllByRole('button').filter((b) => b.style.background === 'var(--blue)')
  const next = screen.getByRole('button', { name: 'Continue' })
  expect(solid).toEqual([next])
  expect(card('Voltrix PDU-24').compareDocumentPosition(next)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)

  await user.click(next)

  expect(screen.getByText(/^Step 6 of 6/)).toBeInTheDocument()
  expect(where()).toBe('/network-agent/setup/go-live')
  expect(getState().currentStep).toBe('go-live')
})

// Nothing here blocks go live: the drafts need no one, so Continue works at any point in them.
test('Continue moves on while the drafts are still being built', async () => {
  const user = userEvent.setup()
  atUnrecognized(0) // the models are found, and no walk has started
  renderAt()

  const marks = within(card('RUCKUS ICX 8200-48PF')).getAllByRole('img').map((mark) => mark.textContent)
  expect(marks).toEqual(['○', '○', '○'])

  await user.click(screen.getByRole('button', { name: 'Continue' }))

  expect(screen.getByText(/^Step 6 of 6/)).toBeInTheDocument()
  expect(getState().currentStep).toBe('go-live')
})

test('with no model found it says there is nothing to do, and Continue still moves on', async () => {
  const user = userEvent.setup()
  updateState((s) => ({ ...s, status: 'setup', currentStep: 'unrecognized' }))
  renderAt()

  expect(screen.getByRole('heading', { level: 2, name: 'Unrecognized devices' })).toBeInTheDocument()
  expect(
    screen.getByText("Every device discovery found matched a profile. There's nothing to do here."),
  ).toBeInTheDocument()
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
  expect(screen.queryByRole('region')).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Continue' }))

  expect(screen.getByText(/^Step 6 of 6/)).toBeInTheDocument()
})

// A small stand-in for the draft's OID data file, never the real one: one OID the data picks. It
// is answered at once, so that the editor page has what it asks for.
const DATA = [
  { mib: 'IF-MIB', group: 'ifTable', oids: [
    { name: 'ifInOctets', oid: '1.3.6.1.2.1.2.2.1.10', suggested_role: 'metric', auto_selected: true, locked: true },
  ] },
]
const stubData = () =>
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => DATA }) as Response))

// What the editor saves for it: that one pick, for the Ruckus model.
const SELECTION = {
  version: 1,
  device: 'RUCKUS ICX 8200-48PF',
  sys_object_id: '1.3.6.1.4.1.1991.1.3.68.2.3',
  selected_oids: [{ oid: '1.3.6.1.2.1.2.2.1.10', role: 'metric', selected: true }],
  extends: [],
  static_tags: [],
}

// A message as the browser delivers it to the page: from the editor's frame, at this origin.
function fromEditor(data: unknown) {
  const source = (screen.getByTitle('SNMP profile editor') as HTMLIFrameElement).contentWindow
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, origin: window.location.origin, source }))
  })
}

// Lets the data file arrive and the page react to it.
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

const EDITOR_BACK_TO_5 =
  '/network-agent/profiles/ruckus-icx-8200-48pf/edit?back=%2Fnetwork-agent%2Fsetup%2Funrecognized'

// Step 5, and View draft pressed on the Ruckus card: the editor is the page now.
async function openRuckusDraft() {
  stubData()
  atUnrecognized()
  renderAt()
  await userEvent.click(within(card('RUCKUS ICX 8200-48PF')).getByRole('button', { name: 'View draft' }))
}

test('back from the editor returns to step 5', async () => {
  await openRuckusDraft()

  // The step has made way for the editor, which was told to come back to this page.
  expect(where()).toBe(EDITOR_BACK_TO_5)
  expect(screen.getByRole('heading', { level: 1, name: 'RUCKUS ICX 8200-48PF (draft)' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 2, name: 'Unrecognized devices' })).not.toBeInTheDocument()

  // The link says which page it goes back to: step 5, and not Profiles.
  expect(screen.queryByRole('link', { name: 'Back to profiles' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('link', { name: 'Back to Unrecognized devices' }))

  expect(where()).toBe(STEP_5)
  expect(screen.getByText(/^Step 5 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Unrecognized devices' })).toBeInTheDocument()
  expect(within(card('RUCKUS ICX 8200-48PF')).getByRole('button', { name: 'View draft' })).toBeInTheDocument()
})

// Once the pull request has merged the card says View profile, and the profile it opens is a standard
// one: no "(draft)" in its title, and the frame is opening a profile and not a draft. It goes back to
// step 5 the same way.
test('View profile opens the merged model as a standard profile, and back returns to step 5', async () => {
  stubData()
  atUnrecognized()
  updateState((s) => mergeDraftPr(s, 'ruckus-icx-8200-48pf'))
  renderAt()
  await userEvent.click(within(card('RUCKUS ICX 8200-48PF')).getByRole('button', { name: 'View profile' }))

  expect(where()).toBe(EDITOR_BACK_TO_5)
  expect(screen.getByRole('heading', { level: 1, name: 'RUCKUS ICX 8200-48PF' })).toBeInTheDocument()
  expect(screen.queryByText(/\(draft\)/)).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Opening the profile…')

  await userEvent.click(screen.getByRole('link', { name: 'Back to Unrecognized devices' }))

  expect(where()).toBe(STEP_5)
  expect(screen.getByRole('heading', { level: 2, name: 'Unrecognized devices' })).toBeInTheDocument()
  expect(within(card('RUCKUS ICX 8200-48PF')).getByRole('button', { name: 'View profile' })).toBeInTheDocument()
})

// "Save to your account" in the editor goes back the same way, and keeps what was changed as a
// Customized copy of the draft, under the draft's own id.
test('saving in the editor returns to step 5 too', async () => {
  await openRuckusDraft()
  await settle()
  fromEditor({ source: 'snmp-profile-editor', type: 'ready' })

  fromEditor({ source: 'snmp-profile-editor', type: 'save', selection: SELECTION })

  expect(getState().profiles.customized['ruckus-icx-8200-48pf']).toMatchObject({ selection: SELECTION })
  expect(where()).toBe(STEP_5)
  expect(screen.getByText(/^Step 5 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Unrecognized devices' })).toBeInTheDocument()
  expect(within(card('RUCKUS ICX 8200-48PF')).getByRole('button', { name: 'View draft' })).toBeInTheDocument()
})

// The save also comes back with "Saved to your account", which step 5 shows above the list, once.
test('saving in the editor shows "Saved to your account" on step 5, once', async () => {
  await openRuckusDraft()
  await settle()
  fromEditor({ source: 'snmp-profile-editor', type: 'ready' })

  fromEditor({ source: 'snmp-profile-editor', type: 'save', selection: SELECTION })

  // It comes after the lead, and before the notice about the drafts and the cards.
  const saved = screen.getByRole('status')
  expect(saved).toHaveTextContent(/^Saved to your account$/)
  expect(screen.getByText(LEAD).compareDocumentPosition(saved)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(saved.compareDocumentPosition(screen.getByRole('note'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(saved.compareDocumentPosition(card('RUCKUS ICX 8200-48PF'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  // The history entry no longer holds it, so a reload of the page would not bring it back.
  expect(where()).toBe(STEP_5)
  expect(carried()).toBe('null')

  // The draft opened again, and the browser's Back button back to step 5: the notice is not there.
  await userEvent.click(within(card('RUCKUS ICX 8200-48PF')).getByRole('button', { name: 'View draft' }))
  expect(screen.queryByRole('heading', { level: 2, name: 'Unrecognized devices' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Browser Back' }))
  expect(where()).toBe(STEP_5)
  expect(screen.getByRole('heading', { level: 2, name: 'Unrecognized devices' })).toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

// A visit to step 5 that did not come from a save has no notice.
test('step 5 has no saved notice when the customer did not come from a save', () => {
  atUnrecognized()
  renderAt()

  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})
