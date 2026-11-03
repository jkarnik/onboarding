import { useId } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { buttonLinkStyle } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { isMachineFailed } from '../logic/machines'
import { setupSummary } from '../logic/setupSummary'
import type { NetworkAgentState } from '../types'
import { InstallCommand } from '../setup/InstallCommand'
import { ReplaceCell } from './MachinesTable'
import { RecoveryPanel } from './RecoveryPanel'

// The setup summary: the page behind Edit once the agent is live, which the Integrations row's Edit, the
// Overview's Edit setup and step 2's button once live all open. Top to bottom: the heading; what the
// Overview says of a machine that stopped responding and the one that takes its place (RecoveryPanel),
// so the failure, the box for the new machine, with the focus moves that go with it, and the line about
// where it was restored from show here too; and a section for each part of the setup (Machines, What to
// monitor, Devices, profiles and flow, Deployment plan), each a list of its lines and the links into the
// step that changes it. The page keeps nothing of its own and works nothing out. The sections, their
// lines and their links come from the saved demo through the logic (setupSummary), so the page follows an
// edit, the scan of an added range, a machine that fails and the one that replaces it. Before monitoring
// has started there is nothing to summarize, so a visit goes to the Overview, which shows the pitch or
// resumes the step setup is on.

// The words of the button under the machines. Adding a machine takes the command of the first install,
// so the button copies that one: the default of InstallCommand, not the token of a replacement.
const COPY_LABEL = 'Copy install command'

// The page is a column of sections, narrow enough that a line reads as a line.
const PAGE: CSSProperties = { maxWidth: 800 }

// A section's heading stands well clear of what is above it and close to what it names, as on the
// Overview.
const SECTION_HEADING: CSSProperties = { margin: '32px 0 12px' }

// The lines of a section are a list in a bordered box, in the look of the Overview's lists: no bullets or
// indent, and the box clips the lines to its rounded corners.
const LIST: CSSProperties = {
  margin: 0, padding: 0, listStyle: 'none', overflow: 'hidden',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// A line, with the button that goes with it, when it has one, at the right end. Every line but the first
// has a line above it that divides it from the one before.
const LINE: CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 14px',
}
const DIVIDED: CSSProperties = { ...LINE, borderTop: '1px solid var(--border)' }

// The links into the steps stand in a row under the lines, and wrap where there is no room. They are
// router links in the quiet look of a ghost button, as the other links of the Overview are.
const LINKS: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, margin: '12px 0 0' }
const LINK: CSSProperties = buttonLinkStyle('ghost')

// The command that adds a machine stands under the machines, a little clear of them.
const INSTALL: CSSProperties = { margin: '12px 0 0' }

// A part of the page: its heading, then what it shows. The section is named by its heading, so a screen
// reader's user can move between the parts by name.
function Section({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} style={SECTION_HEADING}>{title}</h2>
      {children}
    </section>
  )
}

// The lines of a section, one list item each, in the order the logic gives them. `beside` gives what
// stands at the right end of a line, such as a button, or null for a line that has none.
function Lines({ lines, beside }: { lines: readonly string[]; beside?: (line: string) => ReactNode }) {
  return (
    <ul style={LIST}>
      {lines.map((line, i) => (
        <li key={line} style={i === 0 ? LINE : DIVIDED}>
          <span>{line}</span>
          {beside?.(line)}
        </li>
      ))}
    </ul>
  )
}

// What stands beside a line of the Machines section. A machine that has stopped responding has the
// Machines table's "Replace machine" (ReplaceCell): the button, which asks for a new machine to take its
// place; "Replacing…" in its place once it has been asked; and the button off while another machine's
// replacement is on its way. A machine that responds has nothing beside its line. The line says whose it
// is by starting with the machine's name and a middle dot (setupSummary), and the dot keeps a name that
// begins another's from being taken for it.
function replaceBeside(state: NetworkAgentState, line: string): ReactNode {
  const machine = state.machines.find(({ name }) => line.startsWith(`${name} · `))
  if (machine === undefined || !isMachineFailed(state, machine.name)) return null
  return <ReplaceCell name={machine.name} replacing={state.recovery.replacing?.name ?? null} />
}

export function SetupSummaryPage() {
  const state = useNetworkAgent()
  if (!state.golive.started) return <Navigate to="/network-agent" replace />

  return (
    <div style={PAGE}>
      <h1 style={{ margin: '0 0 16px' }}>Setup summary</h1>
      <RecoveryPanel />
      {setupSummary(state).map(({ id, title, lines, links }) => (
        <Section key={id} title={title}>
          <Lines
            lines={lines}
            beside={id === 'machines' ? (line) => replaceBeside(state, line) : undefined}
          />
          {links.length > 0 && (
            <div style={LINKS}>
              {links.map(({ label, to }) => <Link key={label} to={to} style={LINK}>{label}</Link>)}
            </div>
          )}
          {id === 'machines' && (
            <div style={INSTALL}>
              <InstallCommand label={COPY_LABEL} />
            </div>
          )}
        </Section>
      ))}
    </div>
  )
}
