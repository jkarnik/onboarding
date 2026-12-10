import { useId } from 'react'
import type { CSSProperties } from 'react'
import { CopyButton } from '../../../components/ui/CopyButton'
import { useNetworkAgent } from '../data/networkAgentStore'
import { allowList } from '../logic/allowList'
import type { AllowEntry } from '../logic/allowList'

// Step 6's "Addresses your devices must allow": a device answers SNMP only from the addresses on its
// access list, so each list below is for the devices it names (a cluster's, those in no cluster, or all)
// and holds the address of every machine that may poll them, the failover machine included. Each has
// its own Copy. The component works nothing out: the lists are allowList's, and a list grows as
// machines connect.

const HEADING = 'Addresses your devices must allow'

const INTRO =
  'A device answers SNMP only from the addresses on its access list. Add each list\'s addresses to the ' +
  'access list of the devices it is for, because any of those machines, the failover machine too, may ' +
  'poll them. A machine that connects later is added here.'

const NONE_YET = 'No machine has connected yet.'

const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace'

const SUBHEADING: CSSProperties = { margin: '24px 0 8px', fontSize: 15 }

// The line under the heading. It stops at a line length that reads well.
const LEAD: CSSProperties = { margin: '0 0 12px', maxWidth: 720, fontSize: 14 }

const ENTRIES: CSSProperties = { listStyle: 'none', margin: 0, padding: 0 }

const ENTRY: CSSProperties = { margin: '0 0 20px' }

const NAME: CSSProperties = { margin: '0 0 8px', fontSize: 14, fontWeight: 600 }

// The addresses of one list, side by side and wrapping to the room there is. An address does not wrap,
// so it is never cut in two.
const ADDRESSES: CSSProperties = {
  listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: 6,
}

const ADDRESS: CSSProperties = {
  padding: '4px 10px', fontFamily: MONO, fontSize: 13, whiteSpace: 'nowrap',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const QUIET: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }

// Room above Copy, which sits under the addresses.
const COPY: CSSProperties = { marginTop: 8 }

// A list's name as it reads inside a sentence: "devices in West", "all devices".
const inSentence = (label: string): string => label.charAt(0).toLowerCase() + label.slice(1)

// One list: its name and the addresses of its machines, with Copy, or a line that no machine has
// connected, which has nothing to copy. Copy puts the addresses on the clipboard one to a line, as an
// access list takes them.
function Entry({ entry }: { entry: AllowEntry }) {
  const { label, addresses } = entry
  return (
    <li style={ENTRY}>
      <h4 style={NAME}>{label}</h4>
      {addresses.length === 0 ? <p style={QUIET}>{NONE_YET}</p> : (
        <>
          <ul aria-label={`Addresses for ${inSentence(label)}`} style={ADDRESSES}>
            {addresses.map((address) => <li key={address}><code style={ADDRESS}>{address}</code></li>)}
          </ul>
          <div style={COPY}>
            {/* Named by its list ("Copy addresses for devices in West"), as the diagrams' Copy buttons
                name the address they copy, because the block has one for each list. */}
            <CopyButton text={addresses.join('\n')} label={`Copy addresses for ${inSentence(label)}`} />
          </div>
        </>
      )}
    </li>
  )
}

// The block: a list for each cluster in force and, last, one for devices in no cluster (all devices,
// when no cluster is in force), under a heading and the line that says what they are for.
export function AllowList() {
  const state = useNetworkAgent()
  const headingId = useId()
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} style={SUBHEADING}>{HEADING}</h3>
      <p style={LEAD}>{INTRO}</p>
      <ul style={ENTRIES}>
        {allowList(state).map((entry, i) => <Entry key={`${i} ${entry.label}`} entry={entry} />)}
      </ul>
    </section>
  )
}
