import type { NetworkAgentState, SetupMode, SetupStepKey } from '../types'

// The six setup steps in the order a customer works through them. `target` is the time goal
// shown next to each step.
export const SETUP_STEPS: Array<{ key: SetupStepKey; label: string; target: string }> = [
  { key: 'install', label: 'Install', target: 'About 2 min' },
  { key: 'monitor', label: 'What to monitor', target: 'About 3 min' },
  { key: 'discover', label: 'Discover', target: 'Up to 2 hours, in the background' },
  { key: 'exclude', label: 'Exclude devices', target: 'About 5 min' },
  { key: 'review', label: 'Review and customize', target: 'About 10 min' },
  { key: 'go-live', label: 'Go live', target: 'About 2 min, plus about 2 min per extra machine' },
]

// Takes `string | undefined` because that is what a route param is.
export function isSetupStepKey(v: string | undefined): v is SetupStepKey {
  return SETUP_STEPS.some((step) => step.key === v)
}

// Position of a step in SETUP_STEPS (0 for the first), or -1 for a key that is not a step.
export function stepIndex(key: SetupStepKey): number {
  return SETUP_STEPS.findIndex((step) => step.key === key)
}

// The step before `key`, which Back on a step opens. Install, the first, has none, and neither has a key
// that is not a step. Where Back goes from Install is for the page to decide.
export function previousStep(key: SetupStepKey): SetupStepKey | null {
  const i = stepIndex(key)
  return i > 0 ? SETUP_STEPS[i - 1].key : null
}

// The address of a step's page, which the route /network-agent/setup/:step opens.
export function setupPath(key: SetupStepKey): string {
  return `/network-agent/setup/${key}`
}

// The address of the Overview, the front door of the area. Back from the first step, the redirect from a
// page that has nothing to show yet (a step of an empty demo, the setup summary before go live) and the
// button of the empty Profiles and Flow pages, for a demo that has not started setup, all lead here.
// They take the address from this one constant, so they cannot drift apart.
export const OVERVIEW_PATH = '/network-agent'

// The address of the setup summary, the page behind Edit once the agent is live. It stands beside the
// setup steps' addresses and not under them, because the route of a step reads whatever follows
// /network-agent/setup/ as a step. The route, step 2's button once live, the Integrations row's Edit and
// the Overview's Edit setup all take it from here, so they cannot drift apart.
export const SETUP_SUMMARY_PATH = '/network-agent/setup-summary'

// The address of the Flow page, where the keep and drop choices of flow are made. The route, the nav's
// Flow link, the redirect from the Devices page's Flow tab and the setup summary's Edit flow all take it
// from here, so they cannot drift apart.
export const FLOW_PATH = '/network-agent/flow'

// Moves an empty demo to step 1. A demo that has started, or gone live, comes back unchanged.
export function startSetup(s: NetworkAgentState): NetworkAgentState {
  if (s.status !== 'empty') return s
  return { ...s, status: 'setup', currentStep: SETUP_STEPS[0].key }
}

// Finishing the current step moves to the next one. Finishing any other step, or the last
// one, changes nothing, and neither does a key that is not a step.
export function completeStep(s: NetworkAgentState, step: SetupStepKey): NetworkAgentState {
  const i = stepIndex(step)
  const hasNext = i >= 0 && i < SETUP_STEPS.length - 1
  if (step !== s.currentStep || !hasNext) return s
  return { ...s, currentStep: SETUP_STEPS[i + 1].key }
}

// A customer can open the current step and any step before it, never one further ahead.
export function isStepReachable(s: NetworkAgentState, step: SetupStepKey): boolean {
  const i = stepIndex(step)
  return i >= 0 && i <= stepIndex(s.currentStep)
}

// Step 1's simple or advanced choice. It only sets the mode: nothing the customer has set up is changed or
// lost by it. Going back to simple from advanced has rules of its own (phase 10), which come on top of this.
export function setSetupMode(s: NetworkAgentState, mode: SetupMode): NetworkAgentState {
  return s.mode === mode ? s : { ...s, mode }
}
