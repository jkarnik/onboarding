import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, initialState, updateState } from '../data/networkAgentStore'
import { JOIN_TOKEN, SAMPLE_SECRET, installCommand } from '../data/sampleData'
import { removeCluster } from '../logic/clusterEdits'
import { commandOptions, setRegistryAddress, setRegistrySource } from '../logic/install'
import { joinMachine } from '../logic/joining'
import { fillSampleMonitor, replaceCredential } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { connectInRegion, secretLive, testCluster, withCluster, withClustersLive } from '../logic/testStates'
import type { NetworkAgentState } from '../types'
import { FleetOverview } from '../overview/FleetOverview'
import { REGISTRY_NEEDED } from './InstallCommand'
import { RerunCommands } from './RerunCommands'
import { StepInstall } from './StepInstall'

// The list of machines that must run their command again, with each group's command to copy: on step 1
// and on the Overview, the one list. Each test lays one fixture on the store and goes on from it with
// the changes the store settles (the fill that keeps a credential in the secret manager), so the
// machines that joined before it are listed as they are in the app.

beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

const COPY = 'Copy the command'
const LINE_ONE =
  "Run the install command again on nyc-netagent-01. It was installed before the command had your secret manager's access settings."

// An advanced setup whose first machine, nyc-netagent-01, has joined, with nothing kept in a secret
// manager yet: the machine ran a command with no access settings.
const joinedFirst = (): NetworkAgentState =>
  connectInRegion(startSetup({ ...initialState(), mode: 'advanced' }))

// The same, with the cluster Data center and a second machine named for it (`-e NR_CLUSTERS=data-center`).
const withClusterMachine = (): NetworkAgentState =>
  joinMachine(
    withCluster(joinedFirst(), testCluster('data-center', 'Data center', '10.30.0.0/16')),
    { clusters: ['data-center'] },
  )

// Step 1, in the router its links need.
const renderStep = () =>
  render(<MemoryRouter><StepInstall onBack={() => {}} onContinue={() => {}} /></MemoryRouter>)

// The Overview, in the router its links need.
const renderOverview = () => render(<MemoryRouter><FleetOverview /></MemoryRouter>)

// What a press of the button puts on the clipboard. The buttons are taken before the first press, since
// a pressed one says "Copied" and no longer has the name.
async function copiedBy(button: HTMLElement): Promise<string> {
  await userEvent.setup().click(button)
  return navigator.clipboard.readText()
}
const copyButtons = () => screen.getAllByRole('button', { name: COPY })

// The sentences of the list, one for each group, as they read on the page.
const lines = () => screen.queryAllByText(/^Run the install command/).map((el) => el.textContent)

test('step 1 lists the machine that ran the command before the secret manager was kept, with its command', async () => {
  updateState(() => joinedFirst())
  renderStep()
  // Nothing is kept in a secret manager yet, so nobody must run it again.
  expect(lines()).toEqual([])
  expect(screen.queryByRole('button', { name: COPY })).not.toBeInTheDocument()

  act(() => updateState(fillSampleMonitor))

  expect(lines()).toEqual([LINE_ONE])
  // The command it copies carries the manager's access settings and the whole token, which the page
  // keeps off the screen.
  const command = await copiedBy(copyButtons()[0])
  expect(command).toBe(installCommand(JOIN_TOKEN, commandOptions(getState(), [])))
  expect(command).toContain('-e AWS_ACCESS_KEY_ID=$YOUR_AWS_ACCESS_KEY_ID')
  expect(command).not.toContain('NR_CLUSTERS')
  expect(document.body).not.toHaveTextContent(JOIN_TOKEN)
})

// Step 1 shows it under the command's two lines and above the panel of the machine that has connected.
test('step 1 puts the list under the command\'s two lines and above the connection panel', () => {
  updateState(() => joinedFirst())
  renderStep()
  act(() => updateState(fillSampleMonitor))

  const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
  const only = screen.getByText("That's the only command. Everything after it happens here, with no config files.")
  const list = screen.getByText(/^Run the install command/)
  const machine = screen.getByText('nyc-netagent-01 · 1 vCPU / 1 GB · Docker 26.1 · Connected')
  expect(follows(only, list)).toBe(true)
  expect(follows(list, machine)).toBe(true)
})

test('the Overview lists it too, before the sections', async () => {
  // The Overview of a live advanced setup whose first machine is on the list: an empty key is settings
  // that are not today's.
  updateState(() => {
    const s = secretLive()
    return { ...s, fleet: { ...s.fleet, commandRerun: { 'nyc-netagent-01': '' } } }
  })
  renderOverview()

  expect(lines()).toEqual([LINE_ONE])
  const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
  expect(follows(screen.getByText(/^Run the install command/), screen.getByRole('heading', { name: 'Machines' })))
    .toBe(true)
  expect(await copiedBy(copyButtons()[0])).toBe(installCommand(JOIN_TOKEN, commandOptions(getState(), [])))
})

test('a cluster machine is its own group, whose Copy carries its cluster', async () => {
  updateState(() => withClusterMachine())
  renderStep()

  act(() => updateState(fillSampleMonitor))

  expect(getState().machines.map((m) => m.clusters)).toEqual([[], ['data-center']])
  expect(lines()).toEqual([
    LINE_ONE,
    "Run the install command for Data center again on nyc-netagent-02. It was installed before the command had your secret manager's access settings.",
  ])
  const [setupCopy, clusterCopy, ...others] = copyButtons()
  expect(others).toEqual([])
  expect(await copiedBy(setupCopy)).not.toContain('-e NR_CLUSTERS=')
  const cluster = await copiedBy(clusterCopy)
  expect(cluster).toContain('-e NR_CLUSTERS=data-center')
  expect(cluster).toBe(installCommand(JOIN_TOKEN, commandOptions(getState(), ['data-center'])))
})

test('shows nothing while no machine must run the command again', () => {
  updateState(() => joinedFirst())
  const { container } = render(<RerunCommands />)
  expect(container).toBeEmptyDOMElement()
})

// A setup that keeps a credential in a secret manager from the start, whose machines all ran the command
// with its settings, has nothing to show on the Overview, and its alerts take no room for it.
test('the Overview of a setup with nobody to run the command again shows no list', () => {
  updateState(() => secretLive())
  renderOverview()

  expect(lines()).toEqual([])
  expect(screen.queryByRole('button', { name: COPY })).not.toBeInTheDocument()
})

// The company's registry names the image, so a command made before its address is typed would pull the
// wrong one: the row says so in place of Copy, as step 1's command box does, and the line stays.
test('shows REGISTRY_NEEDED in place of each Copy while the company registry has no address', () => {
  updateState(() => withClusterMachine())
  renderOverview()
  act(() => updateState(fillSampleMonitor))
  expect(screen.getAllByRole('button', { name: COPY })).toHaveLength(2)

  act(() => updateState((s) => setRegistrySource(s, 'company')))

  expect(screen.queryByRole('button', { name: COPY })).not.toBeInTheDocument()
  expect(screen.getAllByText(REGISTRY_NEEDED)).toHaveLength(2)
  expect(lines()).toHaveLength(2)

  act(() => updateState((s) => setRegistryAddress(s, 'registry.acme.example')))

  expect(screen.queryByText(REGISTRY_NEEDED)).not.toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: COPY })).toHaveLength(2)
})

// A cluster removed after go live leaves its id on the machines set up for it, and the Overview tells them
// to run the setup's own command, without a cluster (the removed-machine problem). The list says the same
// of the secret manager's command: no row "for" a cluster that is gone, and no -e NR_CLUSTERS= with its id.
test('a machine named only for a cluster removed since is in the setup\'s row, and its command has no cluster', async () => {
  const live = joinMachine(withClustersLive(), { clusters: ['west'] })
  updateState(() => removeCluster(live, 'west'))
  expect(getState().machines.map((m) => m.clusters)).toEqual([[], ['west']])

  act(() => updateState((s) => replaceCredential(s, { id: 'cred-2', version: 'v3', secretName: SAMPLE_SECRET.name })))
  render(<RerunCommands />)

  expect(lines()).toEqual([
    "Run the install command again on 2 machines installed before it had your secret manager's access settings: " +
    'nyc-netagent-01, nyc-netagent-02.',
  ])
  const [only, ...others] = copyButtons()
  expect(others).toEqual([])
  const command = await copiedBy(only)
  expect(command).not.toContain('NR_CLUSTERS')
  expect(command).toBe(installCommand(JOIN_TOKEN, commandOptions(getState(), [])))
})
