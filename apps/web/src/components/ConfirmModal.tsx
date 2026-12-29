import type { ReactNode } from 'react'
import { useT } from '@ui/host'
import { Button } from '@ui/components/Button'
import { Modal } from '@ui/components/Modal'

/** A destructive question: the safe button has the focus, the action is the red one. */
export function ConfirmModal({
  title,
  text,
  action,
  onConfirm,
  onClose
}: {
  title: string
  text: ReactNode
  action: string
  onConfirm: () => void
  onClose: () => void
}) {
  const t = useT()
  return (
    <Modal
      title={title}
      tone="danger"
      onClose={onClose}
      testId="confirm-modal"
      footer={
        <>
          <Button data-modal-safe onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button
            variant="danger"
            data-testid="confirm-action"
            onClick={() => {
              onClose()
              onConfirm()
            }}
          >
            {action}
          </Button>
        </>
      }
    >
      <p className="modal-text">{text}</p>
    </Modal>
  )
}
