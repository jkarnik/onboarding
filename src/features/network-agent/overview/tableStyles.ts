import type { CSSProperties } from 'react'

// The look the Network Agent's tables of what is running share: the Overview's tables of machines
// and of collectors, and step 6's table of collectors. They take it from here, so they look alike
// and cannot drift apart. What differs from table to table, its columns, their widths and the width
// below which it scrolls, stays with the table. Their header row is HeaderRow, beside this file.

// The box a table stands in. A table wider than the page scrolls sideways inside the box, and the box
// has the border and rounded corners, which a table with collapsed borders can't have itself.
export const TABLE_BOX: CSSProperties = {
  overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The table, as wide as its box but never narrower than `minWidth`, below which the box scrolls
// rather than squeezing every cell. Its columns have fixed widths, which the table sets on its header
// cells and which add up to 100%, so the columns stay where they are when a word in a cell gets
// longer.
export function tableStyle(minWidth: number): CSSProperties {
  return {
    width: '100%', minWidth, tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: 13,
  }
}

// A header cell, in the grey of a label, on the shade of the second panel.
export const HEAD_CELL: CSSProperties = {
  padding: '6px 10px', textAlign: 'left', fontWeight: 600,
  color: 'var(--muted)', background: 'var(--panel-2)',
}

// A cell, with a line above it that divides it from the row before. The text starts at the top of
// the row's height, so the first lines of a row stand level when one cell, like the ranges of a
// collector that takes two, has more than one line.
export const CELL: CSSProperties = {
  padding: '8px 10px', textAlign: 'left', verticalAlign: 'top',
  borderTop: '1px solid var(--border)',
}

// A cell whose text stands in the middle of the row's height. It is for a table with a button in
// its rows, which is taller than the words, so that the words stay level with the button.
export const CELL_MIDDLE: CSSProperties = { ...CELL, verticalAlign: 'middle' }

// Words in the quiet grey: a dash for a figure there is none of, and the line that stands in place
// of a table with nothing to show.
export const MUTED: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// What stands in place of a table of collectors while the plan has no collector, in the MUTED look. The
// Overview's table and step 6's say the same words, so they take them from here. (The table of machines
// has a line of its own.)
export const NOTHING = 'No collectors yet: there are no devices to monitor.'
