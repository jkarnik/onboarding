import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { useRef } from 'react'
import { updateState } from '../data/networkAgentStore'
import { addExclusionRule } from '../logic/exclusions'
import type { ExclusionRuleKind } from '../types'
import { EditRule, RuleFields, useDraft } from './RuleForm'

beforeEach(() => localStorage.clear())

// The rule fields as a card holds them: a draft of the kind and the value, and the kinds the card
// offers.
function Fields({ kinds, start }: { kinds: readonly ExclusionRuleKind[]; start: ExclusionRuleKind }) {
  const { kind, value, setValue, pickKind } = useDraft({ kind: start, value: '' })
  const valueField = useRef<HTMLDivElement>(null)
  return (
    <RuleFields
      kinds={kinds}
      kind={kind}
      value={value}
      onKind={pickKind}
      onValue={setValue}
      valueField={valueField}
    />
  )
}

// The words on the options of a picker, top to bottom.
const optionsOf = (picker: HTMLElement) =>
  within(picker).getAllByRole('option').map((option) => option.textContent)

test('with one kind the fields have no Rule type picker, only that kind\'s value', () => {
  render(<Fields kinds={['hostname']} start="hostname" />)
  expect(screen.queryByLabelText('Rule type')).toBeNull()
  expect(screen.getByLabelText('Hostname contains')).toHaveAttribute('placeholder', 'e.g. _Printer')
})

test('with two kinds the picker offers only those, in their order', () => {
  render(<Fields kinds={['mac-vendor', 'hostname']} start="mac-vendor" />)
  expect(optionsOf(screen.getByLabelText('Rule type'))).toEqual(['MAC vendor', 'Hostname contains'])
  // The first kind is the one chosen, so its vendor list is the value field.
  expect(optionsOf(screen.getByLabelText('MAC vendor'))[0]).toBe('Choose a vendor')
})

test('the edit form offers only its kinds, and with one keeps the rule\'s kind', () => {
  updateState((s) => addExclusionRule(s, 'hostname', 'printer'))
  const printer = { id: 'rule-1', kind: 'hostname' as const, value: 'printer' }
  const { unmount } = render(<EditRule rule={printer} kinds={['mac-vendor', 'hostname']} onClose={() => {}} />)
  const picker = screen.getByLabelText('Rule type')
  expect(optionsOf(picker)).toEqual(['MAC vendor', 'Hostname contains'])
  expect(screen.getByLabelText('Hostname contains')).toHaveValue('printer')
  unmount()

  updateState((s) => addExclusionRule(s, 'hostname', 'kiosk'))
  const kiosk = { id: 'rule-2', kind: 'hostname' as const, value: 'kiosk' }
  render(<EditRule rule={kiosk} kinds={['hostname']} onClose={() => {}} />)
  expect(screen.queryByLabelText('Rule type')).toBeNull()
  expect(screen.getByLabelText('Hostname contains')).toHaveValue('kiosk')
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
})
