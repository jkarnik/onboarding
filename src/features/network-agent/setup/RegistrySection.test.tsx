import { beforeEach, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { REGISTRY_EXAMPLE } from '../data/sampleData'
import { setInstallRegion } from '../logic/install'
import { REGISTRY_NEEDED } from './InstallCommand'
import { StepInstall } from './StepInstall'

beforeEach(() => localStorage.clear())

const ADDRESS = 'artifactory.acme.com/netops-mirror'

// Step 1 in an advanced setup with region US, which is where the registry choice is.
function renderAdvanced() {
  updateState((s) => setInstallRegion({ ...s, mode: 'advanced' }, 'US'))
  return render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
}

test('the company registry lists the images to copy first, and the command uses it', async () => {
  renderAdvanced()
  await userEvent.click(screen.getByLabelText("Your company's registry"))
  expect(screen.getByText(REGISTRY_NEEDED)).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Registry address'), ADDRESS)
  expect(screen.getByText('Copy these 2 images, version 2.4.0, into your registry first')).toBeInTheDocument()
  expect(screen.getByText('Network Agent 2.4.0 · kTranslate 2.4.0')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Copy the list' })).toBeInTheDocument()
  expect(screen.getByText(/artifactory\.acme\.com\/netops-mirror\/network-agent:2\.4\.0/)).toBeInTheDocument()
  expect(screen.getByText('The version is fixed, so every machine runs exactly what your security team approved.')).toBeInTheDocument()
})

test('a simple setup has no registry choice', () => {
  updateState((s) => setInstallRegion(s, 'US'))
  render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
  expect(screen.queryByText("Where machines get the agent's images")).not.toBeInTheDocument()
})

test("New Relic's registry is checked by default, and has no address to type or images to copy", () => {
  renderAdvanced()
  expect(screen.getByText("Where machines get the agent's images")).toBeInTheDocument()
  expect(screen.getByLabelText("New Relic's registry")).toBeChecked()
  expect(screen.getByLabelText("Your company's registry")).not.toBeChecked()
  expect(screen.queryByLabelText('Registry address')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Copy the list' })).not.toBeInTheDocument()
  expect(screen.getByText(/newrelic\/network-agent:latest/)).toBeInTheDocument()
})

test('the choice and the address are saved, and the address stays when the choice goes back', async () => {
  renderAdvanced()
  await userEvent.click(screen.getByLabelText("Your company's registry"))
  expect(screen.getByLabelText('Registry address')).toHaveAttribute('placeholder', REGISTRY_EXAMPLE)
  await userEvent.type(screen.getByLabelText('Registry address'), ADDRESS)
  expect(getState().install.registry).toEqual({ source: 'company', address: ADDRESS })
  await userEvent.click(screen.getByLabelText("New Relic's registry"))
  expect(getState().install.registry).toEqual({ source: 'new-relic', address: ADDRESS })
  expect(screen.queryByLabelText('Registry address')).not.toBeInTheDocument()
  expect(screen.getByText(/newrelic\/network-agent:latest/)).toBeInTheDocument()
  await userEvent.click(screen.getByLabelText("Your company's registry"))
  expect(screen.getByLabelText('Registry address')).toHaveValue(ADDRESS)
})

test('with no address typed there are no images to list and no command to copy', async () => {
  renderAdvanced()
  await userEvent.click(screen.getByLabelText("Your company's registry"))
  expect(screen.queryByRole('button', { name: 'Copy the list' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument()
  expect(screen.queryByText(/Copy these 2 images/)).not.toBeInTheDocument()
  // Spaces alone are no address.
  await userEvent.type(screen.getByLabelText('Registry address'), '   ')
  expect(screen.getByText(REGISTRY_NEEDED)).toBeInTheDocument()
})

test('Copy the list puts the two images on the clipboard', async () => {
  const user = userEvent.setup()
  renderAdvanced()
  await user.click(screen.getByLabelText("Your company's registry"))
  await user.type(screen.getByLabelText('Registry address'), ADDRESS)
  await user.click(screen.getByRole('button', { name: 'Copy the list' }))
  expect(await navigator.clipboard.readText()).toBe('newrelic/network-agent:2.4.0\nnewrelic/ktranslate:2.4.0')
})
