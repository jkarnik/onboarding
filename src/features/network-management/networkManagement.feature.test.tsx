import { beforeEach, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { networkManagementFeature } from './networkManagement.feature'

beforeEach(() => localStorage.clear())

test('network management manifest exposes its routes and nav section', () => {
  expect(networkManagementFeature.id).toBe('network-management')
  // Between the Network Agent section (10) and the Integrate section (20).
  expect(networkManagementFeature.order).toBe(15)
  expect(networkManagementFeature.routes.map((r) => r.path)).toEqual([
    '/network-management/tagging-rules',
    '/network-management/sites',
  ])
  expect(networkManagementFeature.nav).toHaveLength(1)
  const section = networkManagementFeature.nav[0]
  expect(section.kind).toBe('section')
  if (section.kind === 'section') {
    expect(section.label).toBe('Network management')
    expect(section.links.map((l) => l.label)).toEqual(['Tagging rules', 'Sites & topology'])
    expect(section.links.map((l) => l.to)).toEqual([
      '/network-management/tagging-rules',
      '/network-management/sites',
    ])
  }
})

test('network management has no background ticker or Demo controls section yet', () => {
  // The topology job (phase 11b) adds both.
  expect(networkManagementFeature.background).toBeUndefined()
  expect(networkManagementFeature.demo).toBeUndefined()
})

// Renders the manifest's own routes, so each route's element is what the manifest says it is.
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        {networkManagementFeature.routes.map((r) => (
          <Route key={r.path} path={r.path} element={r.element} />
        ))}
      </Routes>
    </MemoryRouter>,
  )
}

test('/network-management/tagging-rules shows the tagging rules page', () => {
  renderAt('/network-management/tagging-rules')

  expect(screen.getByRole('heading', { level: 1, name: 'Tagging rules' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '+ Add rule' })).toBeInTheDocument()
})

test('/network-management/sites shows the sites placeholder until phase 11b', () => {
  renderAt('/network-management/sites')

  expect(screen.getByRole('heading', { level: 1, name: 'Sites & topology' })).toBeInTheDocument()
  expect(screen.getByText('Sites appear after the topology job runs.')).toBeInTheDocument()
})
