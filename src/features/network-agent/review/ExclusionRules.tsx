import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  EXCLUSION_RULE_KINDS, RULE_KIND_LABELS, addExclusionRule, exclusionRuleProblem, macVendorChoices,
  previewNewRule, removeExclusionRule, ruleLabel, rulePreviews,
} from '../logic/exclusions'
import { formatCount } from '../logic/targets'
import type { ExclusionRule, ExclusionRuleKind, NetworkAgentState } from '../types'

// Step 4's exclusion rules: the rules that take devices out of monitoring, each with the number of
// devices it removes, and a row to add another. Before a rule is added, the row says how many
// devices it would remove, or what is wrong with it. Which devices a rule removes is worked out by
// the logic; this card only shows it. The rules are saved with the demo. What is picked and typed
// in the add row is not, and is gone when the card leaves the screen.

const PANEL: CSSProperties = {
  margin: '0 0 20px', padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

const NOTE: CSSProperties = { margin: '0 0 12px', color: 'var(--muted)', fontSize: 13 }

// The rules, one to a line, with a line between them.
const RULES: CSSProperties = { listStyle: 'none', margin: '0 0 12px', padding: 0 }

const RULE: CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  padding: '6px 0', borderTop: '1px solid var(--border)',
}

// A long value wraps inside its own line, so the button beside it keeps its place.
const RULE_TEXT: CSSProperties = { minWidth: 0, overflowWrap: 'anywhere' }

// The add row: the kind, the value and the button side by side, wrapping on a narrow screen. The
// fields have a margin under them of their own, so the button has the same one to stand level
// with them.
const ADD_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 12,
}

const KIND_FIELD: CSSProperties = { flex: '0 1 200px' }

const VALUE_FIELD: CSSProperties = { flex: '1 1 260px' }

const ADD_BUTTON: CSSProperties = { marginBottom: 12 }

// The line under the add row keeps its height while it is empty, so the card does not jump when
// the first character is typed. It is drawn up into the margin under the fields, close to what it
// is about. A problem is in red.
const LIVE_LINE: CSSProperties = {
  margin: '-8px 0 0', minHeight: 20, lineHeight: '20px', fontSize: 13,
}

const PROBLEM_LINE: CSSProperties = { ...LIVE_LINE, color: 'var(--red)' }

// The kinds as the picker lists them, by the names the rules go by.
const KIND_OPTIONS = EXCLUSION_RULE_KINDS.map((kind) => ({
  value: kind, label: RULE_KIND_LABELS[kind],
}))

// A range and a hostname are typed, and show an example until they are. A vendor is chosen.
const EXAMPLES = { range: 'e.g. 10.64.60.0/24', hostname: 'e.g. _Printer' }

// A number of devices written out: "1 device", "5,030 devices".
const deviceCount = (n: number) => `${formatCount(n)} ${n === 1 ? 'device' : 'devices'}`

// The kind that a picker's value names, or undefined if it names none. A picker only gives back
// one of its own options, so this is a check for the types, not a filter.
const kindNamed = (value: string) => EXCLUSION_RULE_KINDS.find((kind) => kind === value)

// The vendors to choose from, after the line that asks for a choice. Each shows how many devices
// were found with it, whatever the rules in the list take.
function vendorOptions(s: NetworkAgentState) {
  return [
    { value: '', label: 'Choose a vendor' },
    ...macVendorChoices(s).map(({ vendor, devices }) => ({
      value: vendor, label: `${vendor} (${formatCount(devices)})`,
    })),
  ]
}

// What the line under the add row says: how many devices the rule would remove, or what is wrong
// with it. A box with nothing in it is not wrong yet, so the line waits for something to be typed.
function previewLine(removes: number | null, problem: string | null, value: string) {
  if (removes !== null) return `Removes ${deviceCount(removes)}`
  return value.trim() === '' ? null : problem
}

// One rule in the list: what it is and how many devices it removes, and the button that takes it
// away. The button is named for its rule, like "Remove Range 10.64.60.0/24", so a screen reader
// can tell the buttons apart.
function RuleRow({ rule, removes }: { rule: ExclusionRule; removes: number }) {
  const label = ruleLabel(rule)
  return (
    <li style={RULE}>
      <span style={RULE_TEXT}>{`${label} · removes ${deviceCount(removes)}`}</span>
      <Button
        type="button"
        variant="ghost"
        aria-label={`Remove ${label}`}
        onClick={() => updateState((s) => removeExclusionRule(s, rule.id))}
      >
        Remove
      </Button>
    </li>
  )
}

// The rules in the order they were added. Each counts only the devices that no rule before it
// removes, so the counts add up to all the devices removed. With no rules there is no list.
function RuleList() {
  const previews = rulePreviews(useNetworkAgent())
  if (previews.length === 0) return null
  return (
    <ul style={RULES}>
      {previews.map(({ rule, removes }) => (
        <RuleRow key={rule.id} rule={rule} removes={removes} />
      ))}
    </ul>
  )
}

// The row that adds a rule: the kind, then the value for that kind, then "Add rule", and under
// them a line that says what the rule would do. The kind and the value are held here. A new kind
// starts with no value, as the value of one kind means nothing to another. Adding a rule empties
// the value and keeps the kind, ready for the next rule of the same kind. The button is off while
// the rule has a problem, which includes a value not yet entered.
function AddRule() {
  const state = useNetworkAgent()
  const [kind, setKind] = useState<ExclusionRuleKind>('range')
  const [value, setValue] = useState('')

  // The number is null when the rule cannot be added, and only then is there a problem to name.
  const removes = previewNewRule(state, kind, value)
  const problem = removes === null ? exclusionRuleProblem(state, kind, value) : null

  const pickKind = (name: string) => {
    const picked = kindNamed(name)
    if (picked === undefined) return
    setKind(picked)
    setValue('')
  }
  const add = () => {
    updateState((s) => addExclusionRule(s, kind, value))
    setValue('')
  }

  return (
    <div>
      <div style={ADD_ROW}>
        <div style={KIND_FIELD}>
          <Select label="Rule type" value={kind} onChange={pickKind} options={KIND_OPTIONS} />
        </div>
        <div style={VALUE_FIELD}>
          {kind === 'mac-vendor' ? (
            <Select
              label={RULE_KIND_LABELS[kind]}
              value={value}
              onChange={setValue}
              options={vendorOptions(state)}
            />
          ) : (
            <TextField
              label={RULE_KIND_LABELS[kind]}
              value={value}
              onChange={setValue}
              placeholder={EXAMPLES[kind]}
            />
          )}
        </div>
        <div style={ADD_BUTTON}>
          <Button type="button" variant="ghost" disabled={removes === null} onClick={add}>
            Add rule
          </Button>
        </div>
      </div>
      <p aria-live="polite" style={removes === null ? PROBLEM_LINE : LIVE_LINE}>
        {previewLine(removes, problem, value)}
      </p>
    </div>
  )
}

// The card at the top of the Devices tab: the rules so far, each with the devices it removes, and
// the row to add one. The rules are read from the saved demo and changed there, so a rule added
// here is the one the table of devices goes by. Only the add row holds anything of its own.
export function ExclusionRules() {
  return (
    <section style={PANEL}>
      <h3 style={SUBHEADING}>Exclusion rules</h3>
      <p style={NOTE}>Rules also apply to future discoveries.</p>
      <RuleList />
      <AddRule />
    </section>
  )
}
