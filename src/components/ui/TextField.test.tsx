import { render, screen } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { TextField } from './TextField'

beforeEach(() => localStorage.clear())

test('shows its label above the box', () => {
  render(<TextField label="Cluster name" value="" onChange={() => {}} />)

  expect(screen.getByLabelText('Cluster name').tagName).toBe('INPUT')
  expect(screen.getByText('Cluster name')).toHaveStyle({ display: 'block' })
  expect(screen.getByText('Cluster name')).not.toHaveStyle({ position: 'absolute' })
})

test('a hidden label is out of sight but still names the box', () => {
  render(<TextField label="Cluster name" value="" onChange={() => {}} hideLabel />)

  // A screen reader still finds the box by its label, and the lookups keep working.
  expect(screen.getByLabelText('Cluster name').tagName).toBe('INPUT')
  expect(screen.getByRole('textbox', { name: 'Cluster name' })).toBeInTheDocument()

  // The words stay in the label but take up no room and show nothing.
  expect(screen.getByText('Cluster name')).toHaveStyle({
    position: 'absolute', width: '1px', height: '1px', overflow: 'hidden',
    clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap',
  })
})

test('a hidden label stays inside its field', () => {
  render(<TextField label="Cluster name" value="" onChange={() => {}} hideLabel />)

  // The label that holds the hidden words is positioned, so they are placed inside it and not against the page.
  expect(screen.getByText('Cluster name').closest('label')).toHaveStyle({ position: 'relative' })
})
