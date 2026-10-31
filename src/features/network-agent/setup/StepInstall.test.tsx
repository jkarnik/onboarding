import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NETWORK_AGENT_KEY, updateState } from '../data/networkAgentStore'
import { ACCOUNTS, JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { connectAgentNow } from '../logic/install'
import { startSetup } from '../logic/setup'
import { StepInstall } from './StepInstall'

beforeEach(() => localStorage.clear())

const WAITING = 'Waiting for the agent to connect…'
const SUMMARY = 'nyc-netagent-01 · 4 vCPU / 8 GB · Docker 26.1 · Connected'

function renderStep() {
  return render(<StepInstall onContinue={() => {}} />)
}

test('shows prerequisites, the preselected account and region, and the masked command', () => {
  const { container } = renderStep()

  expect(screen.getByRole('heading', { level: 2, name: 'Install the agent' })).toBeInTheDocument()
  expect(screen.getByText('Before you start')).toBeInTheDocument()
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'A machine that runs Docker',
    'Outbound HTTPS to New Relic',
    'Network reach to the devices you want to monitor',
  ])
  expect(screen.getByLabelText('Account')).toHaveValue(ACCOUNTS[0])
  expect(screen.getByLabelText('Data region')).toHaveValue('US')

  expect(screen.getByText('Run this command on the machine')).toBeInTheDocument()
  // Exactly the masked command, line breaks and indentation included.
  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
  expect(
    screen.getByText(
      'Registration token expires in 24 hours. Use the same command for every machine you add.',
    ),
  ).toBeInTheDocument()
  expect(
    screen.getByText("That's the only command. Everything after it happens here, with no config files."),
  ).toBeInTheDocument()
})

test('account and region can be changed, and the choice is not saved', async () => {
  const user = userEvent.setup()
  renderStep()

  await user.selectOptions(screen.getByLabelText('Account'), 'Acme Retail – Staging')
  await user.selectOptions(screen.getByLabelText('Data region'), 'EU')

  expect(screen.getByLabelText('Account')).toHaveValue('Acme Retail – Staging')
  expect(screen.getByLabelText('Data region')).toHaveValue('EU')
  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
})

test('waits for the agent, then shows the machine card', () => {
  updateState(startSetup)
  renderStep()

  expect(screen.getByRole('status')).toHaveTextContent(WAITING)
  expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument()

  act(() => updateState(connectAgentNow))

  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('shows the machine card straight away when the agent has already connected', () => {
  updateState(startSetup)
  updateState(connectAgentNow)
  renderStep()

  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
})

test('copy puts the full command on the clipboard', async () => {
  const user = userEvent.setup()
  const { container } = renderStep()

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  // The full token goes to the clipboard and stays off the screen.
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})
