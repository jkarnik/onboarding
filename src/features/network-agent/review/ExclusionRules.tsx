import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, FormEvent, RefObject } from 'react'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  addExclusionRule, alsoExcludedLine, exclusionRuleProblem, kindsMadeIn, previewNewRule,
  removeExclusionRule, ruleLabel, rulePreviewsIn,
} from '../logic/exclusions'
import { countOf } from '../logic/targets'
import type { ExclusionRule, ExclusionRuleKind, NetworkAgentState } from '../types'
import {
  ADD_BUTTON, ADD_ROW, EditRule, LIVE_LINE, PROBLEM_LINE, RuleFields, discoveryDone, useDraft,
} from './RuleForm'

// The exclusion cards: the rules that take devices out of monitoring, each with the number of devices
// it removes, and a row to add another. There are two cards over the one saved list of rules, each
// showing and making only the kinds of its own step (kindsMadeIn): step 2's IP exclusions, the rules by
// range, and step 4's rules by MAC vendor or hostname. Step 2's IP exclusions are in the same list and
// counted with the rest, in the order added, so step 4's card says so in a line under its rules: how
// many devices they remove (alsoExcludedLine). Before a rule is added, the row says how many devices it
// would remove, or what is wrong with it. Each rule has an Edit that turns its line into the fields of
// the add row, filled in with the rule, and Save and Cancel. Which devices a rule removes is worked out
// by the logic; these cards only show it. The rules are saved with the demo. What is picked and typed in
// the add row or in a form being edited is not, and is gone when the card leaves the screen or the form
// closes. The cards work from the keyboard: Enter in the box adds the rule or saves the edit, Escape in
// the form leaves the edit unsaved, and after a rule is added, removed, saved or left unsaved the focus
// goes to where the next step is, instead of being left on a button that is off or gone. The fields and
// the form are in RuleForm.tsx.

const PANEL: CSSProperties = {
  margin: '0 0 20px', padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

const NOTE: CSSProperties = { margin: '0 0 12px', color: 'var(--muted)', fontSize: 13 }

// The line that ends step 2's card, in the card's note style, close under the add row's own line.
const TO_STEP_4: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }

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

// What a rule says in place of a count until discovery is done. The devices found so far are only some
// of the devices there will be, so a count would still be growing. The line says when the rule works.
const APPLIES_AS_FOUND = 'Applies as devices are found'

// The button of a line that does `action`, "Edit" or "Remove". The buttons are named for their rule,
// like "Remove IP range 10.64.60.0/24", so they are found by the word their name starts with.
function buttonNamed(line: Element | null | undefined, action: string) {
  return line?.querySelector<HTMLButtonElement>(`button[aria-label^="${action} "]`) ?? null
}

// The "Remove" of the nearest line from `row` in one direction that has one, or null if no line
// that way has. A line being edited is a form, with no "Remove", so it is walked past.
function removeBeyond(
  row: Element | null | undefined, direction: 'nextElementSibling' | 'previousElementSibling',
) {
  for (let line = row?.[direction]; line; line = line[direction]) {
    const button = buttonNamed(line, 'Remove')
    if (button !== null) return button
  }
  return null
}

// The rules a card lists, as the one list's previews of the kinds it offers.
type Previews = Array<{ rule: ExclusionRule; removes: number }>
type PreviewsOf = (s: NetworkAgentState) => Previews

// What the line under the add row says: how many devices the rule would remove, or what is wrong
// with it. A box with nothing in it is not wrong yet, so the line waits for something to be typed.
// Until discovery is done a rule that could be added says when it applies, like the rules in the list.
function previewLine(removes: number | null, problem: string | null, value: string, done: boolean) {
  if (removes !== null) return done ? `Removes ${countOf(removes, 'device')}` : APPLIES_AS_FOUND
  return value.trim() === '' ? null : problem
}

// One rule in the list: what it is and how many devices it removes, or that it applies as devices
// are found while there is no count yet, and the buttons that edit it and take it away. The buttons
// are named for their rule, like "Remove IP range 10.64.60.0/24", so a screen reader can tell them
// apart. What taking the rule away does is up to the list. While the rule is edited its line is the
// form for that. When the form closes the line comes back with a new "Edit", and the focus goes to
// it, as the button that opened the form is not there to keep it.
function RuleRow({ rule, kinds, removes, done, editing, onEdit, onClose, onRemove }: {
  rule: ExclusionRule
  kinds: readonly ExclusionRuleKind[]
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
        <EditRule rule={rule} kinds={kinds} onClose={close} />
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

// The rules of a card in the order they were added, which `previewsOf` takes from the one list with
// the counts of the one list. Each counts only the devices that no rule before it removes, so the
// counts add up to all the devices removed. With no rules there is no list.
// The "Remove" that is pressed leaves the screen with its rule, and the focus on it would drop to
// the page. So the focus moves first: to the "Remove" of the rule below, or else of the rule above,
// or else, as no rule is left, to the first field of the row for adding one: the "Rule type" picker,
// or the value box when the card offers only one kind. Each of these is on the screen already and
// stays, so the focus can be moved before the rule goes. One rule is edited at a time, by its id:
// the Edit of another rule closes the form that was open, without saving it. A line below or above
// may be that form, which has no "Remove", and the focus walks past it to the nearest line that has
// one. Only when no line has one does it go to the first field of the add row, as it does when no
// rule is left.
function RuleList({ kinds, previewsOf, addRow }: {
  kinds: readonly ExclusionRuleKind[]
  previewsOf: PreviewsOf
  addRow: RefObject<HTMLFormElement>
}) {
  const state = useNetworkAgent()
  const previews = previewsOf(state)
  const done = discoveryDone(state)
  const list = useRef<HTMLUListElement>(null)
  const [editing, setEditing] = useState<string | null>(null)
  if (previews.length === 0) return null

  const remove = (index: number, id: string) => {
    const row = list.current?.children[index]
    const next =
      removeBeyond(row, 'nextElementSibling') ??
      removeBeyond(row, 'previousElementSibling') ??
      addRow.current?.querySelector<HTMLElement>('input, select')
    next?.focus()
    updateState((s) => removeExclusionRule(s, id))
  }

  return (
    <ul ref={list} style={RULES}>
      {previews.map(({ rule, removes }, index) => (
        <RuleRow
          key={rule.id}
          rule={rule}
          kinds={kinds}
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

// The row that adds a rule: the kind, then the value for that kind, then the button worded `addLabel`,
// and under them a line that says what the rule would do. The kind is picked from the `kinds` of the
// card, the first to start with, and with one kind there is no picker. The kind and the value are held
// here. Adding a rule empties the value and keeps the kind, ready for the next rule of the same kind.
// The button is off while the rule has a problem, which includes a value not yet entered. The row is a
// form, so Enter in the box does what the button does when it is on, and nothing when it is off. The
// form has the ref that the list moves the focus into when the last rule is removed.
function AddRule({ kinds, addLabel, addRow }: {
  kinds: readonly ExclusionRuleKind[]
  addLabel: string
  addRow: RefObject<HTMLFormElement>
}) {
  const state = useNetworkAgent()
  const { kind, value, setValue, pickKind } = useDraft({ kind: kinds[0], value: '' })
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
      <form ref={addRow} style={ADD_ROW} onSubmit={add}>
        <RuleFields
          kinds={kinds}
          kind={kind}
          value={value}
          onKind={pickKind}
          onValue={setValue}
          valueField={valueField}
        />
        <div style={ADD_BUTTON}>
          <Button type="submit" variant="ghost" disabled={removes === null}>
            {addLabel}
          </Button>
        </div>
      </form>
      <p aria-live="polite" style={removes === null ? PROBLEM_LINE : LIVE_LINE}>
        {previewLine(removes, problem, value, discoveryDone(state))}
      </p>
    </div>
  )
}

// What step 2's card offers and lists: the kinds made in step 2 and the rules of those kinds.
const IP_KINDS = kindsMadeIn('monitor')
const IP_PREVIEWS: PreviewsOf = (s) => rulePreviewsIn(s, 'monitor')

// Step 2's card, under Never scan: the IP exclusions so far, each with the devices it removes, and the
// row to add one, which offers only a range, so it has no rule type. The exclusions are the rules by range
// of the saved list that step 4's table of devices goes by, so one added, edited or removed here applies
// at once, as one of step 4's does. The card holds nothing of its own beyond that: what is open on it is
// held below. The list holds which rule is being edited, by its id, the form that edits it holds the
// draft, and the add row holds the value it is typing. The add row is reached by the list as well as by
// itself, as the focus goes to its box for the range when the last exclusion is removed, so the card keeps
// the way to it. Its last line says that the other rules are made in step 4. It has no margin under it,
// unlike step 4's card: step 2 puts the 20px on a box outside the note round it (StepMonitor), so the
// note's card sits 8px under it and not 28.
export function IpExclusions() {
  const addRow = useRef<HTMLFormElement>(null)
  return (
    <section style={{ ...PANEL, margin: 0 }}>
      <h3 style={SUBHEADING}>Exclude IP ranges (optional)</h3>
      <p style={NOTE}>Devices in these ranges are discovered but not monitored, such as a lab.</p>
      <RuleList kinds={IP_KINDS} previewsOf={IP_PREVIEWS} addRow={addRow} />
      <AddRule kinds={IP_KINDS} addLabel="Add range" addRow={addRow} />
      <p style={TO_STEP_4}>Rules by MAC vendor or hostname come in step 4, once devices are found.</p>
    </section>
  )
}

// What step 4's card offers and lists: the kinds made in step 4 and the rules of those kinds.
const RULE_KINDS = kindsMadeIn('exclude')
const RULE_PREVIEWS: PreviewsOf = (s) => rulePreviewsIn(s, 'exclude')

// The card above step 4's table of devices: the rules so far, each with the devices it removes, and the
// row to add one, which offers a MAC vendor or part of a hostname. The rules are read from the saved
// demo and changed there, so a rule added here is the one the table of devices goes by. The card holds
// nothing of its own beyond that: what is open on it is held below, as on step 2's card. Step 2's IP
// exclusions are not rules of this card: they are in the same list and counted in it, so a line under
// the rules, above the add row, says how many devices they remove and where they were set. With none
// there is no line.
export function ExclusionRules() {
  const addRow = useRef<HTMLFormElement>(null)
  const also = alsoExcludedLine(useNetworkAgent())
  return (
    <section style={PANEL}>
      <h3 style={SUBHEADING}>Exclusion rules</h3>
      <p style={NOTE}>Rules also apply to future discoveries.</p>
      <RuleList kinds={RULE_KINDS} previewsOf={RULE_PREVIEWS} addRow={addRow} />
      {also !== null && <p style={NOTE}>{also}</p>}
      <AddRule kinds={RULE_KINDS} addLabel="Add rule" addRow={addRow} />
    </section>
  )
}
