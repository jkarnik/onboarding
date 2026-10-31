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

export interface NetworkAgentState {
  status: AgentStatus
  currentStep: SetupStepKey
  machines: Machine[]
  install: InstallState
}
