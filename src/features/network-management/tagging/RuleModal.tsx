import { useState } from 'react'
import { Modal } from '../../../components/ui/Modal'
import { addRule, nmStore, updateRule } from '../data/networkManagementStore'
import type { NewRule, NmRule } from '../types'
import { RegexRuleForm } from './RegexRuleForm'

type Kind = NmRule['kind']

const CHOICES: Array<{ kind: Kind; title: string; description: string; enabled: boolean }> = [
  {
    kind: 'regex',
    title: 'Regex rule',
    description:
      'Turn hostname parts into tags, like TX-DAL-STR405-SW1 → state TX, city DAL, site STR405, type Switch.',
    enabled: true,
  },
  {
    kind: 'custom',
    title: 'Custom tag',
    description: 'Add a tag to devices — picked, by source or by IP range — or to metrics.',
    // Turned on once the custom tag form exists.
    enabled: false,
  },
]

// One kind of rule to start. The button is named by its title, and the sentence describes it.
function KindChoice({
  choice, onChoose,
}: { choice: (typeof CHOICES)[number]; onChoose: (kind: Kind) => void }) {
  const textId = `rule-kind-${choice.kind}-text`
  return (
    <button
      type="button"
      aria-label={choice.title}
      aria-describedby={textId}
      disabled={!choice.enabled}
      onClick={() => onChoose(choice.kind)}
      style={{
        textAlign: 'left',
        background: 'var(--panel-2)',
        color: 'var(--text)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        padding: 14,
        cursor: choice.enabled ? 'pointer' : 'not-allowed',
        opacity: choice.enabled ? 1 : 0.5,
      }}
    >
      <strong style={{ display: 'block', marginBottom: 4 }}>{choice.title}</strong>
      <span id={textId} style={{ color: 'var(--muted)', fontSize: 13 }}>{choice.description}</span>
    </button>
  )
}

// Adds a rule, or edits one in place when `editing` is given. A new rule starts with a choice of
// kind; an existing one opens straight into its form. Saving updates the store and closes.
export function RuleModal({ editing, onClose }: { editing?: NmRule; onClose: () => void }) {
  // The kind whose form is showing, or null while a new rule's kind is still to be chosen.
  const [kind, setKind] = useState<Kind | null>(editing?.kind ?? null)

  const save = (rule: NewRule) => {
    nmStore.update((s) => (editing ? updateRule(s, editing.id, rule) : addRule(s, rule)))
    onClose()
  }

  return (
    <Modal open title={editing ? 'Edit rule' : 'Add tagging rule'} onClose={onClose} width="min(900px, 94vw)">
      {kind === null && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
          {CHOICES.map((choice) => (
            <KindChoice key={choice.kind} choice={choice} onChoose={setKind} />
          ))}
        </div>
      )}
      {kind === 'regex' && (
        <RegexRuleForm
          initial={editing?.kind === 'regex' ? editing : undefined}
          onSave={save}
          onCancel={onClose}
        />
      )}
      {kind === 'custom' && (
        <p style={{ color: 'var(--muted)', margin: 0 }}>Editing custom tags is coming soon.</p>
      )}
    </Modal>
  )
}
