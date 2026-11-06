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

// Counts line up on their right edge.
const numberStyle: CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' }

// A site entity ID is an identifier, not a name, so it is set apart in a monospace face and is never
// split across two lines. It has no spaces, but a browser may break a line after its hyphen, into
// "site-" and "str214".
const entityIdStyle: CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', whiteSpace: 'nowrap',
}

// A site with no name to show says so in amber: it is the one kind of row that asks something of the
// customer.
const noNameStyle: CSSProperties = { color: 'var(--amber)' }

// The badge after the words of a name that was suggested, so the customer knows to check it. A space
// comes before it, so the margin only adds to that gap.
const suggestedStyle: CSSProperties = {
  marginLeft: 4, padding: '0 6px', border: '1px solid var(--amber)', borderRadius: 999,
  color: 'var(--amber)', fontSize: 11,
}

// The name box and its two buttons sit side by side, and wrap when the window is narrow.
const editorStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 8 }

// TextField leaves 12px under its box. The negative margin takes them back, so the buttons line up
// with the box. The box may shrink to 120px, so an open editor does not widen the Site column and push
// the table past its list in a narrow window.
const boxStyle: CSSProperties = { flex: '1 1 180px', minWidth: 120, marginBottom: -12 }

// The site's name. A site with nothing to be named from shows its entity ID in place of a name.
function NameCell({ row }: { row: SiteRow }) {
  if (row.nameSource === 'entity-id') return <span style={entityIdStyle}>{row.name}</span>
  return <>{row.name}</>
}

// Where the name came from, in words. A name suggested from the tags' parts carries a badge. The badge
// follows the words after a space, so a narrow column can break the line there instead of holding the
// words and the badge on one line.
function NamedFromCell({ row }: { row: SiteRow }) {
  return (
    <>
      {row.nameSource === 'entity-id' ? <span style={noNameStyle}>{row.namedFrom}</span> : row.namedFrom}
      {row.nameSource === 'suggested' && <>{' '}<span style={suggestedStyle}>Suggested</span></>}
    </>
  )
}

// Takes the place of a name while the site is renamed. It opens with the text it is given, selected
// so typing replaces it. Enter saves and Escape cancels, as the two buttons do.
function NameEditor({
  initial, placeholder, onSave, onCancel,
}: { initial: string; placeholder?: string; onSave: (name: string) => void; onCancel: () => void }) {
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
        <TextField label="Site name" value={draft} placeholder={placeholder} onChange={setDraft} />
      </div>
      <Button type="submit">Save</Button>
      <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
    </form>
  )
}

// One site. Rename swaps its name for a box; Save keeps what was typed and Cancel drops it. A blank
// name takes the rename away, so the site goes back to the name its SD-WAN tags give it, or to its
// entity ID.
function SiteTableRow({ row }: { row: SiteRow }) {
  const [renaming, setRenaming] = useState(false)
  const renameCell = useRef<HTMLTableCellElement>(null)
  const wasRenaming = useRef(false)
  // An entity ID is not a name to start from: turning it into one would mean deleting it first. Its
  // box opens empty instead, and says what it is for.
  const showsEntityId = row.nameSource === 'entity-id'

  // The box has the focus while it is open. When it closes, the focus goes back to Rename. Sites
  // showing their entity ID come first, so a site that has just been named moves down the list. A
  // focus() that scrolls would take the list to it and away from where the person was, so this one
  // does not.
  useEffect(() => {
    if (wasRenaming.current && !renaming) {
      renameCell.current?.querySelector('button')?.focus({ preventScroll: true })
    }
    wasRenaming.current = renaming
  }, [renaming])

  const save = (text: string) => {
    const name = text.trim()
    // The name the site already shows is not a rename: saving it must not pin a name from the tags.
    if (name !== row.name) nmStore.update((s) => renameSite(s, row.id, name))
    setRenaming(false)
  }

  return (
    <tr>
      {/* A name of several words may wrap at its spaces and take two lines in a narrow window, so the
          table fits beside the notes rail. An entity ID is held to one line by entityIdStyle. */}
      <td style={cellStyle}>
        {renaming ? (
          <NameEditor
            initial={showsEntityId ? '' : row.name}
            placeholder={showsEntityId ? 'Name this site' : undefined}
            onSave={save}
            onCancel={() => setRenaming(false)}
          />
        ) : (
          <NameCell row={row} />
        )}
      </td>
      <td style={cellStyle}><NamedFromCell row={row} /></td>
      <td style={{ ...cellStyle, ...numberStyle }}>{row.devices.toLocaleString('en-US')}</td>
      <td style={cellStyle}>{row.sources}</td>
      <td style={cellStyle}>{row.lastUpdated}</td>
      <td ref={renameCell} style={{ ...cellStyle, textAlign: 'right' }}>
        {/* Hidden, not removed, while the box is open, so the column keeps its width. */}
        <span style={{ visibility: renaming ? 'hidden' : 'visible' }}>
          <Button variant="ghost" aria-label={`Rename ${row.name}`} onClick={() => setRenaming(true)}>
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
            <th style={headerStyle}>Site</th>
            <th style={headerStyle}>Named from</th>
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
