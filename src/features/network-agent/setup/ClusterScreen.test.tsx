import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { getState, updateState } from '../data/networkAgentStore'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { setFlow, setSyslog } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { filledSample, testCluster, withCluster } from '../logic/testStates'
import { boxOfPin, pin } from '../testing'
import { CLUSTER_LIST_LINE, CLUSTER_VOLUME_LINE, ClusterScreen } from './ClusterScreen'

beforeEach(() => {
  localStorage.clear()
  updateState(startSetup)
})

const advanced = () => updateState((s) => ({ ...filledSample(startSetup(s)), mode: 'advanced' as const }))
const open = (clusterId: string | null = null, onClose = vi.fn()) => {
  render(<ClusterScreen clusterId={clusterId} onClose={onClose} />)
  return onClose
}

// A text box is found by the start of its name: what it still needs, or what is wrong with it, or its
// hint, sits inside its label.
const box = (name: string) => screen.getByRole('textbox', { name: new RegExp(`^${name}`) })

test('"Cluster name" shows once: the panel\'s heading says it and the box\'s label is hidden', () => {
  advanced(); open()
  expect(screen.getByRole('heading', { name: 'Cluster name' })).toBeInTheDocument()
  // The box is still named by its label, but the label's words take no room and show nothing.
  const [label] = screen.getAllByText('Cluster name').filter((el) => el.tagName === 'SPAN')
  expect(label).toHaveStyle({ position: 'absolute', width: '1px', height: '1px' })
  expect(screen.getAllByText('Cluster name').filter((el) => el.tagName !== 'SPAN')).toHaveLength(1)
  expect(screen.getByLabelText('Cluster name').tagName).toBe('INPUT')
})

test('a new cluster shows its id from its name, and Save cluster adds it once it has a range', async () => {
  advanced(); const onClose = open()
  expect(screen.getByRole('heading', { name: 'What to monitor › Add cluster' })).toHaveFocus()
  await userEvent.type(screen.getByLabelText('Cluster name'), 'Data center')
  expect(screen.getByText('id: data-center')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save cluster' })).toBeDisabled()
  expect(screen.getByText('Add at least one IP range or address.')).toBeInTheDocument()
  await userEvent.type(box('IP ranges and single IPs'), '10.10.0.0/20')
  await userEvent.click(screen.getByRole('button', { name: 'Save cluster' }))
  expect([getState().monitor.clusters.map((c) => c.id), onClose.mock.calls.length]).toEqual([['data-center'], 1])
})

test('Cancel keeps nothing that was typed', async () => {
  advanced(); const onClose = open()
  await userEvent.type(screen.getByLabelText('Cluster name'), 'Lab')
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect([getState().monitor.clusters, onClose.mock.calls.length]).toEqual([[], 1])
})

test('its own credentials open the list editor, never tried outside the cluster', async () => {
  advanced(); open()
  const group = screen.getByRole('group', { name: 'SNMP credentials for this cluster' })
  await userEvent.click(within(group).getByRole('button', { name: 'Its own' }))
  expect(screen.getByRole('button', { name: '+ Add SNMPv3 user' })).toBeInTheDocument()
  expect(screen.getByText(CLUSTER_LIST_LINE)).toBeInTheDocument()
})

test('flow and syslog are asked only for what the setup collects, and a Yes asks its volume', async () => {
  advanced(); updateState((s) => setSyslog(s, false)); open()
  expect(screen.queryByRole('group', { name: "Keep this cluster's syslog on its own machines?" })).not.toBeInTheDocument()
  const flow = screen.getByRole('group', { name: "Keep this cluster's flow on its own machines?" })
  await userEvent.click(within(flow).getByRole('button', { name: 'Yes' }))
  expect(box('Expected flow records per second')).toBeInTheDocument()
})

test('an edit starts from the cluster as saved, and shows an overlap and clusters\' volumes as typed', async () => {
  advanced()
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.0.0/20', { flow: true, flowRate: '4,000' })))
  updateState((s) => withCluster(s, testCluster('north', 'North', '10.20.0.0/22', { flow: true, flowRate: '1,000' })))
  open('north')
  expect(screen.getByRole('heading', { name: 'What to monitor › Edit cluster' })).toBeInTheDocument()
  const ranges = box('IP ranges and single IPs')
  await userEvent.clear(ranges); await userEvent.type(ranges, '10.10.4.0/22')
  expect(screen.getByText("Overlaps Data center (10.10.0.0/20). Clusters can't overlap.")).toBeInTheDocument()
  const rate = box('Expected flow records per second')
  await userEvent.clear(rate); await userEvent.type(rate, '9,000')
  expect(screen.getByText('Clusters keep 13,000 flow records a second, more than the 12,000 expected in all.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save cluster' })).toBeEnabled()
})

test('once discovery is done, each IP exclusion says how many devices it takes', async () => {
  updateState((s) => ({ ...skipDiscovery(startDiscovery(filledSample(startSetup(s)))), mode: 'advanced' as const }))
  open()
  await userEvent.type(box('IP ranges and single IPs'), '10.10.16.0/21')
  await userEvent.type(box('Exclude IP ranges'), '10.10.19.0/27')
  expect(screen.getByText('10.10.19.0/27 · removes 32 devices')).toBeInTheDocument()
})

test("a cluster's own Never scan says how many addresses of its own ranges it skips, and nothing while it is empty", async () => {
  advanced()
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.8.0/24')))
  open('dc')
  expect(screen.queryByText(/Never scan skips/)).not.toBeInTheDocument()
  // 50 addresses of its ranges, and 256 more that are outside them and so skip nothing.
  await userEvent.type(box('Never scan'), '10.10.8.61-10.10.8.110\n10.64.1.0/24')
  expect(screen.getByText('Never scan skips 50 IPs')).toBeInTheDocument()
  await userEvent.clear(box('Never scan'))
  expect(screen.queryByText(/Never scan skips/)).not.toBeInTheDocument()
  await userEvent.type(box('Never scan'), '10.10.8.7')
  expect(screen.getByText('Never scan skips 1 IP')).toBeInTheDocument()
})

test('a saved cluster keeps its id when it is renamed, and Save cluster puts it back in its place', async () => {
  advanced()
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.0.0/20')))
  updateState((s) => withCluster(s, testCluster('north', 'North', '10.20.0.0/22')))
  const onClose = open('dc')
  expect(screen.getByText('id: dc')).toBeInTheDocument()
  const name = screen.getByLabelText('Cluster name')
  await userEvent.clear(name); await userEvent.type(name, 'Core')
  expect(screen.getByText('id: dc')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Save cluster' }))
  expect(getState().monitor.clusters.map((c) => [c.id, c.name])).toEqual([['dc', 'Core'], ['north', 'North']])
  expect(onClose).toHaveBeenCalledTimes(1)
})

test("another cluster's name is the name's error, and holds Save cluster back", async () => {
  advanced()
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.0.0/20')))
  open()
  await userEvent.type(screen.getByLabelText('Cluster name'), 'data center')
  // The error is in the name's label, and the footer says it again beside Save cluster.
  expect(box('Cluster name')).toHaveAccessibleName(/Another cluster has this name\./)
  expect(screen.getAllByText('Another cluster has this name.')).toHaveLength(2)
  expect(screen.getByRole('button', { name: 'Save cluster' })).toBeDisabled()
})

test("a new cluster's own credentials take its id once it is saved", async () => {
  advanced(); open()
  const group = screen.getByRole('group', { name: 'SNMP credentials for this cluster' })
  await userEvent.click(within(group).getByRole('button', { name: 'Its own' }))
  await userEvent.click(screen.getByRole('button', { name: '+ Add SNMPv2c community' }))
  await userEvent.type(screen.getByLabelText('Community string'), 'stores-ro-4Lp9')
  await userEvent.type(screen.getByLabelText('Cluster name'), 'West stores')
  await userEvent.type(box('IP ranges and single IPs'), '10.110.0.0/16')
  await userEvent.click(screen.getByRole('button', { name: 'Save cluster' }))
  const [saved] = getState().monitor.clusters
  expect([saved.id, saved.credentials, saved.ownCredentials.map((c) => c.id)]).toEqual([
    'west-stores', 'own', ['west-stores-cred-1'],
  ])
})

test("a cluster's secret shares the setup's one manager: the line counts the setup's secret, and Cancel keeps a change of manager", async () => {
  // The sample filled in an advanced setup keeps its SNMPv3 user (cred-2) in AWS Secrets Manager.
  updateState((s) => filledSample({ ...startSetup(s), mode: 'advanced' as const }))
  expect(getState().monitor.credentials.map((c) => 'secretName' in c)).toEqual([false, true])
  const onClose = open()
  const before = getState().monitor.credentials
  const group = screen.getByRole('group', { name: 'SNMP credentials for this cluster' })
  await userEvent.click(within(group).getByRole('button', { name: 'Its own' }))
  await userEvent.click(screen.getByRole('button', { name: '+ Add SNMPv3 user' }))
  const choice = screen.getByRole('radiogroup', { name: 'Where SNMPv3 user 1 is kept' })
  const line = 'A setup uses one secret manager, so this applies to every credential kept in one.'
  expect(screen.queryByText(line)).not.toBeInTheDocument()
  await userEvent.click(within(choice).getByRole('radio', { name: 'In your secret manager' }))
  // One secret in the draft and one in the setup's list: the line shows, though they are two lists.
  expect(screen.getByLabelText('Secret manager')).toHaveValue('aws')
  expect(screen.getByText(line)).toBeInTheDocument()

  // The manager is the setup's, so a pick is saved at once, with the cluster still a draft.
  await userEvent.selectOptions(screen.getByLabelText('Secret manager'), 'Azure Key Vault')
  expect(getState().monitor.secretManager.kind).toBe('azure')
  await userEvent.type(box('Key vault name'), 'acme-netops')
  expect(getState().monitor.secretManager.vaultName).toBe('acme-netops')
  expect(getState().monitor.clusters).toEqual([])

  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(getState().monitor.clusters).toEqual([])
  expect(getState().monitor.credentials).toBe(before)
  expect(getState().monitor.secretManager).toEqual({ kind: 'azure', vaultName: 'acme-netops', projectId: '' })
})

// With notes on, inside the layout that numbers the pins, as StepMonitor's note tests render a screen. The
// layout counts a width it can't measure as wide, so the cards are listed in its rail, by their labels.
const openNoted = () => render(
  <NotesLayout><ClusterScreen clusterId={null} onClose={() => {}} /></NotesLayout>,
)
const cardNames = () =>
  screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))

test("notes pin a cluster's Never scan and IP exclusions, credentials and flow and syslog", () => {
  advanced(); openNoted()
  expect(cardNames()).toEqual([
    "Note 1: A cluster's Never scan and IP exclusions",
    "Note 2: A cluster's credentials",
    "Note 3: A cluster's flow and syslog",
  ])
  // The first is round both lists, which are one part of the screen.
  expect(boxOfPin(1)).toContainElement(screen.getByRole('heading', { name: 'Never scan (optional)' }))
  expect(boxOfPin(1)).toContainElement(screen.getByRole('heading', { name: 'Exclude IP ranges (optional)' }))
  expect(boxOfPin(2)).toContainElement(screen.getByRole('group', { name: 'SNMP credentials for this cluster' }))
  expect(boxOfPin(2)).not.toContainElement(screen.getByRole('heading', { name: 'Exclude IP ranges (optional)' }))
  expect(boxOfPin(3)).toContainElement(screen.getByRole('group', { name: "Keep this cluster's flow on its own machines?" }))
  expect(boxOfPin(3)).toContainElement(screen.getByText(CLUSTER_VOLUME_LINE))
})

test('there is no flow and syslog note where the setup collects neither', () => {
  advanced(); updateState((s) => setSyslog(setFlow(s, false), false)); openNoted()
  expect(cardNames()).toEqual([
    "Note 1: A cluster's Never scan and IP exclusions",
    "Note 2: A cluster's credentials",
  ])
  expect(pin(3)).toBeNull()
})
