import type { ComponentType, CSSProperties } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { NotesSwitch } from '../../../components/notes/NotesSwitch'
import { ProgressSteps } from '../../../components/ui/ProgressSteps'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  OVERVIEW_PATH, SETUP_STEPS, SETUP_SUMMARY_PATH, completeStep, isSetupStepKey, isStepReachable,
  previousStep, setupPath, stepIndex,
} from '../logic/setup'
import type { SetupStepKey } from '../types'
import { StepDiscover } from './StepDiscover'
import { StepExclude } from './StepExclude'
import { BackLabelContext } from './StepFooter'
import { StepGoLive } from './StepGoLive'
import { StepInstall } from './StepInstall'
import { StepMonitor } from './StepMonitor'
import { StepReview } from './StepReview'

// What the page hands every step view. A view calls onBack when the customer goes back and onContinue
// when they finish the step, and ends with a StepFooter that holds the two buttons.
export interface StepProps {
  onBack: () => void
  onContinue: () => void
}

// The view for each step. The last step, Go live, never calls onContinue, because there is nothing after
// it to continue to: its Continue is the start, and once monitoring has started its footer is Back alone.
const STEP_VIEWS: Record<SetupStepKey, ComponentType<StepProps>> = {
  install: StepInstall,
  monitor: StepMonitor,
  discover: StepDiscover,
  exclude: StepExclude,
  review: StepReview,
  'go-live': StepGoLive,
}

// The title row: the heading, and the Notes switch at its right. Like the Overview's heading row it
// wraps, so on a narrow window the switch goes under the heading and not off the page.
const TITLE_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  margin: '0 0 4px',
}

// The page at /network-agent/setup/:step: the title row with the Notes switch, the progress indicator,
// then the view for that step. The view is inside the notes layout, which puts the step's notes in a
// rail beside it; the title and the indicator are above the layout and keep the whole width.
// A saved step is repaired when it loads and every updater writes a real step, so the redirects
// below always lead to a real step and can't loop. Once monitoring has started, the setup summary
// links into these steps, so the Back in every step's footer returns to it, and says so, in place of
// opening the step before.
export function SetupPage() {
  const { step } = useParams()
  const navigate = useNavigate()
  const saved = useNetworkAgent()

  // An empty demo has no setup to show. This guard comes first, so no step view or Continue
  // button renders for it.
  if (saved.status === 'empty') return <Navigate to={OVERVIEW_PATH} replace />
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

  // Back opens the step before, and from the first step the Overview. Once monitoring has started, every
  // step was opened from the setup summary, so Back returns there whichever the step is, and the footer
  // names it so (BackLabelContext, below). It saves nothing, so the saved step stays where the customer got
  // to and every step they have reached stays open.
  const live = saved.golive.started
  const onBack = () => {
    if (live) {
      navigate(SETUP_SUMMARY_PATH)
      return
    }
    const before = previousStep(step)
    navigate(before ? setupPath(before) : OVERVIEW_PATH)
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
      <div style={TITLE_ROW}>
        <h1 style={{ margin: 0 }}>Deploy the Network Agent</h1>
        <NotesSwitch />
      </div>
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
        <BackLabelContext.Provider value={live ? 'Back to setup summary' : 'Back'}>
          <NotesLayout>
            <View onBack={onBack} onContinue={onContinue} />
          </NotesLayout>
        </BackLabelContext.Provider>
      </div>
    </div>
  )
}
