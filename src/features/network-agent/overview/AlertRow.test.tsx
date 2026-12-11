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

test("puts a part under the row, outside the message column, with the row's whole width", () => {
  render(
    <AlertRow action={<button type="button">Fix it</button>} below={<pre>docker run --long-command</pre>}>
      Something needs a look.
    </AlertRow>,
  )

  const message = screen.getByText('Something needs a look.')
  const row = message.parentElement as HTMLElement
  const part = screen.getByText('docker run --long-command').parentElement as HTMLElement
  // Not in the message's column, where the action takes room from it, but a part of the row of its
  // own, after the action, with the row's whole width to take.
  expect(message.contains(part)).toBe(false)
  expect(part.parentElement).toBe(row)
  expect(part).toHaveStyle({ flexBasis: '100%' })
  expect(screen.getByRole('button', { name: 'Fix it' }).compareDocumentPosition(part))
    .toBe(Node.DOCUMENT_POSITION_FOLLOWING)
})

test('has no part under it when it is given none', () => {
  render(<AlertRow action={<button type="button">Fix it</button>}>Something needs a look.</AlertRow>)

  // The message is the column itself here, as it holds only text, so its parent is the row.
  const row = screen.getByText('Something needs a look.').parentElement as HTMLElement
  expect(row.children).toHaveLength(2)
})
