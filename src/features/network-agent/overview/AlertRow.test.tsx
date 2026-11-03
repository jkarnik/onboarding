import { expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import { AlertRow } from './AlertRow'

test('shows its message with the action beside it', () => {
  render(<AlertRow action={<button type="button">Fix it</button>}>Something needs a look.</AlertRow>)

  expect(screen.getByText('Something needs a look.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Fix it' })).toBeInTheDocument()
})

test('is just the message when it has no action', () => {
  render(<AlertRow>Something needs a look.</AlertRow>)

  expect(screen.getByText('Something needs a look.')).toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

test('holds more than one line of message, such as a sentence and what it means', () => {
  render(
    <AlertRow>
      <p>nyc-netagent-02 is at 94% planned load</p>
      <p>Polling half as often would bring it to about 52%.</p>
    </AlertRow>,
  )

  expect(screen.getByText('nyc-netagent-02 is at 94% planned load')).toBeInTheDocument()
  expect(screen.getByText('Polling half as often would bring it to about 52%.')).toBeInTheDocument()
})
