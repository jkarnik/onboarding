import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from './data/networkAgentStore'
import { startSetup } from './logic/setup'
import { NetworkAgentDemoControls } from './NetworkAgentDemoControls'

beforeEach(() => localStorage.clear())

const connectButton = () => screen.getByRole('button', { name: 'Connect the agent now' })

test('connect the agent now is disabled before setup and connects during setup', async () => {
  const user = userEvent.setup()
  render(<NetworkAgentDemoControls />)
  expect(connectButton()).toBeDisabled()

  // Starting setup elsewhere in the app turns the button on.
  act(() => updateState(startSetup))
  expect(connectButton()).toBeEnabled()

  await user.click(connectButton())

  expect(getState().machines[0].name).toBe('nyc-netagent-01')
  // Nothing left to skip once the agent is connected.
  expect(connectButton()).toBeDisabled()
})

test('connect the agent now stays disabled once the demo is live', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  render(<NetworkAgentDemoControls />)

  expect(connectButton()).toBeDisabled()
})
