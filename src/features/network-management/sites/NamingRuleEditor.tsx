import { useId, useState } from 'react'
import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { TextField } from '../../../components/ui/TextField'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { nmStore, useNetworkManagement } from '../data/networkManagementStore'
import {
  DEFAULT_NAMING_PATTERN,
  DEFAULT_NAMING_RULE,
  namingRuleProblem,
  namingSummary,
  previewNaming,
  siteNameFromHostname,
} from '../logic/siteNaming'
import type { NamingRule } from '../logic/siteNaming'
import { setNamingRule } from '../logic/topology'

type PartsRule = Extract<NamingRule, { mode: 'parts' }>

// The preview lists the first five sites, then the sites the default rule can't name, so a rule
// shows at once how it treats hostnames that don't fit it. The summary counts every site.
const FIRST_SITES = ACME_SITES.slice(0, 5)
const PREVIEW_SITES = [
  ...FIRST_SITES,
  ...ACME_SITES.filter(
    (site) =>
      !FIRST_SITES.includes(site) && siteNameFromHostname(DEFAULT_NAMING_RULE, site.hostnameExample) === null,
  ),
]

// What a mode starts with the first time the customer switches to it. The copy keeps the saved
// state from sharing an object with the default.
const startingRule = (mode: NamingRule['mode']): NamingRule =>
  mode === 'parts' ? { ...DEFAULT_NAMING_RULE } : { mode: 'regex', pattern: DEFAULT_NAMING_PATTERN }

const mutedStyle: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

const panelStyle: CSSProperties = {
  background: 'var(--panel)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius)',
  padding: '12px 16px',
  marginTop: 20,
}

// The folded editor is this one row: the heading, the summary and the button. The summary takes the
// room left over, which pushes the button to the right edge. The row wraps when the window is narrow.
const rowStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px' }

// The small boxes of the parts sentence look like the text fields, only narrower. A box turns red
// while the rule has a problem, like a text field with an error.
const boxStyle = (invalid: boolean, width: number): CSSProperties => ({
  width,
  padding: '6px 8px',
  background: 'var(--panel-2)',
  border: `1px solid ${invalid ? 'var(--red)' : 'var(--border)'}`,
  borderRadius: 'var(--radius)',
  color: 'var(--text)',
})

const cellStyle: CSSProperties = {
  padding: '6px 10px', borderBottom: '1px solid var(--border)', textAlign: 'left', verticalAlign: 'top',
}
const headerStyle: CSSProperties = {
  ...cellStyle, background: 'var(--panel-2)', color: 'var(--muted)', fontWeight: 600,
}
// Counts line up on their right edge, like the Devices column of the sites list.
const numberStyle: CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' }
const hostnameStyle: CSSProperties = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }
// The note after a name the customer gave, like the one in the sites list.
const noteStyle: CSSProperties = { marginLeft: 8, color: 'var(--muted)', fontSize: 12 }

const MODES: Array<{ mode: NamingRule['mode']; label: string }> = [
  { mode: 'parts', label: 'Hostname parts' },
  { mode: 'regex', label: 'Regex pattern' },
]

// The two ways to name a site.
function ModeRadios({
  mode, onSelect,
}: { mode: NamingRule['mode']; onSelect: (mode: NamingRule['mode']) => void }) {
  const group = useId()
  return (
    <div
      role="radiogroup"
      aria-label="Naming method"
      style={{ display: 'flex', flexWrap: 'wrap', gap: 20, marginBottom: 12 }}
    >
      {MODES.map((option) => (
        <label key={option.mode} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <input
            type="radio"
            name={group}
            checked={mode === option.mode}
            onChange={() => onSelect(option.mode)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  )
}

// A blank box is NaN, which namingRuleProblem reports like any other number that is no part number.
const toPartNumber = (text: string): number => (text.trim() === '' ? Number.NaN : Number(text))

// The parts rule as one sentence with its three boxes in it. `problem` is what keeps the rule from
// working, and it shows under the sentence.
function PartsSentence({
  rule, problem, onChange,
}: { rule: PartsRule; problem: string | null; onChange: (rule: PartsRule) => void }) {
  const problemId = useId()
  const invalid = problem !== null
  const describedBy = invalid ? problemId : undefined
  // The dark color scheme gives the number box's spinner the page's dark look, not a light one.
  const partBox = (label: string, part: number, change: (part: number) => PartsRule) => (
    <input
      type="number"
      min={1}
      step={1}
      aria-label={label}
      aria-invalid={invalid}
      aria-describedby={describedBy}
      value={Number.isNaN(part) ? '' : part}
      onChange={(e) => onChange(change(toPartNumber(e.target.value)))}
      style={{ ...boxStyle(invalid, 64), colorScheme: 'dark' }}
    />
  )

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <span>Name each site from its devices' hostnames: use parts</span>
        {partBox('From part', rule.from, (from) => ({ ...rule, from }))}
        <span>to</span>
        {partBox('To part', rule.to, (to) => ({ ...rule, to }))}
        <span>split on</span>
        <input
          type="text"
          aria-label="Separator"
          aria-invalid={invalid}
          aria-describedby={describedBy}
          value={rule.separator}
          onChange={(e) => onChange({ ...rule, separator: e.target.value })}
          style={boxStyle(invalid, 56)}
        />
      </div>
      {problem && (
        <small id={problemId} style={{ display: 'block', marginTop: 6, color: 'var(--red)' }}>{problem}</small>
      )}
    </div>
  )
}

// The site name in a preview row. A site the customer renamed shows that name and a muted note, in
// place of whatever the rule gives; any other site shows the rule's name, or asks for one.
function PreviewName({ ruleName, renamedTo }: { ruleName: string | null; renamedTo: string | undefined }) {
  if (renamedTo) {
    return (
      <>
        {renamedTo}
        <span style={noteStyle}>Renamed</span>
      </>
    )
  }
  return <>{ruleName ?? <span style={{ color: 'var(--amber)' }}>Needs a name</span>}</>
}

// What a rule does to the example hostnames: hostname, the site name it gives, the devices there.
// A renamed site shows its own name instead, as the sites list does. While the rule being typed
// has a problem the preview is paused: it keeps showing the rule the sites still use, dimmed.
function NamePreview({
  rule, renames, paused,
}: { rule: NamingRule; renames: Record<string, string>; paused: boolean }) {
  const { rows } = previewNaming(rule, PREVIEW_SITES)
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '0 12px', marginBottom: 6 }}>
        <h3 style={{ fontSize: 14, margin: 0 }}>Preview</h3>
        {paused && (
          <span style={{ ...mutedStyle, color: 'var(--amber)' }}>
            Paused until the rule is fixed. Sites keep the names from the last valid rule.
          </span>
        )}
      </div>
      <div style={{
        overflow: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)', opacity: paused ? 0.55 : 1,
      }}>
        <table
          aria-label="Site name preview"
          style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}
        >
          <thead>
            <tr>
              <th style={headerStyle}>Example hostname</th>
              <th style={headerStyle}>Site name</th>
              <th style={{ ...headerStyle, ...numberStyle }}>Devices</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.hostname}>
                <td style={{ ...cellStyle, ...hostnameStyle }}>{row.hostname}</td>
                <td style={cellStyle}>
                  {/* The rows come in the order of PREVIEW_SITES. */}
                  <PreviewName ruleName={row.name} renamedTo={renames[PREVIEW_SITES[i].id]} />
                </td>
                <td style={{ ...cellStyle, ...numberStyle }}>{row.devices.toLocaleString('en-US')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// What the summary counts. A renamed site has a name of its own, so the rule has nothing to do for
// it: it is neither named by the rule nor in need of a name, and is counted as renamed. The test is
// the one the sites list uses, so a blank rename left in a saved state counts as no rename.
function summaryCounts(rule: NamingRule, renames: Record<string, string>) {
  const ruled = ACME_SITES.filter((site) => !renames[site.id])
  const { named, unnamed } = previewNaming(rule, ruled)
  return { named, unnamed, renamed: ACME_SITES.length - ruled.length }
}

// How sites are named: by parts of the hostname or by a pattern, with a live preview. It starts
// folded to one row (the heading, the summary and a button), so the status strip and the sites list
// stay on screen together; the button opens the rest and then reads Done. The boxes edit a draft. A
// draft that works is saved at once, so the sites list follows every keystroke. One with a problem
// is not saved: its message shows, the preview pauses and the sites keep their names. Done throws
// such a draft away, back to the rule that is saved, so no message waits behind the fold. A draft
// that works is the saved rule already, and stays while the editor is folded.
export function NamingRuleEditor() {
  const { naming: saved, renames } = useNetworkManagement()
  const headingId = useId()
  const [open, setOpen] = useState(false)
  // `spare` holds the other mode's boxes, so switching back finds what was typed there.
  const [draft, setDraft] = useState<NamingRule>(saved)
  const [spare, setSpare] = useState<NamingRule>(() => startingRule(saved.mode === 'parts' ? 'regex' : 'parts'))
  const problem = namingRuleProblem(draft)

  const edit = (next: NamingRule) => {
    setDraft(next)
    if (namingRuleProblem(next) === null) nmStore.update((s) => setNamingRule(s, next))
  }
  const switchMode = (mode: NamingRule['mode']) => {
    if (mode === draft.mode) return
    setSpare(draft)
    edit(spare)
  }
  // Opens the editor, or folds it. Done on a draft with a problem throws the draft away first. The
  // spare boxes hold the mode the draft is not in. When the draft was in the other mode than the
  // saved rule, they start afresh in that mode, since the draft is not wanted back.
  const toggle = () => {
    if (open && problem !== null) {
      setDraft(saved)
      if (draft.mode !== saved.mode) setSpare(startingRule(draft.mode))
    }
    setOpen((wasOpen) => !wasOpen)
  }

  // The preview and the summary describe the saved rule: it is the draft whenever the draft works.
  // Both leave a renamed site to its own name: the preview shows it, the summary counts it apart.
  const { named, unnamed, renamed } = summaryCounts(saved, renames)

  return (
    <section aria-labelledby={headingId} style={panelStyle}>
      <div style={rowStyle}>
        <h2 id={headingId} style={{ margin: 0, fontSize: 16 }}>Site names</h2>
        <p style={{ margin: 0, flex: '1 1 auto', fontWeight: 600 }}>{namingSummary(named, unnamed, renamed)}</p>
        <Button variant="ghost" aria-expanded={open} onClick={toggle}>
          {open ? 'Done' : 'Edit naming rule'}
        </Button>
      </div>
      {open && (
        <div style={{ marginTop: 12 }}>
          <ModeRadios mode={draft.mode} onSelect={switchMode} />
          {draft.mode === 'parts' ? (
            <PartsSentence rule={draft} problem={problem} onChange={edit} />
          ) : (
            <TextField
              label="Pattern"
              value={draft.pattern}
              onChange={(pattern) => edit({ mode: 'regex', pattern })}
              placeholder={DEFAULT_NAMING_PATTERN}
              error={problem ?? undefined}
            />
          )}
          <NamePreview rule={saved} renames={renames} paused={problem !== null} />
        </div>
      )}
    </section>
  )
}
