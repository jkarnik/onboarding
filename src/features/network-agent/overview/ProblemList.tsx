import { Fragment, useId, useState } from 'react'
import type { CSSProperties } from 'react'
import { Noted } from '../../../components/notes/Noted'
import { Button } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { clustersNotePin } from '../logic/clustersNote'
import { AGAIN_LEAD, NEW_MACHINE_LEAD, problems } from '../logic/fleetAlerts'
import type { Problem } from '../logic/fleetAlerts'
import { formatCount } from '../logic/targets'
import { LIVE_NOTES } from '../notes/liveNotes'
import { InstallCommand } from '../setup/InstallCommand'
import { AlertRow } from './AlertRow'

// The Overview's problems (step 7): what is wrong with the fleet right now, each as an alert row
// (AlertRow) of its own. A row starts with the problem's label as a chip, "Device or network issue"
// or "Agent or machine issue", and then says what is wrong in a sentence. The chip tells whose it is
// to put right: amber for something on the customer's side, in their devices or their network, and
// red for something with the Network Agent or the machines it runs on, which is the more serious.
// Device and network issues come first, as the logic lists them. With nothing wrong there is no row,
// and so no room is taken. The list keeps nothing of its own and works nothing out: the labels and
// sentences come from the saved demo through the logic, so the list follows a machine that joins and
// the upgrade as it rolls from one machine to the next.
//
// A problem about devices has "See them" beside it, which opens the list of the devices under the
// sentence, as the list of the devices more than one agent monitors opens (SharedDevices), and "Hide
// them" closes it again: "See it" and "Hide it" for the one device. The list is closed whenever the
// row comes on the page and is not saved: it is a look at something, not a setting. A problem about
// clusters shows the command that sets up a machine for them under the sentence (InstallCommand, with
// the clusters' ids as its NR_CLUSTERS), as the Overview's "Add a machine" does for a cluster, once for
// each list of clusters and lead, under the first problem that has it (commandRows). A problem
// that lists no cluster, `clusters: []`, shows the setup's own command, the one with no NR_CLUSTERS, and
// one with no `clusters` at all shows none. What the lead above the command says is for a new machine when
// clusters are listed and for running it again on each machine, without a cluster, when none is
// (NEW_MACHINE_LEAD, AGAIN_LEAD, written in logic/fleetAlerts.ts with the leads of the problems that
// have their own): a problem that has a `lead` shows it in place of the usual one.
//
// The access lists' note is pinned to the first problem of devices that don't accept SNMP from the
// failover machine (a problem for each cluster that has some can follow it), so it is there while one
// shows and once. The clusters' note is pinned to the first problem of a cluster that waits for its
// machine, when no cluster has a capacity alert and no row of the Machines table names its cluster
// (clustersNotePin decides, with the capacity alerts and the table), so it is there once.

// The colour of the chip of each kind of problem, from the theme. The chip is 12px text, which needs
// 4.5:1 against the panel it stands on: the amber has 5.7:1, and the red is the theme's red for words
// (--red-text, 6.6:1), because --red has only 3.8:1.
const CHIP_COLOR: Record<Problem['kind'], string> = {
  device: 'var(--amber)',
  agent: 'var(--red-text)',
}

// The chip, a small rounded outline in its colour with a gap to the sentence after it.
const CHIP: CSSProperties = {
  display: 'inline-block', marginRight: 10, padding: '1px 8px', borderRadius: 999, fontSize: 12,
}

// How many devices the list shows, the first ones the problem names. A setup can have thousands of
// devices down, and a list that long helps no one find one of them.
const SHOWN = 50

// The hostnames in columns of at least 200px, which the room under the sentence counts out, with a
// little room above them; and the line that says how many there are in all, in the grey of a hint.
const LIST: CSSProperties = {
  margin: '8px 0 0', padding: 0, listStyle: 'none', columnWidth: 200, columnGap: 16, fontSize: 13,
}
const MORE: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }

// The command under the sentence: the lead-in, then the command with its Copy button.
const COMMAND: CSSProperties = { margin: '12px 0 0' }
const LEAD: CSSProperties = { margin: '0 0 10px' }

// What the lead above a problem's command says: its own `lead`, else the one for a new machine when it lists
// clusters and the one for running the setup's command again when it lists none. Null for a problem that
// shows no command, which lists no `clusters` at all.
function leadOf({ clusters, lead }: Problem): string | null {
  if (clusters === undefined) return null
  return lead ?? (clusters.length > 0 ? NEW_MACHINE_LEAD : AGAIN_LEAD)
}

// The problems that show their command: the first problem of each pair of clusters and lead that has one.
// Two problems with the same pair ask for one action, so the command stands under the first and not twice
// (a cluster that waits for its machine while its flow is carried is two problems of the same cluster),
// and the setup's own command under two different leads is two actions and stays twice.
export function commandRows(list: readonly Problem[]): ReadonlySet<Problem> {
  const [seen, shown] = [new Set<string>(), new Set<Problem>()]
  for (const problem of list) {
    const lead = leadOf(problem)
    if (lead === null) continue
    const pair = JSON.stringify([problem.clusters, lead])
    if (seen.has(pair)) continue
    seen.add(pair)
    shown.add(problem)
  }
  return shown
}

// The devices of a problem, as a list of their hostnames, and under it, when it is cut short, how many
// there are in all.
export function DeviceList({ devices }: { devices: readonly string[] }) {
  return (
    <>
      <ul style={LIST}>
        {devices.slice(0, SHOWN).map((hostname) => <li key={hostname}>{hostname}</li>)}
      </ul>
      {devices.length > SHOWN && (
        <p style={MORE}>{`Showing ${SHOWN} of ${formatCount(devices.length)}.`}</p>
      )}
    </>
  )
}

// The button that opens and closes the list of the devices: "See them" and "Hide them" ("See it" and
// "Hide it" for the one device), marked expanded or not, with the list it opens as what it controls.
// It is described by the problem's sentence, since a page can have more than one of them.
export function SeeThem({ count, open, listId, textId, onToggle }: {
  count: number; open: boolean; listId: string; textId: string; onToggle: () => void
}) {
  return (
    <Button
      variant="ghost" size="small" aria-expanded={open} aria-controls={listId}
      aria-describedby={textId} onClick={onToggle}
    >
      {`${open ? 'Hide' : 'See'} ${count === 1 ? 'it' : 'them'}`}
    </Button>
  )
}

// One problem: its label as a chip in the colour of its kind, then its sentence. Under the sentence,
// the devices it is about while "See them" has opened the list, and the command for its clusters, which
// the list leaves out of a problem that asks for the same one as an earlier problem (commandRows).
export function ProblemRow({ problem, showCommand = true }: {
  problem: Readonly<Problem>; showCommand?: boolean
}) {
  const [open, setOpen] = useState(false)
  const listId = useId(), textId = useId()
  const color = CHIP_COLOR[problem.kind]
  const { devices, clusters } = problem
  const seeThem = devices === undefined || devices.length === 0 ? undefined : (
    <SeeThem
      count={devices.length} open={open} listId={listId} textId={textId}
      onToggle={() => setOpen(!open)}
    />
  )
  return (
    <AlertRow action={seeThem}>
      <span style={{ ...CHIP, color, border: `1px solid ${color}` }}>{problem.label}</span>
      <span id={textId}>{problem.text}</span>
      {devices !== undefined && <div id={listId}>{open && <DeviceList devices={devices} />}</div>}
      {showCommand && clusters !== undefined && (
        <div style={COMMAND}>
          <p style={LEAD}>{leadOf(problem)}</p>
          <InstallCommand clusters={clusters} />
        </div>
      )}
    </AlertRow>
  )
}

// The rows of the problems the fleet has, one after the other, to stand among the other alerts. A
// fragment, not a box of its own, so that its rows keep the same gap between them as the others do.
export function ProblemList() {
  const state = useNetworkAgent()
  const list = problems(state)
  const firstAccessList = list.find(({ accessList }) => accessList)
  const withCommand = commandRows(list)
  // The clusters' note is on the first problem of a cluster that waits for its machine when nothing else
  // carries it (clustersNotePin): the problem is the very object of the list.
  const pin = clustersNotePin(state)
  const clustersProblem = pin?.at === 'problem' ? pin.problem : undefined
  return (
    <>
      {list.map((problem) => {
        const key = `${problem.label} ${problem.text}`
        const showCommand = withCommand.has(problem)
        let row = <ProblemRow problem={problem} showCommand={showCommand} />
        if (problem === clustersProblem) row = <Noted note={LIVE_NOTES.liveClusters}>{row}</Noted>
        if (problem === firstAccessList) row = <Noted note={LIVE_NOTES.liveAccessLists}>{row}</Noted>
        return <Fragment key={key}>{row}</Fragment>
      })}
    </>
  )
}
