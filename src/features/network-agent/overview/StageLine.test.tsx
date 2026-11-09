import { beforeEach, expect, test } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { DraftStageLine } from '../logic/drafts'
import { StageLine } from './StageLine'

beforeEach(() => localStorage.clear())

const PR = 485
const OPENED = `Monitoring now with the draft · PR #${PR} opened to the New Relic profile repo`

// One line in the list it belongs to, as the review of new devices shows a model's lines.
function renderLine(line: DraftStageLine) {
  return render(<ol><StageLine line={line} pr={PR} /></ol>)
}

// The line's two parts: its mark and its words.
function parts() {
  const [mark, words] = Array.from(screen.getByRole('listitem').children) as HTMLElement[]
  return { mark, words }
}

test('a line has the mark of its stage, read out as what it means', () => {
  const cases = [
    { status: 'done', mark: '✓', name: 'Done', color: 'var(--green)' },
    { status: 'running', mark: '●', name: 'In progress', color: 'var(--blue)' },
    { status: 'pending', mark: '○', name: 'Not started', color: 'var(--muted)' },
  ] as const
  for (const { status, mark: shape, name, color } of cases) {
    const { unmount } = renderLine({ label: 'Pulling an SNMP walk', status })
    const { mark, words } = parts()
    expect(mark).toHaveTextContent(shape)
    expect(mark).toHaveAttribute('role', 'img')
    expect(mark).toHaveAccessibleName(name)
    expect(mark).toHaveStyle({ color })
    expect(words).toHaveTextContent(/^Pulling an SNMP walk$/)
    unmount()
  }
})

test('a line not started has muted words, and one under way or done does not', () => {
  const { unmount } = renderLine({ label: 'Drafting a profile', status: 'pending' })
  expect(parts().words).toHaveStyle({ color: 'var(--muted)' })
  unmount()

  renderLine({ label: 'Drafting a profile', status: 'running' })
  expect(parts().words).not.toHaveStyle({ color: 'var(--muted)' })
})

test('the PR link goes nowhere', () => {
  renderLine({ label: OPENED, status: 'done' })
  const before = window.location.href

  const link = screen.getByRole('link', { name: `PR #${PR}` })
  expect(link).toHaveAttribute('href', '#')
  expect(link).toHaveAttribute('title', 'The pull request in the New Relic profile repo')
  expect(parts().words).toContainElement(link)
  expect(parts().words.textContent).toBe(OPENED)

  // fireEvent gives back false when the click was cancelled, which is what keeps the browser from
  // following "#": the address keeps what it was.
  expect(fireEvent.click(link)).toBe(false)
  expect(window.location.href).toBe(before)
})

test('a line with no pull request in its words has no link', () => {
  renderLine({ label: 'Monitor with the draft and open a pull request to the New Relic profile repo', status: 'pending' })

  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})
