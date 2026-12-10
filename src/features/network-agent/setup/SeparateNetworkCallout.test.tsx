import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { discoveryView, skipDiscovery, startDiscovery } from '../logic/discovery'
import type { SeparateNetwork } from '../logic/discovery'
import { failMachine } from '../logic/failover'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { REPLACEMENT_TOKEN, startReplacement } from '../logic/recovery'
import { startSetup } from '../logic/setup'
import { running } from '../logic/testStates'
import { SeparateNetworkCallout } from './SeparateNetworkCallout'

beforeEach(() => localStorage.clear())

const MESSAGE =
  "10.200.0.0/16 didn't answer from nyc-netagent-01. It looks like a separate network. Install an agent inside it."
const RUN_THE_SAME = 'Run the same command on a machine inside that network. It joins this setup.'

// The entry discovery makes for the presenter's sample: a demo in setup with the sample in step 2,
// discovered to the end. The range that holds no device is its only entry.
function sampleNetwork(): SeparateNetwork {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  return discoveryView(getState()).separateNetworks[0]
}

test('says the range looks like a separate network', () => {
  render(<SeparateNetworkCallout network={sampleNetwork()} />)

  const note = screen.getByRole('note')
  expect(within(note).getByText(MESSAGE)).toBeInTheDocument()
  expect(within(note).getByText(RUN_THE_SAME)).toBeInTheDocument()
})

test('offers the same install command', async () => {
  const user = userEvent.setup()
  const { container } = render(<SeparateNetworkCallout network={sampleNetwork()} />)

  // Exactly the masked command, line breaks and indentation included, as in step 1.
  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  // The full token goes to the clipboard and stays off the screen.
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

test('offers the replacement\'s token once a replacement for a failed machine has started', async () => {
  const user = userEvent.setup()
  updateState(() => startReplacement(failMachine(running(), 'nyc-netagent-02'), 'nyc-netagent-02'))
  render(<SeparateNetworkCallout network={{ text: '10.200.0.0/16', message: MESSAGE }} />)

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(REPLACEMENT_TOKEN))
})

test('shows the message of the entry it is given', () => {
  // Another range, with its own words: the callout shows what discovery wrote, not a line of its own.
  const message = "172.16.5.0/24 didn't answer from nyc-netagent-01. It looks like a separate network."
  render(<SeparateNetworkCallout network={{ text: '172.16.5.0/24', message }} />)

  const note = screen.getByRole('note')
  expect(within(note).getByText(message)).toBeInTheDocument()
  expect(note).not.toHaveTextContent('10.200.0.0/16')
})

test('sets the note off with a 3px amber left border', () => {
  render(<SeparateNetworkCallout network={sampleNetwork()} />)

  expect(screen.getByRole('note')).toHaveStyle({ borderLeft: '3px solid var(--amber)' })
})

test('puts an amber "!" mark in front of the message, for the eye only', () => {
  render(<SeparateNetworkCallout network={sampleNetwork()} />)

  const note = screen.getByRole('note')
  const mark = within(note).getByText('!')
  expect(mark).toHaveStyle({ color: 'var(--amber)', fontWeight: 600 })
  // The message already says there is a problem, so a screen reader skips the mark.
  expect(mark).toHaveAttribute('aria-hidden', 'true')
  // In front of the message, not after it.
  const message = within(note).getByText(MESSAGE)
  expect(mark.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})
