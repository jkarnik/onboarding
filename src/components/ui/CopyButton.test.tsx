import { afterEach, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CopyButton } from './CopyButton'

// userEvent.setup() puts a clipboard stub on navigator, and some tests below swap in their own.
// Each test ends by putting navigator back the way it started: jsdom has no clipboard.
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

function setClipboard(clipboard: unknown) {
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
}

afterEach(() => {
  vi.useRealTimers()
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard)
  else Reflect.deleteProperty(navigator, 'clipboard')
})

test('copies the text and confirms', async () => {
  const user = userEvent.setup()
  render(<CopyButton text="docker run hello" />)

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe('docker run hello')
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
})

test('does nothing without a clipboard API', async () => {
  setClipboard(undefined)
  render(<CopyButton text="docker run hello" />)

  expect(() => fireEvent.click(screen.getByRole('button', { name: 'Copy' }))).not.toThrow()
  await act(async () => {}) // let anything the click started finish

  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
  expect(screen.queryByText('Copied')).not.toBeInTheDocument()
})

test('stays quiet when the browser refuses the copy', async () => {
  const writeText = vi.fn().mockRejectedValue(new Error('denied'))
  setClipboard({ writeText })
  render(<CopyButton text="docker run hello" />)

  fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  await act(async () => {})

  expect(writeText).toHaveBeenCalledWith('docker run hello')
  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
})

// A page can ask to hear about the press (step 1 shows what comes next once the command was copied).
// It hears about it before the clipboard is written, and on every press.
test('tells the page about every press, before the clipboard is written', async () => {
  const order: string[] = []
  const writeText = vi.fn(async () => { order.push('clipboard') })
  setClipboard({ writeText })
  const onCopy = vi.fn(() => { order.push('press') })
  render(<CopyButton text="docker run hello" onCopy={onCopy} />)
  const press = () => act(async () => { fireEvent.click(screen.getByRole('button')) })

  await press()
  expect(order).toEqual(['press', 'clipboard'])

  await press()
  expect(onCopy).toHaveBeenCalledTimes(2)
})

// The press is what counts. A browser that says no, or has no clipboard, does not change that the
// customer pressed Copy, and the button still says nothing was copied.
test.each<[string, unknown]>([
  ['the browser refuses the copy', { writeText: vi.fn().mockRejectedValue(new Error('denied')) }],
  ['there is no clipboard API', undefined],
])('a press is told to the page even when %s', async (_case, clipboard) => {
  setClipboard(clipboard)
  const onCopy = vi.fn()
  render(<CopyButton text="docker run hello" onCopy={onCopy} />)

  fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  await act(async () => {})

  expect(onCopy).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
  expect(screen.queryByText('Copied')).not.toBeInTheDocument()
})

test('uses the label it is given until the copy is confirmed', async () => {
  setClipboard({ writeText: vi.fn().mockResolvedValue(undefined) })
  render(<CopyButton text="10.0.0.5:2055" label="Copy address" />)

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Copy address' }))
  })

  expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
})

test('goes back to its label two seconds after the last copy', async () => {
  // Only the timers the button uses are faked, so React's own scheduling still runs.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  setClipboard({ writeText: vi.fn().mockResolvedValue(undefined) })
  render(<CopyButton text="docker run hello" />)
  const copy = () => act(async () => { fireEvent.click(screen.getByRole('button')) })
  const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

  await copy()
  expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  pass(1500)
  await copy() // copying again starts the two seconds over
  pass(1500)
  expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  pass(500)
  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
})
