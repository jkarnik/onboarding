import type { ComponentType } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { buttonLinkStyle } from '../../../components/ui/Button'
import { ProgressSteps } from '../../../components/ui/ProgressSteps'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  SETUP_STEPS, SETUP_SUMMARY_PATH, completeStep, isSetupStepKey, isStepReachable, setupPath,
  stepIndex,
} from '../logic/setup'
import type { SetupStepKey } from '../types'
import { StepDiscover } from './StepDiscover'
import { StepGoLive } from './StepGoLive'
import { StepInstall } from './StepInstall'
import { StepMonitor } from './StepMonitor'
import { StepReview } from './StepReview'
import { StepUnrecognized } from './StepUnrecognized'

// What the page hands every step view. A view calls onContinue when the customer finishes it.
export interface StepProps {
  onContinue: () => void
}

// The view for each step. The last step, Go live, has no Continue, because there is nothing after it
// to continue to.
const STEP_VIEWS: Record<SetupStepKey, ComponentType<StepProps>> = {
  install: StepInstall,
  monitor: StepMonitor,
  discover: StepDiscover,
  review: StepReview,
  unrecognized: StepUnrecognized,
  'go-live': StepGoLive,
}

// The page at /network-agent/setup/:step: the progress indicator, then the view for that step.
// A saved step is repaired when it loads and every updater writes a real step, so the redirects
// below always lead to a real step and can't loop. Once monitoring has started, the setup summary
// links into these steps and no step leads back to it, so every step has a ghost "Back to setup
// summary" link above its content, in the look of the other ghost links (BackToSetupLink).
export function SetupPage() {
  const { step } = useParams()
  const navigate = useNavigate()
  const saved = useNetworkAgent()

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
    updateState((x) => completeStep(x, step))
    const next = SETUP_STEPS[index + 1]
    if (next) navigate(setupPath(next.key))
  }

  return (
    <div>
      <h1 style={{ margin: '0 0 4px' }}>Deploy the Network Agent</h1>
      <p style={{ margin: '0 0 16px', color: 'var(--muted)' }}>
        {`Step ${index + 1} of ${SETUP_STEPS.length} · ${SETUP_STEPS[index].target}`}
      </p>
      <ProgressSteps
        steps={SETUP_STEPS}
        activeIndex={index}
        reachedIndex={stepIndex(saved.currentStep)}
        onStepClick={openStep}
      />
      <p style={{ margin: '16px 0 0', color: 'var(--muted)', fontSize: 13 }}>
        Setup saves as you go. You can leave and come back to this step.
      </p>
      <div style={{ marginTop: 20, paddingTop: 20, borderTop: '1px solid var(--border)' }}>
        {saved.golive.started && (
          <div style={{ margin: '0 0 16px' }}>
            <Link to={SETUP_SUMMARY_PATH} style={buttonLinkStyle('ghost')}>Back to setup summary</Link>
          </div>
        )}
        <View onContinue={onContinue} />
      </div>
    </div>
  )
}
