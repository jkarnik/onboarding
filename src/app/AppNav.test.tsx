import { vi } from 'vitest'
import type { NavItem } from './types'

// The real nav plus a few links of our own, so one file covers the real registry and extra paths.
// The factory is hoisted above the imports, so it holds plain objects only (no JSX). `end` keeps
// each link's own match off its setup pages, like the Network Agent Overview link.
vi.mock('./registry', async (importOriginal) => {
  const registry = await importOriginal<typeof import('./registry')>()
  const extraNav: NavItem[] = [
    { kind: 'link', to: '/x', label: 'Top link', end: true, alsoActiveOn: ['/x/setup'] },
    { kind: 'link', to: '/plain', label: 'Plain link', end: true },
    {
      kind: 'section',
      label: 'Flow',
      links: [{ to: '/x/home', label: 'Section link', end: true, alsoActiveOn: ['/x/setup'] }],
    },
  ]
  return { ...registry, allNav: [...registry.allNav, ...extraNav] }
})
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AppNav } from './AppNav'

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
  expect(screen.getByRole('link', { name: 'Devices' })).not.toHaveStyle(ACTIVE)
})
