import type { CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { OVERVIEW_PATH, setupPath } from '../logic/setup'
import { SetupPicker } from '../SetupPicker'

// The heading, and the setup picker at the far end while the account has several setups. The row wraps,
// and the gap under it is the heading's own, as it was before the picker was there.
const TITLE_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, margin: '0 0 8px',
}

// What Devices and Profiles show while they have nothing to list, which for both is until discovery
// is done. For an empty demo the button leads to the overview, which offers to start setup. For a setup
// in progress it opens the step setup is on, because the overview would only show a second Resume setup.
// The page shows the picked setup, which with several setups may be one that has nothing to list while
// another has, so the title row holds the setup picker: the way to that other setup.
export function AreaEmptyState({ title, message }: { title: string; message: string }) {
  const navigate = useNavigate()
  const { status, currentStep } = useNetworkAgent()
  // The words and the place they lead to go together.
  const resuming = status === 'setup'

  return (
    <div>
      <div style={TITLE_ROW}>
        <h1 style={{ margin: '0 auto 0 0' }}>{title}</h1>
        <SetupPicker />
      </div>
      <p style={{ margin: '0 0 20px', color: 'var(--muted)' }}>{message}</p>
      <Button onClick={() => navigate(resuming ? setupPath(currentStep) : OVERVIEW_PATH)}>
        {resuming ? 'Resume setup' : 'Deploy the Network Agent'}
      </Button>
    </div>
  )
}
