import type { CSSProperties } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import type { DraftModelDef } from '../data/profiles'
import { BUILDING_PROFILE } from '../logic/discovery'
import { draftStages, isMerged, newDeviceTypes } from '../logic/drafts'
import type { DraftLineStatus, DraftStageLine } from '../logic/drafts'
import type { DraftProgress } from '../types'

const NONE_YET = 'None yet. A device model with no profile shows up here and gets one automatically.'
const NO_NEW_TYPES = 'No new device types. Every device matched a profile.'
const MONITORING_WITH_DRAFT = 'Monitoring with a draft profile'
const MONITORING_WITH_STANDARD = 'Monitoring with a standard profile'

const CARD: CSSProperties = {
  padding: '16px 20px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const HEADING: CSSProperties = { margin: '0 0 12px', fontSize: 15 }

const NOTHING: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }

// The models one under the other.
const MODELS: CSSProperties = { display: 'grid', gap: 12 }

// One model's section, a step lighter than the card, like the rows of the senders panel.
const MODEL: CSSProperties = {
  padding: '10px 12px',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// Under the model's name; its color says whether the profile is still being built or is in use.
const STATUS: CSSProperties = { margin: '2px 0 0', fontSize: 13 }

const STAGES: CSSProperties = {
  margin: '8px 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: 6,
}

const STAGE: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 13 }

// Every mark is the same width, so the words of the three lines start at the same place.
const MARK: CSSProperties = { flex: 'none', width: 14, textAlign: 'center', fontWeight: 600 }

const PENDING_TEXT: CSSProperties = { color: 'var(--muted)' }

// The mark for a line that is done, under way or yet to start, its color, and what it means in
// words, which a screen reader says in place of the mark. A line under way gets a solid circle, as
// big as the other two marks, so that it can be seen.
const MARKS: Record<DraftLineStatus, { mark: string; label: string; color: string }> = {
  done: { mark: '✓', label: 'Done', color: 'var(--green)' },
  running: { mark: '●', label: 'In progress', color: 'var(--blue)' },
  pending: { mark: '○', label: 'Not started', color: 'var(--muted)' },
}

// One of a model's three lines: the mark in front, then the words, which are muted until the line
// has started. The mark is an image with a name, so that it is read as "Done", "In progress" or "Not
// started" and not as the shape it is drawn as.
function StageLine({ line }: { line: DraftStageLine }) {
  const { mark, label, color } = MARKS[line.status]
  return (
    <li style={STAGE}>
      <span role="img" aria-label={label} style={{ ...MARK, color }}>{mark}</span>
      <span style={line.status === 'pending' ? PENDING_TEXT : undefined}>{line.label}</span>
    </li>
  )
}

// One model: its name in bold, a line saying whether its profile is still being built, it is
// monitoring with the draft, or, once the draft's pull request has merged, it is monitoring with a
// standard profile, and its three lines. The model is monitoring once the last line is done, so that
// line's status decides between building and monitoring and nothing is worked out again; isMerged
// tells the draft from the standard profile. A line keeps its place as its words grow, so the lines
// are keyed by position.
function ModelSection({ model, progress }: { model: Readonly<DraftModelDef>; progress: DraftProgress }) {
  const name = `${model.vendor} ${model.model}`
  const lines = draftStages(model.id, progress)
  const monitoring = lines[lines.length - 1]?.status === 'done'
  let status = BUILDING_PROFILE
  if (monitoring) status = isMerged(progress) ? MONITORING_WITH_STANDARD : MONITORING_WITH_DRAFT
  return (
    <section aria-label={name} style={MODEL}>
      <strong>{name}</strong>
      <p style={{ ...STATUS, color: monitoring ? 'var(--green)' : 'var(--amber)' }}>{status}</p>
      <ol style={STAGES}>
        {lines.map((line, i) => <StageLine key={i} line={line} />)}
      </ol>
    </section>
  )
}

// Step 3's second side panel: the device models with no profile that discovery has found so far,
// each with the three stages of getting a profile built automatically. The models and lines come
// from newDeviceTypes and draftStages, and the simulation moves the stages along: the panel only
// shows them. With no model listed it says what will appear here while discovery goes on, and that
// every device matched a profile once discovery is done, when no model can turn up any more.
export function NewDeviceTypesPanel() {
  const state = useNetworkAgent()
  const models = newDeviceTypes(state)
  const discoveryDone = state.discovery.status === 'done'

  return (
    <div style={CARD}>
      <h3 style={HEADING}>New device types</h3>
      {models.length > 0 ? (
        <div style={MODELS}>
          {models.map((model) => (
            <ModelSection key={model.id} model={model} progress={state.drafts[model.id]} />
          ))}
        </div>
      ) : (
        <p style={NOTHING}>{discoveryDone ? NO_NEW_TYPES : NONE_YET}</p>
      )}
    </div>
  )
}
