import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { updateState } from '../data/networkAgentStore'
import { JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { clusterPlans } from '../logic/clusterPlan'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import {
  discovered, sampleReady, settle, testCluster, withCluster, withClusters, withDataCenter,
} from '../logic/testStates'
import { REGISTRY_NEEDED } from '../setup/InstallCommand'
import type { Cluster, NetworkAgentState } from '../types'
import { ClusterCommands } from './ClusterCommands'

beforeEach(() => localStorage.clear())

// Step 6's "Machines for clusters": a row for each cluster in force, with its machines and the command
// that sets one up for it. The tests run on the presenter's sample with discovery done. West (868
// devices) and North (852) each take most of a machine, so neither is small; Data center keeps flow and
// syslog on machines of its own. Small clusters are built here, as two or three stores' ranges.

// The line for a small cluster that can share a machine, with the ids its command would name.
const sharing = (ids: string): string =>
  'Small enough to share a machine with another small cluster: name them together in one command, ' +
  `like -e NR_CLUSTERS=${ids}.`

// The line for a cluster that keeps flow or syslog, with the roles its machines take.
const roleLine = (owner: string, roles: string): string =>
  `Run it on each of ${owner} machines. Each takes its role as it connects: ${roles}.`

// A cluster to add: its id, its name, the range it holds and what else it says (flow or syslog it keeps).
type Added = [string, string, string, Partial<Cluster>?]

// The state with the clusters added to step 2 and discovery started: its devices are found as it runs.
function discovering(base: NetworkAgentState, ...more: Added[]): NetworkAgentState {
  const added = more.reduce(
    (s, [id, name, targets, extra]) => withCluster(s, testCluster(id, name, targets, extra)), base,
  )
  return startDiscovery(added)
}

// The same with discovery run to the end.
const withMore = (base: NetworkAgentState, ...more: Added[]): NetworkAgentState =>
  settle(skipDiscovery(discovering(base, ...more)))

const STORES_NORTH: Added = ['stores-north', 'Stores north', '10.64.60.0/25']
const STORES_SOUTH: Added = ['stores-south', 'Stores south', '10.64.60.128/25']

// The cluster's row: the list item that holds its name.
const rowOf = (name: string): HTMLElement =>
  screen.getByRole('heading', { level: 4, name }).closest('li') as HTMLElement

function renderWith(state: NetworkAgentState) {
  updateState(() => state)
  return render(<ClusterCommands />)
}

test('shows a row for each cluster with its machines and its command', () => {
  const { container } = renderWith(withClusters())

  expect(screen.getByRole('heading', { level: 3, name: 'Machines for clusters' })).toBeInTheDocument()
  const rows = screen.getAllByRole('listitem')
  expect(rows).toHaveLength(2)
  expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['West', 'North'])
  const west = rowOf('West')
  expect(within(west).getByText('1 machine')).toBeInTheDocument()
  // The command names the cluster, the token is masked, and Copy is the row's own.
  const command = west.querySelector('pre')?.textContent
  expect(command).toContain('  -e NR_CLUSTERS=west \\\n')
  expect(command).toContain(`  -e NR_JOIN_TOKEN=${MASKED_JOIN_TOKEN} \\\n`)
  expect(rowOf('North').querySelector('pre')?.textContent).toContain('  -e NR_CLUSTERS=north \\\n')
  expect(within(west).getByRole('button', { name: 'Copy' })).toBeInTheDocument()
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

test("a cluster's Copy puts its command on the clipboard with the whole token", async () => {
  const user = userEvent.setup()
  const { container } = renderWith(withClusters())

  await user.click(within(rowOf('West')).getByRole('button', { name: 'Copy' }))

  const copied = await navigator.clipboard.readText()
  expect(copied).toBe(installCommand(JOIN_TOKEN, { clusters: ['west'] }))
  expect(copied).toContain('  -e NR_CLUSTERS=west \\\n')
  expect(copied).toContain(`  -e NR_JOIN_TOKEN=${JOIN_TOKEN} \\\n`)
  expect(await within(rowOf('West')).findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  // Only the pressed row says Copied.
  expect(within(rowOf('North')).getByRole('button', { name: 'Copy' })).toBeInTheDocument()
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

test('a cluster that takes most of a machine has neither the sharing line nor the role line', () => {
  renderWith(withClusters())

  // West loads 868 and North 852, each over half of what one machine takes (437).
  expect(screen.queryByText(/Small enough to share/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Each takes its role as it connects/)).not.toBeInTheDocument()
})

// Two small clusters (two stores' ranges each, the same size as Acme's Stores north and south) are
// told of one another, and the last names the first.
test('two small clusters each say they can share a machine, naming the other', () => {
  renderWith(withMore(sampleReady(), STORES_NORTH, STORES_SOUTH))

  expect(within(rowOf('Stores north')).getByText(sharing('stores-north,stores-south'))).toBeInTheDocument()
  expect(within(rowOf('Stores south')).getByText(sharing('stores-south,stores-north'))).toBeInTheDocument()
  expect(within(rowOf('Stores north')).getByText('1 machine')).toBeInTheDocument()
  expect(screen.queryByText(/Each takes its role as it connects/)).not.toBeInTheDocument()
})

test('a small cluster names the next small one, skipping a cluster that keeps flow, and the last names the first', () => {
  renderWith(withMore(
    sampleReady(), STORES_NORTH, ['branches', 'Branches', '10.64.62.0/25', { flow: true, flowRate: '500' }],
    STORES_SOUTH, ['stores-east', 'Stores east', '10.64.61.0/25'],
  ))

  expect(within(rowOf('Stores north')).getByText(sharing('stores-north,stores-south'))).toBeInTheDocument()
  expect(within(rowOf('Stores south')).getByText(sharing('stores-south,stores-east'))).toBeInTheDocument()
  expect(within(rowOf('Stores east')).getByText(sharing('stores-east,stores-north'))).toBeInTheDocument()
  // The one that keeps flow is not one of them.
  expect(within(rowOf('Branches')).queryByText(/Small enough to share/)).not.toBeInTheDocument()
})

test('a small cluster with no other small one has no sharing line', () => {
  renderWith(withMore(sampleReady(), STORES_NORTH, ['west', 'West', '10.64.0.0/22']))

  expect(screen.queryByText(/Small enough to share/)).not.toBeInTheDocument()
  expect(within(rowOf('Stores north')).getByText('1 machine')).toBeInTheDocument()
})

test('a cluster that keeps flow or syslog names only the kinds it keeps in its role line', () => {
  // The two halves of the sample's only small block of stores (10.64.60.0/24), so each has devices for
  // an SNMP polling machine; Stores north holds an empty range.
  renderWith(withMore(
    sampleReady(), ['stores-north', 'Stores north', '10.64.61.0/25'],
    ['branches', 'Branches', '10.64.60.0/25', { flow: true, flowRate: '500' }],
    ['stores', 'Stores', '10.64.60.128/25', { syslog: true, syslogRate: '300' }],
  ))

  // Its machines are the SNMP polling one and the one that takes the flow, whatever role each has.
  const branches = rowOf('Branches')
  expect(within(branches).getByText(roleLine("Branches'", 'SNMP polling, then flow'))).toBeInTheDocument()
  expect(within(branches).getByText('2 machines')).toBeInTheDocument()
  expect(within(rowOf('Stores')).getByText(roleLine("Stores'", 'SNMP polling, then syslog'))).toBeInTheDocument()
  expect(within(rowOf('Stores')).getByText('2 machines')).toBeInTheDocument()
  // A cluster that keeps neither says nothing of roles, and there is no other small one to share with
  // (the other two keep data).
  expect(within(rowOf('Stores north')).queryByText(/Each takes its role/)).not.toBeInTheDocument()
  expect(within(rowOf('Stores north')).queryByText(/Small enough to share/)).not.toBeInTheDocument()
})

test('Data center counts every machine it needs and says what each takes', () => {
  const s = withDataCenter()
  renderWith(s)

  // Its SNMP polling machines, the 3 that take 4,000 flow records a second and the 1 for 800 syslog
  // messages: 4 beyond the polling ones.
  const row = rowOf('Data center')
  expect(within(row).getByText(`${clusterPlans(s)[0].machines + 4} machines`)).toBeInTheDocument()
  expect(within(row).getByText(
    "Run it on each of Data center's machines. Each takes its role as it connects: SNMP polling, then flow, then syslog.",
  )).toBeInTheDocument()
  expect(within(row).queryByText(/Small enough to share/)).not.toBeInTheDocument()
  expect(row.querySelector('pre')?.textContent).toContain('  -e NR_CLUSTERS=data-center \\\n')
})

test('a setup with no cluster in force draws nothing', () => {
  const { container } = renderWith(discovered())

  expect(container).toBeEmptyDOMElement()
})

// The command is InstallCommand's own, so a company registry with no address gives no command here
// either, and no Copy.
test('a company registry with no address gives each cluster the words in place of its command', () => {
  const s = withClusters()
  renderWith({ ...s, install: { ...s.install, registry: { source: 'company', address: '' } } })

  expect(screen.getAllByText(REGISTRY_NEEDED)).toHaveLength(2)
  expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument()
})

// The commands don't wait for discovery, but the machines do: the plan is worked out from the devices.
test('before discovery is done a row has its command and no count or sharing line', () => {
  const branches: Added = ['branches', 'Branches', '10.64.62.0/25', { flow: true, flowRate: '500' }]
  const s = discovering(sampleReady(), STORES_NORTH, STORES_SOUTH, branches)
  expect(s.discovery.status).not.toBe('done')
  renderWith(s)

  expect(screen.getAllByRole('heading', { level: 4 })).toHaveLength(3)
  expect(screen.getAllByRole('button', { name: 'Copy' })).toHaveLength(3)
  expect(screen.queryByText(/\d machines?$/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Small enough to share/)).not.toBeInTheDocument()
  // What a cluster keeps doesn't depend on the devices.
  expect(screen.getByText(roleLine("Branches'", 'SNMP polling, then flow'))).toBeInTheDocument()
})
