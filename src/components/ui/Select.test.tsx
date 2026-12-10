import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { Select } from './Select'

const OPTIONS = [
  { value: '30', label: '30 s' },
  { value: '60', label: '60 s' },
  { value: '120', label: '120 s' },
]

test('labels the list, shows the value and reports the option picked', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Select label="Polling" value="60" onChange={onChange} options={OPTIONS} />)

  const list = screen.getByLabelText('Polling')
  expect(list.tagName).toBe('SELECT')
  expect(list).toHaveValue('60')
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['30 s', '60 s', '120 s'])

  await user.selectOptions(list, '120 s')

  expect(onChange).toHaveBeenCalledTimes(1)
  expect(onChange).toHaveBeenCalledWith('120')
})

test('is on unless it is turned off, and a list that is off cannot be changed', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  const { rerender } = render(<Select label="Polling" value="60" onChange={onChange} options={OPTIONS} />)
  expect(screen.getByLabelText('Polling')).toBeEnabled()

  rerender(<Select label="Polling" value="60" onChange={onChange} options={OPTIONS} disabled />)

  const list = screen.getByLabelText('Polling')
  expect(list).toBeDisabled() // the select element itself, not just its look
  await user.selectOptions(list, '120 s')
  expect(onChange).not.toHaveBeenCalled()
  expect(list).toHaveValue('60') // it still shows what it holds

  rerender(<Select label="Polling" value="60" onChange={onChange} options={OPTIONS} disabled={false} />)
  expect(screen.getByLabelText('Polling')).toBeEnabled()
})

// A list given less room than its value needs shows the value cut with an ellipsis, and its title says
// the whole of it. Without a title the list has none.
test('has the title it is given, and cuts a value that has no room with an ellipsis', () => {
  const { rerender } = render(
    <Select label="Polling" value="60" onChange={() => {}} options={OPTIONS} title="60 s, every minute" />,
  )

  expect(screen.getByLabelText('Polling')).toHaveAttribute('title', '60 s, every minute')
  expect(screen.getByLabelText('Polling')).toHaveStyle({ textOverflow: 'ellipsis' })

  rerender(<Select label="Polling" value="60" onChange={() => {}} options={OPTIONS} />)

  expect(screen.getByLabelText('Polling')).not.toHaveAttribute('title')
})

test('shows its label unless asked to hide it', () => {
  const { container } = render(<Select label="Polling" value="60" onChange={() => {}} options={OPTIONS} />)

  expect(screen.getByText('Polling')).toHaveStyle({ display: 'block' })
  expect(screen.getByText('Polling')).not.toHaveStyle({ position: 'absolute' })
  // A field in a form leaves room for the one under it.
  expect((container.firstChild as HTMLElement).style.marginBottom).toBe('12px')
})

test('a hidden label is out of sight but still names the list', () => {
  const { container } = render(
    <Select label="Polling interval for Ruckus ICX switches" value="60" onChange={() => {}} options={OPTIONS} hideLabel />,
  )

  // A screen reader still finds the list by its label, and the lookups keep working.
  expect(screen.getByLabelText('Polling interval for Ruckus ICX switches').tagName).toBe('SELECT')
  expect(screen.getByRole('combobox', { name: 'Polling interval for Ruckus ICX switches' })).toBeInTheDocument()

  // The words stay in the label but take up no room and show nothing.
  expect(screen.getByText('Polling interval for Ruckus ICX switches')).toHaveStyle({
    position: 'absolute', width: '1px', height: '1px', overflow: 'hidden',
    clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap',
  })
  // A list without a visible label sits in a row of a table or a toolbar: no room under it.
  expect((container.firstChild as HTMLElement).style.marginBottom).toBe('0px')
})

test('a hidden label stays inside its field', () => {
  render(
    <Select label="Polling interval for Ruckus ICX switches" value="60" onChange={() => {}} options={OPTIONS} hideLabel />,
  )

  // The hidden words are placed with `position: absolute`. With nothing positioned around them they
  // are placed against the whole page, and a long table of them makes the page itself scroll. The label
  // that holds them is positioned, which keeps them inside it.
  const words = screen.getByText('Polling interval for Ruckus ICX switches')
  expect(words).toHaveStyle({ position: 'absolute' })
  expect(words.closest('label')).toHaveStyle({ position: 'relative' })
  // And the list is still found by that label.
  expect(screen.getByLabelText('Polling interval for Ruckus ICX switches').tagName).toBe('SELECT')
})

test('is described by the words its ariaDescribedBy points at, and by none otherwise', () => {
  const { rerender } = render(
    <>
      <Select label="Polling" value="60" onChange={() => {}} options={OPTIONS} ariaDescribedBy="polling-note" />
      <p id="polling-note">Runs all the time.</p>
    </>,
  )
  expect(screen.getByLabelText('Polling')).toHaveAccessibleDescription('Runs all the time.')

  rerender(<Select label="Polling" value="60" onChange={() => {}} options={OPTIONS} />)
  const list = screen.getByLabelText('Polling')
  expect(list).not.toHaveAttribute('aria-describedby')
  expect(list).toHaveAccessibleDescription('')
})
