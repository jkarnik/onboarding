import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'

// What Devices and Profiles show while they have nothing to list: Devices until discovery is done,
// Profiles until its page is built. The button leads to the overview, which starts setup for an
// empty demo and takes one in progress back to its step.
export function AreaEmptyState({ title, message }: { title: string; message: string }) {
  const navigate = useNavigate()
  const { status } = useNetworkAgent()

  return (
    <div>
      <h1 style={{ margin: '0 0 8px' }}>{title}</h1>
      <p style={{ margin: '0 0 20px', color: 'var(--muted)' }}>{message}</p>
      <Button onClick={() => navigate('/network-agent')}>
        {status === 'setup' ? 'Resume setup' : 'Deploy the Network Agent'}
      </Button>
    </div>
  )
}
