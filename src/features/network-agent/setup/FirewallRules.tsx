import type { CSSProperties } from 'react'
import { CopyButton } from '../../../components/ui/CopyButton'
import { useNetworkAgent } from '../data/networkAgentStore'
import { RULES_NEED_REGION, firewallRules } from '../logic/firewall'

const LIST: CSSProperties = { margin: 0, paddingLeft: 20, color: 'var(--muted)' }
const ITEM: CSSProperties = { padding: '2px 0' }

// The firewall rules for the setup's chosen region, as list items beside the other things step 1's
// "Before you start" asks for, and one Copy for all of them. Until a region is picked there is nothing
// to name, so the list asks for one and there is nothing to copy. The button says "Copy rules" and not
// "Copy", which is what the install command's button says: a page with both would have two of the same.
export function FirewallRules() {
  const rules = firewallRules(useNetworkAgent())
  if (rules.length === 0) {
    return (
      <ul style={LIST}>
        <li style={ITEM}>{RULES_NEED_REGION}</li>
      </ul>
    )
  }
  return (
    <>
      <ul style={LIST}>
        {rules.map((rule) => <li key={rule.text} style={ITEM}>{rule.text}</li>)}
      </ul>
      <div style={{ marginTop: 8 }}>
        <CopyButton text={rules.map((rule) => rule.text).join('\n')} label="Copy rules" />
      </div>
    </>
  )
}
