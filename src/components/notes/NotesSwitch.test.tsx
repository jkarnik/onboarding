import { beforeEach, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getNotesOn } from './notesStore'
import { NotesSwitch } from './NotesSwitch'

beforeEach(() => localStorage.clear())

test('reads Notes: On and turns notes off', async () => {
  const user = userEvent.setup()
  render(<NotesSwitch />)

  expect(screen.getByRole('button', { name: 'Notes: On' })).toHaveAttribute('aria-pressed', 'true')

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))
  expect(screen.getByRole('button', { name: 'Notes: Off' })).toHaveAttribute('aria-pressed', 'false')
  expect(getNotesOn()).toBe(false)

  await user.click(screen.getByRole('button', { name: 'Notes: Off' }))
  expect(screen.getByRole('button', { name: 'Notes: On' })).toHaveAttribute('aria-pressed', 'true')
  expect(getNotesOn()).toBe(true)
})

test('keeps its label on one line, on or off', async () => {
  const user = userEvent.setup()
  render(<NotesSwitch />)

  // A header row that is short of room must not break "Notes: On" in two. jsdom does no layout, so
  // this reads the style that stops it.
  expect(screen.getByRole('button', { name: 'Notes: On' })).toHaveStyle({ whiteSpace: 'nowrap' })

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))
  expect(screen.getByRole('button', { name: 'Notes: Off' })).toHaveStyle({ whiteSpace: 'nowrap' })
})
