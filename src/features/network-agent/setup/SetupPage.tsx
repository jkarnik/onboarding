import type { ComponentType } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { ProgressSteps } from '../../../components/ui/ProgressSteps'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { SETUP_STEPS, completeStep, isSetupStepKey, isStepReachable, stepIndex } from '../logic/setup'
import type { NetworkAgentState, SetupStepKey } from '../types'
import { StepInstall } from './StepInstall'

// What the page hands every step view. A view calls onContinue when the customer finishes it.
export interface StepProps {
  onContinue: () => void
}

// Stands in for a step until its real view is built. The last step has no Continue, because
// there is nothing after it to continue to.
function placeholderFor(key: SetupStepKey): ComponentType<StepProps> {
  const index = stepIndex(key)
  const { label } = SETUP_STEPS[index]
  const isLast = index === SETUP_STEPS.length - 1
  return function StepPlaceholder({ onContinue }: StepProps) {
    return (
      <section>
        <h2 style={{ margin: '0 0 8px' }}>{label}</h2>
        <p style={{ margin: '0 0 16px', color: 'var(--muted)' }}>This step is built in a later phase.</p>
        {!isLast && <Button onClick={onContinue}>Continue</Button>}
      </section>
    )
  }
}

// The view for each step. Building a step means replacing its entry here.
const STEP_VIEWS: Record<SetupStepKey, ComponentType<StepProps>> = {
  install: StepInstall,
  monitor: placeholderFor('monitor'),
  discover: placeholderFor('discover'),
  review: placeholderFor('review'),
  unrecognized: placeholderFor('unrecognized'),
  'go-live': placeholderFor('go-live'),
}

const setupPath = (key: SetupStepKey) => `/network-agent/setup/${key}`

// The saved step comes from storage, which can hold anything. One that isn't a step counts as
// the first step, so the redirects below always lead to a real step and can't loop.
function withValidStep(s: NetworkAgentState): NetworkAgentState {
  return isSetupStepKey(s.currentStep) ? s : { ...s, currentStep: SETUP_STEPS[0].key }
}

// The page at /network-agent/setup/:step: the progress indicator, then the view for that step.
export function SetupPage() {
  const { step } = useParams()
  const navigate = useNavigate()
  const saved = withValidStep(useNetworkAgent())

  // An empty demo has no setup to show. This guard comes first, so no step view or Continue
  // button renders for it.
  if (saved.status === 'empty') return <Navigate to="/network-agent" replace />
  // A step that doesn't exist, or is further ahead than the customer has got, sends them back to
  // the step they are on.
  if (!isSetupStepKey(step) || !isStepReachable(saved, step)) {
    return <Navigate to={setupPath(saved.currentStep)} replace />
  }

  const index = stepIndex(step)
  const View = STEP_VIEWS[step]

  // Reached steps open; the open step and steps further ahead do nothing.
  const openStep = (i: number) => {
    const target = SETUP_STEPS[i].key
    if (i !== index && isStepReachable(saved, target)) navigate(setupPath(target))
  }

  // Finishing the saved step saves the next one as the place to resume. Finishing an earlier step
  // changes nothing in storage, and still moves on to the step after it.
  const onContinue = () => {
    updateState((x) => completeStep(withValidStep(x), step))
    const next = SETUP_STEPS[index + 1]
    if (next) navigate(setupPath(next.key))
  }

  return (
    <div>
      <h1 style={{ margin: '0 0 4px' }}>Deploy the Network Agent</h1>
      <p style={{ margin: '0 0 16px', color: 'var(--muted)' }}>
        {`Step ${index + 1} of ${SETUP_STEPS.length} · ${SETUP_STEPS[index].target}`}
      </p>
      <ProgressSteps steps={SETUP_STEPS} activeIndex={index} onStepClick={openStep} />
      <p style={{ margin: '16px 0 0', color: 'var(--muted)', fontSize: 13 }}>
        Setup saves as you go. You can leave and come back to this step.
      </p>
      <div style={{ marginTop: 20, paddingTop: 20, borderTop: '1px solid var(--border)' }}>
        <View onContinue={onContinue} />
      </div>
    </div>
  )
}
