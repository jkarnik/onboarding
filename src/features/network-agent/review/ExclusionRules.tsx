import { useRef, useState } from 'react'
import type { CSSProperties, FormEvent, RefObject } from 'react'
import { Button } from '../../../components/ui/Button'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  EXCLUSION_RULE_KINDS, RULE_KIND_LABELS, addExclusionRule, exclusionRuleProblem, macVendorChoices,
  previewNewRule, removeExclusionRule, ruleLabel, rulePreviews,
} from '../logic/exclusions'
import { countOf, formatCount } from '../logic/targets'
import type { ExclusionRule, ExclusionRuleKind, NetworkAgentState } from '../types'

// The exclusion rules: the rules that take devices out of monitoring, each with the number of
// devices it removes, and a row to add another. Step 2 shows the card under Never scan and step 4
// shows it again, and both read and change the one saved list. Before a rule is added, the row says
// how many devices it would remove, or what is wrong with it. Which devices a rule removes is worked
// out by the logic; this card only shows it. The rules are saved with the demo. What is picked and
// typed in the add row is not, and is gone when the card leaves the screen. The card works from the
// keyboard: Enter in the box adds the rule, and after a rule is added or removed the focus goes to
// where the next step is, instead of being left on a button that is off or gone.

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

// What a rule says in place of a count until discovery is done. The devices found so far are only some
// of the devices there will be, so a count would still be growing. The line says when the rule works.
const APPLIES_AS_FOUND = 'Applies as devices are found'

// Whether the rules can be counted: discovery is done, so every device is found.
const discoveryDone = (s: NetworkAgentState) => s.discovery.status === 'done'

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
// Until discovery is done a rule that could be added says when it applies, like the rules in the list.
function previewLine(removes: number | null, problem: string | null, value: string, done: boolean) {
  if (removes !== null) return done ? `Removes ${countOf(removes, 'device')}` : APPLIES_AS_FOUND
  return value.trim() === '' ? null : problem
}

// One rule in the list: what it is and how many devices it removes, or that it applies as devices
// are found while there is no count yet, and the button that takes it away. The button is named for
// its rule, like "Remove Range 10.64.60.0/24", so a screen reader can tell the buttons apart. What
// taking the rule away does is up to the list.
function RuleRow({ rule, removes, done, onRemove }: {
  rule: ExclusionRule
  removes: number
  done: boolean
  onRemove: () => void
}) {
  const label = ruleLabel(rule)
  const says = done ? `removes ${countOf(removes, 'device')}` : APPLIES_AS_FOUND
  return (
    <li style={RULE}>
      <span style={RULE_TEXT}>{`${label} · ${says}`}</span>
      <Button type="button" variant="ghost" aria-label={`Remove ${label}`} onClick={onRemove}>
        Remove
      </Button>
    </li>
  )
}

// The rules in the order they were added. Each counts only the devices that no rule before it
// removes, so the counts add up to all the devices removed. With no rules there is no list.
// The "Remove" that is pressed leaves the screen with its rule, and the focus on it would drop to
// the page. So the focus moves first: to the "Remove" of the rule below, or else of the rule above,
// or else, as no rule is left, to the "Rule type" picker that starts the row for adding one. Each
// of these is on the screen already and stays, so the focus can be moved before the rule goes.
function RuleList({ kindField }: { kindField: RefObject<HTMLDivElement> }) {
  const state = useNetworkAgent()
  const previews = rulePreviews(state)
  const done = discoveryDone(state)
  const list = useRef<HTMLUListElement>(null)
  if (previews.length === 0) return null

  const remove = (index: number, id: string) => {
    const row = list.current?.children[index]
    const beside = row?.nextElementSibling ?? row?.previousElementSibling
    const next = beside?.querySelector('button') ?? kindField.current?.querySelector('select')
    next?.focus()
    updateState((s) => removeExclusionRule(s, id))
  }

  return (
    <ul ref={list} style={RULES}>
      {previews.map(({ rule, removes }, index) => (
        <RuleRow
          key={rule.id}
          rule={rule}
          removes={removes}
          done={done}
          onRemove={() => remove(index, rule.id)}
        />
      ))}
    </ul>
  )
}

// The row that adds a rule: the kind, then the value for that kind, then "Add rule", and under
// them a line that says what the rule would do. The kind and the value are held here. A new kind
// starts with no value, as the value of one kind means nothing to another. Adding a rule empties
// the value and keeps the kind, ready for the next rule of the same kind. The button is off while
// the rule has a problem, which includes a value not yet entered. The row is a form, so Enter in
// the box does what the button does when it is on, and nothing when it is off.
function AddRule({ kindField }: { kindField: RefObject<HTMLDivElement> }) {
  const state = useNetworkAgent()
  const [kind, setKind] = useState<ExclusionRuleKind>('range')
  const [value, setValue] = useState('')
  const valueField = useRef<HTMLDivElement>(null)

  // The number is null when the rule cannot be added, and only then is there a problem to name.
  const removes = previewNewRule(state, kind, value)
  const problem = removes === null ? exclusionRuleProblem(state, kind, value) : null

  const pickKind = (name: string) => {
    const picked = kindNamed(name)
    if (picked === undefined) return
    setKind(picked)
    setValue('')
  }
  // The submit of the row, from Enter or from the button. It is stopped, so the page is not loaded
  // again. A rule with a problem is left alone. When a rule is added the box is emptied and the
  // focus goes back to it, or to the vendor list, as the button that was pressed is off now.
  const add = (event: FormEvent) => {
    event.preventDefault()
    if (removes === null) return
    updateState((s) => addExclusionRule(s, kind, value))
    setValue('')
    valueField.current?.querySelector<HTMLElement>('input, select')?.focus()
  }

  return (
    <div>
      <form style={ADD_ROW} onSubmit={add}>
        <div ref={kindField} style={KIND_FIELD}>
          <Select label="Rule type" value={kind} onChange={pickKind} options={KIND_OPTIONS} />
        </div>
        <div ref={valueField} style={VALUE_FIELD}>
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
          <Button type="submit" variant="ghost" disabled={removes === null}>
            Add rule
          </Button>
        </div>
      </form>
      <p aria-live="polite" style={removes === null ? PROBLEM_LINE : LIVE_LINE}>
        {previewLine(removes, problem, value, discoveryDone(state))}
      </p>
    </div>
  )
}

// The card at the top of the Devices tab and under Never scan in step 2: the rules so far, each with
// the devices it removes, and the row to add one. The rules are read from the saved demo and changed
// there, so a rule added here is the one the table of devices goes by, and the one the other screen
// with this card lists. Only the add row holds anything of its own. The "Rule type" picker is
// reached by the list as well as the row, as that is where the focus goes when the last rule is
// removed, so the card keeps the way to it.
export function ExclusionRules() {
  const kindField = useRef<HTMLDivElement>(null)
  return (
    <section style={PANEL}>
      <h3 style={SUBHEADING}>Exclusion rules</h3>
      <p style={NOTE}>Rules also apply to future discoveries.</p>
      <RuleList kindField={kindField} />
      <AddRule kindField={kindField} />
    </section>
  )
}
