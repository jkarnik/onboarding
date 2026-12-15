import type { CSSProperties } from 'react'
import { TextArea } from '../../../components/ui/TextArea'
import { updateState, useNetworkAgent, useNetworkAgentAccount } from '../data/networkAgentStore'
import { monitorTargets, setNeverScanText, setTargetsText } from '../logic/monitor'
import { rangeOverlaps } from '../logic/ownership'
import { MONITORED_BY_SEVERAL } from '../logic/sharedDevices'
import { formatCount, type TargetEntry, type TargetProblem } from '../logic/targets'

// No margin under it: step 2 puts the 20px on a box outside the note round this card (StepMonitor), so
// the note's card sits 8px under it and not 28.
const PANEL: CSSProperties = {
  margin: 0, padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

const LINES: CSSProperties = { margin: '0 0 12px', paddingLeft: 20, fontSize: 13 }

// One example for each way to write a line, shown in the empty box.
const EXAMPLES = ['10.64.0.0/16', '10.10.5.20', '10.10.1.1-10.10.1.200'].join('\n')

// A number of addresses written out: "1 IP", "65,536 IPs".
const ips = (n: number) => `${formatCount(n)} ${n === 1 ? 'IP' : 'IPs'}`

// The lines of the box that were read, each with the number of IPs it covers.
export function EntryList({ entries }: { entries: TargetEntry[] }) {
  if (entries.length === 0) return null
  return (
    <ul style={LINES}>
      {entries.map((entry) => (
        <li key={entry.line} style={{ padding: '2px 0' }}>{`${entry.text} — ${ips(entry.count)}`}</li>
      ))}
    </ul>
  )
}

// The lines of the box that could not be read, in red, each with its line number in the box and
// the reason. Blank lines are counted, so the number is where the customer will find the line.
export function ProblemList({ problems }: { problems: TargetProblem[] }) {
  if (problems.length === 0) return null
  return (
    <ul style={LINES}>
      {problems.map((problem) => (
        <li key={problem.line} style={{ padding: '2px 0', color: 'var(--red)' }}>
          {`Line ${problem.line}: ${problem.text} — ${problem.message}`}
        </li>
      ))}
    </ul>
  )
}

// What the overlap comes to, said after each line: the devices both setups monitor are monitored by
// each, and step 4 shows them as MONITORED_BY_SEVERAL, its choice of Show. The wording is the spec's.
const BOTH = `Devices both setups monitor will show '${MONITORED_BY_SEVERAL}'.`

// The ranges that share an address with another setup's, in amber, a line for each range and setup
// as rangeOverlaps words it, with what the overlap comes to (BOTH). Nothing is blocked: it is a
// warning and not a problem to fix, so it is amber and not red, and Continue does not wait for it.
function OverlapList({ overlaps }: { overlaps: string[] }) {
  if (overlaps.length === 0) return null
  return (
    <ul style={LINES}>
      {overlaps.map((overlap) => (
        <li key={overlap} style={{ padding: '2px 0', color: 'var(--amber)' }}>
          {`${overlap}. ${BOTH}`}
        </li>
      ))}
    </ul>
  )
}

// How many addresses a Never scan box skips, in muted words under it, said once the list skips any.
export function SkipLine({ count }: { count: number }) {
  return (
    <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }}>
      {`Never scan skips ${ips(count)}`}
    </p>
  )
}

// What step 2 scans: the ranges and addresses to visit, the ones never to touch, and how many IPs
// and how long that makes. Each box is saved as it is typed, and every line is checked at once. A
// heading sits over each box and says what it is for, so the box's own label is kept out of sight.
// With several setups, a range that overlaps another setup's is flagged under the ranges box. The
// other setups' ranges are in the account and not in this setup, so the flag is worked out from it.
// "Never scan skips N IPs" sits under the setup's own box and counts what that list takes off (the
// clusters' ranges too), so it is not there while the box is empty, whatever a cluster's own list skips.
export function TargetsSection() {
  const state = useNetworkAgent()
  const account = useNetworkAgentAccount()
  const { entries, problems, excluded, ipCount, skipped, neverScanSkipped, estimate } = monitorTargets(state)
  const overlaps = rangeOverlaps(account, state.id)

  return (
    <section style={PANEL}>
      <h3 style={SUBHEADING}>IP ranges and individual IPs</h3>
      <TextArea
        label="IP ranges and individual IPs"
        value={state.monitor.targetsText}
        onChange={(text) => updateState((s) => setTargetsText(s, text))}
        placeholder={EXAMPLES}
        rows={6}
        hint="One per line: a CIDR range, a single IP, or a start–end range."
        monospace
        hideLabel
      />
      <EntryList entries={entries} />
      <ProblemList problems={problems} />
      <OverlapList overlaps={overlaps} />
      <h3 style={{ ...SUBHEADING, margin: '16px 0 8px' }}>Never scan (optional)</h3>
      <TextArea
        label="Never scan"
        value={state.monitor.neverScanText}
        onChange={(text) => updateState((s) => setNeverScanText(s, text))}
        rows={3}
        hint="Same formats. These addresses are never touched."
        monospace
        hideLabel
      />
      <ProblemList problems={excluded.problems} />
      {ipCount === 0 ? (
        // With addresses listed anywhere in step 2, the setup's or a cluster's, it is the never-scan lists
        // that left none, not boxes still empty. `skipped` counts every address listed that they took off.
        <p style={{ margin: '12px 0 0', color: 'var(--muted)' }}>
          {skipped > 0 ? 'Nothing left to scan' : 'No addresses yet'}
        </p>
      ) : (
        <p style={{ margin: '12px 0 0' }}>{`${ips(ipCount)} to scan · Discovery ${estimate}`}</p>
      )}
      {neverScanSkipped > 0 && <SkipLine count={neverScanSkipped} />}
    </section>
  )
}
