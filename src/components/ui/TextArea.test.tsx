import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { TextArea } from './TextArea'

beforeEach(() => localStorage.clear())

const MONOSPACE = 'ui-monospace, SFMono-Regular, Menlo, monospace'

// TextArea is controlled, so typing into it needs a parent that keeps the text.
function Typing({ onChange }: { onChange: (text: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <TextArea
      label="IP ranges and individual IPs"
      value={value}
      onChange={(next) => { setValue(next); onChange(next) }}
    />
  )
}

test('labels the box and reports typed text', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Typing onChange={onChange} />)

  const box = screen.getByLabelText('IP ranges and individual IPs')
  await user.type(box, '10.64.0.0/16{Enter}10.10.5.20')

  expect(box.tagName).toBe('TEXTAREA')
  expect(onChange).toHaveBeenLastCalledWith('10.64.0.0/16\n10.10.5.20')
  expect(box).toHaveValue('10.64.0.0/16\n10.10.5.20')
})

test('shows the hint, or the error instead of it', () => {
  const hint = 'One per line: a CIDR range, a single IP or a start-end range'
  const error = 'Line 4: banana'
  const { rerender } = render(<TextArea label="Never scan" value="" onChange={() => {}} hint={hint} />)

  expect(screen.getByText(hint)).toBeInTheDocument()
  expect(screen.queryByText(error)).not.toBeInTheDocument()

  rerender(<TextArea label="Never scan" value="" onChange={() => {}} hint={hint} error={error} />)

  expect(screen.getByText(error)).toBeInTheDocument()
  expect(screen.queryByText(hint)).not.toBeInTheDocument()
})

test('starts at five rows with spell-check off and takes a placeholder', () => {
  render(<TextArea label="Never scan" value="" onChange={() => {}} placeholder="10.10.1.1-10.10.1.200" />)

  const box = screen.getByPlaceholderText('10.10.1.1-10.10.1.200')
  expect(box).toHaveAttribute('rows', '5')
  expect(box).toHaveAttribute('spellcheck', 'false')
})

test('sets the row count, and uses a monospace face only when asked', () => {
  const { rerender } = render(<TextArea label="Ranges" value="" onChange={() => {}} rows={8} />)

  expect(screen.getByLabelText('Ranges')).toHaveAttribute('rows', '8')
  expect(screen.getByLabelText('Ranges')).not.toHaveStyle({ fontFamily: MONOSPACE })

  rerender(<TextArea label="Ranges" value="" onChange={() => {}} rows={8} monospace />)

  expect(screen.getByLabelText('Ranges')).toHaveStyle({ fontFamily: MONOSPACE })
})

test('shows its label unless asked to hide it', () => {
  render(<TextArea label="Never scan" value="" onChange={() => {}} />)

  expect(screen.getByText('Never scan')).toHaveStyle({ display: 'block' })
  expect(screen.getByText('Never scan')).not.toHaveStyle({ position: 'absolute' })
})

test('a hidden label is out of sight but still names the box', () => {
  render(<TextArea label="Never scan" value="" onChange={() => {}} hideLabel />)

  // A screen reader still finds the box by its label, and the lookups keep working.
  expect(screen.getByLabelText('Never scan').tagName).toBe('TEXTAREA')
  expect(screen.getByRole('textbox', { name: 'Never scan' })).toBeInTheDocument()

  // The words stay in the label but take up no room and show nothing.
  expect(screen.getByText('Never scan')).toHaveStyle({
    position: 'absolute', width: '1px', height: '1px', overflow: 'hidden',
    clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap',
  })
})

test('a hidden label stays inside its field', () => {
  render(<TextArea label="Never scan" value="" onChange={() => {}} hideLabel />)

  // The hidden words are placed with `position: absolute`. With nothing positioned around them they
  // are placed against the whole page, and a long page of them makes the page itself scroll. The label
  // that holds them is positioned, which keeps them inside it.
  const words = screen.getByText('Never scan')
  expect(words).toHaveStyle({ position: 'absolute' })
  expect(words.closest('label')).toHaveStyle({ position: 'relative' })
  // And the box is still found by that label.
  expect(screen.getByLabelText('Never scan').tagName).toBe('TEXTAREA')
})

test('sets monospace text at 14 px, and keeps the page size for a plain box', () => {
  const { rerender } = render(<TextArea label="Ranges" value="" onChange={() => {}} monospace />)

  // Left to inherit, a monospace box would render at the 16 px of the page, bigger than the 13-14 px
  // text around it.
  expect(screen.getByLabelText('Ranges')).toHaveStyle({ fontSize: '14px' })

  rerender(<TextArea label="Ranges" value="" onChange={() => {}} />)

  expect(screen.getByLabelText('Ranges')).not.toHaveStyle({ fontSize: '14px' })
})
