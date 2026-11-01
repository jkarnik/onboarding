import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { getState, initialState, updateState } from '../../network-agent/data/networkAgentStore'
import { FIRST_MACHINE } from '../../network-agent/data/sampleData'
import { skipDiscovery, startDiscovery } from '../../network-agent/logic/discovery'
import { connectAgentNow } from '../../network-agent/logic/install'
import { fillSampleMonitor } from '../../network-agent/logic/monitor'
import { SETUP_STEPS, completeStep, startSetup } from '../../network-agent/logic/setup'
import type { NetworkAgentState } from '../../network-agent/types'
import { ProtocolIcon } from '../catalog/ProtocolIcon'
import { NetworkAgentRow } from './NetworkAgentRow'

// needsAttention() is false until phase 09, so no saved state reaches the red pill yet. This lets one
// test ask the real summary for a row that needs attention. Every other test reads it as it is.
const forced = vi.hoisted(() => ({ attention: false }))
vi.mock('../../network-agent/logic/summary', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../network-agent/logic/summary')>()
  return {
    ...actual,
    agentIntegration: (s: NetworkAgentState) => {
      const row = actual.agentIntegration(s)
      return row && forced.attention
        ? { ...row, status: 'attention' as const, statusLabel: 'Needs attention' }
        : row
    },
  }
})

beforeEach(() => {
  localStorage.clear()
  forced.attention = false
})

const NAME = 'Network Agent – Acme Retail Production'

// Shows where the router is, so a test can see where a button took it.
function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}
const where = () => screen.getByTestId('where').textContent

function renderRow(onDelete: () => void = vi.fn()) {
  return render(
    <MemoryRouter>
      <NetworkAgentRow onDelete={onDelete} />
      <Where />
    </MemoryRouter>,
  )
}

const button = (verb: 'Resume' | 'Edit' | 'Delete') =>
  screen.getByRole('button', { name: `${verb} ${NAME}` })
const resumeButton = () => screen.queryByRole('button', { name: `Resume ${NAME}` })

// A demo in setup with the agent connected (one machine) and step 2 filled in with the sample:
// flow and syslog on. It still stands at step 1.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with the first `n` steps finished, so it stands at step n + 1.
const finished = (s: NetworkAgentState, n: number): NetworkAgentState =>
  SETUP_STEPS.slice(0, n).reduce((acc, { key }) => completeStep(acc, key), s)

// A demo that has gone live: discovery run to the end (9,870 devices) and three machines.
const live = (): NetworkAgentState => ({
  ...skipDiscovery(startDiscovery(sampleReady())),
  status: 'live',
  currentStep: 'go-live',
  machines: ['01', '02', '03'].map((n) => ({ ...FIRST_MACHINE, name: `nyc-netagent-${n}` })),
})

test('shows the setup in progress', async () => {
  const user = userEvent.setup()
  updateState(() => finished(sampleReady(), 2)) // stands at step 3, Discover
  renderRow()

  expect(screen.getByText(NAME)).toBeInTheDocument()
  expect(screen.getByText('Network Agent')).toBeInTheDocument() // the type line
  expect(screen.getByText('Setting up · step 3 of 6')).toHaveStyle({ color: 'var(--muted)' })
  expect(screen.getByText('1 machine · flow + syslog')).toBeInTheDocument()
  expect(screen.getByText('2 min ago')).toBeInTheDocument()

  await user.click(button('Resume'))

  expect(where()).toBe('/network-agent/setup/discover') // the step setup got to
})

test("draws the catalog's Network Agent glyph, not a monogram", () => {
  updateState(() => live())
  const { container } = renderRow()
  const catalog = render(<ProtocolIcon type="network-agent" />).container.querySelector('svg')

  const glyph = container.querySelector('svg')
  expect(glyph).toBeInTheDocument()
  expect(glyph?.innerHTML).toBe(catalog?.innerHTML) // the same drawing as the catalog tile
  expect(screen.queryByText('NA')).not.toBeInTheDocument()
})

test('shows a running setup', () => {
  updateState(() => live())
  renderRow()

  expect(screen.getByText('Running')).toHaveStyle({ color: 'var(--green)' })
  expect(screen.getByText('9,870 devices · 3 machines · flow + syslog')).toBeInTheDocument()
  expect(resumeButton()).not.toBeInTheDocument() // nothing left to resume
  expect(button('Edit')).toBeInTheDocument()
  expect(button('Delete')).toBeInTheDocument()
})

test('shows a setup that needs attention in red, with nothing to resume', () => {
  forced.attention = true
  updateState(() => live())
  renderRow()

  expect(screen.getByText('Needs attention')).toHaveStyle({ color: 'var(--red)' })
  expect(resumeButton()).not.toBeInTheDocument()
})

test('Edit opens the Overview', async () => {
  const user = userEvent.setup()
  updateState(() => live())
  renderRow()

  await user.click(button('Edit'))

  expect(where()).toBe('/network-agent')
})

test('Delete calls onDelete', async () => {
  const user = userEvent.setup()
  const onDelete = vi.fn()
  updateState(() => live())
  renderRow(onDelete)

  await user.click(button('Delete'))

  expect(onDelete).toHaveBeenCalledOnce()
  expect(onDelete).toHaveBeenCalledWith() // not the click event: the page asks for confirmation
  expect(getState().status).toBe('live') // nothing is deleted here
})

test('nothing while empty', () => {
  const { container } = render(
    <MemoryRouter>
      <NetworkAgentRow onDelete={vi.fn()} />
    </MemoryRouter>,
  )

  expect(container).toBeEmptyDOMElement()
})

test('follows the setup as it changes', () => {
  renderRow()
  expect(screen.queryByText('2 min ago')).not.toBeInTheDocument()

  act(() => updateState(startSetup))
  expect(screen.getByText('Setting up · step 1 of 6')).toBeInTheDocument()

  act(() => updateState(connectAgentNow))
  expect(screen.getByText('1 machine')).toBeInTheDocument()
})

test('before the agent connects the summary is blank, its cell stays, and Resume opens step 1', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  const { container } = renderRow()

  const row = container.firstElementChild as HTMLElement
  expect(row.children).toHaveLength(5) // name, status, summary, last updated, buttons
  expect(row.children[2]).toBeEmptyDOMElement() // the summary

  await user.click(button('Resume'))

  expect(where()).toBe('/network-agent/setup/install')
})
