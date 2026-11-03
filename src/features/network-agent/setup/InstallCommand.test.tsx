import { beforeEach, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { InstallCommand } from './InstallCommand'

beforeEach(() => localStorage.clear())

test('shows the masked command and keeps the token off the screen', () => {
  const { container } = render(<InstallCommand />)

  // Exactly the masked command, line breaks and indentation included.
  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

test('copy puts the full command on the clipboard', async () => {
  const user = userEvent.setup()
  const { container } = render(<InstallCommand />)

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  // The full token goes to the clipboard and stays off the screen.
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

test('sets the command in a box that scrolls sideways on a narrow screen', () => {
  const { container } = render(<InstallCommand />)

  expect(container.querySelector('pre')).toHaveStyle({
    background: 'var(--panel-2)', overflowX: 'auto',
  })
})

// A replacement machine joins with a token of its own (step 8), and its command looks the same.
test('a command that is given is the one Copy puts on the clipboard, behind the same masked box', async () => {
  const user = userEvent.setup()
  const other = installCommand('nrjt-acme-0123456789ab')
  const { container } = render(<InstallCommand command={other} />)

  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(other)
  expect(container).not.toHaveTextContent('0123456789ab')
})
