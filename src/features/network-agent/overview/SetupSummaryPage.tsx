import { Fragment, useId, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Noted } from '../../../components/notes/Noted'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { NotesSwitch } from '../../../components/notes/NotesSwitch'
import { Button, buttonLinkStyle } from '../../../components/ui/Button'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent, useNetworkAgentAccount } from '../data/networkAgentStore'
import { clustersInForce } from '../logic/clusters'
import { REGISTRY_ADDRESS_NEEDED, commandAddress, setRegistryAddress } from '../logic/install'
import { joinToken } from '../logic/recovery'
import { OVERVIEW_PATH, setSetupMode, simpleRefusal } from '../logic/setup'
import { renameSetup, setupNameProblem } from '../logic/setups'
import { setupSummary } from '../logic/setupSummary'
import type { SummarySection } from '../logic/setupSummary'
import { LIVE_NOTES } from '../notes/liveNotes'
import { InstallCommand } from '../setup/InstallCommand'
import { RecoveryPanel } from './RecoveryPanel'

// The setup summary: the page behind Edit once the agent is live, which the Integrations row's Edit, the
// Overview's Edit setup and step 2's button once live all open. Top to bottom: the title row, with the
// Notes switch; the way back; what the Overview says of a machine that stopped responding and the one
// that takes its place (RecoveryPanel), so the failure, its one Replace machine for each machine that
// stopped responding, the box for the new machine, with the focus moves that go with it, and the line
// about where it was restored from show here too; and a section for each part of the setup (Name,
// Install, Machines, What to monitor, Excluded devices, Profiles and polling, Flow while flow is live,
// Deployment plan), each a list of its lines and the links to the page or step that changes it. The Name
// section is a field, with Save beside it, in place of a list (NameField), and the page keeps only what is
// typed in it. Install says step 1's settings: its Setup type line has Switch to advanced, or Switch to
// simple, at its end (SetupTypeSwitch), and with the company's registry its Images line has Edit address
// at its end, which opens a field in the line (EditAddress). Under the machines, the command that
// adds a machine is followed by one for each cluster in force, which carries the cluster's id. The
// sections, their lines and their links come from the saved demo through the logic (setupSummary), so the
// page follows an edit, the scan of an added range, a machine that fails and the one that replaces it.
// Before monitoring has started there is nothing to summarize, so a visit goes to the Overview, which
// shows the pitch, with a way to start setup or to resume it at the step it is on. The whole page is in
// a notes layout, which holds one note, on the Edit of What to monitor (the one note for every Edit).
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

// A line. Every line but the first has a line above it that divides it from the one before.
const LINE: CSSProperties = { padding: '10px 14px' }
const DIVIDED: CSSProperties = { ...LINE, borderTop: '1px solid var(--border)' }
const NOTE: CSSProperties = { margin: 0, padding: '10px 14px', borderTop: '1px solid var(--border)' }
// A line with a control at its end: the words and the control share the row, and wrap where there is no
// room, the field a control opens taking a row of its own.
const WITH_CONTROL: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px 12px',
}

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
// A cluster's command stands under the one that adds a machine, with its own lead-in, as clear of it.
const CLUSTER_COMMAND: CSSProperties = { margin: '16px 0 0' }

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

// The lines of a section, one list item each, in the order the logic gives them. A line may have a
// control of the page's own at its end (`beside` gives it, from the line's words): the Install section
// has Edit address there. A line is keyed by its place, so a control that is open stays the same one when
// the words of its line change, as they do once what it edits is saved. A section that
// has `notes` (What to monitor) shows them under the list, in the same box, in one live region
// (`role="status"`) that is on the page even when it holds nothing, so that a screen reader says what is
// written into it. The region belongs to the section, so a note whose words change stays in the same
// element, and the notes are keyed by their place and not by their words, which would make a new element
// of each change.
function Lines({ lines, notes, beside }: {
  lines: readonly string[]; notes?: readonly string[]; beside?: (line: string) => ReactNode
}) {
  return (
    <div style={BOX}>
      <ul style={LIST}>
        {lines.map((line, i) => {
          const control = beside?.(line)
          return (
            <li key={i} style={{ ...(i === 0 ? LINE : DIVIDED), ...(control ? WITH_CONTROL : null) }}>
              {control ? <><span>{line}</span>{control}</> : line}
            </li>
          )
        })}
      </ul>
      {notes !== undefined && (
        <div role="status">
          {notes.map((note, i) => <p key={i} style={NOTE}>{note}</p>)}
        </div>
      )}
    </div>
  )
}

// The Name section: the setup's name in a field, with Save beside it. What is typed is kept here, with
// the setup it was typed for, so that another setup shows its own name; until something is typed the field
// shows the saved name. Unlike step 1, which saves a name as it is typed, the name is saved by Save (or
// Enter), since a save is a version of the setup's history. A name that will not do (setupNameProblem:
// empty, or another setup's) has its problem under the field and Save off, and nothing is saved. Save is
// off as well when the field holds the name the setup has, spaces round it aside (they make no other
// name, and a version of them would read as the one before), which is also how a saved name shows. The
// saved name is kept as typed, spaces and all, and the field goes back to showing it. Pressing Save turns
// Save off, which would drop the focus to the page, so the focus goes to the field, where it stays.
function NameField() {
  const state = useNetworkAgent()
  const account = useNetworkAgentAccount()
  const field = useRef<HTMLDivElement>(null)
  const [typed, setTyped] = useState<{ id: string; text: string } | null>(null)
  const text = typed !== null && typed.id === state.id ? typed.text : state.name
  const problem = setupNameProblem(account, state.id, text)
  const unchanged = text.trim() === state.name.trim()
  const save = () => {
    if (problem !== null || unchanged) return
    updateState((s) => renameSetup(s, text))
    setTyped(null)
    field.current?.querySelector('input')?.focus()
  }
  return (
    <form
      style={NAME_ROW}
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <div ref={field} style={NAME_FIELD}>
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

// What the field of Edit address says under it while it holds an address: when the machines use it. While
// it holds none, it says REGISTRY_ADDRESS_NEEDED, which is also why Save is off.
const ADDRESS_HINT = 'Machines use the saved address from their next image pull.'

// The switch of the setup type line is its button and, while the button is off, the reason beside it, in
// the quiet words of a reason a button is off (as under Continue in the steps).
const SWITCH: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px' }
const REASON: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// The field Edit address opens takes a row of its own under the Images line, with Save and Cancel under it.
const EDITOR: CSSProperties = { flexBasis: '100%' }
const EDITOR_BUTTONS: CSSProperties = { display: 'flex', gap: 8 }

// Edit address, at the end of the Images line of a company registry: it opens a field with the address
// the setup has, and Save keeps the one typed (setRegistryAddress, which is as usable once the setup is
// live as before), so the machines use it from their next image pull and every command after this one
// names it. Nothing is saved until Save, Save is off while the address is as it was and while it is
// blank (an address that is no address would leave the setup with no command), and Cancel leaves the
// address alone. Save is off as well for the address with a closing slash added or dropped, which names
// the same image (commandAddress). The field is a form, so Enter saves, as the press of Save does, and
// Escape cancels, as Cancel does. The focus goes into the field when it opens and back to Edit address
// when it closes, since the button that was pressed has gone.
function EditAddress() {
  const address = useNetworkAgent().install.registry.address
  const [text, setText] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const closed = useRef(false)
  const open = text !== null
  useLayoutEffect(() => {
    if (open) root.current?.querySelector('input')?.focus()
    else if (closed.current) root.current?.querySelector('button')?.focus()
  }, [open])
  const close = () => {
    closed.current = true
    setText(null)
  }
  const blank = open && text.trim() === ''
  const unchanged = open && commandAddress(text) === commandAddress(address)
  const save = () => {
    if (!open || blank || unchanged) return
    updateState((s) => setRegistryAddress(s, text))
    close()
  }
  return (
    <div ref={root} style={open ? EDITOR : undefined}>
      {open ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close()
          }}
        >
          <TextField
            label="Registry address"
            value={text}
            onChange={setText}
            error={blank ? REGISTRY_ADDRESS_NEEDED : undefined}
            hint={ADDRESS_HINT}
          />
          <div style={EDITOR_BUTTONS}>
            <Button type="submit" disabled={blank || unchanged}>Save</Button>
            <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
          </div>
        </form>
      ) : (
        <Button variant="ghost" onClick={() => setText(address)}>Edit address</Button>
      )}
    </div>
  )
}

// The control of the setup type line: Switch to advanced in a simple setup, Switch to simple in an
// advanced one. The switch is a version of the history, as the store records it (setSetupMode). Switch to
// simple is off while something advanced is in use, with the reason beside it (simpleRefusal) and read
// out as the button's description, and on again once the last part is removed. The button stays the same
// element through a switch, so it keeps the focus the press gave it.
function SetupTypeSwitch() {
  const state = useNetworkAgent()
  const reasonId = useId()
  const toSimple = state.mode === 'advanced'
  const refusal = toSimple ? simpleRefusal(state) : null
  return (
    <span style={SWITCH}>
      <Button
        variant="ghost"
        disabled={refusal !== null}
        aria-describedby={refusal === null ? undefined : reasonId}
        onClick={() => updateState((s) => setSetupMode(s, toSimple ? 'simple' : 'advanced'))}
      >
        {toSimple ? 'Switch to simple' : 'Switch to advanced'}
      </Button>
      {refusal !== null && <span id={reasonId} style={REASON}>{refusal}</span>}
    </span>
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

  // The control at the end of a line of Install: the switch by the setup type line, and Edit address by
  // the Images line of a company registry (New Relic's has no address to edit, and a simple setup has no
  // Images line).
  const installControl = (line: string): ReactNode =>
    line.startsWith('Setup type: ')
      ? <SetupTypeSwitch />
      : line.startsWith('Images: ') && state.install.registry.source === 'company' ? <EditAddress /> : null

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
            {id === 'name' ? (
              <NameField />
            ) : (
              <Lines lines={lines} notes={notes} beside={id === 'install' ? installControl : undefined} />
            )}
            <SectionLinks id={id} links={links} />
            {id === 'machines' && state.recovery.replacing === null && (
              <div style={INSTALL}>
                <p style={LEAD_IN}>{ADD_MACHINE}</p>
                <InstallCommand token={joinToken(state)} label={COPY_LABEL} />
                {clustersInForce(state).map((cluster) => (
                  <div key={cluster.id} style={CLUSTER_COMMAND}>
                    <p style={LEAD_IN}>{`To add a machine for ${cluster.name}, run this command on it.`}</p>
                    <InstallCommand
                      token={joinToken(state)}
                      label={`${COPY_LABEL} for ${cluster.name}`}
                      clusters={[cluster.id]}
                    />
                  </div>
                ))}
              </div>
            )}
          </Section>
        ))}
      </div>
    </NotesLayout>
  )
}
