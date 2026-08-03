import { Modal } from '../../../components/ui/Modal'
import { Button } from '../../../components/ui/Button'

export function SetupComingSoon({ name, onClose }: { name: string; onClose: () => void }) {
  return (
    <Modal
      open
      title="Coming soon"
      onClose={onClose}
      footer={<Button onClick={onClose}>Close</Button>}
    >
      <p>Setup for {name} is coming soon.</p>
    </Modal>
  )
}
