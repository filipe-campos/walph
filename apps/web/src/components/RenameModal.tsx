import { useState } from 'react'
import { useT } from '@ui/host'
import { Button } from '@ui/components/Button'
import { Modal } from '@ui/components/Modal'

/** Names a session; saving an empty title goes back to the automatic one. */
export function RenameModal({
  initial,
  onSave,
  onClose
}: {
  initial: string
  onSave: (title: string) => void
  onClose: () => void
}) {
  const t = useT()
  const m = t.web.conversation
  const [title, setTitle] = useState(initial)
  const save = (): void => {
    onClose()
    onSave(title)
  }
  return (
    <Modal
      title={m.renameTitle}
      onClose={onClose}
      testId="rename-modal"
      footer={
        <>
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" data-testid="rename-save" onClick={save}>
            {t.common.save}
          </Button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">{m.renameLabel}</span>
        <input
          data-autofocus
          data-testid="rename-input"
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) save()
          }}
        />
      </label>
      <p className="field-hint muted">{m.renameHint}</p>
    </Modal>
  )
}
