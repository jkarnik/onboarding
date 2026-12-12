import type { NetworkAgentState, SetupMode, SetupStepKey } from '../types'
import { listOf } from './planText'
import { secretCredentials, secretsInOtherLists } from './secretManagers'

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

// The name of the part for the secret manager, which the refusal words apart from the others.
const SECRET_MANAGER_PART = 'the secret manager'

// The parts of an advanced setup that keep it advanced, one check each and in the order a refusal names
// them. A check gives the part's name as the sentence says it ("the 4 clusters"), or null when the part
// is not in use. A part a later phase adds is one more entry here and one more test.
const ADVANCED_PARTS: ReadonlyArray<(s: NetworkAgentState) => string | null> = [
  // Step 2's clusters, not only those in force: once the first discovery is done, a cluster added and
  // not yet saved is not in force, but its next Save would put it in force in a setup that shows no
  // Clusters section to remove it from. A cluster counts as one part whatever it has of its own.
  ({ monitor: { clusters } }) =>
    clusters.length === 0 ? null : clusters.length === 1 ? 'the cluster' : `the ${clusters.length} clusters`,
  // A cluster removed after go live leaves its machines set up for it (removeCluster), and a simple
  // setup has no command to run them again without it.
  ({ monitor, machines }) => {
    const ids = new Set(monitor.clusters.map((c) => c.id))
    return machines.some((m) => m.clusters.some((id) => !ids.has(id)))
      ? 'the machines still set up for a removed cluster'
      : null
  },
  ({ install }) => (install.registry.source === 'company' ? 'the company registry' : null),
  // An SNMPv3 credential kept in a secret manager, in force or held by step 2: a simple setup offers no
  // choice of where a credential is kept, so it could never move one back. Like a cluster, one that step 2
  // holds and has not saved counts, since its next Save would put it in force in a simple setup (the
  // id '' is no cluster's, so secretsInOtherLists counts every list of step 2).
  (s) => (secretCredentials(s).length > 0 || secretsInOtherLists(s, '') > 0 ? SECRET_MANAGER_PART : null),
  ({ polling }) => (Object.keys(polling.overrides).length > 0 ? 'the polling overrides' : null),
]

// What an advanced setup uses that a simple one doesn't show, by name and in the order of ADVANCED_PARTS.
// A Local profile in the account doesn't count, whichever setup made it.
export function advancedInUse(s: NetworkAgentState): string[] {
  return ADVANCED_PARTS.flatMap((part) => part(s) ?? [])
}

// Why the setup can't go back to simple, or null when it can: "Remove the 4 clusters and the company
// registry first." The secret manager is not removed but emptied, by moving its credentials, so it is told
// in a sentence of its own after the parts to remove: "Keep every SNMPv3 credential in New Relic first."
export function simpleRefusal(s: NetworkAgentState): string | null {
  const inUse = advancedInUse(s)
  const removals = inUse.filter((part) => part !== SECRET_MANAGER_PART)
  const sentences = [
    ...(removals.length > 0 ? [`Remove ${listOf(removals)} first.`] : []),
    ...(removals.length < inUse.length ? ['Keep every SNMPv3 credential in New Relic first.'] : []),
  ]
  return sentences.length === 0 ? null : sentences.join(' ')
}

// Step 1's simple or advanced choice. A setup can go advanced at any time and it only sets the mode:
// nothing the customer has set up is changed or lost by it. It goes back to simple only while nothing
// advanced is in use (simpleRefusal), and until then the same state comes back.
export function setSetupMode(s: NetworkAgentState, mode: SetupMode): NetworkAgentState {
  if (s.mode === mode) return s
  return mode === 'simple' && simpleRefusal(s) !== null ? s : { ...s, mode }
}
