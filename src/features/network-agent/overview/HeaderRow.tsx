import { HEAD_CELL } from './tableStyles'

// The header row of the Network Agent's tables of what is running: the Overview's tables of machines
// and of collectors, and step 6's table of what to provision. It is one row with a header cell for each
// column, in the look of a header cell (HEAD_CELL, in tableStyles.ts). Each table says its columns, the
// words of each header and the width it keeps, which the cell takes as it is, so the widths of a
// table's columns stay with the table.
export function HeaderRow({ columns }: { columns: ReadonlyArray<{ name: string; width: string }> }) {
  return (
    <tr>
      {columns.map(({ name, width }) => (
        <th key={name} scope="col" style={{ ...HEAD_CELL, width }}>{name}</th>
      ))}
    </tr>
  )
}
