import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { addRule, deleteRule, nmStore } from '../../network-management/data/networkManagementStore'
import type { NewRule } from '../../network-management/types'
import {
  getState, initialState, resetNetworkAgent, updateAccount, updateState,
} from '../data/networkAgentStore'
import { SAMPLE_NEVER_SCAN, SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import { SCHEDULED_DEVICES, SCHEDULED_DEVICE_IDS } from '../data/scheduled'
import {
  EXTRA_SCAN_TICKS, advanceExtraScan, applyLiveMonitor, extraScanView, foundDevices,
} from '../logic/discovery'
import { excludeRows, excludeShowCounts } from '../logic/excludeRows'
import { includeDevice } from '../logic/exclusions'
import { setTargetsText } from '../logic/monitor'
import { collectorPlan } from '../logic/plan'
import { UNEXPECTED_TEXT, addScheduled, triggerScheduledDiscovery } from '../logic/scheduled'
import { DC_IDS, HQ_IDS, accountOf, eventFound, labLive, liveOver, settle, snmpOff } from '../logic/testStates'
import { NEVER_SCAN_REASON, SENDER_ADD_BLOCKED, labTrapSender, sendTraps } from '../logic/traps'
import { NewDevicesPage } from './NewDevicesPage'

beforeEach(() => localStorage.clear())

const NOTHING = 'No new devices to review.'
const ALERT_14 = 'Scheduled discovery found 14 new devices in 3 ranges'

// The page at its address, with a stand-in for the overview beside it, which has tests of its own.
function renderPage() {
  return render(
    <TestRouter initialEntries={['/network-agent/new-devices']}>
      <Routes>
        <Route path="/network-agent" element={<p>The overview</p>} />
        <Route path="/network-agent/new-devices" element={<NewDevicesPage />} />
      </Routes>
    </TestRouter>,
  )
}

// The demo after the trigger: monitoring has started and the scheduled discovery has found its 14
// devices. Nobody has decided about any of them.
const triggered = () => updateState(() => eventFound())

const table = () => screen.getByRole('table', { name: 'New devices' })

// The rows of the table's body: its first row group holds the header.
function bodyRows() {
  const [, body] = within(table()).getAllByRole('rowgroup')
  return within(body).getAllByRole('row')
}

const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell')
const hostnamesOf = (rows: HTMLElement[]) => rows.map((row) => cellsOf(row)[0].textContent)
const rowOf = (hostname: string) =>
  bodyRows().find((row) => cellsOf(row)[0].textContent === hostname) as HTMLElement

// What a row says in its Hostname, Address, Range and Tags columns. The Model column is read apart,
// because it can hold a chip.
function columnsOf(row: HTMLElement) {
  const [hostname, address, , range, tags] = cellsOf(row).map((cell) => cell.textContent)
  return [hostname, address, range, tags]
}

const modelOf = (row: HTMLElement) => cellsOf(row)[2]

test('shows the heading, the alert that opened the list and a way back to the overview', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  expect(screen.getByRole('heading', { level: 1, name: 'New devices' })).toBeInTheDocument()
  expect(screen.getByText(ALERT_14)).toBeInTheDocument()
  const back = screen.getByRole('link', { name: 'Back to overview' })
  expect(back).toHaveAttribute('href', '/network-agent')

  await user.click(back)
  expect(screen.getByText('The overview')).toBeInTheDocument()
})

test('lists the 14 new devices in the order of the data, with address, range and tags', () => {
  triggered()
  renderPage()

  const rows = bodyRows()
  expect(rows).toHaveLength(14)
  expect(hostnamesOf(rows)).toEqual(SCHEDULED_DEVICES.map(({ hostname }) => hostname))
  expect(columnsOf(rows[0])).toEqual([
    'NJ-SEC-DC02-SW421', '10.10.19.93', '10.10.16.0/21', 'state: NJ · city: SEC · site: DC02 · type: Switch',
  ])
  expect(columnsOf(rows[9])).toEqual([
    'NY-NYC-HQ01-AP81', '10.10.26.129', '10.10.24.0/22', 'state: NY · city: NYC · site: HQ01 · type: Access point',
  ])
  expect(columnsOf(rows[12])).toEqual(['LW-AX3000-7F2C', '10.10.40.12', '10.10.40.0/24', '—'])
  expect(columnsOf(rows[13])).toEqual(['LW-AX3000-9A41', '10.10.40.13', '10.10.40.0/24', '—'])
})

test('the header names the columns, and the last one holds the buttons', () => {
  triggered()
  renderPage()

  const headers = within(table()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual([
    'Hostname', 'Address', 'Model', 'Range', 'Tags', '',
  ])
  expect(headers[5]).toHaveAccessibleName('Actions')
})

// A window 1,200 px wide leaves the page 1,200 less the nav's 240 and the 24 px of padding on each side
// of the page. A table with a minimum width above that scrolls sideways in such a window.
const PAGE_AT_1200 = 1200 - 240 - 2 * 24

test('the table fits a window 1,200 px wide, and the widths of its columns add up to 100%', () => {
  triggered()
  renderPage()

  expect(parseFloat(table().style.minWidth)).toBeLessThanOrEqual(PAGE_AT_1200)
  const widths = within(table()).getAllByRole('columnheader').map((header) => parseFloat(header.style.width))
  expect(widths.reduce((sum, width) => sum + width, 0)).toBe(100)
})

test('the Model column gives the vendor and model, and a chip marks the type that is possibly unexpected', () => {
  triggered()
  renderPage()

  const rows = bodyRows()
  expect(within(modelOf(rows[0])).getByText('Aruba CX 6300M 48G')).toBeInTheDocument()
  expect(within(modelOf(rows[9])).getByText('Aruba AP-515')).toBeInTheDocument()
  for (const row of [rows[12], rows[13]]) {
    expect(within(modelOf(row)).getByText('Linkwave AX3000')).toBeInTheDocument()
    expect(within(modelOf(row)).getByText(UNEXPECTED_TEXT)).toBeInTheDocument()
  }
  // Only those two rows have it.
  expect(screen.getAllByText(UNEXPECTED_TEXT)).toHaveLength(2)
})

// A second tagging rule of Network management, for the tests of how the rules combine. It reads the
// Linkwave routers' factory names, which the sample rule cannot.
const BRAND_RULE: NewRule = {
  kind: 'regex', name: 'Brand from hostnames', source: 'all',
  pattern: '^(?<brand>LW)-(?<series>AX\\d+)-', valueMaps: { brand: { LW: 'Linkwave' } },
}

const tagsOf = (hostname: string) => columnsOf(rowOf(hostname))[3]

test('a dash stands for a device no rule tags, and with every rule deleted every row has one', () => {
  triggered()
  nmStore.update((s) => deleteRule(s, 'rule-1'))
  renderPage()

  expect(bodyRows().map((row) => columnsOf(row)[3])).toEqual(Array(14).fill('—'))
})

test('every regex rule of Network management adds its tags, after those of the rule before it', () => {
  triggered()
  nmStore.update((s) => addRule(s, BRAND_RULE))
  renderPage()

  expect(tagsOf('LW-AX3000-7F2C')).toBe('brand: Linkwave · series: AX3000')
  expect(tagsOf('NJ-SEC-DC02-SW421')).toBe('state: NJ · city: SEC · site: DC02 · type: Switch')
})

test('when two rules give the same tag, the later rule wins and the tag keeps its place', () => {
  triggered()
  nmStore.update((s) => addRule(s, {
    kind: 'regex', name: 'State names', source: 'all',
    pattern: '^(?<state>[A-Z]{2})-', valueMaps: { state: { NJ: 'New Jersey' } },
  }))
  renderPage()

  expect(tagsOf('NJ-SEC-DC02-SW421')).toBe('state: New Jersey · city: SEC · site: DC02 · type: Switch')
  expect(tagsOf('NY-NYC-HQ01-AP81')).toBe('state: NY · city: NYC · site: HQ01 · type: Access point')
})

test.each([
  ['all', 'brand: Linkwave · series: AX3000'],
  ['network-agent', 'brand: Linkwave · series: AX3000'],
  ['cisco-meraki', '—'],
  ['juniper-mist', '—'],
] as const)('a rule for %s tags these devices as "%s"', (source, tags) => {
  triggered()
  nmStore.update((s) => addRule(s, { ...BRAND_RULE, source }))
  renderPage()

  expect(tagsOf('LW-AX3000-7F2C')).toBe(tags)
})

test('the tags follow the rules while the page is open', () => {
  triggered()
  renderPage()
  expect(tagsOf('LW-AX3000-7F2C')).toBe('—')

  act(() => nmStore.update((s) => addRule(s, BRAND_RULE)))
  expect(tagsOf('LW-AX3000-7F2C')).toBe('brand: Linkwave · series: AX3000')
})

const buttonIn = (hostname: string, name: 'Add' | 'Ignore') =>
  within(rowOf(hostname)).getByRole('button', { name })

// The last cell of a row: the two buttons while the device waits, and a word once it is decided about.
const actionsOf = (row: HTMLElement) => cellsOf(row)[5]

// The 14 hostnames in the order of the data, which is the order the rows keep for as long as the page is open.
const ALL_HOSTNAMES = SCHEDULED_DEVICES.map(({ hostname }) => hostname)

test('each row has Add and Ignore, and both say which device they are for', () => {
  triggered()
  renderPage()

  for (const row of bodyRows()) {
    const buttons = within(row).getAllByRole('button')
    expect(buttons.map((button) => button.textContent)).toEqual(['Add', 'Ignore'])
    for (const button of buttons) expect(button).toHaveAccessibleDescription(cellsOf(row)[0].textContent as string)
  }
})

test('Add on a row decides that device: the alert counts 13, the row stays and the device is found', async () => {
  const user = userEvent.setup()
  triggered()
  const planned = collectorPlan(getState()).devices
  renderPage()

  await user.click(buttonIn('NJ-SEC-DC02-SW421', 'Add'))

  expect(hostnamesOf(bodyRows())).toEqual(ALL_HOSTNAMES)
  expect(screen.getByText('Scheduled discovery found 13 new devices in 3 ranges')).toBeInTheDocument()
  expect(screen.queryByText(ALERT_14)).not.toBeInTheDocument()
  expect(getState().scheduled.decisions).toEqual({ [DC_IDS[0]]: 'added' })
  expect(collectorPlan(getState()).devices).toBe(planned + 1)
  // The added switch is one of the devices found now, with the ones the first discovery found.
  expect(foundDevices(getState()).map(({ hostname }) => hostname)).toContain('NJ-SEC-DC02-SW421')
})

test('Ignore on a row excludes that device: the row stays, and step 4 lists it as Excluded by you', async () => {
  const user = userEvent.setup()
  triggered()
  const [planned, found] = [collectorPlan(getState()).devices, foundDevices(getState()).length]
  renderPage()

  await user.click(buttonIn('NY-NYC-HQ01-AP82', 'Ignore'))

  expect(hostnamesOf(bodyRows())).toEqual(ALL_HOSTNAMES)
  expect(screen.getByText('Scheduled discovery found 13 new devices in 3 ranges')).toBeInTheDocument()
  expect(getState().scheduled.decisions).toEqual({ [HQ_IDS[1]]: 'ignored' })
  expect(getState().review.excluded).toEqual([HQ_IDS[1]])
  // It is among the devices found now, and not monitored, so the plan has no more devices than it had.
  expect(foundDevices(getState())).toHaveLength(found + 1)
  expect(excludeRows(getState(), 'NY-NYC-HQ01-AP82', 'all')).toMatchObject([
    { id: HQ_IDS[1], status: 'you', statusText: 'Excluded by you' },
  ])
  expect(collectorPlan(getState()).devices).toBe(planned)
})

test('a device decided about stays in its row, and the row reads "Added" or "Ignored" in place of the buttons', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.click(buttonIn('NJ-SEC-DC02-SW421', 'Add'))
  await user.click(buttonIn('NY-NYC-HQ01-AP82', 'Ignore'))

  expect(actionsOf(rowOf('NJ-SEC-DC02-SW421')).textContent).toBe('Added')
  expect(actionsOf(rowOf('NY-NYC-HQ01-AP82')).textContent).toBe('Ignored')
  for (const hostname of ['NJ-SEC-DC02-SW421', 'NY-NYC-HQ01-AP82']) {
    expect(within(rowOf(hostname)).queryByRole('button')).not.toBeInTheDocument()
  }
  // The other 12 still wait, with both buttons.
  const waiting = bodyRows().filter((row) => within(row).queryAllByRole('button').length === 2)
  expect(waiting).toHaveLength(12)
})

test('the rows keep their places, in the order of the data, whichever order they are decided about in', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.click(buttonIn('LW-AX3000-9A41', 'Ignore'))
  await user.click(buttonIn('NJ-SEC-DC02-SW425', 'Add'))
  await user.click(buttonIn('NY-NYC-HQ01-AP81', 'Add'))
  expect(hostnamesOf(bodyRows())).toEqual(ALL_HOSTNAMES)

  await user.click(screen.getByRole('button', { name: 'Ignore all' }))
  expect(hostnamesOf(bodyRows())).toEqual(ALL_HOSTNAMES)
})

// The two clicks of a double click land in the same place on the screen. The first decides the device,
// so by the second the row's buttons are gone, and what the second click meets is whatever stands in
// that place of the table by then: the same row, if rows stay where they are, or else the row below,
// which would have moved up under the pointer. A browser aims the click; here the place is the first
// row's last cell, and the click goes to the Add button in it if there is one.
test('a double click on a row\'s Add decides that device and no other', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()
  const place = () => actionsOf(bodyRows()[0])

  await user.click(within(place()).getByRole('button', { name: 'Add' }))
  await user.click(within(place()).queryByRole('button', { name: 'Add' }) ?? place())

  expect(getState().scheduled.decisions).toEqual({ [DC_IDS[0]]: 'added' })
  expect(screen.getByText('Scheduled discovery found 13 new devices in 3 ranges')).toBeInTheDocument()
})

// A browser counts the clicks of a double click by where the pointer is, not by what is under it, so the
// second click carries a `detail` of 2 whatever it lands on. A button acts on the first click only, so a
// second click that lands on another row's button, because that row moved up under the pointer, decides
// nothing. (`user.dblClick` sends both clicks to the same element, which by then is off the page, so the
// second test sends the second click to the next row's button.)
test('a double click on a row\'s Add adds that device and leaves the next row undecided', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.dblClick(buttonIn('NJ-SEC-DC02-SW421', 'Add'))

  expect(getState().scheduled.decisions).toEqual({ [DC_IDS[0]]: 'added' })
  expect(actionsOf(rowOf('NJ-SEC-DC02-SW421')).textContent).toBe('Added')
  const next = within(actionsOf(rowOf('NJ-SEC-DC02-SW422'))).getAllByRole('button')
  expect(next.map((button) => button.textContent)).toEqual(['Add', 'Ignore'])
})

test.each([
  ['Add', 'added'],
  ['Ignore', 'ignored'],
] as const)("a double click's second click on the next row's %s decides nothing", async (name, decision) => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.pointer([
    { keys: '[MouseLeft]', target: buttonIn('NJ-SEC-DC02-SW421', name) },
    { keys: '[MouseLeft]', target: buttonIn('NJ-SEC-DC02-SW422', name) },
  ])

  expect(getState().scheduled.decisions).toEqual({ [DC_IDS[0]]: decision })
  expect(within(actionsOf(rowOf('NJ-SEC-DC02-SW422'))).getAllByRole('button')).toHaveLength(2)
})

// A key press clicks a button with a `detail` of 0, which is not a second click, so it still decides.
test.each([
  ['Add', 'added'],
  ['Ignore', 'ignored'],
] as const)('pressing Enter on a row\'s %s still decides that device', async (name, decision) => {
  const user = userEvent.setup()
  triggered()
  renderPage()
  act(() => buttonIn('NJ-SEC-DC02-SW421', name).focus())

  await user.keyboard('{Enter}')

  expect(getState().scheduled.decisions).toEqual({ [DC_IDS[0]]: decision })
})

test('the alert follows the ranges: deciding about both Linkwave routers leaves 12 devices in 2 ranges', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.click(buttonIn('LW-AX3000-7F2C', 'Add'))
  expect(screen.getByText('Scheduled discovery found 13 new devices in 3 ranges')).toBeInTheDocument()
  await user.click(buttonIn('LW-AX3000-9A41', 'Ignore'))
  expect(screen.getByText('Scheduled discovery found 12 new devices in 2 ranges')).toBeInTheDocument()
})

// What the saved demo holds when the customer has made the same decision about all 14 devices.
const allDecided = (decision: 'added' | 'ignored') =>
  Object.fromEntries(SCHEDULED_DEVICE_IDS.map((id) => [id, decision]))

// What the last cell of every row says: the same word on all of them.
const wordsOfAll = () => bodyRows().map((row) => actionsOf(row).textContent)

test('Add all adds every device still waiting: all 14 rows read "Added" and the plan takes in the 14', async () => {
  const user = userEvent.setup()
  triggered()
  const [planned, found] = [collectorPlan(getState()).devices, foundDevices(getState()).length]
  renderPage()

  await user.click(screen.getByRole('button', { name: 'Add all' }))

  expect(wordsOfAll()).toEqual(Array(14).fill('Added'))
  expect(hostnamesOf(bodyRows())).toEqual(ALL_HOSTNAMES)
  // Nothing is left to decide about, so the line says so and the buttons that decide about all are gone.
  expect(screen.getByText(NOTHING)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add all' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Ignore all' })).not.toBeInTheDocument()
  expect(getState().scheduled.decisions).toEqual(allDecided('added'))
  expect(foundDevices(getState())).toHaveLength(found + 14)
  expect(collectorPlan(getState()).devices).toBe(planned + 14)
})

test('Ignore all ignores every device still waiting: all 14 rows read "Ignored" and none is monitored', async () => {
  const user = userEvent.setup()
  triggered()
  const [planned, found] = [collectorPlan(getState()).devices, foundDevices(getState()).length]
  renderPage()

  await user.click(screen.getByRole('button', { name: 'Ignore all' }))

  expect(wordsOfAll()).toEqual(Array(14).fill('Ignored'))
  expect(screen.getByText(NOTHING)).toBeInTheDocument()
  expect(getState().scheduled.decisions).toEqual(allDecided('ignored'))
  // All 14 are excluded by the customer: found, in step 4's list, and out of the plan.
  expect(getState().review.excluded).toEqual(SCHEDULED_DEVICE_IDS)
  expect(foundDevices(getState())).toHaveLength(found + 14)
  expect(excludeShowCounts(getState())).toEqual({
    all: found + 14 + 542, monitored: 9870, excluded: 286 + 14 + 542, shared: 0, 'ping-only': 542,
  })
  expect(collectorPlan(getState()).devices).toBe(planned)
})

test('Add all leaves a device that was ignored as it was, and its row still reads "Ignored"', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.click(buttonIn('NJ-SEC-DC02-SW421', 'Ignore'))
  await user.click(screen.getByRole('button', { name: 'Add all' }))

  expect(getState().scheduled.decisions).toEqual({ ...allDecided('added'), [DC_IDS[0]]: 'ignored' })
  expect(wordsOfAll()).toEqual(['Ignored', ...Array(13).fill('Added')])
})

test('Ignore all leaves a device that was added as it was, and its row still reads "Added"', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.click(buttonIn('NJ-SEC-DC02-SW422', 'Add'))
  await user.click(screen.getByRole('button', { name: 'Ignore all' }))

  expect(getState().scheduled.decisions).toEqual({ ...allDecided('ignored'), [DC_IDS[1]]: 'added' })
  expect(wordsOfAll()).toEqual(['Ignored', 'Added', ...Array(12).fill('Ignored')])
})

test('deciding about the last device that waits turns the alert into the line, and the table stays', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  for (const hostname of ALL_HOSTNAMES.slice(0, 13)) await user.click(buttonIn(hostname, 'Ignore'))
  expect(screen.getByText('Scheduled discovery found 1 new device in 1 range')).toBeInTheDocument()
  expect(screen.queryByText(NOTHING)).not.toBeInTheDocument()

  await user.click(buttonIn('LW-AX3000-9A41', 'Add'))
  expect(screen.queryByText(/Scheduled discovery found/)).not.toBeInTheDocument()
  expect(screen.getByText(NOTHING)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add all' })).not.toBeInTheDocument()
  expect(wordsOfAll()).toEqual([...Array(13).fill('Ignored'), 'Added'])
})

// The buttons of a row go when its device is decided about, and the focus would go with them, to the
// page's body. So it moves first: to the same button of the next row that waits, or else to the way back.
const backLink = () => screen.getByRole('link', { name: 'Back to overview' })

test('after Add on a row, the focus moves to the Add button of the next row', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.click(buttonIn('NJ-SEC-DC02-SW421', 'Add'))

  expect(buttonIn('NJ-SEC-DC02-SW422', 'Add')).toHaveFocus()
})

test('after Ignore on a row, the focus moves to the Ignore button of the next row', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.click(buttonIn('NY-NYC-HQ01-AP81', 'Ignore'))

  expect(buttonIn('NY-NYC-HQ01-AP82', 'Ignore')).toHaveFocus()
})

test('the focus passes over the rows that are decided about already', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.click(buttonIn('NJ-SEC-DC02-SW422', 'Ignore'))
  await user.click(buttonIn('NJ-SEC-DC02-SW423', 'Ignore'))
  await user.click(buttonIn('NJ-SEC-DC02-SW421', 'Add'))

  expect(buttonIn('NJ-SEC-DC02-SW424', 'Add')).toHaveFocus()
})

test('after the last row that waits, the focus moves to Back to overview', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.click(buttonIn('LW-AX3000-7F2C', 'Add'))
  expect(buttonIn('LW-AX3000-9A41', 'Add')).toHaveFocus()
  await user.click(buttonIn('LW-AX3000-9A41', 'Ignore'))

  expect(backLink()).toHaveFocus()
})

test('with the keyboard, Enter works down the list of rows, and the last one leaves the focus on Back to overview', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  act(() => buttonIn('NJ-SEC-DC02-SW421', 'Add').focus())
  for (let i = 0; i < 14; i += 1) await user.keyboard('{Enter}')

  expect(wordsOfAll()).toEqual(Array(14).fill('Added'))
  expect(backLink()).toHaveFocus()
})

test.each(['Add all', 'Ignore all'])('after %s, the focus moves to Back to overview', async (name) => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.click(screen.getByRole('button', { name }))

  expect(backLink()).toHaveFocus()
})

// The notice of the unrecognized devices as it reads for one model whose pull request is open (see
// noticeText), and the model the page shows lines for.
const NOTICE_FIRST =
  '1 device model had no profile, so we built a profile from an SNMP walk and opened a pull request ' +
  'to the New Relic profile repo. Until it merges, its draft profile is stored in your New Relic account.'
const NOTICE_SECOND =
  'The pull request contains only the profile, never the walk data or anything that identifies you.'
const LINKWAVE = 'Linkwave AX3000'

const linkwaveSection = () => screen.getByRole('region', { name: LINKWAVE })

// The three lines of the Linkwave AX3000, each as its mark and its words.
const linkwaveLines = () =>
  within(linkwaveSection()).getAllByRole('listitem').map((item) => ({
    mark: item.children[0] as HTMLElement,
    words: item.children[1].textContent,
  }))

test('under the table: the step 5 notice and the three lines of the Linkwave AX3000, once its draft is built', () => {
  updateState(() => settle(eventFound()))
  renderPage()

  const notice = screen.getByRole('note')
  expect([...notice.children].map((part) => part.textContent)).toEqual([NOTICE_FIRST, NOTICE_SECOND])
  const lines = linkwaveLines()
  expect(lines.map(({ words }) => words)).toEqual([
    'Pulling an SNMP walk from a Linkwave AX3000 at 10.10.40.12… 34 OIDs answered',
    'Drafting a profile with the SNMP profile creation skill… 15 OIDs picked',
    'Monitoring now with the draft · PR #485 opened to the New Relic profile repo',
  ])
  for (const { mark } of lines) expect(mark).toHaveAccessibleName('Done')

  // Both are under the table, the notice first.
  expect(table().compareDocumentPosition(notice)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(notice.compareDocumentPosition(linkwaveSection())).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
})

test('while the draft is being built the lines say what is to come, and the notice waits for its pull request', () => {
  triggered()
  renderPage()

  expect(screen.queryByRole('note')).not.toBeInTheDocument()
  expect(linkwaveLines().map(({ words }) => words)).toEqual([
    'Pull an SNMP walk from a Linkwave AX3000 at 10.10.40.12',
    'Draft a profile with the SNMP profile creation skill',
    'Monitor with the draft and open a pull request to the New Relic profile repo',
  ])
  for (const { mark } of linkwaveLines()) expect(mark).toHaveAccessibleName('Not started')

  // The ticks of the demo build the draft while the page is open.
  act(() => updateState((s) => settle(s)))
  expect(screen.getByRole('note').children[0]).toHaveTextContent(NOTICE_FIRST)
  expect(linkwaveLines()[2].words).toContain('PR #485 opened')
})

test('the notice and the lines stay while a Linkwave router waits, and go once both are decided about', async () => {
  const user = userEvent.setup()
  updateState(() => settle(eventFound()))
  renderPage()

  await user.click(buttonIn('LW-AX3000-7F2C', 'Add'))
  expect(screen.getByRole('note')).toBeInTheDocument()
  expect(linkwaveSection()).toBeInTheDocument()

  await user.click(buttonIn('LW-AX3000-9A41', 'Ignore'))
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
  expect(screen.queryByRole('region')).not.toBeInTheDocument()
  // The two rows stay, with the chip on their models, for as long as the page is open.
  expect(screen.getAllByText(UNEXPECTED_TEXT)).toHaveLength(2)
})

test('with no unexpected type in the list there is no chip, no notice and no lines', () => {
  // A discovery over the data center's range alone reaches only its 9 switches.
  updateState(() => settle(triggerScheduledDiscovery(liveOver('10.10.16.0/21'))))
  renderPage()

  expect(bodyRows()).toHaveLength(9)
  expect(screen.getByText('Scheduled discovery found 9 new devices in 1 range')).toBeInTheDocument()
  expect(screen.queryByText(UNEXPECTED_TEXT)).not.toBeInTheDocument()
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
  expect(screen.queryByRole('region')).not.toBeInTheDocument()
})

// Whatever the reason there is nothing in the list, the page says so and leads back.
test.each([
  ['in a demo that has not been set up', () => initialState()],
  ['before the scheduled discovery has run', () => liveOver()],
  ['once every device is decided about', () => addScheduled(eventFound(), SCHEDULED_DEVICE_IDS)],
])('says there is nothing to review %s, and leads back to the overview', async (_when, build) => {
  const user = userEvent.setup()
  updateState(() => build())
  renderPage()

  expect(screen.getByRole('heading', { level: 1, name: 'New devices' })).toBeInTheDocument()
  expect(screen.getByText(NOTHING)).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add all' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Ignore all' })).not.toBeInTheDocument()
  expect(screen.queryByRole('note')).not.toBeInTheDocument()

  await user.click(screen.getByRole('link', { name: 'Back to overview' }))
  expect(screen.getByText('The overview')).toBeInTheDocument()
})

test('the list appears by itself when the scheduled discovery runs while the page is open', () => {
  updateState(() => liveOver())
  renderPage()
  expect(screen.getByText(NOTHING)).toBeInTheDocument()

  act(() => updateState(() => eventFound()))
  expect(screen.queryByText(NOTHING)).not.toBeInTheDocument()
  expect(bodyRows()).toHaveLength(14)
})

// The page lists the devices that wait when it opens. A device decided about before then is not one of
// them, since it is no longer a thing to review.
test('lists only the devices that wait when it opens, not those decided about before', () => {
  updateState(() => addScheduled(eventFound(), DC_IDS))
  renderPage()

  expect(hostnamesOf(bodyRows())).toEqual(ALL_HOSTNAMES.slice(9))
  for (const row of bodyRows()) expect(within(row).getAllByRole('button')).toHaveLength(2)
  expect(screen.getByText('Scheduled discovery found 5 new devices in 2 ranges')).toBeInTheDocument()
})

// Step 4 can include an ignored device again. The decision stands, so the page that opens next lists
// only the 13 that still wait, and the device is monitored.
test('a device ignored and then included in step 4 does not come back to the list', async () => {
  const user = userEvent.setup()
  triggered()
  const planned = collectorPlan(getState()).devices
  const open = renderPage()

  await user.click(buttonIn('NY-NYC-HQ01-AP82', 'Ignore'))
  act(() => updateState((s) => includeDevice(s, HQ_IDS[1])))

  expect(actionsOf(rowOf('NY-NYC-HQ01-AP82')).textContent).toBe('Ignored') // the open page keeps its row
  expect(collectorPlan(getState()).devices).toBe(planned + 1)
  open.unmount()
  renderPage()

  expect(hostnamesOf(bodyRows())).toEqual(ALL_HOSTNAMES.filter((name) => name !== 'NY-NYC-HQ01-AP82'))
  expect(screen.getByText('Scheduled discovery found 13 new devices in 3 ranges')).toBeInTheDocument()
})

test('a decision saved while the page is open shows on its row, which stays', () => {
  triggered()
  renderPage()

  act(() => updateState((s) => addScheduled(s, [DC_IDS[3]])))

  expect(hostnamesOf(bodyRows())).toEqual(ALL_HOSTNAMES)
  expect(actionsOf(rowOf('NJ-SEC-DC02-SW424')).textContent).toBe('Added')
  expect(screen.getByText('Scheduled discovery found 13 new devices in 3 ranges')).toBeInTheDocument()
})

// The Demo menu is on every page, so the demo can be reset under the open page. The rows of devices
// that nobody decided about are gone with the event, so the page says there is nothing to review.
test('says there is nothing to review when the demo is reset while the page is open', () => {
  triggered()
  renderPage()
  expect(bodyRows()).toHaveLength(14)

  act(() => resetNetworkAgent())

  expect(screen.getByText(NOTHING)).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add all' })).not.toBeInTheDocument()
})

// The devices that sent traps and that the setup does not monitor, listed under the new devices.

const SENDERS = ['10.66.1.10', '10.66.1.11', '10.66.1.12']
const ADDED = 'Added to What to monitor.'
const SCANNING = "Added to What to monitor. It's being scanned now."

// Production, live, after the Demo's Send traps, in an account with the Lab. The
// Lab monitors the fourth sender, a device of its own range, so only the three outside the sample are listed.
// Production never scans the lab, as the sample has it, so with the Lab gone nothing monitors its device.
const sentProduction = () =>
  sendTraps(applyLiveMonitor(liveOver(SAMPLE_TARGETS_TEXT, SAMPLE_NEVER_SCAN)))
const afterSendTraps = () => updateAccount(() => accountOf(sentProduction(), labLive()))

const sendersTable = () => screen.getByRole('table', { name: 'Not monitored yet' })

// The rows of the senders' table body: its first row group holds the header.
function senderRows() {
  const [, body] = within(sendersTable()).getAllByRole('rowgroup')
  return within(body).getAllByRole('row')
}

const senderRow = (address: string) =>
  senderRows().find((row) => cellsOf(row)[0].textContent === address) as HTMLElement
const addressesOf = () => senderRows().map((row) => cellsOf(row)[0].textContent)
const senderButton = (address: string, name: 'Add' | 'Ignore') =>
  within(senderRow(address)).getByRole('button', { name })

// The last cell of a sender's row: the two buttons while it waits, and the words once it is added.
const senderActions = (row: HTMLElement) => cellsOf(row)[2]

test('lists each device that sent traps by its address, marked Sent traps, and not the Lab, which monitors one', () => {
  afterSendTraps()
  renderPage()

  expect(screen.getByRole('heading', { level: 2, name: 'Not monitored yet' })).toBeInTheDocument()
  expect(within(sendersTable()).getAllByRole('columnheader').map((header) => header.textContent))
    .toEqual(['Address', 'Reason', ''])
  expect(addressesOf()).toEqual(SENDERS)
  expect(addressesOf()).not.toContain(labTrapSender())
  for (const row of senderRows()) {
    expect(cellsOf(row)[1].textContent).toBe('Sent traps')
    expect(within(row).getAllByRole('button').map((button) => button.textContent)).toEqual(['Add', 'Ignore'])
  }
  // Nothing was found by a scheduled discovery, so the other table is not there.
  expect(screen.queryByRole('table', { name: 'New devices' })).not.toBeInTheDocument()
  expect(screen.queryByText(NOTHING)).not.toBeInTheDocument()
})

test("a sender no other setup monitors is listed too, so with the Lab gone the Lab's device is", () => {
  updateAccount(() => accountOf(sentProduction()))
  renderPage()

  expect(addressesOf()).toEqual([...SENDERS, labTrapSender()])
})

// The Lab's device is a sender of Production, whose Never scan list holds 10.10.30.0/24: Never scan wins
// over a line of its own, so Add would mark it added and the device would never be scanned. Add is off
// for it, with the reason beside it, and Ignore stays.
test('Add is off for a sender on the setup\'s Never scan list, with the reason beside it, and the count keeps it', async () => {
  const user = userEvent.setup()
  updateAccount(() => accountOf(sentProduction()))
  renderPage()
  const lab = labTrapSender()

  expect(senderButton(lab, 'Add')).toBeDisabled()
  expect(senderButton(lab, 'Ignore')).toBeEnabled()
  expect(senderActions(senderRow(lab)).textContent).toBe(`AddIgnore${NEVER_SCAN_REASON}`)
  expect(senderButton(lab, 'Add')).toHaveAccessibleDescription(expect.stringContaining(NEVER_SCAN_REASON))
  // The page-wide line is for unsaved edits of step 2 and does not appear for this.
  expect(screen.queryByText(SENDER_ADD_BLOCKED)).not.toBeInTheDocument()
  // The other senders are as they were, with no reason.
  for (const address of SENDERS) {
    expect(senderButton(address, 'Add')).toBeEnabled()
    expect(senderActions(senderRow(address)).textContent).toBe('AddIgnore')
  }
  await user.click(senderButton(lab, 'Add'))
  expect(getState().monitor.targetsText.split('\n')).not.toContain(lab)
  expect(senderActions(senderRow(lab)).textContent).toBe(`AddIgnore${NEVER_SCAN_REASON}`)
})

test('the scheduled devices and the senders are on the page together, each in a table of its own', () => {
  const found = triggerScheduledDiscovery(applyLiveMonitor(liveOver()))
  updateAccount(() => accountOf(sendTraps(found), labLive()))
  renderPage()

  expect(bodyRows()).toHaveLength(14)
  expect(addressesOf()).toEqual(SENDERS)
  expect(screen.getByText(ALERT_14)).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Add' })).toHaveLength(14 + 3)
})

test('with no sender the page is as it was', () => {
  triggered()
  renderPage()

  expect(screen.queryByRole('heading', { level: 2, name: 'Not monitored yet' })).not.toBeInTheDocument()
  expect(screen.getAllByRole('table')).toHaveLength(1)
})

test("Add puts the address in What to monitor, and its row reads that it's being scanned now", async () => {
  const user = userEvent.setup()
  afterSendTraps()
  renderPage()

  await user.click(senderButton('10.66.1.10', 'Add'))

  expect(getState().discovery.snapshot?.targetsText.split('\n')).toContain('10.66.1.10')
  expect(getState().monitor.targetsText.split('\n')).toContain('10.66.1.10')
  expect(extraScanView(getState())?.running).toBe(true)
  // The row stays, with the words in place of its buttons, and the other two keep theirs.
  expect(addressesOf()).toEqual(SENDERS)
  expect(senderActions(senderRow('10.66.1.10')).textContent).toBe(SCANNING)
  expect(within(senderRow('10.66.1.10')).queryByRole('button')).not.toBeInTheDocument()
  for (const address of SENDERS.slice(1)) {
    expect(within(senderRow(address)).getAllByRole('button')).toHaveLength(2)
  }
})

// The words come from the scan, not from the row having been added: `added` stays true when the scan ends.
test("the row stops saying it is being scanned when the scan ends, and says it is added", async () => {
  const user = userEvent.setup()
  afterSendTraps()
  renderPage()
  await user.click(senderButton('10.66.1.10', 'Add'))

  for (let tick = 0; tick < EXTRA_SCAN_TICKS; tick++) act(() => updateState(advanceExtraScan))

  expect(extraScanView(getState())?.running).toBe(false)
  expect(senderActions(senderRow('10.66.1.10')).textContent).toBe(ADDED)
  expect(within(senderRow('10.66.1.10')).queryByRole('button')).not.toBeInTheDocument()
})

test('Add is off while step 2 has edits that are not saved, and the line says why', async () => {
  const user = userEvent.setup()
  const production = sentProduction()
  const edited = setTargetsText(production, `${production.monitor.targetsText}\n10.64.9.0/24`)
  updateAccount(() => accountOf(edited, labLive()))
  renderPage()

  expect(screen.getAllByText(SENDER_ADD_BLOCKED)).toHaveLength(1)
  for (const address of SENDERS) {
    expect(senderButton(address, 'Add')).toBeDisabled()
    // Its description is the address and then the line.
    expect(senderButton(address, 'Add')).toHaveAccessibleDescription(
      expect.stringContaining(SENDER_ADD_BLOCKED),
    )
    expect(senderButton(address, 'Ignore')).toBeEnabled()
  }
  await user.click(senderButton('10.66.1.10', 'Add'))
  expect(getState().monitor.targetsText).toBe(edited.monitor.targetsText)
  expect(getState().discovery.snapshot).toBe(edited.discovery.snapshot)
  expect(senderActions(senderRow('10.66.1.10')).textContent).toBe('AddIgnore')
})

test('with nothing unsaved in step 2 Add is on and the line is not there', () => {
  afterSendTraps()
  renderPage()

  expect(screen.queryByText(SENDER_ADD_BLOCKED)).not.toBeInTheDocument()
  for (const address of SENDERS) expect(senderButton(address, 'Add')).toBeEnabled()
})

test('the line goes when step 2 is saved while the page is open, and Add works again', async () => {
  const user = userEvent.setup()
  const production = sentProduction()
  updateAccount(() => accountOf(setTargetsText(production, `${production.monitor.targetsText}\n10.64.9.0/24`), labLive()))
  renderPage()
  expect(screen.getByText(SENDER_ADD_BLOCKED)).toBeInTheDocument()

  act(() => updateAccount(() => accountOf(production, labLive())))

  expect(screen.queryByText(SENDER_ADD_BLOCKED)).not.toBeInTheDocument()
  await user.click(senderButton('10.66.1.11', 'Add'))
  expect(senderActions(senderRow('10.66.1.11')).textContent).toBe(SCANNING)
})

test('Ignore drops the sender from the list and from the setup, and leaves the others', async () => {
  const user = userEvent.setup()
  afterSendTraps()
  renderPage()

  await user.click(senderButton('10.66.1.11', 'Ignore'))

  expect(addressesOf()).toEqual(['10.66.1.10', '10.66.1.12'])
  expect(getState().devices.traps.unknownSenders).not.toContain('10.66.1.11')
  expect(getState().devices.traps.unknownSenders).toContain('10.66.1.10')
  // Ignoring is no adding: step 2 is as it was.
  expect(getState().monitor.targetsText).toBe(sentProduction().monitor.targetsText)
})

// The senders are listed only while the Overview's Traps line shows, so the line and the list agree: with
// SNMP off everywhere there are no traps, and the senders already recorded are not shown.
test('with SNMP off everywhere the senders are not listed, and they come back when it is on', () => {
  updateAccount(() => accountOf(snmpOff(sentProduction()), labLive()))
  renderPage()

  expect(screen.queryByRole('heading', { level: 2, name: 'Not monitored yet' })).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.getByText(NOTHING)).toBeInTheDocument()

  act(() => updateAccount(() => accountOf(sentProduction(), labLive())))

  expect(addressesOf()).toEqual(SENDERS)
  expect(screen.queryByText(NOTHING)).not.toBeInTheDocument()
})

test('the senders go from the page when SNMP is turned off everywhere under it', () => {
  afterSendTraps()
  renderPage()
  expect(addressesOf()).toEqual(SENDERS)

  act(() => updateAccount(() => accountOf(snmpOff(sentProduction()), labLive())))

  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

test('with every sender ignored there is nothing to review, and the section is gone', async () => {
  const user = userEvent.setup()
  afterSendTraps()
  renderPage()

  for (const address of SENDERS) await user.click(senderButton(address, 'Ignore'))

  expect(screen.getByText(NOTHING)).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

test('with every sender added the page says there is nothing to review, and the rows stay', async () => {
  const user = userEvent.setup()
  afterSendTraps()
  renderPage()

  for (const address of SENDERS) await user.click(senderButton(address, 'Add'))

  expect(screen.getByText(NOTHING)).toBeInTheDocument()
  expect(addressesOf()).toEqual(SENDERS)
})

// The buttons of a row go when it is decided about and the focus would go with them, so it moves on as it
// does in the table of scheduled devices: to the same button of the next row that waits, and from the last
// one to the way back.
test('after Add on a sender, the focus moves to the Add button of the next sender, and then to the way back', async () => {
  const user = userEvent.setup()
  afterSendTraps()
  renderPage()

  await user.click(senderButton('10.66.1.10', 'Add'))
  expect(senderButton('10.66.1.11', 'Add')).toHaveFocus()
  await user.click(senderButton('10.66.1.11', 'Add'))
  expect(senderButton('10.66.1.12', 'Add')).toHaveFocus()
  await user.click(senderButton('10.66.1.12', 'Add'))
  expect(screen.getByRole('link', { name: 'Back to overview' })).toHaveFocus()
})

test('after Ignore on a sender, the focus moves to the Ignore button of the next sender, and then to the way back', async () => {
  const user = userEvent.setup()
  afterSendTraps()
  renderPage()

  await user.click(senderButton('10.66.1.10', 'Ignore'))
  expect(senderButton('10.66.1.11', 'Ignore')).toHaveFocus()
  await user.click(senderButton('10.66.1.12', 'Ignore'))
  expect(senderButton('10.66.1.11', 'Ignore')).not.toHaveFocus()
  await user.click(senderButton('10.66.1.11', 'Ignore'))
  expect(screen.getByRole('link', { name: 'Back to overview' })).toHaveFocus()
})

// A double click lands its second click on whatever is under the pointer, which is the next row's button
// once the first row has gone, so a double click must decide about one sender and not two.
test('a double click on Ignore decides about one sender only', async () => {
  const user = userEvent.setup()
  afterSendTraps()
  renderPage()

  await user.dblClick(senderButton('10.66.1.10', 'Ignore'))

  expect(getState().devices.traps.unknownSenders).toEqual(expect.arrayContaining(['10.66.1.11', '10.66.1.12']))
  expect(getState().devices.traps.unknownSenders).not.toContain('10.66.1.10')
})
