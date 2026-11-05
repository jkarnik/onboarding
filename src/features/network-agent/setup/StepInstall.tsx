import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Select } from '../../../components/ui/Select'
import { useNetworkAgent } from '../data/networkAgentStore'
import { ACCOUNTS, REGIONS, TOKEN_EXPIRY } from '../data/sampleData'
import { isAgentConnected, machineSummary, preflightDone } from '../logic/install'
import type { Machine } from '../types'
import { InstallCommand } from './InstallCommand'
import { PreflightList } from './PreflightList'
import type { StepProps } from './SetupPage'
import { StepFooter } from './StepFooter'

const PREREQUISITES = [
  'A machine that runs Docker',
  'Outbound HTTPS to New Relic',
  'Network reach to the devices you want to monitor',
]

// What the step says once every check has its result, depending on whether the clock still warns.
const ALL_PASSED = 'All checks passed.'
const ONE_WARNING = '1 warning. You can continue, but fix it before you rely on flow data.'

// What Continue says beside it while it is off. Not the panel's "Waiting for the agent to connect…".
const NOT_CONNECTED = 'Waiting for the agent to connect.'
const CHECKS_RUNNING = 'The checks are still running.'

const PANEL: CSSProperties = {
  margin: '0 0 20px', padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

const NOTE: CSSProperties = { margin: '12px 0 0', color: 'var(--muted)', fontSize: 13 }

// The Selects take { value, label } pairs, and for these lists the two are the same text.
const toOptions = (values: string[]) => values.map((value) => ({ value, label: value }))

// The machine that has connected, on one line, with a green dot.
function MachineCard({ machine }: { machine: Machine }) {
  return (
    <div style={{ ...PANEL, margin: '20px 0 0', display: 'flex', alignItems: 'center', gap: 10 }}>
      <span
        aria-hidden="true"
        style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--green)' }}
      />
      <span>{machineSummary(machine)}</span>
    </div>
  )
}

// Step 1: what the machine needs, where the data goes, and the one command that installs the
// agent. Once the agent connects, the preflight checks run under its machine card, and Continue
// unlocks when they have all run. Until then it says what it is waiting for, first the connection
// and then the checks.
export function StepInstall({ onBack, onContinue }: StepProps) {
  const state = useNetworkAgent()
  // The account and region are picked on screen only; neither choice is saved.
  const [account, setAccount] = useState(ACCOUNTS[0])
  const [region, setRegion] = useState(REGIONS[0])
  const connected = isAgentConnected(state)
  // Continue needs the agent connected and every check finished. A warning does not hold it back.
  const canContinue = connected && preflightDone(state)
  const reason = canContinue ? null : connected ? CHECKS_RUNNING : NOT_CONNECTED
  const hasWarning = Object.values(state.install.preflight).includes('warn')

  return (
    <section style={{ maxWidth: 640 }}>
      <h2 style={{ margin: '0 0 16px' }}>Install the agent</h2>
      <div style={PANEL}>
        <h3 style={SUBHEADING}>Before you start</h3>
        <ul style={{ margin: 0, paddingLeft: 20, color: 'var(--muted)' }}>
          {PREREQUISITES.map((item) => <li key={item} style={{ padding: '2px 0' }}>{item}</li>)}
        </ul>
      </div>
      <Select label="Account" value={account} onChange={setAccount} options={toOptions(ACCOUNTS)} />
      <Select label="Data region" value={region} onChange={setRegion} options={toOptions(REGIONS)} />
      <h3 style={{ ...SUBHEADING, margin: '20px 0 8px' }}>Run this command on the machine</h3>
      <InstallCommand />
      <p style={NOTE}>
        {`Registration token expires in ${TOKEN_EXPIRY}. Use the same command for every machine you add.`}
      </p>
      <p style={{ ...NOTE, margin: '4px 0 0' }}>
        That's the only command. Everything after it happens here, with no config files.
      </p>
      {connected ? (
        <MachineCard machine={state.machines[0]} />
      ) : (
        <p role="status" style={{ ...NOTE, margin: '20px 0 0' }}>Waiting for the agent to connect…</p>
      )}
      <PreflightList />
      {canContinue && (
        <p style={{ margin: '12px 0 0', color: hasWarning ? 'var(--amber)' : 'var(--green)' }}>
          {hasWarning ? ONE_WARNING : ALL_PASSED}
        </p>
      )}
      <StepFooter onBack={onBack} onContinue={onContinue} reason={reason} />
    </section>
  )
}
