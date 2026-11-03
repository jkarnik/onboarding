import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { getState, initialState, resetNetworkAgent, updateState } from '../data/networkAgentStore'
import { JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { EXTRA_SCAN_TICKS, applyLiveMonitor } from '../logic/discovery'
import { setTargetsText } from '../logic/monitor'
import {
  REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN, failMachine, startReplacement,
} from '../logic/recovery'
import { SETUP_SUMMARY_PATH, startSetup } from '../logic/setup'
import { advance } from '../logic/simulation'
import { joined, liveOver, readyToStart, running, settle } from '../logic/testStates'
import type { NetworkAgentState } from '../types'
import { SetupSummaryPage } from './SetupSummaryPage'

beforeEach(() => localStorage.clear())

// Stands in for every page the summary leads to, and for the Overview a visit before go live is sent
// back to. Each has tests of its own, so here it only says where the router is and how it got there.
function Elsewhere() {
  const { pathname, search } = useLocation()
  return <div data-testid="elsewhere" data-how={useNavigationType()}>{`${pathname}${search}`}</div>
}
const elsewhere = () => screen.getByTestId('elsewhere')

// The page at its address, with every other address showing where it is.
function renderPage() {
  return render(
    <MemoryRouter initialEntries={[SETUP_SUMMARY_PATH]}>
      <Routes>
        <Route path={SETUP_SUMMARY_PATH} element={<SetupSummaryPage />} />
        <Route path="*" element={<Elsewhere />} />
      </Routes>
    </MemoryRouter>,
  )
}

// A section of the page by its heading, its lines (a list item each) and its links as the words and
// the address.
const sectionOf = (title: string) => screen.getByRole('region', { name: title })
const itemsOf = (title: string) => within(sectionOf(title)).queryAllByRole('listitem')
const linesOf = (title: string) => itemsOf(title).map(({ textContent }) => textContent)
const linksOf = (title: string) =>
  within(sectionOf(title)).queryAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])

// The names the machines join under, and `count` ticks of the demo with the page on the screen.
const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `nyc-netagent-0${n}`)
function tick(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(advance))
}

// True when `later` comes after `earlier` on the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

test('lists the four sections, each with its lines and the links into its step', () => {
  updateState(() => running())
  renderPage()

  expect(screen.getByRole('heading', { level: 1, name: 'Setup summary' })).toBeInTheDocument()
  const titles = screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent)
  expect(titles).toEqual(['Machines', 'What to monitor', 'Devices, profiles and flow', 'Deployment plan'])
  expect(linesOf('Machines')).toEqual([
    `${ONE} · 4 vCPU / 8 GB · Online`, `${TWO} · 4 vCPU / 8 GB · Online`, `${THREE} · 4 vCPU / 8 GB · Online`,
  ])
  expect(linesOf('What to monitor')).toEqual([
    '3 ranges: 10.10.0.0/16, 10.64.0.0/16, 10.200.0.0/16',
    'Never scan: none',
    '2 credentials',
    'Flow and syslog listeners on',
  ])
  expect(linesOf('Devices, profiles and flow')).toEqual([
    '9,870 devices monitored · 0 exclusion rules · 0 customized profiles · 0 flow interfaces dropped',
  ])
  expect(linesOf('Deployment plan')).toEqual([
    '9,870 devices · 12 SNMP collectors + flow + syslog · needs ~12 vCPU on 3 machines',
  ])
})

// The machines have no link: adding one and replacing one are buttons of the page itself.
test('the links of each section are the ones into its step', () => {
  updateState(() => running())
  renderPage()

  expect(linksOf('Machines')).toEqual([])
  expect(linksOf('What to monitor')).toEqual([['Edit', '/network-agent/setup/monitor']])
  expect(linksOf('Devices, profiles and flow')).toEqual([
    ['Edit devices', '/network-agent/setup/review?tab=devices'],
    ['Edit profiles', '/network-agent/setup/review?tab=profiles'],
    ['Unrecognized devices', '/network-agent/setup/unrecognized'],
  ])
  expect(linksOf('Deployment plan')).toEqual([['View plan', '/network-agent/setup/go-live']])
})

test.each([
  ['What to monitor', 'Edit', '/network-agent/setup/monitor'],
  ['Devices, profiles and flow', 'Edit devices', '/network-agent/setup/review?tab=devices'],
  ['Devices, profiles and flow', 'Edit profiles', '/network-agent/setup/review?tab=profiles'],
  ['Devices, profiles and flow', 'Unrecognized devices', '/network-agent/setup/unrecognized'],
  ['Deployment plan', 'View plan', '/network-agent/setup/go-live'],
])('%s: the link %s opens %s', async (title, label, address) => {
  const user = userEvent.setup()
  updateState(() => running())
  renderPage()

  await user.click(within(sectionOf(title)).getByRole('link', { name: label }))

  expect(elsewhere().textContent).toBe(address)
  expect(elsewhere()).toHaveAttribute('data-how', 'PUSH')
})

// Under the machines, the command that adds one: the first install's, which every machine uses. It is
// shown with its token masked and the button puts it whole on the clipboard.
test('Copy install command, under the machines, copies the command that adds a machine', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  const { container } = renderPage()
  const machines = within(sectionOf('Machines'))
  const copy = machines.getByRole('button', { name: 'Copy install command' })

  expect(follows(machines.getAllByRole('listitem')[2], copy)).toBe(true)
  expect(screen.getAllByRole('button', { name: 'Copy install command' })).toHaveLength(1)
  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))

  await user.click(copy)

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

// The presenter's sample on three machines with the second stopped responding, one tick later: the tick
// drops the collectors saved under its name, as it does in the app. The others have no room to spare,
// so some of its collectors wait.
const failedTwo = () => advance(failMachine(running(), TWO))

// The list item of a machine's line.
function lineOf(name: string): HTMLElement {
  const item = itemsOf('Machines').find(({ textContent }) => textContent?.startsWith(`${name} · `))
  if (item === undefined) throw new Error(`the page has no line for ${name}`)
  return item
}

test('a machine that stopped responding reads Offline, with Replace machine beside its line', () => {
  updateState(failedTwo)
  renderPage()

  expect(within(lineOf(TWO)).getByText(`${TWO} · 4 vCPU / 8 GB · Offline`)).toBeInTheDocument()
  expect(within(lineOf(TWO)).getByRole('button', { name: 'Replace machine' })).toBeEnabled()
  // The machines that respond have a line and no button.
  for (const name of [ONE, THREE]) {
    expect(lineOf(name).textContent).toBe(`${name} · 4 vCPU / 8 GB · Online`)
    expect(within(lineOf(name)).queryByRole('button')).not.toBeInTheDocument()
  }
  expect(screen.getAllByRole('button', { name: 'Replace machine' })).toHaveLength(1)
})

test('Replace machine asks for a new machine, as the Machines table does, and the machine comes back', async () => {
  const user = userEvent.setup()
  updateState(failedTwo)
  renderPage()

  await user.click(within(lineOf(TWO)).getByRole('button', { name: 'Replace machine' }))

  // Saved as the table saves it. The machine stays down until the new one joins, and its line says so
  // in place of the button.
  expect(getState().recovery.replacing).toEqual({ name: TWO, token: REPLACEMENT_TOKEN, ticks: 0 })
  expect(within(lineOf(TWO)).getByText('Replacing…')).toBeInTheDocument()
  expect(within(lineOf(TWO)).queryByRole('button')).not.toBeInTheDocument()
  // The box for the new machine opens at the top of the page, and the focus goes to it, because the
  // button that was pressed has gone.
  const leadIn = screen.getByText(/^Replacing nyc-netagent-02\. Run this command on the new machine/)
  expect(leadIn).toHaveFocus()
  expect(follows(screen.getByRole('heading', { level: 1 }), leadIn)).toBe(true)
  expect(follows(leadIn, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
  expect(screen.getByText('Waiting for the new machine…')).toBeInTheDocument()

  tick(REPLACE_WAIT_TICKS)

  // The new machine joined under the old one's name: its line is Online and the box gives way to the
  // line that says where it was restored from, which has the focus.
  expect(lineOf(TWO).textContent).toBe(`${TWO} · 4 vCPU / 8 GB · Online`)
  expect(screen.queryByRole('button', { name: 'Replace machine' })).not.toBeInTheDocument()
  expect(screen.queryByText('Waiting for the new machine…')).not.toBeInTheDocument()
  expect(screen.getByText(/^Restored from your saved setup \(version \d+, saved .+\)\./)).toHaveFocus()
})

test('the failure of a machine whose collectors found room is told at the top, above the sections', () => {
  updateState(() => advance(failMachine(running(4), TWO)))
  renderPage()

  const banner = screen.getByText(/^nyc-netagent-02 stopped responding\. Its 3 collectors moved to /)
  expect(follows(screen.getByRole('heading', { level: 1 }), banner)).toBe(true)
  expect(follows(banner, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
})

// The command for the new machine has a token of its own and its own Copy, in the box at the top. The
// page's Copy install command stays the one that adds a machine: the first install's.
test('with a replacement on its way, Copy install command still copies the command that adds a machine', async () => {
  const user = userEvent.setup()
  updateState(() => startReplacement(failedTwo(), TWO))
  renderPage()

  await user.click(screen.getByRole('button', { name: 'Copy' }))
  expect(await navigator.clipboard.readText()).toBe(installCommand(REPLACEMENT_TOKEN))

  await user.click(screen.getByRole('button', { name: 'Copy install command' }))
  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
})

test('with a replacement on its way, the Replace machine of another machine that is down waits for it', async () => {
  const user = userEvent.setup()
  updateState(() => advance(failMachine(failMachine(running(4), THREE), TWO)))
  renderPage()
  const replaceOf = (name: string) =>
    within(lineOf(name)).getByRole('button', { name: 'Replace machine' })
  expect(replaceOf(THREE)).toBeEnabled()

  await user.click(replaceOf(TWO))

  // The saved setup holds one replacement at a time, so the other waits for the new machine to join.
  expect(replaceOf(THREE)).toBeDisabled()
  tick(REPLACE_WAIT_TICKS)
  expect(replaceOf(THREE)).toBeEnabled()
})

// The sample with `added` more ranges saved, as step 2's Discover it now saves them: the scan of only
// those starts, and the devices in them are not found until it ends.
function scanning(base: NetworkAgentState, added: string): NetworkAgentState {
  return applyLiveMonitor(setTargetsText(base, `${base.monitor.targetsText}\n${added}`))
}

const SCANNING = 'Discovering new devices in 10.20.0.0/16…'

test('the scan of an added range shows while it runs, and says nothing was found when it ends', () => {
  updateState(() => scanning(running(), '10.20.0.0/16'))
  renderPage()

  // The scan is the last line of What to monitor, after the answers.
  expect(linesOf('What to monitor')).toEqual([
    '4 ranges: 10.10.0.0/16, 10.64.0.0/16, 10.200.0.0/16, 10.20.0.0/16',
    'Never scan: none',
    '2 credentials',
    'Flow and syslog listeners on',
    SCANNING,
  ])
  tick(EXTRA_SCAN_TICKS - 1)
  expect(linesOf('What to monitor').slice(-1)).toEqual([SCANNING])

  tick(1)

  expect(linesOf('What to monitor').slice(-2)).toEqual([
    'Flow and syslog listeners on', 'No new devices in 10.20.0.0/16.',
  ])
  expect(screen.queryByText(SCANNING)).not.toBeInTheDocument()
})

test('the devices a scan finds are counted when it ends, and the scan says how many', () => {
  // This demo scans 10.10.0.0/16 and 10.200.0.0/16, which hold 2,920 devices. 10.64.0.0/16 holds 6,950.
  const base = settle(joined(liveOver('10.10.0.0/16\n10.200.0.0/16'), 3))
  updateState(() => scanning(base, '10.64.0.0/16'))
  renderPage()
  const devices = () => linesOf('Devices, profiles and flow')[0]
  expect(devices()).toMatch(/^2,920 devices monitored · /)

  tick(EXTRA_SCAN_TICKS)

  expect(linesOf('What to monitor').slice(-1)).toEqual(['Found 6,950 new devices in 10.64.0.0/16.'])
  expect(devices()).toMatch(/^9,870 devices monitored · /)
})

// A visit before monitoring has started, from a bookmark or an address typed in, goes to the Overview,
// which shows the pitch or resumes the step the setup is on. It replaces the visit in the history, so
// Back does not return to a page that only sends the visitor on again.
test.each<[string, () => NetworkAgentState]>([
  ['nothing is set up', () => initialState()],
  ['setup has started', () => startSetup(initialState())],
  ['setup is ready for Start monitoring', readyToStart],
])('before go live (%s) the page sends the visitor to the Overview', (_case, build) => {
  updateState(build)
  renderPage()

  expect(elsewhere().textContent).toBe('/network-agent')
  expect(elsewhere()).toHaveAttribute('data-how', 'REPLACE')
  expect(screen.queryByRole('heading', { name: 'Setup summary' })).not.toBeInTheDocument()
})

test('a demo reset under the open page sends the visitor to the Overview too', () => {
  updateState(() => running())
  renderPage()
  expect(screen.getByRole('heading', { level: 1, name: 'Setup summary' })).toBeInTheDocument()

  act(() => resetNetworkAgent())

  expect(elsewhere().textContent).toBe('/network-agent')
  expect(screen.queryByRole('heading', { name: 'Setup summary' })).not.toBeInTheDocument()
})
