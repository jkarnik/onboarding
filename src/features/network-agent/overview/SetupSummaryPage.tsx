import { Fragment, useId, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Noted } from '../../../components/notes/Noted'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { NotesSwitch } from '../../../components/notes/NotesSwitch'
import { Button, buttonLinkStyle } from '../../../components/ui/Button'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent, useNetworkAgentAccount } from '../data/networkAgentStore'
import { isMachineFailed } from '../logic/machines'
import { joinToken } from '../logic/recovery'
import { OVERVIEW_PATH } from '../logic/setup'
import { renameSetup, setupNameProblem } from '../logic/setups'
import { setupSummary } from '../logic/setupSummary'
import type { SummarySection } from '../logic/setupSummary'
import { LIVE_NOTES } from '../notes/liveNotes'
import type { NetworkAgentState } from '../types'
import { InstallCommand } from '../setup/InstallCommand'
import { ReplaceCell } from './MachinesTable'
import { RecoveryPanel } from './RecoveryPanel'

// The setup summary: the page behind Edit once the agent is live, which the Integrations row's Edit, the
// Overview's Edit setup and step 2's button once live all open. Top to bottom: the title row, with the
// Notes switch; the way back; what the Overview says of a machine that stopped responding and the one
// that takes its place (RecoveryPanel), so the failure, the box for the new machine, with the focus moves
// that go with it, and the line about where it was restored from show here too; and a section for each
// part of the setup (Name, Machines, What to monitor, Excluded devices, Profiles and polling, Flow while
// flow is on, Deployment plan), each a list of its lines and the links to the page or step that changes
// it. The Name section is a field, with Save beside it, in place of a list (NameField), and the page
// keeps only what is typed in it. The sections, their lines and their links come from the saved demo
// through the logic (setupSummary), so the page follows an edit, the scan of an added range, a machine
// that fails and the one that replaces it. Before monitoring has started there is nothing to summarize,
// so a visit goes to the Overview, which shows the pitch, with a way to start setup or to resume it at
// the step it is on. The whole page is in a notes layout, which holds one note, on the Edit of What to
// monitor (the one note for every Edit).
//
// Under the title row a ghost link goes back to the Overview. A save made in step 2 opens this page with
// the router state { focus: 'monitor' }, and the page then moves the focus, once, to the heading of What
// to monitor: the button that was pressed has left the page with the focus, and the change shows in that
// section. The scan of added ranges and the note about changes that are not saved sit in a live region of
// that section (see Lines), so a screen reader says them as their words change.

// The words of the button under the machines and of the line above the command it copies. The command
// adds a machine, with the token that works now (joinToken): the first install's until a replacement is
// asked for, and the replacement's from then on.
const COPY_LABEL = 'Copy install command'
const ADD_MACHINE = 'To add a machine, run this command on it.'

// The page is a column of sections, narrow enough that a line reads as a line.
const PAGE: CSSProperties = { maxWidth: 800 }

// A section's heading stands well clear of what is above it and close to what it names, as on the
// Overview.
const SECTION_HEADING: CSSProperties = { margin: '32px 0 12px' }

// The lines of a section are a list in a bordered box, in the look of the Overview's lists: no bullets or
// indent, and the box clips the lines to its rounded corners. Its notes, when it has some, are lines of
// the same box under the list.
const BOX: CSSProperties = {
  overflow: 'hidden',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}
const LIST: CSSProperties = { margin: 0, padding: 0, listStyle: 'none' }

// A line, with the button that goes with it, when it has one, at the right end. Every line but the first
// has a line above it that divides it from the one before.
const LINE: CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 14px',
}
const DIVIDED: CSSProperties = { ...LINE, borderTop: '1px solid var(--border)' }
const NOTE: CSSProperties = { margin: 0, padding: '10px 14px', borderTop: '1px solid var(--border)' }

// The links to the pages that change a section stand in a row under its lines, and wrap where there is
// no room. They are router links in the quiet look of a ghost button, as the other links of the Overview
// are.
const LINKS: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, margin: '12px 0 0' }
const LINK: CSSProperties = buttonLinkStyle('ghost')

// The title and the Notes switch share a row, the switch at its right end, as on the other pages with
// notes. The row wraps where the title and the switch do not fit.
const TITLE_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  margin: '0 0 16px',
}

// The way back to the Overview stands under the title row, with room under it.
const BACK: CSSProperties = { margin: '0 0 16px' }

// The name field and its Save stand in a row, the field taking the room Save leaves. They start at the
// top, so that Save keeps its place when a problem opens under the field, and Save is pushed down by the
// height of the field's label (13px words and the 4px under them) to stand level with the box.
const NAME_ROW: CSSProperties = { display: 'flex', alignItems: 'flex-start', gap: 12 }
const NAME_FIELD: CSSProperties = { flex: 1 }
const SAVE: CSSProperties = { margin: '20px 0 0' }

// The command that adds a machine stands under the machines, a little clear of them, with its lead-in
// over it.
const INSTALL: CSSProperties = { margin: '12px 0 0' }
const LEAD_IN: CSSProperties = { margin: '0 0 8px' }

// A part of the page: its heading, then what it shows. The section is named by its heading, so a screen
// reader's user can move between the parts by name. The heading is given a ref when the page may move
// the focus to it, and then it takes the focus from the script and is no stop on the Tab key.
function Section({ title, headingRef, children }: {
  title: string
  headingRef?: RefObject<HTMLHeadingElement>
  children: ReactNode
}) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId}>
      <h2
        id={headingId}
        ref={headingRef}
        tabIndex={headingRef === undefined ? undefined : -1}
        style={SECTION_HEADING}
      >
        {title}
      </h2>
      {children}
    </section>
  )
}

// The lines of a section, one list item each, in the order the logic gives them. `beside` gives what
// stands at the right end of a line, such as a button, or null for a line that has none. A section that
// has `notes` (What to monitor) shows them under the list, in the same box, in one live region
// (`role="status"`) that is on the page even when it holds nothing, so that a screen reader says what is
// written into it. The region belongs to the section, so a note whose words change stays in the same
// element, and the notes are keyed by their place and not by their words, which would make a new element
// of each change.
function Lines({ lines, notes, beside }: {
  lines: readonly string[]
  notes?: readonly string[]
  beside?: (line: string) => ReactNode
}) {
  return (
    <div style={BOX}>
      <ul style={LIST}>
        {lines.map((line, i) => (
          <li key={line} style={i === 0 ? LINE : DIVIDED}>
            <span>{line}</span>
            {beside?.(line)}
          </li>
        ))}
      </ul>
      {notes !== undefined && (
        <div role="status">
          {notes.map((note, i) => <p key={i} style={NOTE}>{note}</p>)}
        </div>
      )}
    </div>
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

// The Name section: the setup's name in a field, with Save beside it. What is typed is kept here, with
// the setup it was typed for, so that another setup shows its own name; until something is typed the field
// shows the saved name. Unlike step 1, which saves a name as it is typed, the name is saved by Save (or
// Enter), since a save is a version of the setup's history. A name that will not do (setupNameProblem:
// empty, or another setup's) has its problem under the field and Save off, and nothing is saved. Save is
// off as well when the field holds the name the setup has, spaces round it aside (they make no other
// name, and a version of them would read as the one before), which is also how a saved name shows. The
// saved name is kept as typed, spaces and all, and the field goes back to showing it.
function NameField() {
  const state = useNetworkAgent()
  const account = useNetworkAgentAccount()
  const [typed, setTyped] = useState<{ id: string; text: string } | null>(null)
  const text = typed !== null && typed.id === state.id ? typed.text : state.name
  const problem = setupNameProblem(account, state.id, text)
  const unchanged = text.trim() === state.name.trim()
  const save = () => {
    if (problem !== null || unchanged) return
    updateState((s) => renameSetup(s, text))
    setTyped(null)
  }
  return (
    <form
      style={NAME_ROW}
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <div style={NAME_FIELD}>
        <TextField
          label="Setup name"
          value={text}
          onChange={(next) => setTyped({ id: state.id, text: next })}
          error={problem ?? undefined}
        />
      </div>
      <div style={SAVE}>
        <Button type="submit" disabled={problem !== null || unchanged}>Save</Button>
      </div>
    </form>
  )
}

// The links of a section, under its lines. The Edit of What to monitor carries the page's one note, which
// says what every Edit does: the pin goes just after the link, as that is a button's place.
function SectionLinks({ id, links }: { id: SummarySection['id']; links: SummarySection['links'] }) {
  if (links.length === 0) return null
  return (
    <div style={LINKS}>
      {links.map(({ label, to, name }) => {
        const link = <Link to={to} aria-label={name} style={LINK}>{label}</Link>
        return (
          <Fragment key={label}>
            {id === 'monitor' ? <Noted note={LIVE_NOTES.summaryEdit} inline>{link}</Noted> : link}
          </Fragment>
        )
      })}
    </div>
  )
}

// Whether the visit comes from a save in step 2, which opens the page with { focus: 'monitor' } as the
// router state. State that is anything else, or none, asks for nothing.
function asksForMonitorFocus(arrival: unknown): boolean {
  return typeof arrival === 'object' && arrival !== null && 'focus' in arrival && arrival.focus === 'monitor'
}

export function SetupSummaryPage() {
  const state = useNetworkAgent()
  const monitorHeading = useRef<HTMLHeadingElement>(null)
  const focusMonitor = asksForMonitorFocus(useLocation().state)

  // A layout effect, so the focus moves as soon as the heading is on the page, before the browser can
  // drop the focus that left with the button. It acts on arrival, once: the effect runs again only if the
  // request itself changes, and not for a tick or an edit. (These hooks come before the redirect, as
  // hooks must; a visit before go live has no heading to focus.)
  useLayoutEffect(() => {
    if (focusMonitor) monitorHeading.current?.focus()
  }, [focusMonitor])

  if (!state.golive.started) return <Navigate to={OVERVIEW_PATH} replace />

  return (
    <NotesLayout>
      <div style={PAGE}>
        <div style={TITLE_ROW}>
          <h1 style={{ margin: 0 }}>Setup summary</h1>
          <NotesSwitch />
        </div>
        <div style={BACK}>
          <Link to={OVERVIEW_PATH} style={LINK}>Back to overview</Link>
        </div>
        <RecoveryPanel />
        {setupSummary(state).map(({ id, title, lines, notes, links }) => (
          <Section key={id} title={title} headingRef={id === 'monitor' ? monitorHeading : undefined}>
            {id === 'name' ? <NameField /> : (
              <Lines
                lines={lines}
                notes={notes}
                beside={id === 'machines' ? (line) => replaceBeside(state, line) : undefined}
              />
            )}
            <SectionLinks id={id} links={links} />
            {id === 'machines' && state.recovery.replacing === null && (
              <div style={INSTALL}>
                <p style={LEAD_IN}>{ADD_MACHINE}</p>
                <InstallCommand token={joinToken(state)} label={COPY_LABEL} />
              </div>
            )}
          </Section>
        ))}
      </div>
    </NotesLayout>
  )
}
