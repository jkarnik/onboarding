import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateState } from '../data/networkAgentStore'
import { MASKED_JOIN_TOKEN, SAMPLE_CREDENTIALS, installCommand } from '../data/sampleData'
import { snapshotOfStep2 } from '../logic/discovery'
import { setupHistory } from '../logic/history'
import { commandOptions } from '../logic/install'
import { SETUP_SUMMARY_PATH } from '../logic/setup'
import { running, testCluster, withCluster } from '../logic/testStates'
import type { NetworkAgentState } from '../types'
import { SetupSummaryPage } from './SetupSummaryPage'

beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

// The Install section of the setup summary and the command of each cluster under the machines. The page
// at its address, with the notes off, as the other tests of the page have it.

function renderPage() {
  return render(
    <TestRouter initialEntries={[SETUP_SUMMARY_PATH]}>
      <Routes>
        <Route path={SETUP_SUMMARY_PATH} element={<SetupSummaryPage />} />
      </Routes>
    </TestRouter>,
  )
}

const sectionOf = (title: string) => screen.getByRole('region', { name: title })
const linesOf = (title: string) =>
  within(sectionOf(title)).queryAllByRole('listitem').map(({ textContent }) => textContent)

const REGISTRY = 'artifactory.acme.com/netops-mirror'
const NEW_ADDRESS = 'registry.acme.com/mirror'

// An advanced live setup in the EU behind a proxy, with the company's registry.
function advancedLive(more: Partial<NetworkAgentState['install']> = {}): NetworkAgentState {
  const s = running()
  return {
    ...s,
    mode: 'advanced',
    install: {
      ...s.install, region: 'EU', proxy: 'http://proxy.acme.com:3128',
      registry: { source: 'company', address: REGISTRY }, ...more,
    },
  }
}

// The same with West stores in force: added to step 2 and saved, as a live save of step 2 does.
function withWest(s: NetworkAgentState): NetworkAgentState {
  const west = testCluster('west-stores', 'West stores', '10.20.0.0/16', {
    credentials: 'own', ownCredentials: [SAMPLE_CREDENTIALS[0]],
  })
  const step2 = withCluster(s, west)
  return { ...step2, discovery: { ...step2.discovery, snapshot: snapshotOfStep2(step2) } }
}

const editAddress = () => within(sectionOf('Install')).getByRole('button', { name: 'Edit address' })
const addressField = () => within(sectionOf('Install')).getByRole('textbox', { name: /^Registry address/ })
const save = () => within(sectionOf('Install')).getByRole('button', { name: 'Save' })

test('the Install section lists the settings of step 1, and Edit address sits by the Images line', () => {
  updateState(() => advancedLive())
  renderPage()

  expect(linesOf('Install')).toEqual([
    'Setup type: AdvancedSwitch to simpleRemove the company registry first.',
    'Data region: EU · Locked: machines send their data there',
    'Proxy: http://proxy.acme.com:3128',
    `Images: ${REGISTRY} (version 2.4.0)Edit address`,
  ])
  const images = within(sectionOf('Install')).getAllByRole('listitem')[3]
  expect(within(images).getByRole('button', { name: 'Edit address' })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 2 })[1]).toHaveTextContent('Install')
})

test('a simple setup has no Images line and no Edit address', () => {
  updateState(() => running())
  renderPage()

  expect(linesOf('Install')).toEqual([
    'Setup type: SimpleSwitch to advanced', 'Data region: US · Locked: machines send their data there',
    'Proxy: none',
  ])
  expect(screen.queryByRole('button', { name: 'Edit address' })).not.toBeInTheDocument()
})

test('New Relic\'s registry has no address to edit', () => {
  updateState(() => advancedLive({ registry: { source: 'new-relic', address: '' } }))
  renderPage()

  expect(linesOf('Install')[3]).toBe("Images: New Relic's registry")
  expect(screen.queryByRole('button', { name: 'Edit address' })).not.toBeInTheDocument()
})

test('Edit address opens a field with the address, and Save keeps the new one', async () => {
  const user = userEvent.setup()
  updateState(() => advancedLive())
  renderPage()
  expect(screen.queryByRole('textbox', { name: /^Registry address/ })).not.toBeInTheDocument()

  await user.click(editAddress())

  expect(addressField()).toHaveValue(REGISTRY)
  expect(addressField()).toHaveFocus()
  expect(screen.queryByRole('button', { name: 'Edit address' })).not.toBeInTheDocument()
  expect(within(sectionOf('Install')).getByText(/next image pull/)).toBeInTheDocument()
  // Nothing is saved until Save, and Save is off while the address is as it was.
  expect(save()).toBeDisabled()
  await user.clear(addressField())
  await user.type(addressField(), NEW_ADDRESS)
  expect(getState().install.registry.address).toBe(REGISTRY)
  expect(save()).toBeEnabled()

  await user.click(save())

  expect(getState().install.registry.address).toBe(NEW_ADDRESS)
  expect(linesOf('Install')[3]).toBe(`Images: ${NEW_ADDRESS} (version 2.4.0)Edit address`)
  expect(screen.queryByRole('textbox', { name: /^Registry address/ })).not.toBeInTheDocument()
  expect(editAddress()).toHaveFocus()
})

test('Save is one version of the history, "Changed the registry address", whatever action made the change', async () => {
  const user = userEvent.setup()
  updateState(() => advancedLive())
  renderPage()

  await user.click(editAddress())
  await user.clear(addressField())
  await user.type(addressField(), NEW_ADDRESS)
  expect(setupHistory(getState()).some(({ what }) => what === 'Changed the registry address')).toBe(false)
  await user.click(save())

  const versions = setupHistory(getState())
  expect(versions.filter(({ what }) => what === 'Changed the registry address')).toHaveLength(1)
  expect(versions[versions.length - 1]).toMatchObject({ what: 'Changed the registry address', when: 'today' })
})

test('Cancel closes the field and keeps the address', async () => {
  const user = userEvent.setup()
  updateState(() => advancedLive())
  renderPage()

  await user.click(editAddress())
  await user.clear(addressField())
  await user.type(addressField(), NEW_ADDRESS)
  await user.click(within(sectionOf('Install')).getByRole('button', { name: 'Cancel' }))

  expect(getState().install.registry.address).toBe(REGISTRY)
  expect(editAddress()).toHaveFocus()
  await user.click(editAddress())
  expect(addressField()).toHaveValue(REGISTRY)
})

// The field is a form: Enter saves, as the press of Save does, and Escape cancels, as Cancel does.
test('Enter in the field saves the new address, as Save does', async () => {
  const user = userEvent.setup()
  updateState(() => advancedLive())
  renderPage()

  await user.click(editAddress())
  await user.clear(addressField())
  await user.type(addressField(), `${NEW_ADDRESS}{Enter}`)

  expect(getState().install.registry.address).toBe(NEW_ADDRESS)
  expect(screen.queryByRole('textbox', { name: /^Registry address/ })).not.toBeInTheDocument()
  expect(editAddress()).toHaveFocus()
  expect(setupHistory(getState()).filter(({ what }) => what === 'Changed the registry address')).toHaveLength(1)
})

test('Enter saves nothing while the address is blank or as it was', async () => {
  const user = userEvent.setup()
  updateState(() => advancedLive())
  renderPage()

  await user.click(editAddress())
  await user.type(addressField(), '{Enter}')
  expect(addressField()).toHaveValue(REGISTRY)
  await user.clear(addressField())
  await user.type(addressField(), '{Enter}')

  expect(addressField()).toHaveValue('')
  expect(getState().install.registry.address).toBe(REGISTRY)
})

test('Escape in the field cancels, as Cancel does', async () => {
  const user = userEvent.setup()
  updateState(() => advancedLive())
  renderPage()

  await user.click(editAddress())
  await user.clear(addressField())
  await user.type(addressField(), `${NEW_ADDRESS}{Escape}`)

  expect(getState().install.registry.address).toBe(REGISTRY)
  expect(screen.queryByRole('textbox', { name: /^Registry address/ })).not.toBeInTheDocument()
  expect(editAddress()).toHaveFocus()
  await user.click(editAddress())
  expect(addressField()).toHaveValue(REGISTRY)
})

// A closing slash is no other image: the command names the address without it.
test('the address with a closing slash added is the same one, so Save stays off', async () => {
  const user = userEvent.setup()
  updateState(() => advancedLive())
  renderPage()

  await user.click(editAddress())
  await user.type(addressField(), '/')
  expect(save()).toBeDisabled()
  await user.type(addressField(), '{Enter}')
  expect(getState().install.registry.address).toBe(REGISTRY)
  // Another address is saved.
  await user.clear(addressField())
  await user.type(addressField(), `${NEW_ADDRESS}/`)
  expect(save()).toBeEnabled()
})

test('an address that is blank can not be saved, and the field says why', async () => {
  const user = userEvent.setup()
  updateState(() => advancedLive())
  renderPage()

  await user.click(editAddress())
  await user.clear(addressField())

  expect(save()).toBeDisabled()
  expect(within(sectionOf('Install')).getByText("Enter your registry's address.")).toBeInTheDocument()
  // Spaces alone are no address either.
  await user.type(addressField(), '   ')
  expect(save()).toBeDisabled()
})

test('a change of the address elsewhere shows in the Images line', () => {
  updateState(() => advancedLive())
  renderPage()
  act(() => updateState((s) => ({ ...s, install: { ...s.install, registry: { ...s.install.registry, address: NEW_ADDRESS } } })))

  expect(linesOf('Install')[3]).toContain(NEW_ADDRESS)
})

// Where the Machines section offers the command that adds a machine, it offers each cluster's, which
// takes the cluster's id as NR_CLUSTERS, and its own Copy.
const WEST_COPY = 'Copy install command for West stores'

test('Machines offers West stores\' command beside the one that adds a machine', () => {
  updateState(() => withWest(advancedLive()))
  const { container } = renderPage()
  const machines = within(sectionOf('Machines'))

  expect(machines.getByText('To add a machine, run this command on it.')).toBeInTheDocument()
  expect(machines.getByText('To add a machine for West stores, run this command on it.')).toBeInTheDocument()
  expect(machines.getByRole('button', { name: 'Copy install command' })).toBeInTheDocument()
  expect(machines.getByRole('button', { name: WEST_COPY })).toBeInTheDocument()
  const boxes = container.querySelectorAll('pre')
  expect(boxes).toHaveLength(2)
  expect(boxes[0].textContent).toBe(installCommand(MASKED_JOIN_TOKEN, commandOptions(getState())))
  expect(boxes[1].textContent).toBe(installCommand(MASKED_JOIN_TOKEN, commandOptions(getState(), ['west-stores'])))
  expect(boxes[1].textContent).toContain('-e NR_CLUSTERS=west-stores')
  expect(boxes[0].textContent).not.toContain('NR_CLUSTERS')
})

test('a cluster\'s command copies whole, with the cluster and the registry in it', async () => {
  const user = userEvent.setup()
  updateState(() => withWest(advancedLive()))
  renderPage()

  await user.click(within(sectionOf('Machines')).getByRole('button', { name: WEST_COPY }))

  const copied = await navigator.clipboard.readText()
  expect(copied).toContain('-e NR_CLUSTERS=west-stores')
  expect(copied).toContain(`${REGISTRY}/network-agent:2.4.0`)
  expect(copied).toContain('-e HTTPS_PROXY=http://proxy.acme.com:3128')
  expect(copied).not.toContain(MASKED_JOIN_TOKEN)
})

test('the next command uses the address saved in Edit address', async () => {
  const user = userEvent.setup()
  updateState(() => withWest(advancedLive()))
  const { container } = renderPage()

  await user.click(editAddress())
  await user.clear(addressField())
  await user.type(addressField(), NEW_ADDRESS)
  await user.click(save())

  for (const box of container.querySelectorAll('pre')) {
    expect(box.textContent).toContain(`${NEW_ADDRESS}/network-agent:2.4.0`)
    expect(box.textContent).not.toContain(REGISTRY)
  }
})

test('a simple setup, with no cluster, offers the one command', () => {
  updateState(() => running())
  const { container } = renderPage()

  expect(container.querySelectorAll('pre')).toHaveLength(1)
  expect(within(sectionOf('Machines')).getAllByRole('button', { name: /^Copy install command/ })).toHaveLength(1)
})

test('a cluster that is added in step 2 and not saved has no command yet', () => {
  const s = advancedLive()
  updateState(() => withCluster(s, testCluster('west-stores', 'West stores', '10.20.0.0/16')))
  const { container } = renderPage()

  expect(container.querySelectorAll('pre')).toHaveLength(1)
})
