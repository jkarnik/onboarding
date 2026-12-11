import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateState } from '../data/networkAgentStore'
import { newClusterDraft, saveCluster } from '../logic/clusterEdits'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { completeStep } from '../logic/setup'
import { advance } from '../logic/simulation'
import {
  dcJoined, discovered, sampleReady, settle, withClusters, withDataCenter,
} from '../logic/testStates'
import { SetupPage } from '../setup/SetupPage'
import type { Cluster, NetworkAgentState } from '../types'
import { ClusterDiagrams } from './ClusterDiagrams'

// The notes are on unless someone turns them off, and they add a pin and a card to the blocks they
// mark. These tests are not about the notes, so they start with them off.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

const STEP_6 = '/network-agent/setup/go-live'

// Switching on the router's two coming behaviors keeps its warnings about them out of the test output.
const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true }

// Ticks the demo until a tick changes nothing, so the page opens as it settles. The cap makes a demo
// that never settles fail the test and not hang it.
function settleDemo() {
  for (let i = 0; i < 500; i++) {
    const before = getState()
    updateState(advance)
    if (getState() === before) return
  }
  throw new Error('the demo never settled')
}

// Step 6 for `state`, a demo in setup that is discovered, taken through the five steps before this one
// as their Continue buttons would.
function atGoLiveWith(state: NetworkAgentState) {
  updateState(() => state)
  for (const step of ['install', 'monitor', 'discover', 'exclude', 'review'] as const) {
    updateState((s) => completeStep(s, step))
  }
  settleDemo()
}

// The setup page at step 6, in a router because the table of what to provision has a link in it.
function renderStep6() {
  return render(
    <MemoryRouter initialEntries={[STEP_6]} future={ROUTER_FUTURE}>
      <Routes>
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

// A diagram by the name of its region.
const diagramNamed = (name: string) => screen.getByRole('region', { name })

const DC_FLOW = "How Data center's flow reaches New Relic"
const DC_SYSLOG = "How Data center's syslog reaches New Relic"

test("step 6 draws Data center's flow and syslog after the setup's diagrams and before the command", () => {
  atGoLiveWith(withDataCenter())
  renderStep6()

  const flow = diagramNamed(DC_FLOW)
  const syslog = diagramNamed(DC_SYSLOG)
  expect(
    within(flow).getByText("How Data center's flow reaches New Relic · 4,000 records a second"),
  ).toBeInTheDocument()
  expect(
    within(syslog).getByText("How Data center's syslog reaches New Relic · 800 messages a second"),
  ).toBeInTheDocument()
  // The first box is the cluster's devices, with phase 12's line under it.
  expect(within(flow).getByText("Data center's devices")).toBeInTheDocument()
  expect(within(flow).getByText("each device sends to one flow machine's address")).toBeInTheDocument()
  expect(within(syslog).getByText("Data center's devices")).toBeInTheDocument()
  expect(within(syslog).getByText("each device sends to one syslog machine's address")).toBeInTheDocument()
  // The setup's own diagrams say its devices are the others.
  const setupFlow = diagramNamed('How flow reaches New Relic')
  const setupSyslog = diagramNamed('How syslog reaches New Relic')
  expect(within(setupFlow).getByText('Your other devices')).toBeInTheDocument()
  expect(within(setupSyslog).getByText('Your other devices')).toBeInTheDocument()
  expect(screen.queryByText('Your devices')).not.toBeInTheDocument()
  // In page order: the setup's diagrams, the cluster's, then the command.
  const command = screen.getByRole('region', { name: 'Run this on each machine for devices in no cluster' })
  const follows = (a: HTMLElement, b: HTMLElement) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
  expect(follows(setupFlow, setupSyslog)).toBe(true)
  expect(follows(setupSyslog, flow)).toBe(true)
  expect(follows(flow, syslog)).toBe(true)
  expect(follows(syslog, command)).toBe(true)
})

test("Data center's flow diagram lists its addresses with Copy once its machines are in", () => {
  atGoLiveWith(dcJoined())
  renderStep6()

  const flow = diagramNamed(DC_FLOW)
  const addresses = within(within(flow).getByRole('list', { name: 'Flow addresses' }))
  expect(addresses.getAllByRole('listitem')).toHaveLength(3)
  expect(addresses.getByText('10.30.1.31 UDP 9995')).toBeInTheDocument()
  expect(within(flow).getByRole('button', { name: 'Copy 10.30.1.31' })).toBeInTheDocument()
  // Syslog's one machine is at its own.
  const syslog = diagramNamed(DC_SYSLOG)
  const syslogAddresses = within(within(syslog).getByRole('list', { name: 'Syslog addresses' }))
  expect(syslogAddresses.getByText('10.30.1.41 UDP 514')).toBeInTheDocument()
  expect(within(syslog).getByRole('button', { name: 'Copy 10.30.1.41' })).toBeInTheDocument()
  // The setup's own diagram has no machine of Data center's, and none of its addresses.
  expect(
    within(diagramNamed('How flow reaches New Relic')).queryByText(/10\.30\.1\./),
  ).not.toBeInTheDocument()
})

test('clusters that keep neither flow nor syslog have no diagrams, and the setup keeps its own first box', () => {
  atGoLiveWith(withClusters())
  renderStep6()

  expect(screen.getAllByRole('region', { name: /^How .* reaches New Relic$/ })).toHaveLength(2)
  expect(screen.queryByRole('region', { name: /West|North/ })).not.toBeInTheDocument()
  const flow = diagramNamed('How flow reaches New Relic')
  expect(within(flow).getByText('Your devices')).toBeInTheDocument()
  expect(screen.queryByText('Your other devices')).not.toBeInTheDocument()
})

// The sample with the clusters `drafts` say, saved in this order as step 2's Save cluster saves them,
// then discovered as `discovered` is. A save that is refused fails the test, as a fixture that quietly
// has no cluster would pass for the wrong reason.
function withKeeping(...drafts: Array<Partial<Cluster>>): NetworkAgentState {
  let s = sampleReady()
  for (const draft of drafts) {
    const saved = saveCluster(s, { ...newClusterDraft(), ...draft })
    if (saved === s) throw new Error(`the demo could not save the cluster ${draft.name}`)
    s = saved
  }
  return settle(skipDiscovery(startDiscovery(s)))
}

const WEST: Partial<Cluster> = { name: 'West', targetsText: '10.64.0.0/22', flow: true, flowRate: '3000' }
const DATA_CENTER: Partial<Cluster> = {
  name: 'Data center', targetsText: '10.10.0.0/20', flow: true, flowRate: '4000',
  syslog: true, syslogRate: '800',
}

test('a cluster that keeps only flow has only its flow diagram, and the setup keeps its devices for syslog', () => {
  const only = { ...DATA_CENTER, syslog: false, syslogRate: '' }
  atGoLiveWith(withKeeping(only))
  renderStep6()

  expect(screen.getByRole('region', { name: DC_FLOW })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: DC_SYSLOG })).not.toBeInTheDocument()
  // The setup's flow diagram has its other devices, and its syslog diagram all of its devices.
  expect(
    within(diagramNamed('How flow reaches New Relic')).getByText('Your other devices'),
  ).toBeInTheDocument()
  expect(
    within(diagramNamed('How syslog reaches New Relic')).getByText('Your devices'),
  ).toBeInTheDocument()
})

test("each cluster that keeps flow or syslog has a row of its own, in step 2's order", () => {
  // West is first in step 2's list, so its row is first, though Data center comes first by name.
  atGoLiveWith(withKeeping(WEST, DATA_CENTER))
  renderStep6()

  const names = screen.getAllByRole('region', { name: /^How .* reaches New Relic$/ })
    .map((region) => region.getAttribute('aria-label'))
  expect(names).toEqual([
    'How flow reaches New Relic', 'How syslog reaches New Relic',
    "How West's flow reaches New Relic",
    DC_FLOW, DC_SYSLOG,
  ])
  // The two diagrams of a cluster share a row, and the rows are apart.
  const west = diagramNamed("How West's flow reaches New Relic")
  expect(west.parentElement).not.toBe(diagramNamed(DC_FLOW).parentElement)
  expect(diagramNamed(DC_FLOW).parentElement).toBe(diagramNamed(DC_SYSLOG).parentElement)
  // West's first box is its own, and the setup's are the other devices.
  expect(within(west).getByText("West's devices")).toBeInTheDocument()
  expect(
    within(diagramNamed('How flow reaches New Relic')).getByText('Your other devices'),
  ).toBeInTheDocument()
})

test('a row stands its diagrams side by side from 900 px of content and one under the other below it', () => {
  atGoLiveWith(withDataCenter())
  renderStep6()

  const row = diagramNamed(DC_FLOW).parentElement as HTMLElement
  expect(row).toBe(diagramNamed(DC_SYSLOG).parentElement)
  // The same grid as the setup's own row: columns of at least 442 px, counted by what fits.
  const setupRow = diagramNamed('How flow reaches New Relic').parentElement as HTMLElement
  expect(row.style.display).toBe('grid')
  expect(row.style.gridTemplateColumns).toBe('repeat(auto-fit, minmax(min(100%, 442px), 1fr))')
  expect(row.style.gridTemplateColumns).toBe(setupRow.style.gridTemplateColumns)
})

test('draws nothing when no cluster keeps flow or syslog', () => {
  // No cluster at all, and clusters that keep neither.
  for (const state of [discovered(), withClusters()]) {
    updateState(() => state)
    const view = render(<ClusterDiagrams />)
    expect(view.container).toBeEmptyDOMElement()
    view.unmount()
  }
})

test("a cluster's trap address is under its row only with withTraps, and once it is live", () => {
  const title = "Point Data center's SNMP traps here (UDP 162)"
  updateState(() => dcJoined())
  const plain = render(<ClusterDiagrams />)
  expect(screen.queryByText(title)).not.toBeInTheDocument()
  plain.unmount()

  const view = render(<ClusterDiagrams withTraps />)
  const trap = screen.getByRole('region', { name: title })
  expect(within(trap).getByText('10.30.1.23 UDP 162')).toBeInTheDocument()
  expect(diagramNamed(DC_SYSLOG).compareDocumentPosition(trap) & Node.DOCUMENT_POSITION_FOLLOWING)
    .toBeTruthy()
  view.unmount()

  // Data center's machines have not joined, so nothing holds its address yet.
  updateState(() => withDataCenter())
  render(<ClusterDiagrams withTraps />)
  expect(screen.queryByText(title)).not.toBeInTheDocument()
})
