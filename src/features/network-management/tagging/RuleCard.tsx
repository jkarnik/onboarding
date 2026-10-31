import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { SAMPLE_DEVICES, SOURCE_FILTER_OPTIONS } from '../data/sampleData'
import { customTagDevices, describeCustomTag } from '../logic/customTags'
import { namedGroups, previewRegexRule } from '../logic/regexRules'
import type { CustomTagRule, NmRule, RegexRule } from '../types'

const detailStyle: CSSProperties = { color: 'var(--muted)', fontSize: 13, marginTop: 6 }

const badgeStyle: CSSProperties = {
  border: '1px solid var(--border)',
  borderRadius: 999,
  background: 'var(--panel-2)',
  color: 'var(--muted)',
  fontSize: 11,
  padding: '2px 8px',
  whiteSpace: 'nowrap',
}

const codeStyle: CSSProperties = {
  display: 'block',
  marginTop: 10,
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: 13,
  wordBreak: 'break-all',
}

// The pattern, the tag names it creates, and how many of the sample devices it matches.
function RegexDetails({ rule }: { rule: RegexRule }) {
  const tags = namedGroups(rule.pattern)
  const { matched, total } = previewRegexRule(rule, SAMPLE_DEVICES)
  return (
    <>
      <code style={codeStyle}>{rule.pattern}</code>
      <div style={detailStyle}>{`Tags: ${tags.length > 0 ? tags.join(', ') : 'none'}`}</div>
      <div style={detailStyle}>{`Matches ${matched} of ${total} devices`}</div>
    </>
  )
}

// The one-line summary and, for a tag on devices (not metrics), how many sample devices get it.
function CustomTagDetails({ rule }: { rule: CustomTagRule }) {
  const count = rule.target.kind === 'devices' ? customTagDevices(rule, SAMPLE_DEVICES).length : null
  return (
    <>
      <div style={{ marginTop: 10, fontSize: 13 }}>{describeCustomTag(rule)}</div>
      {count !== null && (
        <div style={detailStyle}>{`Applies to ${count} ${count === 1 ? 'device' : 'devices'}`}</div>
      )}
    </>
  )
}

export function RuleCard({
  rule, onEdit, onDelete,
}: { rule: NmRule; onEdit: (rule: NmRule) => void; onDelete: (rule: NmRule) => void }) {
  const source = SOURCE_FILTER_OPTIONS.find((option) => option.value === rule.source)?.label ?? rule.source
  return (
    <div style={{
      background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 14,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, minWidth: 0 }}>
          <span style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{rule.name}</span>
          <span style={badgeStyle}>{rule.kind === 'regex' ? 'Regex rule' : 'Custom tag'}</span>
          <span style={{ color: 'var(--muted)', fontSize: 13 }}>{source}</span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
          <Button variant="ghost" onClick={() => onEdit(rule)} aria-label={`Edit ${rule.name}`}>Edit</Button>
          <Button variant="ghost" onClick={() => onDelete(rule)} aria-label={`Delete ${rule.name}`}>Delete</Button>
        </div>
      </div>
      {rule.kind === 'regex' ? <RegexDetails rule={rule} /> : <CustomTagDetails rule={rule} />}
    </div>
  )
}
