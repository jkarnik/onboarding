import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TestRouter } from '../../../test/router'
import { getState, updateState } from '../data/networkAgentStore'
import { SAMPLE_NEVER_SCAN } from '../data/sampleData'
import { clustersInForce } from '../logic/clusters'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { startSetup } from '../logic/setup'
import { filledSample, testCluster, withCluster } from '../logic/testStates'
import { StepMonitor } from './StepMonitor'

beforeEach(() => {
  localStorage.clear()
  updateState(startSetup)
})

const advanced = () => updateState((s) => ({ ...filledSample(startSetup(s)), mode: 'advanced' as const }))
const step2 = () => render(<StepMonitor onBack={() => {}} onContinue={() => {}} />)
// Once the first discovery is done, step 2's footer saves and needs a router.
const step2Done = () => render(
  <TestRouter><StepMonitor onBack={() => {}} onContinue={() => {}} /></TestRouter>,
)

test('a simple setup has no clusters section', () => {
  updateState((s) => filledSample(startSetup(s))); step2()
  expect(screen.queryByText('Clusters (optional)')).not.toBeInTheDocument()
})

test('the section follows the flow, syslog and traps questions, a line per cluster', async () => {
  advanced()
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.0.0/20\n10.10.16.0/21',
    { credentials: 'own', flow: true, flowRate: '4,000', syslog: true, syslogRate: '800' })))
  step2()
  const traps = screen.getByRole('group', { name: 'Receive SNMP traps from your devices?' })
  const heading = screen.getByRole('heading', { name: 'Clusters (optional)' })
  expect(traps.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getByText('Group the ranges of a site or a team. Each cluster is polled by the machines you set up for it.')).toBeInTheDocument()
  expect(screen.getByText('Data center · 10.10.0.0/20 + 1 more · own credentials, flow and syslog')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Remove Data center' }))
  expect(getState().monitor.clusters).toEqual([])
  expect(screen.getByRole('button', { name: '+ Add cluster' })).toHaveFocus()
})

test('Add cluster opens the cluster screen in place of step 2, and Cancel brings step 2 back', async () => {
  advanced(); step2()
  await userEvent.click(screen.getByRole('button', { name: '+ Add cluster' }))
  expect(screen.getByRole('heading', { name: 'What to monitor › Add cluster' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Tell us what to monitor' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('button', { name: '+ Add cluster' })).toHaveFocus()
})

test('the later of two overlapping clusters is marked, and Edit opens it', async () => {
  advanced()
  updateState((s) => withCluster(withCluster(s, testCluster('west', 'West stores', '10.20.0.0/16')),
    testCluster('north', 'North', '10.20.4.0/22')))
  step2()
  const north = screen.getByText(/^North · /).closest('li')!
  expect(within(north).getByText("Overlaps West stores (10.20.0.0/16). Clusters can't overlap.")).toBeInTheDocument()
  const west = screen.getByText(/^West stores · /).closest('li')!
  expect(within(west).queryByText(/Overlaps/)).not.toBeInTheDocument()
  await userEvent.click(within(north).getByRole('button', { name: 'Edit North' }))
  expect(screen.getByDisplayValue('North')).toBeInTheDocument()
})

test('the buttons that open the screen are marked, and the focus returns to the one that did', async () => {
  advanced()
  updateState((s) => withCluster(s, testCluster('west', 'West', '10.20.0.0/16')))
  step2()
  expect(screen.getByRole('button', { name: 'Edit West' })).toHaveAttribute('data-cluster-open', 'west')
  expect(screen.getByRole('button', { name: '+ Add cluster' })).toHaveAttribute('data-cluster-add')
  expect(screen.getByRole('button', { name: '+ Add cluster' })).not.toHaveAttribute('data-cluster-open')
  await userEvent.click(screen.getByRole('button', { name: 'Edit West' }))
  expect(screen.getByRole('heading', { name: 'What to monitor › Edit cluster' })).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('button', { name: 'Edit West' })).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: 'Edit West' }))
  await userEvent.type(screen.getByLabelText('Cluster name'), ' stores')
  await userEvent.click(screen.getByRole('button', { name: 'Save cluster' }))
  expect(screen.getByText("West stores · 10.20.0.0/16 · the setup's credentials")).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Edit West stores' })).toHaveFocus()
})

test('a new cluster saved from the screen shows as a line, and the focus goes to Add cluster', async () => {
  advanced(); step2()
  await userEvent.click(screen.getByRole('button', { name: '+ Add cluster' }))
  await userEvent.type(screen.getByLabelText('Cluster name'), 'Lab')
  await userEvent.type(screen.getByRole('textbox', { name: /^IP ranges and single IPs/ }), '10.50.0.0/24')
  await userEvent.click(screen.getByRole('button', { name: 'Save cluster' }))
  expect(screen.getByText("Lab · 10.50.0.0/24 · the setup's credentials")).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '+ Add cluster' })).toHaveFocus()
})

// A cluster named "New" gets the id `new` (clusterIdFor), which Add cluster must not share: the focus
// goes back to Add cluster, and not to that cluster's Edit, in each of these.
const withNew = () => {
  advanced()
  updateState((s) => withCluster(withCluster(s, testCluster('dc', 'Data center', '10.10.0.0/20')),
    testCluster('new', 'New', '10.60.0.0/24')))
}

test('with a cluster named New, saving a new cluster puts the focus on Add cluster', async () => {
  withNew(); step2()
  await userEvent.click(screen.getByRole('button', { name: '+ Add cluster' }))
  await userEvent.type(screen.getByLabelText('Cluster name'), 'Lab')
  await userEvent.type(screen.getByRole('textbox', { name: /^IP ranges and single IPs/ }), '10.50.0.0/24')
  await userEvent.click(screen.getByRole('button', { name: 'Save cluster' }))
  expect(screen.getByText("Lab · 10.50.0.0/24 · the setup's credentials")).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '+ Add cluster' })).toHaveFocus()
})

test('with a cluster named New, Cancel on Add cluster puts the focus on Add cluster', async () => {
  withNew(); step2()
  await userEvent.click(screen.getByRole('button', { name: '+ Add cluster' }))
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('button', { name: '+ Add cluster' })).toHaveFocus()
})

test('with a cluster named New, Cancel on Edit New puts the focus back on Edit New', async () => {
  withNew(); step2()
  await userEvent.click(screen.getByRole('button', { name: 'Edit New' }))
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('button', { name: 'Edit New' })).toHaveFocus()
})

test('with a cluster named New, removing another cluster puts the focus on Add cluster', async () => {
  withNew(); step2()
  await userEvent.click(screen.getByRole('button', { name: 'Remove Data center' }))
  expect(screen.getByRole('button', { name: '+ Add cluster' })).toHaveFocus()
})

test('removing the cluster named New puts the focus on Add cluster', async () => {
  withNew(); step2()
  await userEvent.click(screen.getByRole('button', { name: 'Remove New' }))
  expect(ids(getState().monitor.clusters)).toEqual(['dc'])
  expect(screen.getByRole('button', { name: '+ Add cluster' })).toHaveFocus()
})

test('removing the last cluster puts the focus on Add cluster', async () => {
  advanced()
  updateState((s) => withCluster(s, testCluster('new', 'New', '10.60.0.0/24')))
  step2()
  await userEvent.click(screen.getByRole('button', { name: 'Remove New' }))
  expect(getState().monitor.clusters).toEqual([])
  expect(screen.getByRole('button', { name: '+ Add cluster' })).toHaveFocus()
})

test('opening and closing the screen leaves step 2\'s other answers as they are', async () => {
  advanced()
  updateState((s) => withCluster(s, testCluster('west', 'West', '10.20.0.0/16')))
  step2()
  // The sample's Never scan box holds the lab; the answer typed in its place is the one to see kept.
  await userEvent.clear(screen.getByRole('textbox', { name: /^Never scan/ }))
  await userEvent.type(screen.getByRole('textbox', { name: /^Never scan/ }), '10.1.1.1')
  const before = getState().monitor
  await userEvent.click(screen.getByRole('button', { name: '+ Add cluster' }))
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(getState().monitor).toBe(before)
  expect(screen.getByRole('textbox', { name: /^Never scan/ })).toHaveValue('10.1.1.1')
})

const machine = (name: string, clusters: string[]) =>
  ({ name, vcpu: 1, memoryGb: 1, dockerVersion: '26.1.0', status: 'connected' as const, clusters })
const ids = (list: readonly { id: string }[]) => list.map((c) => c.id)

test('removing a cluster before go live takes it off the machines that were set up for it', async () => {
  advanced()
  updateState((s) => ({
    ...withCluster(withCluster(s, testCluster('west', 'West', '10.20.0.0/16')), testCluster('north', 'North', '10.30.0.0/16')),
    machines: [machine('m-1', ['west']), machine('m-2', ['west', 'north']), machine('m-3', [])],
  }))
  step2()
  await userEvent.click(screen.getByRole('button', { name: 'Remove West' }))
  expect(getState().machines.map((m) => m.clusters)).toEqual([[], ['north'], []])
})

test('after the first discovery a removal acts at once, and Discard changes does not bring it back', async () => {
  advanced()
  updateState((s) => withCluster(withCluster(s, testCluster('west', 'West', '10.20.0.0/16')), testCluster('north', 'North', '10.30.0.0/16')))
  updateState((s) => skipDiscovery(startDiscovery(s)))
  step2Done()
  expect(ids(clustersInForce(getState()))).toEqual(['west', 'north'])
  await userEvent.click(screen.getByRole('button', { name: 'Remove West' }))
  expect(ids(getState().monitor.clusters)).toEqual(['north'])
  expect(ids(clustersInForce(getState()))).toEqual(['north'])
  // An answer that waits for Save is dropped by Discard changes; the removal is not.
  await userEvent.type(screen.getByRole('textbox', { name: /^Never scan/ }), '10.1.1.1')
  await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
  expect(screen.getByRole('textbox', { name: /^Never scan/ })).toHaveValue(SAMPLE_NEVER_SCAN)
  expect(ids(getState().monitor.clusters)).toEqual(['north'])
  expect(screen.queryByText(/^West · /)).not.toBeInTheDocument()
})
