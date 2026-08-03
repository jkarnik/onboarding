import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { CatalogModal } from './CatalogModal'

test('renders all 3 panel headings', () => {
  render(<CatalogModal open onClose={() => {}} onSelect={() => {}} />)
  expect(screen.getByText('Direct Vendor Integrations')).toBeInTheDocument()
  expect(screen.getByText('Agent Based Integrations')).toBeInTheDocument()
  expect(screen.getByText('CloudFlow Logs')).toBeInTheDocument()
})

test('selecting a real integration fires onSelect with its type', async () => {
  const onSelect = vi.fn()
  render(<CatalogModal open onClose={() => {}} onSelect={onSelect} />)
  await userEvent.click(screen.getByRole('button', { name: /juniper mist/i }))
  expect(onSelect).toHaveBeenCalledWith('juniper-mist')
})

test('coming-soon vendor tiles are disabled', () => {
  render(<CatalogModal open onClose={() => {}} onSelect={() => {}} />)
  expect(screen.getByRole('button', { name: /fortinet/i })).toBeDisabled()
  expect(screen.getByRole('button', { name: /^arista/i })).toBeDisabled()
  expect(screen.getByRole('button', { name: /^aruba/i })).toBeDisabled()
  expect(screen.getByRole('button', { name: /palo alto/i })).toBeDisabled()
  expect(screen.getAllByText(/coming soon/i)).toHaveLength(4)
})

test('agent and cloudflow tiles are available', () => {
  render(<CatalogModal open onClose={() => {}} onSelect={() => {}} />)
  expect(screen.getByRole('button', { name: /snmp metrics/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /netflow logs/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /^syslogs/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /aws vpc flow logs/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /gcp vpc flow logs/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /azure vnet flow logs/i })).toBeEnabled()
})
