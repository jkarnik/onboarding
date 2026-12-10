import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { JOIN_TOKEN, installCommand } from '../data/sampleData'
import { capacityAlerts } from '../logic/fleetAlerts'
import { addMachine } from '../logic/machines'
import { REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN, failMachine, startReplacement } from '../logic/recovery'
import { advance } from '../logic/simulation'
import { setInstallProxy, setRegistryAddress, setRegistrySource } from '../logic/install'
import { running } from '../logic/testStates'
import type { NetworkAgentState } from '../types'
import { REGISTRY_NEEDED } from '../setup/InstallCommand'
import { CapacityAlerts } from './CapacityAlerts'

beforeEach(() => localStorage.clear())

// The names the machines join under: the first is the agent's own, and the Demo adds the others.
const [ONE, TWO] = [1, 2].map((n) => `nyc-netagent-0${n}`)

// How the Overview words the second machine of the presenter's three, which the plan fills to 94%.
const TWO_AT_94 = 'nyc-netagent-02 is at 94% planned load'

// The alerts at the Overview's address, with a stand-in for the Profiles page, which has tests of
// its own: here it only shows that the link opened it.
function renderAlerts() {
  return render(
    <MemoryRouter initialEntries={['/network-agent']}>
      <Routes>
        <Route path="/network-agent" element={<CapacityAlerts />} />
        <Route path="/network-agent/profiles" element={<p>The Profiles page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

// The row of the alert that says `text`: the box that holds the message and, beside it, the options.
// The text is a line of the message, and the message is the first part of the row.
const rowOf = (text: string) => screen.getByText(text).parentElement?.parentElement as HTMLElement

// True when `later` comes after `earlier` on the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

test('three machines: the second is nearly full, and the alert says how full', () => {
  updateState(() => running())
  renderAlerts()

  expect(capacityAlerts(getState()).map(({ machine }) => machine)).toEqual([TWO])
  expect(screen.getByText(TWO_AT_94)).toBeInTheDocument()
})

test('under the text comes the effect of polling less often, as the logic words it', () => {
  updateState(() => running())
  renderAlerts()

  // The sentence is worked out by the logic, so the test reads it from there and does not repeat it.
  const [alert] = capacityAlerts(getState())
  const text = screen.getByText(alert.text)
  const effect = screen.getByText(alert.effect)

  expect(text.parentElement).toBe(effect.parentElement)
  expect(follows(text, effect)).toBe(true)
})

test('offers two ways out beside the message: the install command to copy, and polling less often', () => {
  updateState(() => running())
  renderAlerts()

  const row = within(rowOf(TWO_AT_94))
  expect(row.getByRole('button', { name: 'Copy install command' })).toBeInTheDocument()
  expect(row.getByRole('link', { name: 'Poll less often' })).toBeInTheDocument()
})

test('Copy install command puts step 1\'s command on the clipboard, and the token stays off the screen', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  const { container } = renderAlerts()

  await user.click(screen.getByRole('button', { name: 'Copy install command' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

test("Copy install command carries the setup's proxy, as step 1's command does", async () => {
  const user = userEvent.setup()
  const proxy = 'http://proxy.acme.com:3128'
  updateState(() => setInstallProxy(running(), proxy))
  renderAlerts()

  await user.click(screen.getByRole('button', { name: 'Copy install command' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN, { proxy }))
  expect(await navigator.clipboard.readText()).toContain(`-e HTTPS_PROXY=${proxy}`)
})

test("with the company's registry, the command carries its address and the pinned version", async () => {
  const user = userEvent.setup()
  const registry = { source: 'company' as const, address: 'artifactory.acme.com/netops-mirror' }
  updateState(() => setRegistryAddress(setRegistrySource(running(), 'company'), registry.address))
  renderAlerts()

  await user.click(screen.getByRole('button', { name: 'Copy install command' }))

  expect(await navigator.clipboard.readText())
    .toBe(installCommand(JOIN_TOKEN, { registry, version: '2.4.0' }))
  expect(await navigator.clipboard.readText())
    .toContain('artifactory.acme.com/netops-mirror/network-agent:2.4.0')
})

test("with the company's registry and no address there is no command to copy, as in step 1", () => {
  updateState(() => setRegistrySource(running(), 'company'))
  renderAlerts()

  const row = within(rowOf(TWO_AT_94))
  expect(row.getByText(REGISTRY_NEEDED)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Copy install command' })).not.toBeInTheDocument()
  // Polling less often is still the other way out.
  expect(row.getByRole('link', { name: 'Poll less often' })).toBeInTheDocument()
})

// The second machine stopped responding and its replacement was asked for (the third is nearly full
// then), and the same once the new machine has joined. The first install's token no longer works from
// the moment a replacement is asked for, so the command that adds a machine has the replacement's.
const replacing = (): NetworkAgentState =>
  startReplacement(advance(failMachine(running(), TWO)), TWO)
function replaced(): NetworkAgentState {
  let s = replacing()
  for (let i = 0; i < REPLACE_WAIT_TICKS; i++) s = advance(s)
  return s
}

test.each([
  ['is on its way', replacing],
  ['has joined', replaced],
])('Copy install command has the replacement\'s token once the replacement %s', async (_when, build) => {
  const user = userEvent.setup()
  updateState(build)
  const { container } = renderAlerts()
  expect(capacityAlerts(getState())).toHaveLength(1)

  await user.click(screen.getByRole('button', { name: 'Copy install command' }))

  const copied = await navigator.clipboard.readText()
  expect(copied).toBe(installCommand(REPLACEMENT_TOKEN))
  expect(copied).not.toContain(JOIN_TOKEN)
  expect(container).not.toHaveTextContent(REPLACEMENT_TOKEN)
})

test('Poll less often leads to the Profiles page, where the polling interval is set', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderAlerts()

  const link = screen.getByRole('link', { name: 'Poll less often' })
  expect(link).toHaveAttribute('href', '/network-agent/profiles')

  await user.click(link)

  expect(screen.getByText('The Profiles page')).toBeInTheDocument()
})

test('four machines: none is nearly full, so there is no alert and no room taken', () => {
  updateState(() => running(4))
  const { container } = renderAlerts()

  expect(capacityAlerts(getState())).toEqual([])
  expect(container).toBeEmptyDOMElement()
})

test('there is no alert before monitoring has started', () => {
  updateState(() => ({ ...running(), golive: { started: false, collectors: {}, baseline: null } }))
  const { container } = renderAlerts()

  expect(capacityAlerts(getState())).toEqual([])
  expect(container).toBeEmptyDOMElement()
})

test('follows the demo: a fourth machine that joins takes the alert away', () => {
  updateState(() => running())
  renderAlerts()
  expect(screen.getByText(TWO_AT_94)).toBeInTheDocument()

  act(() => updateState(addMachine))

  expect(capacityAlerts(getState())).toEqual([])
  expect(screen.queryByText(TWO_AT_94)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Copy install command' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Poll less often' })).not.toBeInTheDocument()
})

test('each machine at the limit has an alert of its own, in the order the machines joined', () => {
  // Two machines of 4 vCPU hold 5 collectors each when no listener takes a share: both are at 94%.
  updateState(() => running(2, { flow: false, syslog: false }))
  renderAlerts()

  const alerts = capacityAlerts(getState())
  expect(alerts.map(({ machine }) => machine)).toEqual([ONE, TWO])
  const [first, second] = alerts.map(({ text }) => screen.getByText(text))
  expect(follows(first, second)).toBe(true)
  // Each alert has its own effect and its own two options.
  for (const { effect } of alerts) expect(screen.getByText(effect)).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Copy install command' })).toHaveLength(2)
  expect(screen.getAllByRole('link', { name: 'Poll less often' })).toHaveLength(2)
})
