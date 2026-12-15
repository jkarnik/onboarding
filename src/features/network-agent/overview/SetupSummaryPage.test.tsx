import { beforeEach, expect, test } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { setNotesOn } from '../../../components/notes/notesStore'
import { initialAccount } from '../data/initialState'
import {
  getState, initialState, resetNetworkAgent, updateAccount, updateState,
} from '../data/networkAgentStore'
import { JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { EXTRA_SCAN_TICKS, applyLiveMonitor, snapshotOfStep2 } from '../logic/discovery'
import { failMachine } from '../logic/failover'
import { setupHistory } from '../logic/history'
import { setSyslog, setTargetsText } from '../logic/monitor'
import { REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN, startReplacement } from '../logic/recovery'
import { SETUP_SUMMARY_PATH, setSetupMode, startSetup } from '../logic/setup'
import { startNewSetup } from '../logic/setups'
import { advance } from '../logic/simulation'
import {
  joined, liveOver, readyToStart, running, secretLive, settle, testCluster, withCluster,
} from '../logic/testStates'
import type { NetworkAgentState } from '../types'
import { SetupSummaryPage } from './SetupSummaryPage'

// The notes are off but for the tests about them, so that their cards do not stand among the lines.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

// Stands in for every page the summary leads to, and for the Overview a visit before go live is sent
// back to. Each has tests of its own, so here it only says where the router is and how it got there.
function Elsewhere() {
  const { pathname, search } = useLocation()
  return <div data-testid="elsewhere" data-how={useNavigationType()}>{`${pathname}${search}`}</div>
}
const elsewhere = () => screen.getByTestId('elsewhere')

// The page at its address, with every other address showing where it is. `arrival` is the router state
// the visit comes with: step 2 passes { focus: 'monitor' } when its button opens the summary.
function renderPage(arrival?: unknown) {
  return render(
    <TestRouter initialEntries={[{ pathname: SETUP_SUMMARY_PATH, state: arrival }]}>
      <Routes>
        <Route path={SETUP_SUMMARY_PATH} element={<SetupSummaryPage />} />
        <Route path="*" element={<Elsewhere />} />
      </Routes>
    </TestRouter>,
  )
}

// A section of the page by its heading, its lines (a list item each) and its links as the words and
// the address.
const sectionOf = (title: string) => screen.getByRole('region', { name: title })
const itemsOf = (title: string) => within(sectionOf(title)).queryAllByRole('listitem')
const linesOf = (title: string) => itemsOf(title).map(({ textContent }) => textContent)
const lastItemOf = (title: string) => {
  const items = itemsOf(title)
  return items[items.length - 1]
}
const linksOf = (title: string) =>
  within(sectionOf(title)).queryAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])

// The field of the Name section and the button that saves it. A problem is part of the label's words, so
// the field's name goes on past "Setup name" while it shows.
const nameField = () => within(sectionOf('Name')).getByRole('textbox', { name: /^Setup name/ })
const saveName = () => within(sectionOf('Name')).getByRole('button', { name: 'Save' })

// The names the machines join under, and `count` ticks of the demo with the page on the screen.
const [, TWO, THREE] = [1, 2, 3].map((n) => `nyc-netagent-0${n}`)
function tick(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(advance))
}

// True when `later` comes after `earlier` on the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

test('lists the eight sections, each with its lines', () => {
  updateState(() => running())
  renderPage()

  expect(screen.getByRole('heading', { level: 1, name: 'Setup summary' })).toBeInTheDocument()
  const titles = screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent)
  expect(titles).toEqual([
    'Name', 'Install', 'Machines', 'What to monitor', 'Excluded devices', 'Profiles and polling', 'Flow',
    'Deployment plan',
  ])
  // The name is a field and no list of lines.
  expect(nameField()).toHaveValue('Acme Retail – Production')
  expect(linesOf('Name')).toEqual([])
  // The three machines that have joined all poll SNMP so far: the plan asks for 20 more.
  expect(linesOf('Install')).toEqual([
    'Setup type: SimpleSwitch to advanced', 'Data region: US · Locked: machines send their data there',
    'Proxy: none',
  ])
  expect(linesOf('Machines')).toEqual(['SNMP polling · 3 machines'])
  expect(linesOf('What to monitor')).toEqual([
    '3 ranges: 10.10.0.0/16, 10.64.0.0/16, 10.200.0.0/16',
    'Never scan: none',
    'IP exclusions: 10.10.30.0/24 · 64 devices',
    '2 credentials',
    'Flow: on · 12,000 records a second expected',
    'Syslog: on · 3,000 messages a second expected',
    'Traps: off',
    'Last discovery: during setup · Next: tomorrow at 02:14',
  ])
  expect(linesOf('Excluded devices')).toEqual(['344 devices excluded · 2 rules · 0 by you · 0 exceptions'])
  expect(linesOf('Profiles and polling')).toEqual([
    'Polling: Ping every 1 min · offline after 3 missed pings in a row · SNMP every 1 min',
    '3 Local profiles',
  ])
  expect(linesOf('Flow')).toEqual(['Keeping 222 interfaces · dropping 0'])
  expect(linesOf('Deployment plan')).toEqual(['Provision 23 machines · 1 vCPU / 1 GB each'])
})

// The machines have no link: adding one is the command under them, and replacing one is the button of
// its banner.
test('the links of each section are the ones into its step', () => {
  updateState(() => running())
  renderPage()

  expect(linksOf('Name')).toEqual([])
  expect(linksOf('Install')).toEqual([['Edit', '/network-agent/setup/install']])
  expect(linksOf('Machines')).toEqual([])
  expect(linksOf('What to monitor')).toEqual([['Edit', '/network-agent/setup/monitor']])
  expect(linksOf('Excluded devices')).toEqual([['Edit', '/network-agent/setup/exclude']])
  expect(linksOf('Profiles and polling')).toEqual([['Edit', '/network-agent/setup/review']])
  expect(linksOf('Flow')).toEqual([['Edit', '/network-agent/flow']])
  expect(linksOf('Deployment plan')).toEqual([['View plan', '/network-agent/setup/go-live']])
})

// The name of an Edit link is longer than its word, so a list of the page's links says what it edits.
test.each([
  ['Install', 'Edit install settings', '/network-agent/setup/install'],
  ['What to monitor', 'Edit what to monitor', '/network-agent/setup/monitor'],
  ['Excluded devices', 'Edit excluded devices', '/network-agent/setup/exclude'],
  ['Profiles and polling', 'Edit profiles and polling', '/network-agent/setup/review'],
  ['Flow', 'Edit flow', '/network-agent/flow'],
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

  expect(follows(lastItemOf('Machines'), copy)).toBe(true)
  expect(screen.getAllByRole('button', { name: 'Copy install command' })).toHaveLength(1)
  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))

  await user.click(copy)

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

const ADD_A_MACHINE = 'To add a machine, run this command on it.'

// A line above the command says what it is for. The spec words it "add one (same command)", and the
// command alone does not say that it adds a machine.
test('a line above the command says that it adds a machine', () => {
  updateState(() => running())
  const { container } = renderPage()
  const machines = within(sectionOf('Machines'))
  const leadIn = machines.getByText(ADD_A_MACHINE)

  expect(follows(lastItemOf('Machines'), leadIn)).toBe(true)
  expect(follows(leadIn, container.querySelector('pre') as HTMLElement)).toBe(true)
  expect(follows(leadIn, machines.getByRole('button', { name: 'Copy install command' }))).toBe(true)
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

// The banner of a machine that stopped responding, by what it says: each machine in it sits in a span of
// its own, which does not wrap, so the banner has no single text node to find the sentence by.
const bannerSaying = (pattern: RegExp) =>
  screen.getByText((_, element) => element?.getAttribute('role') === 'status' && pattern.test(element.textContent ?? ''))

// The banner of the machine that stopped responding, and the row of the alert that holds it and its
// button (RecoveryPanel): the text is in a status, one level inside the row.
const bannerOf = (name: string) => bannerSaying(new RegExp(`^${name} stopped responding`))
const rowOf = (banner: HTMLElement) => banner.parentElement?.parentElement as HTMLElement

// The one place that asks for the new machine is the banner of the machine that is down, as on the
// Overview, so the line of the machine in the Machines section has no button beside it.
test('a machine that stopped responding has a line of its own, and its banner has the one Replace machine', () => {
  updateState(failedTwo)
  renderPage()

  expect(within(lineOf(TWO)).getByText(`${TWO} · stopped responding`)).toBeInTheDocument()
  expect(within(sectionOf('Machines')).queryByRole('button', { name: 'Replace machine' }))
    .not.toBeInTheDocument()
  // The machines that respond have no line of their own: they are counted by role.
  expect(itemsOf('Machines')).toHaveLength(2)
  expect(linesOf('Machines')[0]).toBe('SNMP polling · 3 machines')
  expect(screen.getAllByRole('button', { name: 'Replace machine' })).toHaveLength(1)
  expect(within(rowOf(bannerOf(TWO))).getByRole('button', { name: 'Replace machine' })).toBeEnabled()
})

test('Replace machine, on the banner, asks for a new machine, and the machine comes back', async () => {
  const user = userEvent.setup()
  updateState(failedTwo)
  renderPage()

  await user.click(within(rowOf(bannerOf(TWO))).getByRole('button', { name: 'Replace machine' }))

  // The machine stays down until the new one joins, and its line says so. The button has gone from
  // the banner, which has the box for the new machine below it.
  expect(getState().recovery.replacing).toEqual({ name: TWO, token: REPLACEMENT_TOKEN, ticks: 0 })
  expect(lineOf(TWO).textContent).toBe(`${TWO} · stopped responding`)
  expect(screen.queryByRole('button', { name: 'Replace machine' })).not.toBeInTheDocument()
  // The box for the new machine opens at the top of the page, and the focus goes to it, because the
  // button that was pressed has gone.
  const leadIn = screen.getByText(/^Replacing nyc-netagent-02\. Run this command on the new machine/)
  expect(leadIn).toHaveFocus()
  expect(follows(screen.getByRole('heading', { level: 1 }), leadIn)).toBe(true)
  expect(follows(leadIn, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
  expect(screen.getByText('Waiting for the new machine…')).toBeInTheDocument()

  tick(REPLACE_WAIT_TICKS)

  // The new machine joined under the old one's name: its line is gone and the box gives way to the line
  // that says where it was restored from, which has the focus.
  expect(linesOf('Machines')).toEqual(['SNMP polling · 3 machines'])
  expect(screen.queryByRole('button', { name: 'Replace machine' })).not.toBeInTheDocument()
  expect(screen.queryByText('Waiting for the new machine…')).not.toBeInTheDocument()
  expect(screen.getByText(/^Restored from your saved setup \(version \d+, saved .+\)\./)).toHaveFocus()
})

test('the failure of a machine is told at the top, above the sections', () => {
  updateState(() => advance(failMachine(running(4), TWO)))
  renderPage()

  const banner = bannerSaying(/^nyc-netagent-02 stopped responding\. Its SNMP polling .* waits /)
  expect(follows(screen.getByRole('heading', { level: 1 }), banner)).toBe(true)
  expect(follows(banner, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
})

// The command for the new machine has a token of its own and its own Copy, in the box at the top. The
// first install's token no longer works, so the page does not offer a second command beside it: the
// box above has the one that does.
test('with a replacement on its way, the command that adds a machine is hidden: the box above has it', async () => {
  const user = userEvent.setup()
  updateState(() => startReplacement(failedTwo(), TWO))
  const { container } = renderPage()

  expect(container.querySelectorAll('pre')).toHaveLength(1)
  expect(screen.queryByRole('button', { name: 'Copy install command' })).not.toBeInTheDocument()
  expect(screen.queryByText(ADD_A_MACHINE)).not.toBeInTheDocument()
  // The one command is the box's, which is above the Machines section.
  expect(follows(container.querySelector('pre') as HTMLElement, sectionOf('Machines'))).toBe(true)
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  expect(await navigator.clipboard.readText()).toBe(installCommand(REPLACEMENT_TOKEN))
})

// Once the new machine has joined the command is back, with the replacement's token: a machine added now
// joins with the token that works, and the old one does not.
test('once the replacement has joined, Copy install command has the replacement\'s token', async () => {
  const user = userEvent.setup()
  updateState(() => startReplacement(failedTwo(), TWO))
  const { container } = renderPage()
  tick(REPLACE_WAIT_TICKS)

  const machines = within(sectionOf('Machines'))
  expect(machines.getByText(ADD_A_MACHINE)).toBeInTheDocument()
  expect(container.querySelectorAll('pre')).toHaveLength(1)
  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))

  await user.click(machines.getByRole('button', { name: 'Copy install command' }))

  const copied = await navigator.clipboard.readText()
  expect(copied).toBe(installCommand(REPLACEMENT_TOKEN))
  expect(copied).not.toContain(JOIN_TOKEN)
  expect(container).not.toHaveTextContent(REPLACEMENT_TOKEN)
})

test('with a replacement on its way, the Replace machine of another machine that is down waits for it', async () => {
  const user = userEvent.setup()
  updateState(() => advance(failMachine(failMachine(running(4), THREE), TWO)))
  renderPage()
  const replaceOf = (name: string) =>
    within(rowOf(bannerOf(name))).getByRole('button', { name: 'Replace machine' })
  expect(replaceOf(THREE)).toBeEnabled()

  await user.click(replaceOf(TWO))

  // The saved setup holds one replacement at a time, so the other waits for the new machine to join.
  expect(replaceOf(THREE)).toBeDisabled()
  tick(REPLACE_WAIT_TICKS)
  expect(replaceOf(THREE)).toBeEnabled()
})

// The sample with `added` more ranges saved, as step 2's Discover the new ranges saves them: the scan
// of only those starts, and the devices in them are not found until it ends.
function scanning(base: NetworkAgentState, added: string): NetworkAgentState {
  return applyLiveMonitor(setTargetsText(base, `${base.monitor.targetsText}\n${added}`))
}

const SCANNING = 'Discovering new devices in 10.20.0.0/16…'
const UNSAVED = "Step 2 has changes that aren't saved."

// The live region of a section, and the notes in it, a paragraph each. They are no part of its list.
const regionOf = (title: string) => within(sectionOf(title)).getByRole('status')
const notesOf = (title: string) => Array.from(regionOf(title).children).map(({ textContent }) => textContent)

test('the scan of an added range shows while it runs, and says nothing was found when it ends', () => {
  updateState(() => scanning(running(), '10.20.0.0/16'))
  renderPage()

  // The answers are the lines of the list. The scan comes after them, in the section's live region.
  expect(linesOf('What to monitor')).toEqual([
    '4 ranges: 10.10.0.0/16, 10.64.0.0/16, 10.200.0.0/16, 10.20.0.0/16',
    'Never scan: none',
    'IP exclusions: 10.10.30.0/24 · 64 devices',
    '2 credentials',
    'Flow: on · 12,000 records a second expected',
    'Syslog: on · 3,000 messages a second expected',
    'Traps: off',
    'Last discovery: during setup · Next: tomorrow at 02:14',
  ])
  expect(notesOf('What to monitor')).toEqual([SCANNING])
  expect(follows(lastItemOf('What to monitor'), regionOf('What to monitor'))).toBe(true)
  tick(EXTRA_SCAN_TICKS - 1)
  expect(notesOf('What to monitor')).toEqual([SCANNING])

  tick(1)

  expect(notesOf('What to monitor')).toEqual(['No new devices in 10.20.0.0/16.'])
  expect(screen.queryByText(SCANNING)).not.toBeInTheDocument()
})

test('the devices a scan finds are counted when it ends, and the scan says how many', () => {
  // This demo scans 10.10.0.0/16 and 10.200.0.0/16, which hold 3,024 devices, 104 of them excluded by the
  // rules. 10.64.0.0/16 holds 7,190, the stores' 6,950 and their 240 cameras.
  const base = settle(joined(liveOver('10.10.0.0/16\n10.200.0.0/16'), 3))
  updateState(() => scanning(base, '10.64.0.0/16'))
  renderPage()
  const excluded = () => linesOf('Excluded devices')[0]
  expect(excluded()).toMatch(/^104 devices excluded · /)

  tick(EXTRA_SCAN_TICKS)

  expect(notesOf('What to monitor')).toEqual(['Found 7,190 new devices in 10.64.0.0/16.'])
  expect(excluded()).toMatch(/^344 devices excluded · /)
})

// The scan and the note about unsaved changes change under the open page, and a screen reader says what
// changes in a live region only if the region itself stays. So both sit in one region of the section,
// kept by the section and not by the words of a line, which would make a new element of each change.
test('the scan and the note about unsaved changes sit in one live region, which stays as their words change', () => {
  updateState(() => setSyslog(scanning(running(), '10.20.0.0/16'), false))
  renderPage()
  const region = regionOf('What to monitor')

  expect(notesOf('What to monitor')).toEqual([SCANNING, UNSAVED])
  expect(within(sectionOf('What to monitor')).getAllByRole('status')).toEqual([region])

  tick(EXTRA_SCAN_TICKS)

  expect(regionOf('What to monitor')).toBe(region)
  expect(notesOf('What to monitor')).toEqual(['No new devices in 10.20.0.0/16.', UNSAVED])
})

// A screen reader says the words written into a region and not a region that arrives filled, so the
// region is on the page with nothing in it, ready for the first note.
test('the live region is on the page before it has anything to say, and keeps its place when a note comes', () => {
  updateState(() => running())
  renderPage()
  const region = regionOf('What to monitor')
  expect(region).toBeEmptyDOMElement()

  act(() => updateState((s) => setSyslog(s, false))) // an edit of step 2, not saved

  expect(regionOf('What to monitor')).toBe(region)
  expect(notesOf('What to monitor')).toEqual([UNSAVED])
})

test('the other sections have no live region of their own', () => {
  updateState(() => scanning(running(), '10.20.0.0/16'))
  renderPage()

  for (const title of [
    'Name', 'Install', 'Machines', 'Excluded devices', 'Profiles and polling', 'Flow', 'Deployment plan',
  ]) {
    expect(within(sectionOf(title)).queryByRole('status')).not.toBeInTheDocument()
  }
})

// Step 2's button leaves the page with the focus and opens the summary on the saved change, so the
// focus goes to the heading of What to monitor, where the change shows. Step 2 asks for it with router
// state, and a visit without it (the Overview's Edit setup, the row's Edit, a bookmark) leaves the focus
// where the browser puts it.
const monitorHeading = () => screen.getByRole('heading', { level: 2, name: 'What to monitor' })

test('a visit from step 2\'s button moves the focus to the heading of What to monitor', () => {
  updateState(() => scanning(running(), '10.20.0.0/16'))
  renderPage({ focus: 'monitor' })

  expect(monitorHeading()).toHaveFocus()
  // The heading takes the focus from the script and is no stop on the Tab key.
  expect(monitorHeading()).toHaveAttribute('tabindex', '-1')
})

test.each<[string, unknown]>([
  ['no state', undefined],
  ['null', null],
  ['an empty object', {}],
  ['another focus', { focus: 'plan' }],
  ['a string', 'monitor'],
])('a visit with %s leaves the focus where it is', (_case, arrival) => {
  updateState(() => running())
  renderPage(arrival)

  expect(document.body).toHaveFocus()
  expect(monitorHeading()).toHaveAttribute('tabindex', '-1')
})

test('the focus is moved once, on arrival: the ticks of the scan do not take it back', () => {
  updateState(() => scanning(running(), '10.20.0.0/16'))
  renderPage({ focus: 'monitor' })
  const edit = screen.getByRole('link', { name: 'Edit what to monitor' })
  edit.focus()

  tick(EXTRA_SCAN_TICKS)

  expect(notesOf('What to monitor')).toEqual(['No new devices in 10.20.0.0/16.'])
  expect(edit).toHaveFocus()
})

// The visit as the app makes it: a button of another page navigates here with the state, as step 2's
// does once it has saved. The page is mounted by that navigation, and the focus lands on its heading.
function StepTwo() {
  const navigate = useNavigate()
  return (
    <button onClick={() => navigate(SETUP_SUMMARY_PATH, { state: { focus: 'monitor' } })}>
      Save changes
    </button>
  )
}

test('a visit made by navigating here with the state, as step 2 does, moves the focus', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  render(
    <TestRouter initialEntries={['/network-agent/setup/monitor']}>
      <Routes>
        <Route path={SETUP_SUMMARY_PATH} element={<SetupSummaryPage />} />
        <Route path="*" element={<StepTwo />} />
      </Routes>
    </TestRouter>,
  )
  expect(screen.queryByRole('heading', { name: 'Setup summary' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Save changes' }))

  expect(screen.getByRole('heading', { level: 1, name: 'Setup summary' })).toBeInTheDocument()
  expect(monitorHeading()).toHaveFocus()
})

test('a visit before go live that asks for the focus goes to the Overview all the same', () => {
  updateState(() => initialState())
  renderPage({ focus: 'monitor' })

  expect(elsewhere().textContent).toBe('/network-agent')
  expect(screen.queryByRole('heading', { name: 'What to monitor' })).not.toBeInTheDocument()
})

// Under the heading, as on the page of new devices, a ghost link goes back to the Overview. The Overview
// links here (Edit setup) and the plan's wrap-up ends there, but the page had no way back but the nav.
test('a ghost link under the heading goes back to the Overview', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderPage()
  const back = screen.getByRole('link', { name: 'Back to overview' })

  expect(back).toHaveAttribute('href', '/network-agent')
  expect(follows(screen.getByRole('heading', { level: 1 }), back)).toBe(true)
  expect(follows(back, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
  // The look of the other ghost links of the page.
  expect(back.getAttribute('style')).toBe(
    screen.getByRole('link', { name: 'Edit what to monitor' }).getAttribute('style'),
  )

  await user.click(back)

  expect(elsewhere().textContent).toBe('/network-agent')
  expect(elsewhere()).toHaveAttribute('data-how', 'PUSH')
})

test('the link into What to monitor shows the word Edit and is named for what it edits', () => {
  updateState(() => running())
  renderPage()

  const edit = within(sectionOf('What to monitor')).getByRole('link', { name: 'Edit what to monitor' })
  expect(edit).toHaveTextContent(/^Edit$/)
  expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument()
})

// A visit before monitoring has started, from a bookmark or an address typed in, goes to the Overview,
// which shows the pitch, with a way to start setup or to resume it. It replaces the visit in the
// history, so Back does not return to a page that only sends the visitor on again.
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

// The Name section is a field, with Save beside it, and the name is saved by Save and not as it is typed:
// the field holds what is typed until then, and Save is off while there is nothing to save. A saved name is
// a change of the setup, a version of its history.
test('the name is a field that saves', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderPage()
  const versions = setupHistory(getState()).length
  expect(nameField()).toHaveValue('Acme Retail – Production')
  expect(saveName()).toBeDisabled()

  await user.clear(nameField())
  await user.type(nameField(), 'Plant 7')

  expect(getState().name).toBe('Acme Retail – Production')
  expect(saveName()).toBeEnabled()

  await user.click(saveName())

  expect(getState().name).toBe('Plant 7')
  expect(nameField()).toHaveValue('Plant 7')
  expect(saveName()).toBeDisabled()
  const history = setupHistory(getState())
  expect(history).toHaveLength(versions + 1)
  expect(history[history.length - 1].what).toBe('Renamed the setup to Plant 7')
})

// Save turns itself off once the name is saved, so the focus would drop to the page: it goes to the field.
test('after Save, the focus is on the name field', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderPage()
  await user.clear(nameField())
  await user.type(nameField(), 'Plant 7')

  await user.click(saveName())

  expect(saveName()).toBeDisabled()
  expect(nameField()).toHaveFocus()
})

test('Enter in the field saves the name as Save does', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderPage()

  await user.clear(nameField())
  await user.type(nameField(), 'Plant 7{Enter}')

  expect(getState().name).toBe('Plant 7')
})

// The second setup is the one picked here, and the first is Acme Retail – Production. Its own name is fine.
const NAME_IN_USE = 'Another setup is already called acme retail – production.'
function pickLab() {
  updateAccount(() => startNewSetup(startNewSetup(initialAccount())))
  updateState(() => ({ ...running(), name: 'Acme Retail – Lab' }))
}

test('a name in use shows its problem and saves nothing', async () => {
  const user = userEvent.setup()
  pickLab()
  renderPage()
  const versions = setupHistory(getState()).length

  fireEvent.change(nameField(), { target: { value: 'acme retail – production' } })

  expect(nameField().closest('label')).toHaveTextContent(NAME_IN_USE)
  expect(saveName()).toBeDisabled()
  await user.click(saveName())
  await user.type(nameField(), '{Enter}')
  expect(getState().name).toBe('Acme Retail – Lab')
  expect(setupHistory(getState())).toHaveLength(versions)

  // Put right, the field has no problem, and Save saves.
  fireEvent.change(nameField(), { target: { value: 'Plant 7' } })

  expect(nameField().closest('label')).not.toHaveTextContent('Another setup')
  await user.click(saveName())
  expect(getState().name).toBe('Plant 7')
})

// Spaces round a name make no other name: the version would read as the one before it.
test('a change of the spaces round the name saves nothing', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderPage()
  const versions = setupHistory(getState()).length

  await user.type(nameField(), '  ')

  expect(nameField()).toHaveValue('Acme Retail – Production  ')
  expect(saveName()).toBeDisabled()
  await user.type(nameField(), '{Enter}')
  expect(getState().name).toBe('Acme Retail – Production')
  expect(setupHistory(getState())).toHaveLength(versions)
})

test('a name with no text shows its problem, and the setup keeps the name it had', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderPage()

  await user.clear(nameField())

  expect(nameField().closest('label')).toHaveTextContent('Give the setup a name.')
  expect(saveName()).toBeDisabled()
  expect(getState().name).toBe('Acme Retail – Production')
})

// The Devices page is a redirect now, and step 5 has no tabs: nothing on the page leads to either.
test('no link of the page goes to the Devices redirect or to a tab of step 5', () => {
  updateState(() => running())
  renderPage()

  const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href') ?? '')

  expect(hrefs.length).toBeGreaterThan(5)
  expect(hrefs.filter((href) => href.includes('/network-agent/devices') || href.includes('?tab='))).toEqual([])
})

// The page's notes are in a layout of its own, with the title row and the way back inside it. jsdom does no
// layout and the layout counts a width it cannot measure as wide, so the card is in its rail.
const cardNames = () => screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))
const pins = () => screen.queryAllByRole('img', { name: /^Note \d+$/ })

// One note: the Edit of What to monitor, which is the one Edit that is noted, its pin beside the link. The
// note says what every Edit does. Notes off takes the pin and the card away and leaves the link as it was.
test('the Edit note is pinned, notes off hides it', async () => {
  const user = userEvent.setup()
  setNotesOn(true)
  updateState(() => running())
  renderPage()
  const edit = within(sectionOf('What to monitor')).getByRole('link', { name: 'Edit what to monitor' })

  expect(cardNames()).toEqual(['Note 1: Edit'])
  expect(pins()).toHaveLength(1)
  expect(sectionOf('What to monitor')).toContainElement(pins()[0])
  expect(edit.parentElement).toContainElement(pins()[0])
  // The layout's column holds the title row and the sections, beside the rail with the card.
  const column = screen.getByLabelText('Notes').previousElementSibling as HTMLElement
  expect(column).toContainElement(screen.getByRole('heading', { level: 1, name: 'Setup summary' }))
  expect(column).toContainElement(screen.getByRole('link', { name: 'Back to overview' }))
  expect(column).toContainElement(sectionOf('Deployment plan'))

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))

  expect(cardNames()).toEqual([])
  expect(pins()).toEqual([])
  expect(screen.getByRole('button', { name: 'Notes: Off' })).toHaveAttribute('aria-pressed', 'false')
  expect(within(sectionOf('What to monitor')).getByRole('link', { name: 'Edit what to monitor' })).toBe(edit)
})

// The switch is on the title row, as on the other pages with notes.
test('the Notes switch shares the title row with the heading', () => {
  updateState(() => running())
  renderPage()

  const title = screen.getByRole('heading', { level: 1, name: 'Setup summary' })

  expect(screen.getByRole('button', { name: 'Notes: Off' }).parentElement).toBe(title.parentElement)
})

// The setup type line of Install: Switch to advanced in a simple setup, Switch to simple in an advanced
// one, which is off, with the reason beside it, while something advanced is in use (simpleRefusal).

const switchTo = (mode: 'simple' | 'advanced') =>
  within(sectionOf('Install')).getByRole('button', { name: `Switch to ${mode}` })
const typeLine = () => itemsOf('Install')[0]
const versionsOf = (s: NetworkAgentState) => setupHistory(s).map(({ what }) => what)

// An advanced live setup with the one cluster West stores, saved: mode last, as a builder that means
// advanced ends with it.
function advancedWithCluster(): NetworkAgentState {
  const step2 = withCluster(running(), testCluster('west-stores', 'West stores', '10.20.0.0/16'))
  return setSetupMode({ ...step2, discovery: { ...step2.discovery, snapshot: snapshotOfStep2(step2) } }, 'advanced')
}

test('a simple live setup says "Setup type: Simple" and offers Switch to advanced on that line', () => {
  updateState(() => running())
  renderPage()

  expect(typeLine()).toHaveTextContent('Setup type: Simple')
  expect(within(typeLine()).getByRole('button', { name: 'Switch to advanced' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Switch to simple' })).not.toBeInTheDocument()
})

test('Switch to advanced sets the mode, adds one version and turns the button into Switch to simple', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderPage()
  const before = versionsOf(getState()).length

  await user.click(switchTo('advanced'))

  expect(getState().mode).toBe('advanced')
  expect(versionsOf(getState()).slice(before)).toEqual(['Switched to an advanced setup'])
  expect(setupHistory(getState()).slice(-1)[0]).toMatchObject({ what: 'Switched to an advanced setup', when: 'today' })
  expect(typeLine()).toHaveTextContent('Setup type: Advanced')
  expect(switchTo('simple')).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Switch to advanced' })).not.toBeInTheDocument()
  // The advanced setup's Images line has joined the section, under the setup type.
  expect(linesOf('Install')[3]).toMatch(/^Images: /)
  expect(switchTo('simple')).toHaveFocus()
})

test('Switch to simple goes back while nothing advanced is in use, and is one more version', async () => {
  const user = userEvent.setup()
  updateState(() => setSetupMode(running(), 'advanced'))
  renderPage()
  const before = versionsOf(getState()).length

  expect(switchTo('simple')).toBeEnabled()
  expect(typeLine()).toHaveTextContent('Setup type: AdvancedSwitch to simple')
  await user.click(switchTo('simple'))

  expect(getState().mode).toBe('simple')
  expect(versionsOf(getState()).slice(before)).toEqual(['Switched to a simple setup'])
  expect(typeLine()).toHaveTextContent('Setup type: SimpleSwitch to advanced')
})

test('Switch to simple is off with the reason beside it while a cluster is in the setup', async () => {
  const user = userEvent.setup()
  updateState(advancedWithCluster)
  renderPage()
  const before = versionsOf(getState()).length

  expect(switchTo('simple')).toBeDisabled()
  expect(typeLine()).toHaveTextContent('Setup type: AdvancedSwitch to simpleRemove the cluster first.')
  expect(switchTo('simple')).toHaveAccessibleDescription('Remove the cluster first.')
  await user.click(switchTo('simple'))

  expect(getState().mode).toBe('advanced')
  expect(versionsOf(getState())).toHaveLength(before)
})

test('Switch to simple is off while a credential is kept in the secret manager, and says what to do with it', async () => {
  const user = userEvent.setup()
  updateState(() => secretLive())
  renderPage()

  expect(switchTo('simple')).toBeDisabled()
  expect(typeLine()).toHaveTextContent(
    'Setup type: AdvancedSwitch to simpleKeep every SNMPv3 credential in New Relic first.',
  )
  expect(switchTo('simple')).toHaveAccessibleDescription('Keep every SNMPv3 credential in New Relic first.')
  await user.click(switchTo('simple'))
  expect(getState().mode).toBe('advanced')
})

test('the reason names every part in use and goes when the last is removed', () => {
  const base = advancedWithCluster()
  const registry = { source: 'company' as const, address: 'artifactory.acme.com/mirror' }
  updateState(() => ({ ...base, install: { ...base.install, registry } }))
  renderPage()

  expect(typeLine()).toHaveTextContent('Remove the cluster and the company registry first.')

  act(() => updateState((s) => ({ ...s, install: { ...s.install, registry: { source: 'new-relic', address: '' } } })))
  expect(typeLine()).toHaveTextContent('Remove the cluster first.')

  act(() => updateState((s) => ({ ...s, monitor: { ...s.monitor, clusters: [] } })))
  expect(typeLine()).toHaveTextContent('Setup type: AdvancedSwitch to simple')
  expect(typeLine()).not.toHaveTextContent('first.')
  expect(switchTo('simple')).toBeEnabled()
})
