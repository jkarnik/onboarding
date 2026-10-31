import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { TextField } from '../../../components/ui/TextField'
import { nmStore } from '../data/networkManagementStore'
import { renameSite } from '../logic/topology'
import type { SiteRow } from '../logic/topology'

// The Rename button is taller than the text beside it, so a row's cells line up on their middle.
const cellStyle: CSSProperties = {
  padding: '6px 10px', borderBottom: '1px solid var(--border)', textAlign: 'left', verticalAlign: 'middle',
}

// The header stays in view while the rows scroll, so it needs a background of its own.
const headerStyle: CSSProperties = {
  ...cellStyle, position: 'sticky', top: 0, zIndex: 1, background: 'var(--panel-2)', color: 'var(--muted)',
  fontWeight: 600,
}

// A site name is one identifier, so a narrow window never breaks it across two lines.
const nameStyle: CSSProperties = { ...cellStyle, whiteSpace: 'nowrap' }

// Counts line up on their right edge.
const numberStyle: CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' }

// The note after a name the customer gave, to tell it from one the naming rule made.
const noteStyle: CSSProperties = { marginLeft: 8, color: 'var(--muted)', fontSize: 12 }

// The name box and its two buttons sit side by side, and wrap when the window is narrow.
const editorStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 8 }

// TextField leaves 12px under its box. The negative margin takes them back, so the buttons line up
// with the box.
const boxStyle: CSSProperties = { flex: '1 1 180px', minWidth: 160, marginBottom: -12 }

// The site's name: the customer's rename, else the name from the rule. A site no rule could name
// and nobody has renamed yet shows a note instead.
function NameCell({ row }: { row: SiteRow }) {
  if (row.name === null) return <span style={{ color: 'var(--amber)' }}>Needs a name</span>
  return (
    <>
      {row.name}
      {row.nameSource === 'you' && <span style={noteStyle}>Renamed</span>}
    </>
  )
}

// Takes the place of a name while the site is renamed. It opens with the name the site has,
// selected so typing replaces it. Enter saves and Escape cancels, as the two buttons do.
function NameEditor({
  initial, onSave, onCancel,
}: { initial: string; onSave: (name: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(initial)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const input = box.current?.querySelector('input')
    input?.focus()
    input?.select()
  }, [])

  return (
    <form
      style={editorStyle}
      onSubmit={(e) => {
        e.preventDefault()
        onSave(draft)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel()
      }}
    >
      <div ref={box} style={boxStyle}>
        <TextField label="Site name" value={draft} onChange={setDraft} />
      </div>
      <Button type="submit">Save</Button>
      <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
    </form>
  )
}

// One site. Rename swaps its name for a box; Save keeps what was typed and Cancel drops it. A blank
// name takes the rename away, so the site goes back to the name from the rule.
function SiteTableRow({ row }: { row: SiteRow }) {
  const [renaming, setRenaming] = useState(false)
  const renameCell = useRef<HTMLTableCellElement>(null)
  const wasRenaming = useRef(false)

  // The box has the focus while it is open. When it closes, the focus goes back to Rename. Sites that
  // need a name come first, so a site that has just been named moves down the list. A focus() that
  // scrolls would take the list to it and away from where the person was, so this one does not.
  useEffect(() => {
    if (wasRenaming.current && !renaming) {
      renameCell.current?.querySelector('button')?.focus({ preventScroll: true })
    }
    wasRenaming.current = renaming
  }, [renaming])

  const save = (text: string) => {
    const name = text.trim()
    // The name the site already shows is not a rename: saving it must not pin the rule's name.
    if (name !== (row.name ?? '')) nmStore.update((s) => renameSite(s, row.id, name))
    setRenaming(false)
  }

  return (
    <tr>
      <td style={nameStyle}>
        {renaming ? (
          <NameEditor initial={row.name ?? ''} onSave={save} onCancel={() => setRenaming(false)} />
        ) : (
          <NameCell row={row} />
        )}
      </td>
      <td style={{ ...cellStyle, ...numberStyle }}>{row.devices.toLocaleString('en-US')}</td>
      <td style={cellStyle}>{row.sources}</td>
      <td style={cellStyle}>{row.lastUpdated}</td>
      <td ref={renameCell} style={{ ...cellStyle, textAlign: 'right' }}>
        {/* Hidden, not removed, while the box is open, so the column keeps its width. */}
        <span style={{ visibility: renaming ? 'hidden' : 'visible' }}>
          <Button variant="ghost" aria-label={`Rename ${row.name ?? 'unnamed site'}`} onClick={() => setRenaming(true)}>
            Rename
          </Button>
        </span>
      </td>
    </tr>
  )
}

// The sites the topology job created. The list scrolls inside its own box, so the status strip
// above it stays in view however long the list is.
export function SitesTable({ rows }: { rows: SiteRow[] }) {
  return (
    <div
      role="region"
      aria-label="Sites list"
      tabIndex={0}
      style={{ maxHeight: 520, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}
    >
      <table
        aria-label="Sites"
        style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}
      >
        <thead>
          <tr>
            <th style={headerStyle}>Name</th>
            <th style={{ ...headerStyle, ...numberStyle }}>Devices</th>
            <th style={headerStyle}>Sources</th>
            <th style={headerStyle}>Last updated</th>
            {/* The column of Rename buttons has no heading. The cell keeps the header strip whole. */}
            <td style={headerStyle} />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => <SiteTableRow key={row.id} row={row} />)}
        </tbody>
      </table>
    </div>
  )
}
