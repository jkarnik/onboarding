import { expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import { HeaderRow } from './HeaderRow'

// The header row the Network Agent's tables of what is running share: the Overview's tables of machines
// and of collectors, and step 6's table of what to provision. The tables have tests of their own for the
// columns they give it, so these are for the row alone, in a table of its own because a row stands in one.
const COLUMNS = [
  { name: 'Collector', width: '60%' },
  { name: 'Devices', width: '40%' },
]

function renderRow() {
  return render(
    <table>
      <thead>
        <HeaderRow columns={COLUMNS} />
      </thead>
    </table>,
  )
}

test('is one row with a column header for each column, in the order given', () => {
  renderRow()

  expect(screen.getAllByRole('row')).toHaveLength(1)
  const headers = screen.getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual(['Collector', 'Devices'])
  for (const header of headers) expect(header).toHaveAttribute('scope', 'col')
})

test('each header keeps the width of its column, in the grey of a label', () => {
  renderRow()

  expect(screen.getByRole('columnheader', { name: 'Collector' })).toHaveStyle({ width: '60%' })
  expect(screen.getByRole('columnheader', { name: 'Devices' })).toHaveStyle({ width: '40%' })
  for (const header of screen.getAllByRole('columnheader')) {
    expect(header).toHaveStyle({ color: 'var(--muted)', fontWeight: 600 })
  }
})
