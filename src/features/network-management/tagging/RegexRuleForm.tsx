import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { SAMPLE_REGEX_PATTERN, SOURCE_FILTER_OPTIONS } from '../data/sampleData'
import { namedGroups, patternProblem } from '../logic/regexRules'
import type { NewRule, RegexRule, SourceFilter } from '../types'
import { RulePreviewTable } from './RulePreviewTable'

type ValueMaps = RegexRule['valueMaps']

// The codes mapped for one tag. Only a map's own entries count, so a tag named "constructor"
// starts with none.
const codesFor = (maps: ValueMaps, tag: string): Record<string, string> =>
  Object.prototype.hasOwnProperty.call(maps, tag) ? maps[tag] : {}

// Fresh copies of the maps for these tags, leaving out any tag with no codes. The form edits such
// copies, because the sample rules share their maps with the saved state.
function copyMapsFor(maps: ValueMaps, tags: string[]): ValueMaps {
  const copies = tags.map((tag): [string, Record<string, string>] => [tag, { ...codesFor(maps, tag) }])
  return Object.fromEntries(copies.filter(([, codes]) => Object.keys(codes).length > 0))
}

const withCode = (maps: ValueMaps, tag: string, code: string, value: string): ValueMaps => ({
  ...maps,
  [tag]: { ...codesFor(maps, tag), [code]: value },
})

const withoutCode = (maps: ValueMaps, tag: string, code: string): ValueMaps => ({
  ...maps,
  [tag]: Object.fromEntries(Object.entries(codesFor(maps, tag)).filter(([key]) => key !== code)),
})

const mutedStyle: CSSProperties = { color: 'var(--muted)', fontSize: 13 }
const sectionTitleStyle: CSSProperties = { fontSize: 14, margin: '0 0 4px' }
const linkStyle: CSSProperties = {
  color: 'var(--blue)', fontSize: 13, whiteSpace: 'nowrap', textDecoration: 'none',
}

const pillStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  border: '1px solid var(--border)',
  borderRadius: 999,
  background: 'var(--panel-2)',
  fontSize: 13,
  padding: '2px 4px 2px 10px',
}

const removeStyle: CSSProperties = {
  background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', padding: '0 6px',
}

// Tag, Code, Value and the button in one row, wrapping onto more rows when the modal is narrow.
const addRowStyle: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8, alignItems: 'end',
}

// Stays in view at the bottom of the modal's scrolling area, so Save is always in reach. The side
// margins reach over the modal's 16px padding to span its full width. The shadow fills the 16px of
// padding below the bar, which would otherwise show the rows scrolling past.
const actionsStyle: CSSProperties = {
  position: 'sticky',
  bottom: 0,
  margin: '16px -16px 0',
  padding: 16,
  background: 'var(--panel)',
  borderTop: '1px solid var(--border)',
  boxShadow: '0 16px 0 var(--panel)',
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
}

// The mapped codes for the pattern's tags, each removable, and a row to add one more.
function ReadableValues({
  groups, valueMaps, onChange,
}: { groups: string[]; valueMaps: ValueMaps; onChange: (maps: ValueMaps) => void }) {
  const [tag, setTag] = useState('')
  const [code, setCode] = useState('')
  const [value, setValue] = useState('')

  // Only the tags the pattern creates are listed, in the pattern's order.
  const rows = groups.flatMap((group) =>
    Object.entries(codesFor(valueMaps, group)).map(([key, readable]) => ({ tag: group, code: key, value: readable })),
  )
  // The tag picked in the add row, or the first one if the pattern no longer has it.
  const chosenTag = groups.includes(tag) ? tag : (groups[0] ?? '')
  const tagOptions = groups.map((group) => ({ value: group, label: group }))
  const canAdd = chosenTag !== '' && code.trim() !== '' && value.trim() !== ''

  // Codes are stored in uppercase, and a rule looks a hostname's code up that way too.
  const add = () => {
    onChange(withCode(valueMaps, chosenTag, code.trim().toUpperCase(), value.trim()))
    setCode('')
    setValue('')
  }

  return (
    <section style={{ marginBottom: 16 }}>
      <h3 style={sectionTitleStyle}>Readable values</h3>
      <p style={{ ...mutedStyle, margin: '0 0 8px' }}>
        Optional. Swap a short code from the hostname for a readable value, like SW → Switch.
      </p>
      {rows.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 12px', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {rows.map((row) => (
            <li key={`${row.tag}:${row.code}`} style={pillStyle}>
              <span>{`${row.tag} · ${row.code} → ${row.value}`}</span>
              <button
                type="button"
                aria-label={`Remove ${row.tag} ${row.code}`}
                onClick={() => onChange(withoutCode(valueMaps, row.tag, row.code))}
                style={removeStyle}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      {groups.length === 0 ? (
        <p style={{ ...mutedStyle, margin: 0 }}>Add a named group to the pattern to map its codes.</p>
      ) : (
        <div style={addRowStyle}>
          <Select label="Tag" value={chosenTag} onChange={setTag} options={tagOptions} />
          <TextField label="Code" value={code} onChange={setCode} placeholder="SW" />
          <TextField label="Value" value={value} onChange={setValue} placeholder="Switch" />
          <div style={{ marginBottom: 12 }}>
            <Button onClick={add} disabled={!canAdd}>Add value</Button>
          </div>
        </div>
      )}
    </section>
  )
}

export function RegexRuleForm({
  initial, onSave, onCancel,
}: { initial?: RegexRule; onSave: (rule: NewRule) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [source, setSource] = useState<SourceFilter>(initial?.source ?? 'all')
  const [pattern, setPattern] = useState(initial?.pattern ?? '')
  const [valueMaps, setValueMaps] = useState<ValueMaps>(() =>
    initial ? copyMapsFor(initial.valueMaps, namedGroups(initial.pattern)) : {},
  )

  const groups = namedGroups(pattern)
  const problem = patternProblem(pattern)
  const canSave = name.trim() !== '' && problem === null

  const chooseSource = (id: string) => {
    const option = SOURCE_FILTER_OPTIONS.find((candidate) => candidate.value === id)
    if (option) setSource(option.value)
  }

  // Builds a new rule, with only the maps of the tags the pattern still creates.
  const save = () => {
    if (!canSave) return
    onSave({
      kind: 'regex',
      name: name.trim(),
      source,
      pattern,
      valueMaps: copyMapsFor(valueMaps, groups),
    })
  }

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
        <TextField
          label="Rule name"
          value={name}
          onChange={setName}
          placeholder="e.g. Site and device type from hostnames"
        />
        <Select label="Apply to devices from" value={source} onChange={chooseSource} options={SOURCE_FILTER_OPTIONS} />
      </div>
      <div style={{
        display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 6,
      }}>
        <span style={mutedStyle}>{'A named group like (?<site>…) becomes a tag called "site".'}</span>
        <a href="/regex-hints.html" target="_blank" rel="noopener noreferrer" style={linkStyle}>
          Regex tagging hints ↗
        </a>
      </div>
      <TextField
        label="Pattern (regex)"
        value={pattern}
        onChange={setPattern}
        placeholder={SAMPLE_REGEX_PATTERN}
        error={pattern.trim() === '' ? undefined : (problem ?? undefined)}
      />
      <ReadableValues groups={groups} valueMaps={valueMaps} onChange={setValueMaps} />
      <section>
        <h3 style={sectionTitleStyle}>Preview</h3>
        <RulePreviewTable rule={{ pattern, valueMaps, source }} />
      </section>
      <div style={actionsStyle}>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button onClick={save} disabled={!canSave}>Save rule</Button>
      </div>
    </div>
  )
}
