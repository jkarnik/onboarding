import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { CatalogModal } from './CatalogModal'
import { SD_WAN } from '../../network-management/logic/siteNaming'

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
  expect(screen.getByRole('button', { name: /^network agent/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /aws vpc flow logs/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /gcp vpc flow logs/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /azure vnet flow logs/i })).toBeEnabled()
})

test('groups tiles into the correct sections, in order', () => {
  const { container } = render(<CatalogModal open onClose={() => {}} onSelect={() => {}} />)

  const sections = container.querySelectorAll('section')
  expect(sections).toHaveLength(3)

  const expectedSections = [
    { heading: 'Direct Vendor Integrations', tiles: ['Juniper Mist', 'Cisco Meraki', 'Fortinet', 'Arista', 'Aruba', 'Palo Alto'] },
    { heading: 'Agent Based Integrations', tiles: ['Network Agent'] },
    { heading: 'CloudFlow Logs', tiles: ['AWS VPC Flow Logs', 'GCP VPC Flow Logs', 'Azure VNET Flow Logs'] },
  ]

  let totalTiles = 0
  sections.forEach((section, sectionIndex) => {
    const expected = expectedSections[sectionIndex]
    expect(within(section).getByRole('heading')).toHaveTextContent(expected.heading)

    const buttons = within(section).getAllByRole('button')
    expect(buttons).toHaveLength(expected.tiles.length)
    buttons.forEach((button, tileIndex) => {
      expect(button.textContent?.startsWith(expected.tiles[tileIndex])).toBe(true)
    })

    totalTiles += buttons.length
  })

  expect(totalTiles).toBe(10)
})

test('the agent panel has one Network Agent tile', async () => {
  const onSelect = vi.fn()
  const { container } = render(<CatalogModal open onClose={() => {}} onSelect={onSelect} />)

  const agentPanel = container.querySelectorAll('section')[1] as HTMLElement
  expect(within(agentPanel).getByRole('heading')).toHaveTextContent('Agent Based Integrations')
  const tiles = within(agentPanel).getAllByRole('button')
  expect(tiles).toHaveLength(1)
  expect(tiles[0]).toHaveTextContent('Network Agent')
  expect(tiles[0]).toHaveTextContent('SNMP polling, NetFlow and syslog from one agent')
  expect(tiles[0].querySelector('svg')).toBeInTheDocument()

  await userEvent.click(tiles[0])
  expect(onSelect).toHaveBeenCalledWith('network-agent')
})

test("the Aruba card writes SD-WAN with the non-breaking hyphen, so it doesn't break across lines", () => {
  render(<CatalogModal open onClose={() => {}} onSelect={() => {}} />)
  const aruba = screen.getByRole('button', { name: /^aruba/i })
  expect(aruba).toHaveTextContent(`Wired, wireless, and ${SD_WAN} access.`)
})
