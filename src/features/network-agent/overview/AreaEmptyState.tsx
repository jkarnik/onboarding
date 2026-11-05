import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { OVERVIEW_PATH } from '../logic/setup'

// What Devices and Profiles show while they have nothing to list, which for both is until discovery
// is done. The button leads to the overview, which offers to start setup for an empty demo and to
// resume it for one in progress.
export function AreaEmptyState({ title, message }: { title: string; message: string }) {
  const navigate = useNavigate()
  const { status } = useNetworkAgent()

  return (
    <div>
      <h1 style={{ margin: '0 0 8px' }}>{title}</h1>
      <p style={{ margin: '0 0 20px', color: 'var(--muted)' }}>{message}</p>
      <Button onClick={() => navigate(OVERVIEW_PATH)}>
        {status === 'setup' ? 'Resume setup' : 'Deploy the Network Agent'}
      </Button>
    </div>
  )
}
