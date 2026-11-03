import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { addRule, deleteRule, nmStore } from '../../network-management/data/networkManagementStore'
import type { NewRule } from '../../network-management/types'
import { getState, initialState, updateState } from '../data/networkAgentStore'
import { SCHEDULED_DEVICES, SCHEDULED_DEVICE_IDS } from '../data/scheduled'
import { foundDevices } from '../logic/discovery'
import { collectorPlan } from '../logic/plan'
import { UNEXPECTED_TEXT, addScheduled, triggerScheduledDiscovery } from '../logic/scheduled'
import { DC_IDS, HQ_IDS, eventFound, liveOver, settle } from '../logic/testStates'
import { DevicesPage } from '../review/DevicesPage'
import { NewDevicesPage } from './NewDevicesPage'

beforeEach(() => localStorage.clear())

const NOTHING = 'No new devices to review.'
const ALERT_14 = 'Scheduled discovery found 14 new devices in 3 ranges'

// Takes the presenter to another page without a reload, as the nav does.
function GoToDevices() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate('/network-agent/devices')}>Go to Devices</button>
}

// The page at its address, with the pages around it: a stand-in for the overview, which has tests of
// its own, and the Devices page, to see what the choices made here do there.
function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/network-agent/new-devices']}>
      <Routes>
        <Route path="/network-agent" element={<p>The overview</p>} />
        <Route path="/network-agent/new-devices" element={<NewDevicesPage />} />
        <Route path="/network-agent/devices" element={<DevicesPage />} />
      </Routes>
      <GoToDevices />
    </MemoryRouter>,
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

test('each row has Add and Ignore, and both say which device they are for', () => {
  triggered()
  renderPage()

  for (const row of bodyRows()) {
    const buttons = within(row).getAllByRole('button')
    expect(buttons.map((button) => button.textContent)).toEqual(['Add', 'Ignore'])
    for (const button of buttons) expect(button).toHaveAccessibleDescription(cellsOf(row)[0].textContent as string)
  }
})

test('Add on a row takes the device out of the list, the alert counts 13 and the Devices page lists it', async () => {
  const user = userEvent.setup()
  triggered()
  const planned = collectorPlan(getState()).devices
  renderPage()

  await user.click(buttonIn('NJ-SEC-DC02-SW421', 'Add'))

  expect(hostnamesOf(bodyRows())).toEqual(SCHEDULED_DEVICES.slice(1).map(({ hostname }) => hostname))
  expect(screen.getByText('Scheduled discovery found 13 new devices in 3 ranges')).toBeInTheDocument()
  expect(screen.queryByText(ALERT_14)).not.toBeInTheDocument()
  expect(getState().scheduled.decisions).toEqual({ [DC_IDS[0]]: 'added' })
  expect(collectorPlan(getState()).devices).toBe(planned + 1)

  await user.click(screen.getByRole('button', { name: 'Go to Devices' }))
  await user.click(screen.getByLabelText('Search devices'))
  await user.paste('NJ-SEC-DC02-SW421')
  expect(within(screen.getByRole('table', { name: 'Devices' })).getByText('NJ-SEC-DC02-SW421')).toBeInTheDocument()
})

test('Ignore on a row takes the device out of the list and out of the devices found', async () => {
  const user = userEvent.setup()
  triggered()
  const [planned, found] = [collectorPlan(getState()).devices, foundDevices(getState()).length]
  renderPage()

  await user.click(buttonIn('NY-NYC-HQ01-AP82', 'Ignore'))

  expect(hostnamesOf(bodyRows())).not.toContain('NY-NYC-HQ01-AP82')
  expect(screen.getByText('Scheduled discovery found 13 new devices in 3 ranges')).toBeInTheDocument()
  expect(getState().scheduled.decisions).toEqual({ [HQ_IDS[1]]: 'ignored' })
  expect(foundDevices(getState())).toHaveLength(found)
  expect(collectorPlan(getState()).devices).toBe(planned)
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

test('Add all adds every device in the list: the list gives way to a line and the plan takes in the 14', async () => {
  const user = userEvent.setup()
  triggered()
  const [planned, found] = [collectorPlan(getState()).devices, foundDevices(getState()).length]
  renderPage()

  await user.click(screen.getByRole('button', { name: 'Add all' }))

  expect(screen.getByText(NOTHING)).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(getState().scheduled.decisions).toEqual(allDecided('added'))
  expect(foundDevices(getState())).toHaveLength(found + 14)
  expect(collectorPlan(getState()).devices).toBe(planned + 14)
})

test('Ignore all ignores every device in the list, and none of them is monitored', async () => {
  const user = userEvent.setup()
  triggered()
  const [planned, found] = [collectorPlan(getState()).devices, foundDevices(getState()).length]
  renderPage()

  await user.click(screen.getByRole('button', { name: 'Ignore all' }))

  expect(screen.getByText(NOTHING)).toBeInTheDocument()
  expect(getState().scheduled.decisions).toEqual(allDecided('ignored'))
  expect(foundDevices(getState())).toHaveLength(found)
  expect(collectorPlan(getState()).devices).toBe(planned)
})

test('Add all leaves a device that was ignored as it was', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.click(buttonIn('NJ-SEC-DC02-SW421', 'Ignore'))
  await user.click(screen.getByRole('button', { name: 'Add all' }))

  expect(getState().scheduled.decisions).toEqual({ ...allDecided('added'), [DC_IDS[0]]: 'ignored' })
})

test('Ignore all leaves a device that was added as it was', async () => {
  const user = userEvent.setup()
  triggered()
  renderPage()

  await user.click(buttonIn('NJ-SEC-DC02-SW422', 'Add'))
  await user.click(screen.getByRole('button', { name: 'Ignore all' }))

  expect(getState().scheduled.decisions).toEqual({ ...allDecided('ignored'), [DC_IDS[1]]: 'added' })
})

// The notice of step 5 as it reads for one model whose pull request is open (see noticeText), and the
// model the page shows lines for.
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
  expect(screen.queryByText(UNEXPECTED_TEXT)).not.toBeInTheDocument()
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
