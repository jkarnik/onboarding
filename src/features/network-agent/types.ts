import type { SnmpCredential } from './logic/credentials'

export type SetupStepKey = 'install' | 'monitor' | 'discover' | 'review' | 'unrecognized' | 'go-live'

export type AgentStatus = 'empty' | 'setup' | 'live'

export interface Machine {
  name: string
  vcpu: number
  memoryGb: number
  dockerVersion: string
  status: 'connected' | 'offline'
}

export type PreflightCheckId = 'docker' | 'permissions' | 'outbound' | 'ports' | 'resources' | 'clock'

export type PreflightStatus = 'pending' | 'running' | 'pass' | 'warn'

export interface InstallState {
  waitTicks: number
  preflight: Record<PreflightCheckId, PreflightStatus>
  clockRechecked: boolean
}

// What the customer has told us in step 2, "Tell us what to monitor". The two texts are what was
// typed, one entry per line. Credentials are tried in list order, and each one's id comes from the
// counter: `cred-${nextCredentialSeq}`. Flow and syslog are the two yes/no questions, and each
// "yes" starts a listener. The extra flow listener is for Cisco ASA, NBAR and Palo Alto flow and
// can only be on while flow is.
export interface MonitorState {
  targetsText: string
  neverScanText: string
  credentials: SnmpCredential[]
  nextCredentialSeq: number
  flow: boolean
  syslog: boolean
  extraFlowListener: boolean
}

export interface NetworkAgentState {
  status: AgentStatus
  currentStep: SetupStepKey
  machines: Machine[]
  install: InstallState
  monitor: MonitorState
}
