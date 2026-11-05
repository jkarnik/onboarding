import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { OVERVIEW_PATH, setupPath } from '../logic/setup'

// What Devices and Profiles show while they have nothing to list, which for both is until discovery
// is done. For an empty demo the button leads to the overview, which offers to start setup. For a setup
// in progress it opens the step setup is on, because the overview would only show a second Resume setup.
export function AreaEmptyState({ title, message }: { title: string; message: string }) {
  const navigate = useNavigate()
  const { status, currentStep } = useNetworkAgent()
  // The words and the place they lead to go together.
  const resuming = status === 'setup'

  return (
    <div>
      <h1 style={{ margin: '0 0 8px' }}>{title}</h1>
      <p style={{ margin: '0 0 20px', color: 'var(--muted)' }}>{message}</p>
      <Button onClick={() => navigate(resuming ? setupPath(currentStep) : OVERVIEW_PATH)}>
        {resuming ? 'Resume setup' : 'Deploy the Network Agent'}
      </Button>
    </div>
  )
}
