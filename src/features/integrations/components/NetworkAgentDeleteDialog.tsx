import { Modal } from '../../../components/ui/Modal'
import { Button } from '../../../components/ui/Button'

// What Delete asks before one of the Network Agent's setups is deleted, by the setup's name. `message`
// comes from that setup's summary, so its numbers are the ones its row shows. Cancel and the close
// button both keep the setup.
export function NetworkAgentDeleteDialog({
  name, message, onCancel, onConfirm,
}: { name: string; message: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <Modal
      open
      title={`Delete ${name}?`}
      onClose={onCancel}
      footer={<>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button variant="danger" onClick={onConfirm}>Delete</Button>
      </>}
    >
      <p>{message}</p>
    </Modal>
  )
}
