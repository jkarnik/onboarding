import type { CSSProperties } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { problems } from '../logic/fleetAlerts'
import type { Problem } from '../logic/fleetAlerts'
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

// One problem: its label as a chip in the colour of its kind, then its sentence.
function ProblemRow({ problem }: { problem: Readonly<Problem> }) {
  const color = CHIP_COLOR[problem.kind]
  return (
    <AlertRow>
      <span style={{ ...CHIP, color, border: `1px solid ${color}` }}>{problem.label}</span>
      <span>{problem.text}</span>
    </AlertRow>
  )
}

// The rows of the problems the fleet has, one after the other, to stand among the other alerts. A
// fragment, not a box of its own, so that its rows keep the same gap between them as the others do.
export function ProblemList() {
  return (
    <>
      {problems(useNetworkAgent()).map((problem) => (
        <ProblemRow key={`${problem.label} ${problem.text}`} problem={problem} />
      ))}
    </>
  )
}
