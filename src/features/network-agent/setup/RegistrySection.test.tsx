import { beforeEach, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { REGISTRY_EXAMPLE } from '../data/sampleData'
import { setupHistory } from '../logic/history'
import { setInstallRegion } from '../logic/install'
import { running } from '../logic/testStates'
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

// Step 1 stays open once the setup is live, and each save of the address is a version of the history, so
// the field keeps what is typed and saves it when it is left or Enter is pressed: one edit, one version.
// Before go live nothing is recorded, and it saves at each key, as the tests above have it.
function renderLive() {
  updateState(() => {
    const s = running()
    const registry = { source: 'company' as const, address: ADDRESS }
    return { ...s, mode: 'advanced', install: { ...s.install, region: 'US', registry } }
  })
  return render(
    <MemoryRouter>
      <StepInstall onBack={() => {}} onContinue={() => {}} />
    </MemoryRouter>,
  )
}

// The need is inside the label while the field is blank, so the name is matched by its start.
const addressField = () => screen.getByLabelText(/^Registry address/)
const whatsFrom = (from: number) => setupHistory(getState()).slice(from).map(({ what }) => what)

test('once live, an address typed a key at a time is saved once, when the field is left', async () => {
  const user = userEvent.setup()
  renderLive()
  const versions = setupHistory(getState()).length

  await user.clear(addressField())
  await user.type(addressField(), 'registry.acme.com/mirror')

  // The field shows what is typed, and nothing is saved yet.
  expect(addressField()).toHaveValue('registry.acme.com/mirror')
  expect(getState().install.registry.address).toBe(ADDRESS)
  expect(setupHistory(getState())).toHaveLength(versions)

  await user.tab()

  expect(getState().install.registry.address).toBe('registry.acme.com/mirror')
  expect(whatsFrom(versions)).toEqual(['Changed the registry address'])
  expect(screen.getByText(/registry\.acme\.com\/mirror\/network-agent:2\.4\.0/)).toBeInTheDocument()
})

test('once live, Enter saves the address, and leaving the field after it saves nothing more', async () => {
  const user = userEvent.setup()
  renderLive()
  const versions = setupHistory(getState()).length

  await user.type(addressField(), '-2{Enter}')
  expect(getState().install.registry.address).toBe(`${ADDRESS}-2`)
  await user.tab()

  expect(whatsFrom(versions)).toEqual(['Changed the registry address'])
})

test('once live, an address typed and put back as it was saves nothing', async () => {
  const user = userEvent.setup()
  renderLive()
  const { history } = getState()

  await user.type(addressField(), 'x{Backspace}')
  await user.tab()

  expect(getState().history).toBe(history)
})

// A live setup keeps an address, as the summary's Edit address has it: a blank one is not saved, and
// every command box would show the need for one instead of a command.
test('once live, a blank address is not saved: the field says why, and goes back when it is left', async () => {
  const user = userEvent.setup()
  renderLive()
  const { history } = getState()

  await user.clear(addressField())
  expect(screen.getByText("Enter your registry's address.")).toBeInTheDocument()
  await user.type(addressField(), '{Enter}')
  expect(addressField()).toHaveValue('')
  expect(getState().install.registry.address).toBe(ADDRESS)

  await user.tab()

  expect(addressField()).toHaveValue(ADDRESS)
  expect(screen.queryByText("Enter your registry's address.")).not.toBeInTheDocument()
  expect(getState().install.registry.address).toBe(ADDRESS)
  expect(getState().history).toBe(history)
  expect(screen.queryByText(REGISTRY_NEEDED)).not.toBeInTheDocument()
})

test('once live, spaces alone are no address either', async () => {
  const user = userEvent.setup()
  renderLive()

  await user.clear(addressField())
  await user.type(addressField(), '   ')
  await user.tab()

  expect(getState().install.registry.address).toBe(ADDRESS)
})

// The field does not refuse a blank before go live: the command follows the typing from the first key.
test('before go live, the field saves each key, a blank one too', async () => {
  const user = userEvent.setup()
  renderAdvanced()
  await user.click(screen.getByLabelText("Your company's registry"))
  await user.type(screen.getByLabelText('Registry address'), 'a')
  await user.clear(screen.getByLabelText('Registry address'))

  expect(getState().install.registry.address).toBe('')
  expect(screen.queryByText("Enter your registry's address.")).not.toBeInTheDocument()
})
