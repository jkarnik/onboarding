import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { startDiscoveryProblem } from '../logic/monitor'
import type { StepProps } from './SetupPage'
import { TargetsSection } from './TargetsSection'

// Stands in for a section that is built in a later task.
const PLACEHOLDER: CSSProperties = {
  margin: '0 0 20px', padding: '12px 16px', color: 'var(--muted)',
  border: '1px dashed var(--border)', borderRadius: 'var(--radius)',
}

// Step 2: what to scan, which credentials to try, and whether to collect flow and syslog. Start
// discovery unlocks when startDiscoveryProblem has nothing left to say, and until then it shows
// that problem beside the button.
export function StepMonitor({ onContinue }: StepProps) {
  const state = useNetworkAgent()
  const problem = startDiscoveryProblem(state)

  return (
    <section style={{ maxWidth: 640 }}>
      <h2 style={{ margin: '0 0 8px' }}>Tell us what to monitor</h2>
      <p style={{ margin: '0 0 16px', color: 'var(--muted)' }}>
        Nothing else is needed before discovery: the ranges to scan and the credentials to try.
      </p>
      <TargetsSection />
      {/* The credentials editor replaces this section. */}
      <section style={PLACEHOLDER}>SNMP credentials to try</section>
      {/* The flow and syslog questions replace this section. */}
      <section style={PLACEHOLDER}>Flow and syslog</section>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Button disabled={problem !== null} onClick={onContinue}>Start discovery</Button>
        {problem !== null && <span style={{ color: 'var(--muted)', fontSize: 13 }}>{problem}</span>}
      </div>
    </section>
  )
}
