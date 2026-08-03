import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { CatalogCard } from './CatalogCard'
import type { CatalogEntry } from '../types'

const vendorEntry: CatalogEntry = {
  type: 'juniper-mist', name: 'Juniper Mist', description: 'Wireless, wired, and WAN assurance.',
  available: true, panel: 'vendor', logo: '/logos/juniper-mist.svg',
}

const agentEntry: CatalogEntry = {
  type: 'syslogs', name: 'Syslogs', description: 'Collect syslog messages from devices.',
  available: true, panel: 'agent',
}

test('renders a vendor logo image when the entry has a logo', () => {
  render(<CatalogCard entry={vendorEntry} onSelect={() => {}} />)
  expect(screen.getByRole('img', { name: 'Juniper Mist' })).toBeInTheDocument()
})

test('renders a protocol icon (no img) when the entry has no logo', () => {
  render(<CatalogCard entry={agentEntry} onSelect={() => {}} />)
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
})

test('clicking an available card calls onSelect with its type', async () => {
  const onSelect = vi.fn()
  render(<CatalogCard entry={vendorEntry} onSelect={onSelect} />)
  await userEvent.click(screen.getByRole('button', { name: /juniper mist/i }))
  expect(onSelect).toHaveBeenCalledWith('juniper-mist')
})
