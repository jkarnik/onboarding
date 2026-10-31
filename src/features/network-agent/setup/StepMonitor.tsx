import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { startDiscovery } from '../logic/discovery'
import { startDiscoveryProblem } from '../logic/monitor'
import { CredentialsSection } from './CredentialsSection'
import { ListenersSection } from './ListenersSection'
import type { StepProps } from './SetupPage'
import { TargetsSection } from './TargetsSection'

// Step 2: what to scan, which credentials to try, and whether to collect flow and syslog. Start
// discovery unlocks when startDiscoveryProblem has nothing left to say, and until then it shows
// that problem beside the button. Pressing it starts discovery over a snapshot of this step, and
// only then moves on, so the snapshot is saved before the page saves step 3 as the place to resume.
// Pressing it again after changing the ranges, the never-scan list or the credentials starts a new
// discovery and takes a setup that had moved past step 3 back to it; a changed flow or syslog
// answer only updates the snapshot.
export function StepMonitor({ onContinue }: StepProps) {
  const state = useNetworkAgent()
  const problem = startDiscoveryProblem(state)

  const startAndContinue = () => {
    updateState(startDiscovery)
    onContinue()
  }

  return (
    <section style={{ maxWidth: 640 }}>
      <h2 style={{ margin: '0 0 8px' }}>Tell us what to monitor</h2>
      <p style={{ margin: '0 0 16px', color: 'var(--muted)' }}>
        Nothing else is needed before discovery: the ranges to scan and the credentials to try.
      </p>
      <TargetsSection />
      <CredentialsSection />
      <ListenersSection />
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Button disabled={problem !== null} onClick={startAndContinue}>Start discovery</Button>
        {problem !== null && <span style={{ color: 'var(--muted)', fontSize: 13 }}>{problem}</span>}
      </div>
    </section>
  )
}
