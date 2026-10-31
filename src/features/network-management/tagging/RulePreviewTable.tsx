import type { CSSProperties, ReactNode } from 'react'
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

// The preview is exactly this tall in every state (no pattern, a pattern to fix, results). A modal
// is centred on the screen, so a preview that changes height moves everything above it, the pattern
// field included, while someone types. 320 fits the summary line and a table box that scrolls.
const PREVIEW_HEIGHT = 320

// The outer element of every state; its explicit height is what holds the modal still.
function PreviewFrame({ children }: { children: ReactNode }) {
  return <div style={{ height: PREVIEW_HEIGHT, display: 'flex', flexDirection: 'column' }}>{children}</div>
}

// A message in place of the results, centred in a dashed box that fills the frame.
function PreviewMessage({ children }: { children: string }) {
  return (
    <PreviewFrame>
      <div style={{
        ...mutedStyle, flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
        textAlign: 'center', padding: 16, border: '1px dashed var(--border)', borderRadius: 'var(--radius)',
      }}>
        {children}
      </div>
    </PreviewFrame>
  )
}

// Runs a rule over the sample devices of its source and shows what each one would get. Devices are
// listed only while the pattern can create tags: with no named group, a match would add nothing.
// The summary names the devices with no match, in table order, so they show without scrolling.
export function RulePreviewTable({
  rule,
}: { rule: Pick<RegexRule, 'pattern' | 'valueMaps' | 'source'> }) {
  if (rule.pattern.trim() === '') return <PreviewMessage>Enter a pattern to preview matches.</PreviewMessage>
  if (patternProblem(rule.pattern) !== null) return <PreviewMessage>Fix the pattern to see matches.</PreviewMessage>

  const { rows, matched, total } = previewRegexRule(rule, SAMPLE_DEVICES)
  const unmatched = rows.filter(({ tags }) => tags === null).map(({ device }) => device.hostname)
  const counts = `Matches ${matched} of ${total} devices`
  return (
    <PreviewFrame>
      <div style={{ fontSize: 13, marginBottom: 8, flex: 'none' }}>
        {unmatched.length === 0 ? counts : `${counts} · No match: ${unmatched.join(', ')}`}
      </div>
      <div style={{
        flex: 1, minHeight: 0, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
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
    </PreviewFrame>
  )
}
