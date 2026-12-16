import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { updateState } from '../data/networkAgentStore'
import type { DraftModelId } from '../data/profiles'
import { advanceDiscovery, skipDiscovery, startDiscovery } from '../logic/discovery'
import { NO_PROFILE_MARK } from '../logic/modelRows'
import { setTargetsText } from '../logic/monitor'
import { sampleReady } from '../logic/testStates'
import type { NetworkAgentState } from '../types'
import { ModelsFound } from './ModelsFound'

beforeEach(() => localStorage.clear())
// The spies on scrollIntoView, which a test puts on the prototype, go back to the setup's stub.
afterEach(() => vi.restoreAllMocks())

const ICX = 'RUCKUS ICX 8200-48PF'
const THREE_MODELS =
  '3 models have no profile. For each, a profile is drafted from an SNMP walk and used at once, and a pull request to the public profile library is raised automatically.'
const ONE_MODEL =
  '1 model has no profile. A profile is drafted for it from an SNMP walk and used at once, and a pull request to the public profile library is raised automatically.'

// The sample with discovery run to the end, or `ticks` ticks into it.
const finished = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))
function ticked(ticks: number): NetworkAgentState {
  let s = startDiscovery(sampleReady())
  for (let i = 0; i < ticks; i++) s = advanceDiscovery(s)
  return s
}

// The address the page is at, so the tests can see where a button took them.
function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
}

function renderList(state: NetworkAgentState, openDraft: DraftModelId | null = null) {
  updateState(() => state)
  return render(
    <TestRouter initialEntries={['/network-agent/setup/discover']}>
      <Routes>
        <Route
          path="*"
          element={<><ModelsFound openDraft={openDraft} /><Where /></>}
        />
      </Routes>
    </TestRouter>,
  )
}

const table = () => screen.getByRole('table', { name: 'Devices found, by model' })

// The row groups of the table's body, one for each model (the first group holds the header).
const bodies = () => within(table()).getAllByRole('rowgroup').slice(1)

// A model's button, which opens and closes its devices.
const modelButton = (name: string) => within(table()).getByRole('button', { name })

// The devices listed for a model, one string of "IP hostname" each.
function listed(name: string): string[] {
  const list = screen.getByRole('list', { name: `Devices of ${name}` })
  return within(list).getAllByRole('listitem').map((item) => item.textContent ?? '')
}

test('one row per model, the drafts first with their mark', () => {
  renderList(finished())

  const buttons = within(table()).getAllByRole('button')
  // The 32 models, and the 2 kinds of device that cannot be identified.
  expect(buttons).toHaveLength(34)
  expect(buttons[0]).toHaveAccessibleName(ICX)
  expect(buttons[0]).toHaveAttribute('aria-expanded', 'false')
  expect(within(buttons[0]).getByText('▸')).toHaveAttribute('aria-hidden', 'true')
  expect(bodies()).toHaveLength(34)
  const first = within(bodies()[0])
  expect(first.getByText(NO_PROFILE_MARK)).toHaveStyle({ color: 'var(--amber)' })
  expect(first.getByText('48 devices')).toBeInTheDocument()
  const poly = within(bodies()[5])
  expect(poly.getByText('Poly VVX phones · Standard')).not.toHaveStyle({ color: 'var(--amber)' })
  expect(poly.getByText('5,030 devices')).toBeInTheDocument()
  expect(poly.queryByText(NO_PROFILE_MARK)).not.toBeInTheDocument()
})

test('the table has its three columns', () => {
  renderList(finished())

  const heads = within(table()).getAllByRole('columnheader')
  expect(heads.map((head) => [head.textContent, head.style.width])).toEqual([
    ['Model', '36%'], ['Profile', '46%'], ['Devices', '18%'],
  ])
})

test('expanding lists three devices, and + 45 more shows ten more', async () => {
  const user = userEvent.setup()
  renderList(finished())

  await user.click(modelButton(ICX))

  expect(modelButton(ICX)).toHaveAttribute('aria-expanded', 'true')
  expect(within(modelButton(ICX)).getByText('▾')).toHaveAttribute('aria-hidden', 'true')
  const details = document.getElementById(modelButton(ICX).getAttribute('aria-controls')!)!
  expect(details).toContainElement(screen.getByRole('list', { name: `Devices of ${ICX}` }))
  expect(listed(ICX)).toEqual([
    '10.64.18.138TX-AUS-STR165-SW1', '10.64.18.142TX-AUS-STR165-SW2', '10.64.18.202CA-LAX-STR166-SW1',
  ])
  expect(screen.getByText('10.64.18.138')).toBeInTheDocument()
  expect(screen.getByText('TX-AUS-STR165-SW1')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: '+ 45 more' }))

  expect(listed(ICX)).toHaveLength(13)
  expect(screen.getByRole('button', { name: '+ 35 more' })).toBeInTheDocument()
})

test('the devices of a model come by IP, then hostname, though they were found in another order', async () => {
  const user = userEvent.setup()
  renderList(finished())

  // The pull requests' models were found in address order. The Raritan PDUs were found from
  // 10.10.24.141 on, and the ones in 10.10.18 and under come later in the inventory.
  await user.click(modelButton('Raritan PX3-5190R'))

  expect(listed('Raritan PX3-5190R')).toEqual([
    '10.10.18.19NJ-SEC-DC02-PDU41', '10.10.18.20NJ-SEC-DC02-PDU42', '10.10.18.21NJ-SEC-DC02-PDU43',
  ])
  await user.click(screen.getByRole('button', { name: '+ 347 more' }))
  expect(listed('Raritan PX3-5190R').slice(3, 5)).toEqual([
    '10.10.18.22NJ-SEC-DC02-PDU44', '10.10.18.23NJ-SEC-DC02-PDU45',
  ])
})

test('View drafted profile opens its screen with the way back to this row', async () => {
  const user = userEvent.setup()
  renderList(finished())
  await user.click(modelButton(ICX))

  await user.click(screen.getByRole('button', { name: 'View drafted profile' }))

  expect(screen.getByTestId('where')).toHaveTextContent(
    '/network-agent/profiles/ruckus-icx-8200-48pf/draft' +
      '?back=%2Fnetwork-agent%2Fsetup%2Fdiscover%3Fmodel%3Druckus-icx-8200-48pf',
  )
})

test('a model with a profile has no View drafted profile', async () => {
  const user = userEvent.setup()
  renderList(finished())

  await user.click(modelButton('Poly VVX 450'))

  expect(listed('Poly VVX 450')).toHaveLength(3)
  expect(screen.getByRole('button', { name: '+ 5,027 more' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'View drafted profile' })).not.toBeInTheDocument()
})

test('openDraft starts its row expanded', () => {
  renderList(finished(), 'northlink-lte-200')

  expect(modelButton('Northlink LTE-200')).toHaveAttribute('aria-expanded', 'true')
  expect(listed('Northlink LTE-200')).toHaveLength(3)
  expect(screen.getAllByRole('button', { expanded: true })).toHaveLength(1)
  expect(modelButton(ICX)).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getAllByRole('button', { name: 'View drafted profile' })).toHaveLength(1)
})

// Time for the frames the list may scroll on: jsdom runs them about every 16 ms.
const frames = () => new Promise((resolve) => setTimeout(resolve, 80))

test('the row that starts open is scrolled into view once, on the frame after the list opens', async () => {
  const user = userEvent.setup()
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')
  renderList(finished(), 'northlink-lte-200')

  await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1))
  expect(scroll.mock.contexts[0]).toBe(modelButton('Northlink LTE-200'))
  expect(scroll).toHaveBeenCalledWith({ block: 'center' })

  // The list renders again (a row opens), and is not scrolled again.
  await user.click(modelButton(ICX))
  await frames()
  expect(modelButton(ICX)).toHaveAttribute('aria-expanded', 'true')
  expect(scroll).toHaveBeenCalledTimes(1)
})

test('a list that closes before the frame cancels it and does not scroll', async () => {
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')
  const cancel = vi.spyOn(window, 'cancelAnimationFrame')
  const { unmount } = renderList(finished(), 'northlink-lte-200')
  expect(cancel).not.toHaveBeenCalled()

  unmount()
  await frames()

  expect(cancel).toHaveBeenCalledTimes(1)
  expect(scroll).not.toHaveBeenCalled()
})

test('nothing is scrolled into view when no row starts open', async () => {
  const user = userEvent.setup()
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')
  renderList(finished())

  await user.click(modelButton(ICX))
  await frames()

  expect(scroll).not.toHaveBeenCalled()
})

test('a row stays open, with its devices shown, when the rows move as the scan fills them in', async () => {
  const user = userEvent.setup()
  renderList(ticked(10))
  const names = () => within(table()).getAllByRole('button').map((b) => b.textContent)
  await user.click(modelButton('Cisco IP Phone 8851'))
  expect(names()[0]).toBe('▾Cisco IP Phone 8851')

  for (let i = 0; i < 6; i++) act(() => updateState(advanceDiscovery))

  // Voltrix PDU-24, the first model with no profile, was found on the 16th tick and took the top row.
  expect(names().slice(0, 3)).toEqual(['▸Voltrix PDU-24', '▸Server Technology Switched PRO2 PDU', '▾Cisco IP Phone 8851'])
  expect(modelButton('Cisco IP Phone 8851')).toHaveAttribute('aria-expanded', 'true')
  expect(listed('Cisco IP Phone 8851')).toHaveLength(3)
})

test('closing a row and opening it again keeps the devices it showed', async () => {
  const user = userEvent.setup()
  renderList(finished())
  await user.click(modelButton(ICX))
  await user.click(screen.getByRole('button', { name: '+ 45 more' }))

  await user.click(modelButton(ICX))
  expect(screen.queryByRole('list', { name: `Devices of ${ICX}` })).not.toBeInTheDocument()
  await user.click(modelButton(ICX))

  expect(listed(ICX)).toHaveLength(13)
})

test('the line under the list, the heading and the empty texts', () => {
  const done = renderList(finished())
  expect(screen.getByRole('heading', { level: 3, name: 'Found' })).toBeInTheDocument()
  expect(screen.getByText('10,156 devices')).toBeInTheDocument()
  expect(screen.getByText(THREE_MODELS)).toBeInTheDocument()
  done.unmount()

  const running = renderList(ticked(30))
  expect(screen.getByRole('heading', { level: 3, name: 'Found so far' })).toBeInTheDocument()
  expect(screen.getByText(/^2 models have no profile\. /)).toBeInTheDocument()
  running.unmount()

  const early = renderList(ticked(16))
  expect(screen.getByText(ONE_MODEL)).toBeInTheDocument()
  early.unmount()

  const none = renderList(ticked(0))
  expect(screen.getByText('No devices found yet.')).toBeInTheDocument()
  expect(screen.getByText('0 devices')).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  none.unmount()

  renderList(skipDiscovery(startDiscovery(setTargetsText(sampleReady(), '10.200.0.0/16'))))
  expect(screen.getByText('No devices answered in these ranges.')).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 3, name: 'Found' })).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByText(/have no profile|has no profile/)).not.toBeInTheDocument()
})

// The devices discovery cannot identify are rows of their own, "Identity not resolved", each with the answer
// that matched no profile. Each device has a link to its snmpwalk output, and the error says what to do.
const NET_SNMP_ROW = 'Identity not resolved · sysObjectID 1.3.6.1.4.1.8072.3.2.10'
const ZERO_OID_ROW = 'Identity not resolved · sysObjectID 0.0'
const CANT_IDENTIFY =
  "We couldn't identify these devices, so we can't build a profile for them. Send the snmpwalk output " +
  'to your Account Executive along with the device Vendor, Model, and MIBs for help creating a profile.'
// The same words in the panel of one device, which is about "this device".
const CANT_IDENTIFY_ONE = CANT_IDENTIFY.replace('these devices', 'this device')

test('devices that cannot be identified are two rows that say no profile can be built, after the drafts', () => {
  renderList(finished())

  const names = within(table()).getAllByRole('button').map((button) => button.textContent)
  expect(names.slice(0, 5)).toEqual([
    `▸${ICX}`, '▸Northlink LTE-200', '▸Voltrix PDU-24', `▸${ZERO_OID_ROW}`, `▸${NET_SNMP_ROW}`,
  ])
  const row = within(bodies()[4])
  expect(row.getByText('No profile can be built')).toHaveStyle({ color: 'var(--amber)' })
  expect(row.getByText('3 devices')).toBeInTheDocument()
  expect(row.queryByText(NO_PROFILE_MARK)).not.toBeInTheDocument()
  // The line under the list is still about the 3 models whose profile is being drafted.
  expect(screen.getByText(THREE_MODELS)).toBeInTheDocument()
})

test('an open row of devices that cannot be identified says the error, and each device has its snmpwalk link', async () => {
  const user = userEvent.setup()
  renderList(finished())

  await user.click(modelButton(NET_SNMP_ROW))

  expect(listed(NET_SNMP_ROW)).toEqual([
    '10.10.27.200NY-NYC-HQ01-APPL1View snmpwalk output', '10.10.27.201NY-NYC-HQ01-APPL2View snmpwalk output',
    '10.10.27.202NY-NYC-HQ01-APPL3View snmpwalk output',
  ])
  const details = document.getElementById(modelButton(NET_SNMP_ROW).getAttribute('aria-controls')!)!
  expect(within(details).getByText(CANT_IDENTIFY)).toBeInTheDocument()
  const links = within(details).getAllByRole('button', { name: /^View snmpwalk output/ })
  expect(links.map((link) => link.textContent)).toEqual(Array(3).fill('View snmpwalk output'))
  expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
    'View snmpwalk output of NY-NYC-HQ01-APPL1', 'View snmpwalk output of NY-NYC-HQ01-APPL2',
    'View snmpwalk output of NY-NYC-HQ01-APPL3',
  ])
  // A model with a profile has none of this.
  await user.click(modelButton(ICX))
  expect(screen.queryAllByRole('button', { name: /^View snmpwalk output/ })).toHaveLength(3)
  expect(screen.getAllByText(CANT_IDENTIFY)).toHaveLength(1)
})

test('the link opens a panel with the device\'s snmpwalk output and the error, and Escape closes it', async () => {
  const user = userEvent.setup()
  renderList(finished())
  await user.click(modelButton(ZERO_OID_ROW))

  await user.click(screen.getByRole('button', { name: 'View snmpwalk output of NJ-SEC-DC02-ENV2' }))

  const panel = screen.getByRole('dialog', { name: 'snmpwalk output · NJ-SEC-DC02-ENV2 (10.10.19.201)' })
  expect(within(panel).getByText(CANT_IDENTIFY_ONE)).toBeInTheDocument()
  expect(within(panel).queryByText(CANT_IDENTIFY)).not.toBeInTheDocument()
  expect(CANT_IDENTIFY_ONE).toBe(
    "We couldn't identify this device, so we can't build a profile for them. Send the snmpwalk output " +
      'to your Account Executive along with the device Vendor, Model, and MIBs for help creating a profile.',
  )
  expect(panel.querySelector('pre')?.textContent).toBe([
    'SNMPv2-MIB::sysDescr.0 = STRING: ',
    'SNMPv2-MIB::sysObjectID.0 = OID: 0.0',
    'SNMPv2-MIB::sysName.0 = STRING: NJ-SEC-DC02-ENV2',
    'IF-MIB::ifDescr.1 = STRING: eth0',
    'IF-MIB::ifDescr.2 = STRING: eth1',
  ].join('\n'))

  await user.keyboard('{Escape}')

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  // The focus goes back to the link that opened it.
  expect(screen.getByRole('button', { name: 'View snmpwalk output of NJ-SEC-DC02-ENV2' })).toHaveFocus()
})

