import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Noted } from '../../../components/notes/Noted'
import type { Note } from '../../../components/notes/types'
import { TextArea } from '../../../components/ui/TextArea'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  addOwnCredential, clusterIdShown, clusterNameProblem, clusterProblem, draftExcludeCounts, draftOverlap,
  moveOwnCredential, newClusterDraft, removeOwnCredential, replaceOwnCredential, saveCluster,
  withClusterDraft,
} from '../logic/clusterEdits'
import { keptVolumeProblem, overlapMessage } from '../logic/clusters'
import { neverScanSkips } from '../logic/scanRuns'
import { secretsInOtherLists } from '../logic/secretManagers'
import { countOf, parseTargets } from '../logic/targets'
import { SETUP_NOTES } from '../notes/setupNotes'
import type { Cluster } from '../types'
import { CredentialList, type CredentialEdits } from './CredentialsSection'
import { Answer, VolumeField, YesNo } from './FlowSyslogSection'
import { BackLabelContext, StepFooter } from './StepFooter'
import { EntryList, ProblemList, SkipLine } from './TargetsSection'

// What is said under a cluster's credentials and its flow and syslog: whose list it is, and that its
// volume is a part of the setup's.
const SETUP_LIST_LINE = "Tried with the setup's list, in its order."
export const CLUSTER_LIST_LINE = 'Tried in this order, and never tried outside this cluster.'
export const CLUSTER_VOLUME_LINE =
  "Part of the setup's expected volume, not added to it: the setup's machines take the rest."

// Each part of the screen is a panel like step 2's, with its heading over what it holds. The 20px under
// it is on a box outside the note, and not on the panel, so that the note's card sits 8px under the panel.
const SPACE: CSSProperties = { margin: '0 0 20px' }

const PANEL: CSSProperties = {
  padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

const QUIET: CSSProperties = { margin: '0 0 12px', color: 'var(--muted)', fontSize: 13 }

const RED: CSSProperties = { margin: '0 0 12px', color: 'var(--red)' }

// The cluster's id, beside its name box. The 10px puts the id's first line level with the middle of the
// box, which sits right under the panel's heading (its own label is hidden). A long name gives a long id,
// which wraps inside a share of the panel and does not run out of it or squeeze the name box away.
const ID: CSSProperties = {
  marginTop: 10, flex: '0 1 auto', minWidth: 0, maxWidth: '45%', overflowWrap: 'anywhere',
  fontSize: 13, color: 'var(--muted)',
}

// A part's note, if it has one, is pinned round the whole panel.
function Panel({ title, note, children }: { title: string; note?: Note; children: ReactNode }) {
  const panel = (
    <section style={PANEL}>
      <h3 style={SUBHEADING}>{title}</h3>
      {children}
    </section>
  )
  return <div style={SPACE}>{note === undefined ? panel : <Noted note={note}>{panel}</Noted>}</div>
}

// What a part of the screen is given: the draft it shows, and how it changes the draft: by laying
// answers over it (`edit`), or by a function of the draft as it is when the change is made (`update`),
// which the credentials' edits are.
interface PartProps {
  draft: Cluster
  edit: (change: Partial<Cluster>) => void
  update: (change: (draft: Cluster) => Cluster) => void
}

// The name, and the id it gives the cluster beside it once there is a name (clusterIdShown: a saved
// cluster's own id, which it keeps for good, or the one its name would give a new one, which changes as
// the name does). The name's error is the only one shown here, and only for a name that is typed: a box
// still empty is for the footer to say. The panel's heading says "Cluster name", so the box's label is hidden
// (it still names the box), as the other panels' boxes are, and the wireframe shows the words once.
function NamePart({ draft, edit }: PartProps) {
  const state = useNetworkAgent()
  const typed = draft.name.trim() !== ''
  const problem = typed ? clusterNameProblem(state, draft.name, draft.id) : null

  return (
    <Panel title="Cluster name">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <TextField
            label="Cluster name"
            hideLabel
            value={draft.name}
            onChange={(name) => edit({ name })}
            error={problem ?? undefined}
          />
        </div>
        {typed && <code style={ID}>{`id: ${clusterIdShown(state, draft)}`}</code>}
      </div>
    </Panel>
  )
}

// The cluster's ranges, each line read at once as step 2's box is, and in red the cluster it overlaps,
// if one does. Which cluster that is comes from the other clusters as saved (draftOverlap).
function RangesPart({ draft, edit }: PartProps) {
  const state = useNetworkAgent()
  const { entries, problems } = parseTargets(draft.targetsText)
  const overlap = draftOverlap(state, draft)

  return (
    <Panel title="IP ranges and single IPs">
      <TextArea
        label="IP ranges and single IPs"
        value={draft.targetsText}
        onChange={(targetsText) => edit({ targetsText })}
        rows={5}
        hint="One per line: a CIDR range, a single IP, or a start–end range."
        monospace
        hideLabel
      />
      <EntryList entries={entries} />
      <ProblemList problems={problems} />
      {overlap !== null && <p style={RED}>{overlapMessage(overlap)}</p>}
    </Panel>
  )
}

// The cluster's own Never scan and Exclude IP ranges, which cover only its ranges and add to the setup's.
// Under the Never scan box, once it skips any, goes how many addresses of the cluster's own ranges it skips.
// Once the first discovery is done, each line of the exclusions says how many devices it takes, as step
// 2's IP exclusions do (draftExcludeCounts).
function ExclusionsPart({ draft, edit }: PartProps) {
  const state = useNetworkAgent()
  const counts = draftExcludeCounts(state, draft)
  const skips = neverScanSkips(parseTargets(draft.targetsText).entries, parseTargets(draft.neverScanText).entries)

  return (
    <Panel title="Never scan (optional)" note={SETUP_NOTES.monitorClusterLists}>
      <TextArea
        label="Never scan"
        value={draft.neverScanText}
        onChange={(neverScanText) => edit({ neverScanText })}
        rows={3}
        hint="Same formats. These addresses are never touched."
        monospace
        hideLabel
      />
      <ProblemList problems={parseTargets(draft.neverScanText).problems} />
      {skips > 0 && <SkipLine count={skips} />}
      <h3 style={{ ...SUBHEADING, margin: '16px 0 8px' }}>Exclude IP ranges (optional)</h3>
      <TextArea
        label="Exclude IP ranges"
        value={draft.excludeText}
        onChange={(excludeText) => edit({ excludeText })}
        rows={3}
        hint="Same formats. Devices in these ranges are discovered but not monitored, such as a lab."
        monospace
        hideLabel
      />
      <ProblemList problems={parseTargets(draft.excludeText).problems} />
      {counts !== null && counts.length > 0 && (
        <ul style={{ margin: '0 0 12px', paddingLeft: 20, fontSize: 13 }}>
          {counts.map(({ entry, removes }, i) => (
            <li key={`${i}-${entry}`} style={{ padding: '2px 0' }}>
              {`${entry} · removes ${countOf(removes, 'device')}`}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

// Whose credentials the cluster tries: the setup's list, or a list of its own, edited here as a draft
// with the cluster's other answers. The own list's credential ids are provisional until Save cluster
// (a new cluster has no id yet, saveCluster makes them again from its final one), which nothing here
// depends on: a row is keyed by its id, and the ids of one draft never change while it is open. A credential
// kept in the secret manager is the draft's, but the manager is the setup's: the list's choice of it is
// saved at once and Cancel leaves it, and the line about one manager counts the secrets of the setup's list
// and of the other clusters' own with the draft's (secretsInOtherLists).
function CredentialsPart({ draft, edit, update }: PartProps) {
  const state = useNetworkAgent()
  const own = draft.credentials === 'own'
  const edits: CredentialEdits = {
    add: (version) => update((d) => addOwnCredential(d, version)),
    replace: (credential) => update((d) => replaceOwnCredential(d, credential)),
    move: (id, by) => update((d) => moveOwnCredential(d, id, by)),
    remove: (id) => update((d) => removeOwnCredential(d, id)),
  }

  return (
    <Panel title="SNMP credentials" note={SETUP_NOTES.monitorClusterCredentials}>
      <div role="group" aria-label="SNMP credentials for this cluster" style={{ display: 'flex', gap: 6, margin: '0 0 12px' }}>
        <Answer label="The setup's" pressed={!own} disabled={false} onClick={() => edit({ credentials: 'setup' })} />
        <Answer label="Its own" pressed={own} disabled={false} onClick={() => edit({ credentials: 'own' })} />
      </div>
      {own ? (
        <>
          <CredentialList
            credentials={draft.ownCredentials}
            edits={edits}
            secretsElsewhere={secretsInOtherLists(state, draft.id)}
          />
          <p style={{ ...QUIET, margin: '12px 0 0' }}>{CLUSTER_LIST_LINE}</p>
        </>
      ) : (
        <p style={{ ...QUIET, margin: 0 }}>{SETUP_LIST_LINE}</p>
      )}
    </Panel>
  )
}

// Whether the cluster keeps its flow and its syslog on machines of its own, asked only of a kind the
// setup collects, and the volume of a Yes, which is a part of the setup's and not added to it. In red,
// what the clusters would keep with this draft in them, if that is more than the setup expects. It is
// the one place the draft stands among the clusters with no id (withClusterDraft): the sums read only
// volumes, and no credential is looked up through it.
function KeptPart({ draft, edit }: PartProps) {
  const state = useNetworkAgent()
  const { flow, syslog } = state.monitor
  if (!flow && !syslog) return null
  const problem = keptVolumeProblem(withClusterDraft(state, draft))

  return (
    <Panel title="Flow and syslog" note={SETUP_NOTES.monitorClusterData}>
      {flow && (
        <>
          <YesNo
            question="Keep this cluster's flow on its own machines?"
            yes={draft.flow}
            onAnswer={(yes) => edit({ flow: yes })}
          />
          {draft.flow && (
            <VolumeField
              label="Expected flow records per second"
              value={draft.flowRate}
              onChange={(flowRate) => edit({ flowRate })}
            />
          )}
        </>
      )}
      {syslog && (
        <>
          <YesNo
            question="Keep this cluster's syslog on its own machines?"
            yes={draft.syslog}
            onAnswer={(yes) => edit({ syslog: yes })}
          />
          {draft.syslog && (
            <VolumeField
              label="Expected syslog messages per second"
              value={draft.syslogRate}
              onChange={(syslogRate) => edit({ syslogRate })}
            />
          )}
        </>
      )}
      <p style={QUIET}>{CLUSTER_VOLUME_LINE}</p>
      {problem !== null && <p style={RED}>{problem}</p>}
    </Panel>
  )
}

// The screen where a cluster of step 2 is added (`clusterId` null) or edited, which StepMonitor swaps in
// for step 2's own sections. Top to bottom: its name and id, its ranges, its own Never scan and Exclude IP
// ranges, whose credentials it tries, and, where the setup collects flow or syslog, whether it keeps them
// on machines of its own; then Cancel and Save cluster. It edits a draft that it keeps itself, seeded once
// from the cluster with that id, or from a new one, and writes nothing until Save cluster, which Cancel
// drops. An overlap with another cluster and clusters keeping more than the setup expects are shown as
// typed and don't hold Save cluster back (clusterProblem), because step 2 holds Start discovery back on
// them. Both buttons then close the screen (`onClose`). The heading takes the focus when the screen opens,
// as the screen replaces step 2's content and the button that opened it goes with that. Three parts carry
// a note, each round its panel: the Never scan and Exclude IP ranges part (the two lists are one note),
// the credentials, and the flow and syslog, which is there only where that part is.
export function ClusterScreen({ clusterId, onClose }: { clusterId: string | null; onClose: () => void }) {
  const state = useNetworkAgent()
  const [draft, setDraft] = useState<Cluster>(
    () => state.monitor.clusters.find((c) => c.id === clusterId) ?? newClusterDraft(),
  )
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const edit = (change: Partial<Cluster>) => setDraft((d) => ({ ...d, ...change }))
  const saved = state.monitor.clusters.some((c) => c.id === draft.id)
  const part = { draft, edit, update: setDraft }

  const save = () => {
    updateState((s) => saveCluster(s, draft))
    onClose()
  }

  return (
    <section style={{ maxWidth: 640 }}>
      <h2 ref={heading} tabIndex={-1} style={{ margin: '0 0 16px' }}>
        {saved ? 'What to monitor › Edit cluster' : 'What to monitor › Add cluster'}
      </h2>
      <NamePart {...part} />
      <RangesPart {...part} />
      <ExclusionsPart {...part} />
      <CredentialsPart {...part} />
      <KeptPart {...part} />
      <BackLabelContext.Provider value="Cancel">
        <StepFooter
          onBack={onClose}
          onContinue={save}
          continueLabel="Save cluster"
          reason={clusterProblem(state, draft)}
        />
      </BackLabelContext.Provider>
    </section>
  )
}
