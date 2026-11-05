import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, FormEvent, RefObject } from 'react'
import { Button } from '../../../components/ui/Button'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { MAC_VENDORS } from '../logic/devices'
import {
  EXCLUSION_RULE_KINDS, RULE_KIND_LABELS, addExclusionRule, exclusionRuleProblem, macVendorChoices,
  previewNewRule, removeExclusionRule, replaceExclusionRule, ruleLabel, rulePreviews,
} from '../logic/exclusions'
import { countOf, formatCount } from '../logic/targets'
import type { ExclusionRule, ExclusionRuleKind, NetworkAgentState } from '../types'

// The exclusion rules: the rules that take devices out of monitoring, each with the number of
// devices it removes, and a row to add another. Step 2 shows the card under Never scan and step 4
// shows it again, and both read and change the one saved list. Before a rule is added, the row says
// how many devices it would remove, or what is wrong with it. Each rule has an Edit that turns its
// line into the fields of the add row, filled in with the rule, and Save and Cancel. Which devices a
// rule removes is worked out by the logic; this card only shows it. The rules are saved with the
// demo. What is picked and typed in the add row or in a form being edited is not, and is gone when
// the card leaves the screen or the form closes. The card works from the keyboard: Enter in the box
// adds the rule or saves the edit, and after a rule is added, removed, saved or left unsaved the
// focus goes to where the next step is, instead of being left on a button that is off or gone.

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

// The two buttons of a line side by side, which keep their size beside a long rule.
const ACTIONS: CSSProperties = { display: 'flex', gap: 8, flexShrink: 0 }

// The line of a rule being edited: its form, under the same line between the rules.
const EDITING: CSSProperties = { padding: '6px 0', borderTop: '1px solid var(--border)' }

// The add row: the kind, the value and the button side by side, wrapping on a narrow screen. The
// fields have a margin under them of their own, so the button has the same one to stand level
// with them.
const ADD_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 12,
}

const KIND_FIELD: CSSProperties = { flex: '0 1 200px' }

const VALUE_FIELD: CSSProperties = { flex: '1 1 260px' }

const ADD_BUTTON: CSSProperties = { marginBottom: 12 }

// Save and Cancel stand where the one button of the add row does.
const EDIT_BUTTONS: CSSProperties = { ...ADD_BUTTON, display: 'flex', gap: 8 }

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

// Every vendor a discovery can find, as the owner of its MAC address block, each once and in
// alphabetical order like the vendors found. A rule can name any of them before discovery has found
// the devices to count.
const KNOWN_VENDORS = [...new Set(Object.values(MAC_VENDORS))].sort((a, b) =>
  a.localeCompare(b, 'en'),
)

// The vendors to choose from, after the line that asks for a choice. Once discovery is done each
// shows how many devices were found with it, whatever the rules in the list take. Until then the
// devices found are only some of the devices there will be, and none at all before discovery starts,
// so the list is every vendor a discovery can find, with no counts. The vendor in the box stays in
// the list whatever the list is now, as a vendor with no device found is not in the counted one, so
// the box never shows a choice that is not there.
function vendorOptions(s: NetworkAgentState, chosen: string) {
  const vendors = discoveryDone(s)
    ? macVendorChoices(s).map(({ vendor, devices }) => ({
        value: vendor, label: `${vendor} (${formatCount(devices)})`,
      }))
    : KNOWN_VENDORS.map((vendor) => ({ value: vendor, label: vendor }))
  const options = [{ value: '', label: 'Choose a vendor' }, ...vendors]
  const listed = options.some(({ value }) => value === chosen)
  return listed ? options : [...options, { value: chosen, label: chosen }]
}

// The button of a line that does `action`, "Edit" or "Remove". The buttons are named for their rule,
// like "Remove Range 10.64.60.0/24", so they are found by the word their name starts with.
function buttonNamed(line: Element | null | undefined, action: string) {
  return line?.querySelector<HTMLButtonElement>(`button[aria-label^="${action} "]`) ?? null
}

// What is picked and typed in the fields of a rule, for the row that adds one and the form that edits
// one. A new kind starts with no value, as the value of one kind means nothing to another.
function useDraft(start: Pick<ExclusionRule, 'kind' | 'value'>) {
  const [kind, setKind] = useState(start.kind)
  const [value, setValue] = useState(start.value)
  const pickKind = (name: string) => {
    const picked = kindNamed(name)
    if (picked === undefined) return
    setKind(picked)
    setValue('')
  }
  return { kind, value, setValue, pickKind }
}

// What the line under the add row says: how many devices the rule would remove, or what is wrong
// with it. A box with nothing in it is not wrong yet, so the line waits for something to be typed.
// Until discovery is done a rule that could be added says when it applies, like the rules in the list.
function previewLine(removes: number | null, problem: string | null, value: string, done: boolean) {
  if (removes !== null) return done ? `Removes ${countOf(removes, 'device')}` : APPLIES_AS_FOUND
  return value.trim() === '' ? null : problem
}

// The two fields of a rule, for the row that adds one and the form that edits one: the kind, then the
// value for that kind, which is chosen from a list of vendors for a MAC vendor and typed for the
// others. The wrappers are for the refs that the focus is moved by.
function RuleFields({ kind, value, onKind, onValue, kindField, valueField }: {
  kind: ExclusionRuleKind
  value: string
  onKind: (name: string) => void
  onValue: (value: string) => void
  kindField?: RefObject<HTMLDivElement>
  valueField: RefObject<HTMLDivElement>
}) {
  const state = useNetworkAgent()
  return (
    <>
      <div ref={kindField} style={KIND_FIELD}>
        <Select label="Rule type" value={kind} onChange={onKind} options={KIND_OPTIONS} />
      </div>
      <div ref={valueField} style={VALUE_FIELD}>
        {kind === 'mac-vendor' ? (
          <Select
            label={RULE_KIND_LABELS[kind]}
            value={value}
            onChange={onValue}
            options={vendorOptions(state, value)}
          />
        ) : (
          <TextField
            label={RULE_KIND_LABELS[kind]}
            value={value}
            onChange={onValue}
            placeholder={EXAMPLES[kind]}
          />
        )}
      </div>
    </>
  )
}

// The form that takes the place of a rule's line while it is edited: the fields of the add row, filled
// in with the rule, then Save and Cancel, and under them what is wrong with the rule, if anything.
// The focus goes to the value when the form opens, as the Edit that was pressed is gone. Save is off
// while the rule has a problem. A rule is not the same rule as itself, so it can be saved as it is.
// As in the add row, the problem waits for something to be typed. What is typed is held here, and is
// gone when the form closes, saved or not. The form closes by `onClose`, so the line can come back.
// The form is named for its rule, like "Edit Range 10.64.60.0/24". Enter in the box does what Save
// does when it is on, and nothing when it is off.
function EditRule({ rule, onClose }: { rule: ExclusionRule; onClose: () => void }) {
  const state = useNetworkAgent()
  const { kind, value, setValue, pickKind } = useDraft(rule)
  const valueField = useRef<HTMLDivElement>(null)
  useEffect(() => {
    valueField.current?.querySelector<HTMLElement>('input, select')?.focus()
  }, [])

  const problem = exclusionRuleProblem(state, kind, value, rule.id)
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (problem !== null) return
    updateState((s) => replaceExclusionRule(s, rule.id, kind, value))
    onClose()
  }

  return (
    <form aria-label={`Edit ${ruleLabel(rule)}`} onSubmit={save}>
      <div style={ADD_ROW}>
        <RuleFields
          kind={kind}
          value={value}
          onKind={pickKind}
          onValue={setValue}
          valueField={valueField}
        />
        <div style={EDIT_BUTTONS}>
          <Button type="submit" variant="ghost" disabled={problem !== null}>
            Save
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
      <p aria-live="polite" style={PROBLEM_LINE}>
        {value.trim() === '' ? null : problem}
      </p>
    </form>
  )
}

// One rule in the list: what it is and how many devices it removes, or that it applies as devices
// are found while there is no count yet, and the buttons that edit it and take it away. The buttons
// are named for their rule, like "Remove Range 10.64.60.0/24", so a screen reader can tell them
// apart. What taking the rule away does is up to the list. While the rule is edited its line is the
// form for that. When the form closes the line comes back with a new "Edit", and the focus goes to
// it, as the button that opened the form is not there to keep it.
function RuleRow({ rule, removes, done, editing, onEdit, onClose, onRemove }: {
  rule: ExclusionRule
  removes: number
  done: boolean
  editing: boolean
  onEdit: () => void
  onClose: () => void
  onRemove: () => void
}) {
  const line = useRef<HTMLLIElement>(null)
  const closing = useRef(false)
  useEffect(() => {
    if (editing || !closing.current) return
    closing.current = false
    buttonNamed(line.current, 'Edit')?.focus()
  }, [editing])

  if (editing) {
    const close = () => {
      closing.current = true
      onClose()
    }
    return (
      <li ref={line} style={EDITING}>
        <EditRule rule={rule} onClose={close} />
      </li>
    )
  }
  const label = ruleLabel(rule)
  const says = done ? `removes ${countOf(removes, 'device')}` : APPLIES_AS_FOUND
  return (
    <li ref={line} style={RULE}>
      <span style={RULE_TEXT}>{`${label} · ${says}`}</span>
      <div style={ACTIONS}>
        <Button type="button" variant="ghost" aria-label={`Edit ${label}`} onClick={onEdit}>
          Edit
        </Button>
        <Button type="button" variant="ghost" aria-label={`Remove ${label}`} onClick={onRemove}>
          Remove
        </Button>
      </div>
    </li>
  )
}

// The rules in the order they were added. Each counts only the devices that no rule before it
// removes, so the counts add up to all the devices removed. With no rules there is no list.
// The "Remove" that is pressed leaves the screen with its rule, and the focus on it would drop to
// the page. So the focus moves first: to the "Remove" of the rule below, or else of the rule above,
// or else, as no rule is left, to the "Rule type" picker that starts the row for adding one. Each
// of these is on the screen already and stays, so the focus can be moved before the rule goes. One
// rule is edited at a time, by its id: the Edit of another rule closes the form that was open,
// without saving it. The line beside may be that form, which has no "Remove", and then the focus
// goes to the "Rule type" picker as well.
function RuleList({ kindField }: { kindField: RefObject<HTMLDivElement> }) {
  const state = useNetworkAgent()
  const previews = rulePreviews(state)
  const done = discoveryDone(state)
  const list = useRef<HTMLUListElement>(null)
  const [editing, setEditing] = useState<string | null>(null)
  if (previews.length === 0) return null

  const remove = (index: number, id: string) => {
    const row = list.current?.children[index]
    const beside = row?.nextElementSibling ?? row?.previousElementSibling
    const next = buttonNamed(beside, 'Remove') ?? kindField.current?.querySelector('select')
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
          editing={editing === rule.id}
          onEdit={() => setEditing(rule.id)}
          onClose={() => setEditing(null)}
          onRemove={() => remove(index, rule.id)}
        />
      ))}
    </ul>
  )
}

// The row that adds a rule: the kind, then the value for that kind, then "Add rule", and under
// them a line that says what the rule would do. The kind and the value are held here. Adding a rule
// empties the value and keeps the kind, ready for the next rule of the same kind. The button is off
// while the rule has a problem, which includes a value not yet entered. The row is a form, so Enter
// in the box does what the button does when it is on, and nothing when it is off.
function AddRule({ kindField }: { kindField: RefObject<HTMLDivElement> }) {
  const state = useNetworkAgent()
  const { kind, value, setValue, pickKind } = useDraft({ kind: 'range', value: '' })
  const valueField = useRef<HTMLDivElement>(null)

  // The number is null when the rule cannot be added, and only then is there a problem to name.
  const removes = previewNewRule(state, kind, value)
  const problem = removes === null ? exclusionRuleProblem(state, kind, value) : null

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
        <RuleFields
          kind={kind}
          value={value}
          onKind={pickKind}
          onValue={setValue}
          kindField={kindField}
          valueField={valueField}
        />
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
