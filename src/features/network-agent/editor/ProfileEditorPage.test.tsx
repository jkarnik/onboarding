import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { editorTargetFor, saveCustomizedProfile } from '../logic/profileEditor'
import { startSetup } from '../logic/setup'
import type { SavedSelection } from '../types'
import { ProfileEditorPage } from './ProfileEditorPage'

// Discovery has run to the end, so the Ruckus profile has a first device to pull a walk from.
beforeEach(() => {
  localStorage.clear()
  updateState((s) => skipDiscovery(startDiscovery(fillSampleMonitor(connectAgentNow(startSetup(s))))))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// A small stand-in for an OID data file: two device OIDs, one of them picked by the data, and one
// OID of an applied base profile. Never the real file, which is 30,000 lines.
const DATA = [
  { mib: 'IF-MIB', group: 'ifTable', oids: [
    { name: 'ifInOctets', oid: '1.3.6.1.2.1.2.2.1.10', suggested_role: 'metric', auto_selected: true, locked: true },
    { name: 'ifInMulticastPkts', oid: '1.3.6.1.2.1.31.1.1.1.2', suggested_role: 'metric', locked: true },
  ] },
  { mib: 'SNMPv2-MIB', group: 'system', oids: [
    { name: 'sysUpTime', oid: '1.3.6.1.2.1.1.3', suggested_role: 'metric', origin: 'extends', extends_profile: '_general/system-mib.yml' },
  ] },
]
// What the editor saves for it: the pick and one more metric, and the base profile.
const SELECTION: SavedSelection = {
  version: 1,
  device: 'RUCKUS ICX 7150-48P',
  sys_object_id: '',
  selected_oids: [
    { oid: '1.3.6.1.2.1.2.2.1.10', role: 'metric', selected: true },
    { oid: '1.3.6.1.2.1.31.1.1.1.2', role: 'metric', selected: true },
  ],
  extends: ['_general/system-mib.yml'],
  static_tags: [],
}
// The three metrics are the two picks and the base profile's one, and one of them was added by hand.
const COUNTS = { metrics: 3, customMetrics: 1 }

const READY = { source: 'snmp-profile-editor', type: 'ready' }
const saveMessage = (selection: unknown = SELECTION) => ({ source: 'snmp-profile-editor', type: 'save', selection })

// The data file the page asks for, answered at once.
function answerWith(data: unknown) {
  const fetchMock = vi.fn(async (_url: string) => ({ ok: true, json: async () => data }) as Response)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

// The data file, answered when the test says so.
function answerLater() {
  let arrive: () => void = () => {}
  const arrival = new Promise<void>((resolve) => { arrive = resolve })
  const fetchMock = vi.fn(async (_url: string) => {
    await arrival
    return { ok: true, json: async () => DATA } as Response
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, arrive }
}

// A page that shows where the router has taken the customer, and the state it took with it.
function Landing() {
  const { pathname, search, state } = useLocation()
  return <p data-testid="landing">{`${pathname}${search} ${JSON.stringify(state)}`}</p>
}

// The editor's page, and the two pages a save can go back to.
function AppRoutes() {
  return (
    <Routes>
      <Route path="/network-agent/profiles/:profileId/edit" element={<ProfileEditorPage />} />
      <Route path="/network-agent/profiles" element={<Landing />} />
      <Route path="/network-agent/setup/review" element={<Landing />} />
    </Routes>
  )
}

const treeAt = (url: string) => (
  <MemoryRouter initialEntries={[url]}>
    <AppRoutes />
  </MemoryRouter>
)
const renderAt = (url: string) => render(treeAt(url))

const frame = () => screen.getByTitle('SNMP profile editor') as HTMLIFrameElement
// The frame's window, with the page's posts to it recorded.
function framePosts() {
  const win = frame().contentWindow
  if (win === null) throw new Error('The frame has no window')
  return vi.spyOn(win, 'postMessage')
}
// A message as the browser delivers it to the page: from a window, at an origin.
function deliver(data: unknown, from: MessageEventSource | null, origin: string = window.location.origin) {
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, origin, source: from }))
  })
}
const fromEditor = (data: unknown) => deliver(data, frame().contentWindow)
// Lets the data file arrive and the page react to it.
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
const landing = () => screen.getByTestId('landing').textContent

test('shows the back link and the frame', async () => {
  const fetchMock = answerWith(DATA)
  renderAt('/network-agent/profiles/ruckus-icx/edit')
  await settle()

  expect(screen.getByRole('link', { name: 'Back to profiles' })).toHaveAttribute('href', '/network-agent/profiles')
  expect(screen.getByRole('link', { name: 'Back to profiles' })).toHaveTextContent('← Back to profiles')
  expect(screen.getByRole('heading', { level: 1, name: 'Ruckus ICX switches' })).toBeInTheDocument()
  // The editor is a page of its own, framed at full width with no border of its own.
  expect(frame()).toHaveAttribute('src', '/profile-editor/editor.html')
  expect(frame().style.width).toBe('100%')
  expect(frame().style.border).toMatch(/^(0|none)/)
  // The data file is the Ruckus one, asked for once.
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock).toHaveBeenCalledWith('/profile-editor/oid-data/ruckus-icx-8200-48pf.json')
})

test('links back to the page it was asked to, when that is inside the Network Agent', async () => {
  answerWith(DATA)
  const back = encodeURIComponent('/network-agent/setup/review?tab=profiles')
  const { unmount } = renderAt(`/network-agent/profiles/ruckus-icx/edit?back=${back}`)
  await settle()

  expect(screen.getByRole('link', { name: 'Back to profiles' }))
    .toHaveAttribute('href', '/network-agent/setup/review?tab=profiles')
  unmount()

  renderAt(`/network-agent/profiles/ruckus-icx/edit?back=${encodeURIComponent('https://example.com/network-agent/')}`)
  await settle()
  expect(screen.getByRole('link', { name: 'Back to profiles' })).toHaveAttribute('href', '/network-agent/profiles')
})

test('covers the frame with what it is waiting for until the editor is opened', async () => {
  answerWith(DATA)
  const { unmount } = renderAt('/network-agent/profiles/ruckus-icx/edit')
  const walk = editorTargetFor(getState(), 'ruckus-icx')?.device.detail ?? ''

  // A standard profile pulls a walk from its first device.
  expect(walk).toMatch(/^walk from [A-Z0-9-]+ \(\d+\.\d+\.\d+\.\d+\)$/)
  expect(screen.getByRole('status')).toHaveTextContent(`Pulling an SNMP ${walk}…`)
  unmount()

  // A draft has no device to pull from.
  renderAt('/network-agent/profiles/northlink-lte-200/edit')
  expect(screen.getByRole('status')).toHaveTextContent('Opening the draft…')
  await settle()
  expect(screen.getByRole('status')).toHaveTextContent('Opening the draft…')
})

test('opens the editor once it is ready', async () => {
  answerWith(DATA)
  renderAt('/network-agent/profiles/ruckus-icx/edit')
  const post = framePosts()
  const target = editorTargetFor(getState(), 'ruckus-icx')
  await settle()

  // The data is here, but the editor has not said it can hear.
  expect(post).not.toHaveBeenCalled()
  fromEditor(READY)

  expect(post).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledWith(
    { source: 'network-agent', type: 'open', device: target?.device, oidData: DATA, selection: null },
    window.location.origin,
  )
  // The line stays on the frame through the task that queues the message: the editor builds its page
  // when it gets it, and the frame must not be seen empty meanwhile. It comes off in the next task.
  expect(screen.getByRole('status')).toBeInTheDocument()
  await settle()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  // A second ready, or the frame loading after it, does not open it again.
  fromEditor(READY)
  fireEvent.load(frame())
  await settle()
  expect(post).toHaveBeenCalledTimes(1)
})

test('waits for the data when the editor is ready first', async () => {
  const { fetchMock, arrive } = answerLater()
  renderAt('/network-agent/profiles/ruckus-icx/edit')
  const post = framePosts()
  fromEditor(READY)

  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(post).not.toHaveBeenCalled()
  expect(screen.getByRole('status')).toBeInTheDocument()

  arrive()
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
  expect(post.mock.calls[0][0]).toMatchObject({ type: 'open', oidData: DATA })
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
})

test('takes the frame loading as ready, for a ready that came before the page was listening', async () => {
  answerWith(DATA)
  renderAt('/network-agent/profiles/ruckus-icx/edit')
  const post = framePosts()
  await settle()
  expect(post).not.toHaveBeenCalled()

  fireEvent.load(frame())

  expect(post).toHaveBeenCalledTimes(1)
  expect(post.mock.calls[0][0]).toMatchObject({ source: 'network-agent', type: 'open', selection: null })
  expect(post.mock.calls[0][1]).toBe(window.location.origin)
})

test('opens a draft with its data file and its sysObjectID', async () => {
  const fetchMock = answerWith(DATA)
  renderAt('/network-agent/profiles/northlink-lte-200/edit')
  const post = framePosts()
  await settle()
  fromEditor(READY)

  expect(screen.getByRole('heading', { level: 1, name: 'Northlink LTE-200 (draft)' })).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith('/profile-editor/oid-data/northlink-lte-200.json')
  expect(post).toHaveBeenCalledWith(
    {
      source: 'network-agent',
      type: 'open',
      device: { name: 'Northlink LTE-200', detail: 'sysObjectID: 1.3.6.1.4.1.65001.1.200' },
      oidData: DATA,
      selection: null,
    },
    window.location.origin,
  )
})

test('reopens from the Customized profile with its saved selection', async () => {
  answerWith(DATA)
  updateState((s) => saveCustomizedProfile(s, 'ruckus-icx', { selection: SELECTION, ...COUNTS }))
  renderAt('/network-agent/profiles/ruckus-icx/edit')
  const post = framePosts()
  await settle()
  fromEditor(READY)

  expect(post).toHaveBeenCalledTimes(1)
  expect(post.mock.calls[0][0]).toMatchObject({ type: 'open', selection: SELECTION })
})

// The editor is open and ready to be saved from.
async function openedAt(url: string) {
  answerWith(DATA)
  renderAt(url)
  const post = framePosts()
  await settle()
  fromEditor(READY)
  return post
}

test('saves and goes back', async () => {
  await openedAt('/network-agent/profiles/ruckus-icx/edit')

  fromEditor(saveMessage())

  // The counts are worked out from the data the page loaded.
  expect(getState().profiles.customized['ruckus-icx']).toEqual({ selection: SELECTION, ...COUNTS })
  expect(landing()).toBe('/network-agent/profiles {"notice":"Saved to your account"}')
})

test('goes back to the page it was asked to, with the notice', async () => {
  const back = encodeURIComponent('/network-agent/setup/review?tab=profiles')
  await openedAt(`/network-agent/profiles/ruckus-icx/edit?back=${back}`)

  fromEditor(saveMessage())

  expect(landing()).toBe('/network-agent/setup/review?tab=profiles {"notice":"Saved to your account"}')
})

test("saves a draft's changes as a Customized copy under its own id", async () => {
  const draftsBefore = getState().drafts
  await openedAt('/network-agent/profiles/voltrix-pdu-24/edit')
  const selection = { ...SELECTION, device: 'Voltrix PDU-24', sys_object_id: '1.3.6.1.4.1.65002.2.24' }

  fromEditor(saveMessage(selection))

  expect(getState().profiles.customized).toEqual({ 'voltrix-pdu-24': { selection, ...COUNTS } })
  // The draft and its pull request are untouched.
  expect(getState().drafts).toBe(draftsBefore)
  expect(landing()).toBe('/network-agent/profiles {"notice":"Saved to your account"}')
})

test('ignores messages from elsewhere', async () => {
  answerWith(DATA)
  renderAt('/network-agent/profiles/ruckus-icx/edit')
  const post = framePosts()
  await settle()
  const stranger = document.body.appendChild(document.createElement('iframe')).contentWindow

  // None of these is the editor saying it is ready: another window, none, another origin, a
  // different source or something that is not a message of ours.
  deliver(READY, window)
  deliver(READY, stranger)
  deliver(READY, null)
  deliver(READY, frame().contentWindow, 'https://example.com')
  fromEditor({ ...READY, source: 'someone-else' })
  fromEditor({ type: 'ready' })
  fromEditor('ready')
  fromEditor(null)
  expect(post).not.toHaveBeenCalled()

  // Nor does a save count before the editor has been opened.
  fromEditor(saveMessage())
  expect(getState().profiles.customized).toEqual({})

  fromEditor(READY)
  expect(post).toHaveBeenCalledTimes(1)

  // The same goes for a save, and for a message of the editor's own that is not a save.
  deliver(saveMessage(), window)
  deliver(saveMessage(), stranger)
  deliver(saveMessage(), null)
  deliver(saveMessage(), frame().contentWindow, 'https://example.com')
  fromEditor({ ...saveMessage(), source: 'someone-else' })
  fromEditor({ source: 'snmp-profile-editor', type: 'closed', selection: SELECTION })
  expect(getState().profiles.customized).toEqual({})
  expect(screen.getByRole('link', { name: 'Back to profiles' })).toBeInTheDocument()
  expect(screen.queryByTestId('landing')).not.toBeInTheDocument()
})

test('stays as it was opened when it is rendered again after the saved state has changed', async () => {
  const url = '/network-agent/profiles/ruckus-icx/edit'
  const fetchMock = answerWith(DATA)
  const { rerender } = renderAt(url)
  const post = framePosts()
  await settle()
  fromEditor(READY)

  // The demo goes on under the page: a customized copy of this very profile arrives from elsewhere.
  updateState((s) => saveCustomizedProfile(s, 'ruckus-icx', { selection: { ...SELECTION, extends: [] }, ...COUNTS }))
  rerender(treeAt(url))
  await settle()

  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledTimes(1)
  expect(post.mock.calls[0][0]).toMatchObject({ type: 'open', selection: null })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('ignores a save it cannot use', async () => {
  await openedAt('/network-agent/profiles/ruckus-icx/edit')

  fromEditor(saveMessage({ ...SELECTION, version: 2 }))
  fromEditor(saveMessage({ ...SELECTION, selected_oids: 'x' }))
  fromEditor(saveMessage('x'))
  fromEditor(saveMessage(null))
  fromEditor({ source: 'snmp-profile-editor', type: 'save' }) // no selection at all
  expect(getState().profiles.customized).toEqual({})
  expect(screen.queryByTestId('landing')).not.toBeInTheDocument()

  // A good one still saves afterwards.
  fromEditor(saveMessage())
  expect(Object.keys(getState().profiles.customized)).toEqual(['ruckus-icx'])
})

test.each(['cisco-asa', 'nope', 'constructor'])("says when a profile can't be opened: %s", (profileId) => {
  const fetchMock = answerWith(DATA)
  renderAt(`/network-agent/profiles/${profileId}/edit`)

  expect(screen.getByText("This profile can't be opened in the editor.")).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to profiles' })).toHaveAttribute('href', '/network-agent/profiles')
  // There is nothing to frame, so nothing is asked for.
  expect(screen.queryByTitle('SNMP profile editor')).not.toBeInTheDocument()
  expect(fetchMock).not.toHaveBeenCalled()
})

// What fetch does when the data file cannot be used: it fails, answers with an error, answers with
// text that is not JSON, or answers with JSON that is not OID data.
const answer = (ok: boolean, json: () => Promise<unknown>) => async () => ({ ok, json }) as Response
const BAD_ANSWERS: Array<[string, () => Promise<Response>]> = [
  ['a request that fails', async () => { throw new TypeError('Failed to fetch') }],
  ['an error status', answer(false, async () => DATA)],
  ['text that is not JSON', answer(true, async () => { throw new SyntaxError('Unexpected token') })],
  ['JSON that is not OID data', answer(true, async () => ({ sections: [] }))],
]

test.each(BAD_ANSWERS)('says when the data does not load: %s', async (_what, bad) => {
  vi.stubGlobal('fetch', vi.fn(bad))
  renderAt('/network-agent/profiles/ruckus-icx/edit')
  const post = framePosts()
  await settle()
  fromEditor(READY)

  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load this profile's SNMP data.")
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to profiles' })).toBeInTheDocument()
  expect(post).not.toHaveBeenCalled()
})

test('opens the editor once under React StrictMode, which runs every effect twice', async () => {
  const fetchMock = answerWith(DATA)
  render(
    <StrictMode>
      <MemoryRouter initialEntries={['/network-agent/profiles/ruckus-icx/edit']}>
        <AppRoutes />
      </MemoryRouter>
    </StrictMode>,
  )
  const post = framePosts()
  await settle()
  fromEditor(READY)
  fireEvent.load(frame())

  expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(1)
  expect(post).toHaveBeenCalledTimes(1)
  fromEditor(saveMessage())
  expect(getState().profiles.customized['ruckus-icx']).toEqual({ selection: SELECTION, ...COUNTS })
  expect(landing()).toBe('/network-agent/profiles {"notice":"Saved to your account"}')
})
