import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from '../logic/discovery'
import { addExclusionRule, excludeDevices, rulePreviews } from '../logic/exclusions'
import { setFlow, setSyslog, setTargetsText } from '../logic/monitor'
import { addresses } from '../logic/routing'
import { startSetup } from '../logic/setup'
import {
  changeCluster, connectInRegion, dcLive, filledSample, fleetOf, liveOver, startedFleet,
} from '../logic/testStates'
import { reload } from '../testing'
import { FlowTab } from './FlowTab'

beforeEach(() => localStorage.clear())

const ROUTER = 'NY-NYC-HQ01-RTR1'
const NEXT_ROUTER = 'NY-NYC-HQ01-RTR2'
// A store's router sends a fifth of the HQ's flow, so its volume is in GB: 478 a month.
const STORE_ROUTER = 'TX-DAL-STR405-RTR1'
const GUEST_WIFI = 'GigabitEthernet0/0/5'
const SAVES = 'Dropping these at the edge saves about'

// A demo with the presenter's sample in step 2 (flow on) and discovery run to the end, so all 37
// flow senders are found.
function discovered() {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  updateState(startDiscovery)
  updateState(skipDiscovery)
}

// A device's card is a group named for it. Its box keeps or drops the whole device, and each of its
// interfaces has a box named for the interface and the device.
const card = (hostname: string) => screen.getByRole('group', { name: hostname })
const deviceBox = (hostname: string) =>
  within(card(hostname)).getByRole('checkbox', { name: 'Keep flow' })
const interfaceBox = (hostname: string, name: string) =>
  within(card(hostname)).getByRole('checkbox', { name: `Keep flow from ${name} on ${hostname}` })
// The button that shows a card's interfaces says "Show interfaces", and "Hide interfaces" once they
// are showing. It is named for its device as well, as every card has one.
const showInterfaces = (hostname: string) =>
  within(card(hostname)).getByRole('button', { name: `Show interfaces for ${hostname}` })
const hideInterfaces = (hostname: string) =>
  within(card(hostname)).getByRole('button', { name: `Hide interfaces for ${hostname}` })
const showButtons = () => screen.getAllByRole('button', { name: /^Show interfaces for / })
// The line on a card that says how many interfaces it has and how much flow they send a month.
const cardLine = (hostname: string, text: string) => within(card(hostname)).queryByText(text)

test('lists the flow senders', () => {
  discovered()
  render(<FlowTab />)

  expect(screen.getAllByRole('group')).toHaveLength(37)
  // Only the first machine is in, and no flow machine yet: no address to give.
  expect(screen.getByText('Flow from 37 devices')).toBeInTheDocument()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
  expect(screen.getByText('Kept: about 78.9 TB a month')).toBeInTheDocument()
  // Nothing is dropped yet, and the line that says so is bold. The figures are in a live region, so
  // a screen reader hears them change.
  const saving = screen.getByText('Nothing is dropped yet')
  expect(saving.style.fontWeight).toBe('700')
  expect(saving.parentElement).toHaveAttribute('aria-live', 'polite')
  expect(saving.parentElement).toContainElement(screen.getByText('Kept: about 78.9 TB a month'))

  // The first card is the HQ's first router, with its flow kept and its interfaces not showing.
  const [first] = screen.getAllByRole('group')
  expect(first).toBe(card(ROUTER))
  expect(within(first).getByText(ROUTER)).toBeInTheDocument()
  expect(within(first).getByText('10.10.24.1')).toBeInTheDocument()
  expect(within(first).getByText('Cisco ISR4451-X')).toBeInTheDocument()
  expect(within(first).getByText('6 interfaces · 2.4 TB a month')).toBeInTheDocument()
  expect(deviceBox(ROUTER)).toBeChecked()
  expect(within(first).queryByRole('listitem')).not.toBeInTheDocument()

  // Every device keeps its flow to start with, and has a button to show its interfaces.
  const boxes = screen.getAllByRole('checkbox', { name: 'Keep flow' })
  expect(boxes).toHaveLength(37)
  expect(boxes.every((box) => (box as HTMLInputElement).checked)).toBe(true)
  expect(showButtons()).toHaveLength(37)
})

test('drops one interface', async () => {
  const user = userEvent.setup()
  discovered()
  render(<FlowTab />)

  // Show interfaces opens this card alone, with a row for each of the six interfaces.
  await user.click(showInterfaces(ROUTER))
  const rows = within(card(ROUTER)).getAllByRole('listitem')
  expect(rows).toHaveLength(6)
  expect(within(rows[0]).getByText('GigabitEthernet0/0/0')).toBeInTheDocument()
  expect(within(rows[0]).getByText('WAN uplink 1')).toBeInTheDocument()
  expect(within(rows[0]).getByText('900 GB')).toBeInTheDocument()
  expect(within(rows[5]).getByText(GUEST_WIFI)).toBeInTheDocument()
  expect(within(rows[5]).getByText('Guest Wi-Fi')).toBeInTheDocument()
  expect(within(rows[5]).getByText('180 GB')).toBeInTheDocument()
  expect(hideInterfaces(ROUTER)).toBeInTheDocument()
  expect(showButtons()).toHaveLength(36)
  expect(within(card(NEXT_ROUTER)).queryByRole('listitem')).not.toBeInTheDocument()

  // Dropping Guest Wi-Fi leaves the router partly kept, and saves its 180 GB a month.
  expect(interfaceBox(ROUTER, GUEST_WIFI)).toBeChecked()
  await user.click(interfaceBox(ROUTER, GUEST_WIFI))
  expect(interfaceBox(ROUTER, GUEST_WIFI)).not.toBeChecked()
  expect(deviceBox(ROUTER)).toBePartiallyChecked()
  expect(screen.getByText(`${SAVES} 180 GB of ingest a month`)).toBeInTheDocument()
  expect(screen.getByText('Kept: about 78.7 TB a month')).toBeInTheDocument()
  expect(getState().review.droppedInterfaces).toEqual(['dev-1:6'])

  // The dropped interface goes quiet, and no other row does.
  expect(rows.map((row) => row.style.color)).toEqual(['', '', '', '', '', 'var(--muted)'])

  // The card stays open, its other five interfaces and every other device are as they were.
  expect(within(card(ROUTER)).getAllByRole('listitem')).toHaveLength(6)
  expect(interfaceBox(ROUTER, 'GigabitEthernet0/0/4')).toBeChecked()
  expect(deviceBox(NEXT_ROUTER)).toBeChecked()
  expect(screen.getAllByRole('checkbox', { name: 'Keep flow' }).filter(
    (box) => (box as HTMLInputElement).checked,
  )).toHaveLength(36)

  // Keeping it again takes the saving away.
  await user.click(interfaceBox(ROUTER, GUEST_WIFI))
  expect(deviceBox(ROUTER)).toBeChecked()
  expect(screen.getByText('Nothing is dropped yet')).toBeInTheDocument()
  expect(getState().review.droppedInterfaces).toEqual([])

  // Hide interfaces closes the card again.
  await user.click(hideInterfaces(ROUTER))
  expect(within(card(ROUTER)).queryByRole('listitem')).not.toBeInTheDocument()
  expect(showButtons()).toHaveLength(37)
})

test('keeps or drops a whole device', async () => {
  const user = userEvent.setup()
  discovered()
  render(<FlowTab />)
  await user.click(showInterfaces(ROUTER))

  // Unchecking the device box drops all six interfaces: 2,390 GB a month.
  await user.click(deviceBox(ROUTER))
  expect(deviceBox(ROUTER)).not.toBeChecked()
  expect(deviceBox(ROUTER)).not.toBePartiallyChecked()
  expect(getState().review.droppedInterfaces).toEqual([1, 2, 3, 4, 5, 6].map((n) => `dev-1:${n}`))
  expect(screen.getByText(`${SAVES} 2.4 TB of ingest a month`)).toBeInTheDocument()
  expect(screen.getByText('Kept: about 76.5 TB a month')).toBeInTheDocument()
  const rows = within(card(ROUTER)).getAllByRole('listitem')
  expect(rows).toHaveLength(6)
  rows.forEach((row) => expect(within(row).getByRole('checkbox')).not.toBeChecked())
  expect(deviceBox(NEXT_ROUTER)).toBeChecked()

  // With all its flow dropped the device goes quiet, and so does each of its interfaces.
  const line = within(card(ROUTER)).getByText(ROUTER).parentElement as HTMLElement
  expect(line.style.color).toBe('var(--muted)')
  expect(rows.map((row) => row.style.color)).toEqual(Array(6).fill('var(--muted)'))

  // Checking it keeps all six again.
  await user.click(deviceBox(ROUTER))
  expect(deviceBox(ROUTER)).toBeChecked()
  expect(getState().review.droppedInterfaces).toEqual([])
  expect(screen.getByText('Nothing is dropped yet')).toBeInTheDocument()
  rows.forEach((row) => expect(within(row).getByRole('checkbox')).toBeChecked())
  expect(line.style.color).toBe('')
  expect(rows.map((row) => row.style.color)).toEqual(Array(6).fill(''))
})

test('keeps all six when a partly kept device is checked', async () => {
  const user = userEvent.setup()
  discovered()
  render(<FlowTab />)
  await user.click(showInterfaces(ROUTER))
  await user.click(interfaceBox(ROUTER, 'GigabitEthernet0/0/1'))
  await user.click(interfaceBox(ROUTER, GUEST_WIFI))
  expect(deviceBox(ROUTER)).toBePartiallyChecked()
  expect(getState().review.droppedInterfaces).toEqual(['dev-1:2', 'dev-1:6'])
  expect(screen.getByText(`${SAVES} 780 GB of ingest a month`)).toBeInTheDocument()

  // The box was not checked, so a click on it checks it: all six are kept, none left partly.
  await user.click(deviceBox(ROUTER))
  expect(deviceBox(ROUTER)).toBeChecked()
  expect(deviceBox(ROUTER)).not.toBePartiallyChecked()
  expect(interfaceBox(ROUTER, 'GigabitEthernet0/0/1')).toBeChecked()
  expect(interfaceBox(ROUTER, GUEST_WIFI)).toBeChecked()
  expect(getState().review.droppedInterfaces).toEqual([])
  expect(screen.getByText('Nothing is dropped yet')).toBeInTheDocument()
})

test('keeps the choices after a reload', async () => {
  const user = userEvent.setup()
  discovered()
  const { unmount } = render(<FlowTab />)
  await user.click(showInterfaces(ROUTER))
  await user.click(interfaceBox(ROUTER, GUEST_WIFI))
  await user.click(deviceBox(NEXT_ROUTER))
  unmount()

  // The page opens again: what was saved is read back into a new state.
  const saved = getState()
  expect(reload()).not.toBe(saved)
  render(<FlowTab />)

  // Both choices are there: 180 GB and 2,390 GB a month dropped. Which cards were open is not
  // saved, so every card is closed again.
  expect(deviceBox(ROUTER)).toBePartiallyChecked()
  expect(deviceBox(NEXT_ROUTER)).not.toBeChecked()
  expect(deviceBox(NEXT_ROUTER)).not.toBePartiallyChecked()
  expect(screen.getByText(`${SAVES} 2.6 TB of ingest a month`)).toBeInTheDocument()
  expect(screen.getByText('Kept: about 76.3 TB a month')).toBeInTheDocument()
  expect(showButtons()).toHaveLength(37)
  await user.click(showInterfaces(ROUTER))
  expect(interfaceBox(ROUTER, GUEST_WIFI)).not.toBeChecked()
  expect(interfaceBox(ROUTER, 'GigabitEthernet0/0/4')).toBeChecked()
})

test('says so when no device sends flow yet', () => {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  render(<FlowTab />)

  expect(screen.getByText('No flow senders found.')).toBeInTheDocument()
  expect(screen.queryByRole('group')).not.toBeInTheDocument()
  expect(screen.queryByText(/^Flow from /)).not.toBeInTheDocument()
})

test('counts one flow sender as one device', () => {
  // Only the HQ's first router is in the range scanned.
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  updateState((s) => setTargetsText(s, '10.10.24.1'))
  updateState(startDiscovery)
  updateState(skipDiscovery)
  render(<FlowTab />)

  expect(screen.getAllByRole('group')).toHaveLength(1)
  expect(screen.getByText('Flow from 1 device')).toBeInTheDocument()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
  expect(screen.getByText('Kept: about 2.4 TB a month')).toBeInTheDocument()
})

test('names each toggle for its device and says whether its interfaces are showing', async () => {
  const user = userEvent.setup()
  discovered()
  render(<FlowTab />)
  const rowsOf = (hostname: string) =>
    within(card(hostname)).getByRole('list', { name: `Interfaces of ${hostname}` })

  // All 37 buttons are named differently, and the words on each are still "Show interfaces".
  const toggles = showButtons()
  expect(toggles).toHaveLength(37)
  expect(new Set(toggles.map((button) => button.getAttribute('aria-label'))).size).toBe(37)
  expect(toggles.every((button) => button.textContent === 'Show interfaces')).toBe(true)
  expect(toggles.every((button) => button.getAttribute('aria-expanded') === 'false')).toBe(true)

  // Open, the same button is "Hide interfaces for ...", says it is expanded and points at its rows.
  const toggle = showInterfaces(ROUTER)
  await user.click(toggle)
  expect(hideInterfaces(ROUTER)).toBe(toggle)
  expect(toggle.textContent).toBe('Hide interfaces')
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  const rows = rowsOf(ROUTER)
  expect(rows.id).not.toBe('')
  expect(toggle).toHaveAttribute('aria-controls', rows.id)
  expect(document.getElementById(rows.id)).toBe(rows)

  // Another card's button is its own: still closed, and when opened it points at its own rows.
  expect(showInterfaces(NEXT_ROUTER)).toHaveAttribute('aria-expanded', 'false')
  await user.click(showInterfaces(NEXT_ROUTER))
  const nextRows = rowsOf(NEXT_ROUTER)
  expect(nextRows.id).not.toBe(rows.id)
  expect(hideInterfaces(NEXT_ROUTER)).toHaveAttribute('aria-controls', nextRows.id)
  expect(toggle).toHaveAttribute('aria-controls', rows.id)

  // Closed again, it is "Show interfaces for ..." and not expanded.
  await user.click(toggle)
  expect(showInterfaces(ROUTER)).toBe(toggle)
  expect(toggle.textContent).toBe('Show interfaces')
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(hideInterfaces(NEXT_ROUTER)).toHaveAttribute('aria-expanded', 'true')
})

test('says how much of a device is kept once some of its interfaces are dropped', async () => {
  const user = userEvent.setup()
  discovered()
  render(<FlowTab />)
  const ALL = '6 interfaces · 2.4 TB a month'
  expect(cardLine(ROUTER, ALL)).toBeInTheDocument()
  expect(screen.getAllByText(ALL)).toHaveLength(32)
  expect(screen.getAllByText('6 interfaces · 478 GB a month')).toHaveLength(5)

  // Dropping Guest Wi-Fi leaves 2,210 of the 2,390 GB, and the card says so. The title has it all.
  await user.click(showInterfaces(ROUTER))
  await user.click(interfaceBox(ROUTER, GUEST_WIFI))
  const PARTLY = '6 interfaces · 2.2 TB of 2.4 TB a month kept'
  expect(cardLine(ROUTER, PARTLY)).toBeInTheDocument()
  expect(cardLine(ROUTER, PARTLY)).toHaveAttribute('title', PARTLY)
  expect(cardLine(ROUTER, ALL)).not.toBeInTheDocument()
  // No other card changes: of the 32 devices that send 2.4 TB, the other 31 still say so.
  expect(cardLine(NEXT_ROUTER, ALL)).toBeInTheDocument()
  expect(screen.getAllByText(ALL)).toHaveLength(31)

  // A second interface dropped, WAN uplink 2 (600 GB), leaves 1,610.
  await user.click(interfaceBox(ROUTER, 'GigabitEthernet0/0/1'))
  expect(cardLine(ROUTER, '6 interfaces · 1.6 TB of 2.4 TB a month kept')).toBeInTheDocument()

  // Keeping both again gives the line it began with.
  await user.click(interfaceBox(ROUTER, GUEST_WIFI))
  await user.click(interfaceBox(ROUTER, 'GigabitEthernet0/0/1'))
  expect(cardLine(ROUTER, ALL)).toBeInTheDocument()
  expect(screen.getAllByText(ALL)).toHaveLength(32)
})

test("says a store's kept flow in GB", async () => {
  const user = userEvent.setup()
  discovered()
  render(<FlowTab />)
  expect(cardLine(STORE_ROUTER, '6 interfaces · 478 GB a month')).toBeInTheDocument()

  // Guest Wi-Fi is 36 GB of the store's 478.
  await user.click(showInterfaces(STORE_ROUTER))
  await user.click(interfaceBox(STORE_ROUTER, GUEST_WIFI))

  expect(cardLine(STORE_ROUTER, '6 interfaces · 442 GB of 478 GB a month kept')).toBeInTheDocument()
})

test('says when all of a device is dropped', async () => {
  const user = userEvent.setup()
  discovered()
  render(<FlowTab />)

  await user.click(deviceBox(ROUTER))

  const DROPPED = '6 interfaces · all 2.4 TB a month dropped'
  expect(cardLine(ROUTER, DROPPED)).toBeInTheDocument()
  expect(cardLine(ROUTER, DROPPED)).toHaveAttribute('title', DROPPED)
  expect(cardLine(ROUTER, '6 interfaces · 2.4 TB a month')).not.toBeInTheDocument()
  expect(cardLine(NEXT_ROUTER, '6 interfaces · 2.4 TB a month')).toBeInTheDocument()

  // Checking the device keeps all six again, and the line is as it was.
  await user.click(deviceBox(ROUTER))
  expect(cardLine(ROUTER, '6 interfaces · 2.4 TB a month')).toBeInTheDocument()
  expect(cardLine(ROUTER, DROPPED)).not.toBeInTheDocument()
})

test('says which machines flow arrives at', () => {
  updateState(() => startedFleet())
  render(<FlowTab />)

  expect(
    screen.getByText(
      'Flow from 37 devices arrives at 8 flow machines: 10.20.0.31 to 10.20.0.38 UDP 9995',
    ),
  ).toBeInTheDocument()
  expect(screen.queryByText(/10\.20\.0\.15/)).not.toBeInTheDocument()
})

// A cluster that keeps flow on machines of its own has addresses of its own (Q18): the line counts the
// setup's flow machines and then each such cluster's, and names the setup's addresses and then the
// cluster's, in step 2's order. Data center, live (dcLive), keeps 4,000 flow records a second on 3 of them.
test("counts and names a cluster's flow machines after the setup's", () => {
  updateState(() => dcLive())
  render(<FlowTab />)

  expect(screen.getByText(
    'Flow from 37 devices arrives at 5 + 3 flow machines: 10.20.0.31 to 10.20.0.35 UDP 9995, '
      + "and Data center's 10.30.1.31 to 10.30.1.33 UDP 9995",
  )).toBeInTheDocument()
})

test("names a cluster's flow machines alone when it keeps all of the setup's flow", () => {
  const { flowRate } = dcLive().monitor
  updateState(() => applyLiveMonitor(changeCluster(dcLive(), 'data-center', { flowRate })))
  render(<FlowTab />)

  expect(addresses(getState()).flow).toEqual([])
  expect(screen.getByText(
    "Flow from 37 devices arrives at 3 flow machines: Data center's 10.30.1.31 to 10.30.1.33 UDP 9995",
  )).toBeInTheDocument()
})

test('with one flow machine in, it names that one', () => {
  // -13 is the first flow machine, and the only one in.
  updateState(() => fleetOf(13))
  render(<FlowTab />)

  expect(
    screen.getByText('Flow from 37 devices arrives at 1 flow machine: 10.20.0.31 UDP 9995'),
  ).toBeInTheDocument()
})

test('with no flow machine in, says only how many devices send flow', () => {
  updateState(() => liveOver())
  render(<FlowTab />)

  expect(screen.getByText('Flow from 37 devices')).toBeInTheDocument()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
})

test('leaves out where flow arrives when flow is off', () => {
  updateState(() => startedFleet())
  // Turning flow off, applied as step 2's button applies it, takes the flow addresses away. The
  // devices discovery found still send flow.
  updateState((s) => applyLiveMonitor(setFlow(s, false)))
  render(<FlowTab />)

  // Syslog still has its machines' addresses, and they are not where flow arrives.
  expect(addresses(getState()).syslog).toHaveLength(2)
  expect(screen.getByText('Flow from 37 devices')).toBeInTheDocument()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()

  // With syslog off too it reads the same.
  act(() => updateState((s) => applyLiveMonitor(setSyslog(s, false))))
  expect(addresses(getState())).toEqual({ flow: [], syslog: [] })
  expect(screen.getByText('Flow from 37 devices')).toBeInTheDocument()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
  expect(screen.getAllByRole('group')).toHaveLength(37)
})

// Where flow arrives is where the flow machines receive: once live that is the saved answer, and
// turning flow off in step 2 does not take the addresses away until it is saved.
test('once live, says where flow arrives while flow is saved on, whatever step 2 holds', () => {
  updateState(() => startedFleet())
  updateState((s) => setFlow(s, false))
  render(<FlowTab />)

  expect(
    screen.getByText(
      'Flow from 37 devices arrives at 8 flow machines: 10.20.0.31 to 10.20.0.38 UDP 9995',
    ),
  ).toBeInTheDocument()

  act(() => updateState(applyLiveMonitor))
  expect(screen.getByText('Flow from 37 devices')).toBeInTheDocument()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
})

test('keeps listing a router that an exclusion rule removed or the customer excluded', () => {
  discovered()
  render(<FlowTab />)

  // A rule on the first router's address, and the second router excluded by the customer. Both are
  // about whether a device is monitored with SNMP. The flow list is the devices that send flow, so
  // both stay.
  act(() => updateState((s) => addExclusionRule(s, 'range', '10.10.24.1')))
  act(() => updateState((s) => excludeDevices(s, ['dev-2'])))
  expect(rulePreviews(getState()).map(({ removes }) => removes)).toEqual([38, 242, 64, 1]) // after the sample's three
  expect(getState().review.excluded).toEqual(['dev-2'])

  expect(screen.getAllByRole('group')).toHaveLength(37)
  expect(screen.getByText('Flow from 37 devices')).toBeInTheDocument()
  expect(deviceBox(ROUTER)).toBeChecked()
  expect(deviceBox(NEXT_ROUTER)).toBeChecked()
  expect(cardLine(ROUTER, '6 interfaces · 2.4 TB a month')).toBeInTheDocument()
  expect(cardLine(NEXT_ROUTER, '6 interfaces · 2.4 TB a month')).toBeInTheDocument()
  expect(screen.getByText('Kept: about 78.9 TB a month')).toBeInTheDocument()
})

test("leaves the toggle at the page's font size", () => {
  discovered()
  render(<FlowTab />)

  // A card's words are 13px. That size is on each of them and not on the card, because a button
  // takes the size of what it sits in and every other button on the screen is the page's size.
  expect(within(card(ROUTER)).getByText(ROUTER).style.fontSize).toBe('13px')
  const sizes: string[] = []
  for (let el: HTMLElement | null = showInterfaces(ROUTER); el; el = el.parentElement) {
    sizes.push(el.style.fontSize)
  }
  expect(sizes.filter((size) => size !== '')).toEqual([])
})

// A card is 992px wide at a 1280px window (1078px at 1366px), 966px inside its padding and border. jsdom
// does no layout, so the test adds up the columns from the style: each column needs what its longest value
// is wide at 13px, as the browser measured the sample's, and the line has to fit those with the gaps. The
// vendor and model went on "Palo Alto Networks PA-3220" at 1280px when the others held more room than they
// needed, and the IP column holds an interface's role too ("WAN uplink 2", wider than any address).
const INSIDE_CARD_AT_1280 = 966
const LONGEST_AT_13PX = {
  box: 87.3, hostname: 143.9, ip: 81.2, vendorModel: 171.8, sends: 277.4, button: 146.5,
}

test('every column of a card holds its longest value at 1280px, and the line still fits', () => {
  discovered()
  render(<FlowTab />)

  const line = card(ROUTER).firstElementChild as HTMLElement
  const { gridTemplateColumns, columnGap } = line.style
  const tracks = gridTemplateColumns.match(/minmax\([^)]*\)|[\d.]+px/g) ?? []
  expect(tracks).toHaveLength(6)
  const min = (track: string) => parseFloat(track.replace('minmax(', ''))
  const [box, hostname, ip, vendorModel, sends, button] = tracks.map(min)
  expect(box).toBeGreaterThanOrEqual(LONGEST_AT_13PX.box)
  expect(hostname).toBeGreaterThanOrEqual(LONGEST_AT_13PX.hostname)
  expect(ip).toBeGreaterThanOrEqual(LONGEST_AT_13PX.ip)
  expect(vendorModel).toBeGreaterThanOrEqual(LONGEST_AT_13PX.vendorModel)
  expect(sends).toBeGreaterThanOrEqual(LONGEST_AT_13PX.sends)
  expect(button).toBeGreaterThanOrEqual(LONGEST_AT_13PX.button)
  expect(box + hostname + ip + vendorModel + sends + button + 5 * parseFloat(columnGap))
    .toBeLessThanOrEqual(INSIDE_CARD_AT_1280)
})
