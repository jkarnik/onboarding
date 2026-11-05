import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, FormEvent, RefObject } from 'react'
import { Button } from '../../../components/ui/Button'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { MAC_VENDORS } from '../logic/devices'
import {
  EXCLUSION_RULE_KINDS, RULE_KIND_LABELS, exclusionRuleProblem, macVendorChoices,
  replaceExclusionRule, ruleLabel,
} from '../logic/exclusions'
import { formatCount } from '../logic/targets'
import type { ExclusionRule, ExclusionRuleKind, NetworkAgentState } from '../types'

// What the exclusion rules card shares between the row that adds a rule and the form that edits
// one: what is picked and typed in the fields of a rule (useDraft), the fields themselves
// (RuleFields), and the way both lay them out, with the line under them. The form that edits a rule
// (EditRule) is here too. The card, its list of rules and the add row are in ExclusionRules.tsx.

// The add row: the kind, the value and the button side by side, wrapping on a narrow screen. The
// fields have a margin under them of their own, so the button has the same one to stand level
// with them.
export const ADD_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 12,
}

const KIND_FIELD: CSSProperties = { flex: '0 1 200px' }

const VALUE_FIELD: CSSProperties = { flex: '1 1 260px' }

export const ADD_BUTTON: CSSProperties = { marginBottom: 12 }

// Save and Cancel stand where the one button of the add row does.
const EDIT_BUTTONS: CSSProperties = { ...ADD_BUTTON, display: 'flex', gap: 8 }

// The line under the add row keeps its height while it is empty, so the card does not jump when
// the first character is typed. It is drawn up into the margin under the fields, close to what it
// is about. A problem is in red.
export const LIVE_LINE: CSSProperties = {
  margin: '-8px 0 0', minHeight: 20, lineHeight: '20px', fontSize: 13,
}

export const PROBLEM_LINE: CSSProperties = { ...LIVE_LINE, color: 'var(--red)' }

// The kinds as the picker lists them, by the names the rules go by.
const KIND_OPTIONS = EXCLUSION_RULE_KINDS.map((kind) => ({
  value: kind, label: RULE_KIND_LABELS[kind],
}))

// A range and a hostname are typed, and show an example until they are. A vendor is chosen.
const EXAMPLES = { range: 'e.g. 10.64.60.0/24', hostname: 'e.g. _Printer' }

// Whether the rules can be counted: discovery is done, so every device is found.
export const discoveryDone = (s: NetworkAgentState) => s.discovery.status === 'done'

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

// What is picked and typed in the fields of a rule, for the row that adds one and the form that edits
// one. A new kind starts with no value, as the value of one kind means nothing to another.
export function useDraft(start: Pick<ExclusionRule, 'kind' | 'value'>) {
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

// The two fields of a rule, for the row that adds one and the form that edits one: the kind, then the
// value for that kind, which is chosen from a list of vendors for a MAC vendor and typed for the
// others. The wrappers are for the refs that the focus is moved by.
export function RuleFields({ kind, value, onKind, onValue, kindField, valueField }: {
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
// does when it is on, and nothing when it is off, and Escape in any field of the form does what
// Cancel does, as it does for the rename of a site.
export function EditRule({ rule, onClose }: { rule: ExclusionRule; onClose: () => void }) {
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
    <form
      aria-label={`Edit ${ruleLabel(rule)}`}
      onSubmit={save}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
    >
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
