import { vi } from 'vitest'
import type { NavItem } from './types'

// A switch for the links that have a `useShown`, read the way a hook reads a store. It is made with
// vi.hoisted, because the factory below is hoisted above everything else in the file.
const gate = vi.hoisted(() => {
  let on = false
  const listeners = new Set<() => void>()
  return {
    get: () => on,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: (value: boolean) => {
      on = value
      listeners.forEach((listener) => listener())
    },
  }
})

// The real nav plus a few links of our own, so one file covers the real registry and extra paths.
// The factory is hoisted above the imports, so it holds plain objects only (no JSX). `end` keeps
// each link's own match off its setup pages, like the Network Agent Overview link. The two gated
// links are shown while the switch is on.
vi.mock('./registry', async (importOriginal) => {
  const registry = await importOriginal<typeof import('./registry')>()
  const { useSyncExternalStore } = await import('react')
  const useGate = () => useSyncExternalStore(gate.subscribe, gate.get)
  const extraNav: NavItem[] = [
    { kind: 'link', to: '/x', label: 'Top link', end: true, alsoActiveOn: ['/x/setup'] },
    { kind: 'link', to: '/plain', label: 'Plain link', end: true },
    { kind: 'link', to: '/gated', label: 'Gated link', end: true, useShown: useGate },
    {
      kind: 'section',
      label: 'Flow',
      links: [
        { to: '/x/home', label: 'Section link', end: true, alsoActiveOn: ['/x/setup'] },
        { to: '/x/gated', label: 'Gated section link', end: true, useShown: useGate },
      ],
    },
  ]
  return { ...registry, allNav: [...registry.allNav, ...extraNav] }
})
import { act, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { updateState } from '../features/network-agent/data/networkAgentStore'
import { applyLiveMonitor } from '../features/network-agent/logic/discovery'
import { setFlow } from '../features/network-agent/logic/monitor'
import { liveOver } from '../features/network-agent/logic/testStates'
import { AppNav } from './AppNav'

beforeEach(() => {
  localStorage.clear()
  gate.set(false)
})

test('renders section labels and links from the registry', () => {
  render(<MemoryRouter><AppNav /></MemoryRouter>)
  expect(screen.getByText('Network')).toBeInTheDocument()
  expect(screen.getByText('Integrate')).toBeInTheDocument()
  expect(screen.getByText('Juniper Mist')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Integrations' })).toBeInTheDocument()
})

const ACTIVE = { background: 'var(--panel-2)' }

function renderNavAt(path: string) {
  render(<MemoryRouter initialEntries={[path]}><AppNav /></MemoryRouter>)
}

test.each(['/x/setup/2', '/x/setup'])('highlights a link on its extra paths (%s)', (path) => {
  renderNavAt(path)

  expect(screen.getByRole('link', { name: 'Top link' })).toHaveStyle(ACTIVE)
  expect(screen.getByRole('link', { name: 'Section link' })).toHaveStyle(ACTIVE)
  // A link with no extra paths is unaffected.
  expect(screen.getByRole('link', { name: 'Plain link' })).not.toHaveStyle(ACTIVE)
})

// NavLink's own match, with no help from `alsoActiveOn`: `/x` is where Top link points, and its
// extra path `/x/setup` does not cover it. The links that point somewhere else stay dark.
test('lights a link on its own path', () => {
  renderNavAt('/x')

  expect(screen.getByRole('link', { name: 'Top link' })).toHaveStyle(ACTIVE)
  expect(screen.getByRole('link', { name: 'Plain link' })).not.toHaveStyle(ACTIVE)
  expect(screen.getByRole('link', { name: 'Section link' })).not.toHaveStyle(ACTIVE)
})

// `/x/setup-guide` starts with the same text as `/x/setup` but is a different page.
test.each(['/y', '/x/setup-guide'])('does not highlight a link off its extra paths (%s)', (path) => {
  renderNavAt(path)

  expect(screen.getByRole('link', { name: 'Top link' })).not.toHaveStyle(ACTIVE)
  expect(screen.getByRole('link', { name: 'Section link' })).not.toHaveStyle(ACTIVE)
})

test('keeps the Network Agent Overview link active during setup', () => {
  renderNavAt('/network-agent/setup/monitor')

  expect(screen.getByRole('link', { name: 'Overview' })).toHaveStyle(ACTIVE)
  expect(screen.getByRole('link', { name: 'Profiles' })).not.toHaveStyle(ACTIVE)
})

// A link with a `useShown` is in the nav while the hook says so, and the hook is called like any
// other, so it can read a store and the nav hears when the store changes.
test('a link with a useShown hook is in the nav only while the hook says so', () => {
  renderNavAt('/plain')
  expect(screen.queryByRole('link', { name: 'Gated link' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Gated section link' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Plain link' })).toBeInTheDocument()

  act(() => gate.set(true))
  expect(screen.getByRole('link', { name: 'Gated link' })).toHaveAttribute('href', '/gated')
  expect(screen.getByRole('link', { name: 'Gated section link' })).toHaveAttribute('href', '/x/gated')

  act(() => gate.set(false))
  expect(screen.queryByRole('link', { name: 'Gated link' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Gated section link' })).not.toBeInTheDocument()

  // Once more, so the order of the hooks is the same whichever way the nav has changed.
  act(() => gate.set(true))
  expect(screen.getByRole('link', { name: 'Gated link' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Section link' })).toBeInTheDocument()
})

test('a link that its hook shows is lit on its own page like any other', () => {
  gate.set(true)
  renderNavAt('/gated')

  expect(screen.getByRole('link', { name: 'Gated link' })).toHaveStyle(ACTIVE)
  expect(screen.getByRole('link', { name: 'Plain link' })).not.toHaveStyle(ACTIVE)
})

// The links of the Network Agent section, in the order the nav lists them.
function agentLinks(): Array<string | null> {
  const section = screen.getByText('Network Agent').parentElement
  if (section === null) throw new Error('The nav has no Network Agent section')
  return within(section).getAllByRole('link').map((link) => link.textContent)
}

test('the nav has Overview, Profiles, and Flow once flow is live', () => {
  renderNavAt('/network-agent')
  expect(agentLinks()).toEqual(['Overview', 'Profiles'])
  expect(screen.queryByRole('link', { name: 'Devices' })).not.toBeInTheDocument()

  // Monitoring starts with flow on: the link comes in, and it leads to the Flow page.
  act(() => updateState(() => liveOver()))
  expect(agentLinks()).toEqual(['Overview', 'Profiles', 'Flow'])
  expect(screen.getByRole('link', { name: 'Flow' })).toHaveAttribute('href', '/network-agent/flow')

  // Flow turned off in step 2 and saved: the link goes.
  act(() => updateState((s) => applyLiveMonitor(setFlow(s, false))))
  expect(agentLinks()).toEqual(['Overview', 'Profiles'])
})

test('the Flow link is lit on the Flow page, and Overview is not', () => {
  updateState(() => liveOver())
  renderNavAt('/network-agent/flow')

  expect(screen.getByRole('link', { name: 'Flow' })).toHaveStyle(ACTIVE)
  expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveStyle(ACTIVE)
  expect(screen.getByRole('link', { name: 'Profiles' })).not.toHaveStyle(ACTIVE)
})
