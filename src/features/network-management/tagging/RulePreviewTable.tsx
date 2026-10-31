import type { CSSProperties } from 'react'
import { SAMPLE_DEVICES, SOURCES } from '../data/sampleData'
import { patternProblem, previewRegexRule } from '../logic/regexRules'
import type { RegexRule } from '../types'

const mutedStyle: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

const cellStyle: CSSProperties = {
  padding: '6px 10px', borderBottom: '1px solid var(--border)', textAlign: 'left', verticalAlign: 'top',
}

// The header stays in view while the rows scroll, so it needs a background of its own.
const headerStyle: CSSProperties = {
  ...cellStyle, position: 'sticky', top: 0, background: 'var(--panel-2)', color: 'var(--muted)', fontWeight: 600,
}

const chipStyle: CSSProperties = {
  border: '1px solid var(--border)',
  borderRadius: 999,
  background: 'var(--panel-2)',
  fontSize: 12,
  padding: '2px 8px',
  whiteSpace: 'nowrap',
}

// The tags a device would get as `key: value` chips. A device the pattern doesn't match gets
// "No match". One that matches with none of the named groups taking part gets "No tags".
function TagCell({ tags }: { tags: Record<string, string> | null }) {
  if (tags === null) return <span style={mutedStyle}>No match</span>
  const entries = Object.entries(tags)
  if (entries.length === 0) return <span style={mutedStyle}>No tags</span>
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {entries.map(([key, value]) => (
        <span key={key} style={chipStyle}>{`${key}: ${value}`}</span>
      ))}
    </div>
  )
}

// Runs a rule over the sample devices of its source and shows what each one would get. Devices are
// listed only while the pattern can create tags: with no named group, a match would add nothing.
export function RulePreviewTable({
  rule,
}: { rule: Pick<RegexRule, 'pattern' | 'valueMaps' | 'source'> }) {
  if (rule.pattern.trim() === '') return <div style={mutedStyle}>Enter a pattern to preview matches.</div>
  if (patternProblem(rule.pattern) !== null) return <div style={mutedStyle}>Fix the pattern to see matches.</div>

  const { rows, matched, total } = previewRegexRule(rule, SAMPLE_DEVICES)
  return (
    <div>
      <div style={{ fontSize: 13, marginBottom: 8 }}>{`Matches ${matched} of ${total} devices`}</div>
      <div style={{
        maxHeight: 280, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
      }}>
        <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
          <thead>
            <tr>
              <th style={headerStyle}>Hostname</th>
              <th style={headerStyle}>Source</th>
              <th style={headerStyle}>Tags</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ device, tags }) => (
              <tr key={device.hostname}>
                <td style={{ ...cellStyle, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                  {device.hostname}
                </td>
                <td style={cellStyle}>{SOURCES[device.source]}</td>
                <td style={cellStyle}><TagCell tags={tags} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
