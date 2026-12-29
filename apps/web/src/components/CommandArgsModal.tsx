import { useState } from 'react'
import { Button } from '@ui/components/Button'
import { Modal } from '@ui/components/Modal'
import { useT } from '@ui/host'

/** Arguments of a command that expects them (`argumentHint`), typed in a field of their own. */
export function CommandArgsModal({
  name,
  hint,
  onSend,
  onClose
}: {
  name: string
  hint: string
  onSend: (args: string) => void
  onClose: () => void
}) {
  const t = useT()
  const m = t.claude.commandArgs
  const [args, setArgs] = useState('')
  const send = (): void => {
    onClose()
    onSend(args.trim())
  }
  return (
    <Modal
      title={`/${name}`}
      testId="command-args"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" data-testid="command-args-send" onClick={send}>
            {m.send}
          </Button>
        </>
      }
    >
      <p className="muted">
        {m.hint} <code>{hint}</code>
      </p>
      <textarea
        data-autofocus
        data-testid="command-args-input"
        className="args-input"
        rows={4}
        value={args}
        placeholder={hint}
        aria-label={m.inputLabel(name)}
        spellCheck={false}
        onChange={(e) => setArgs(e.target.value)}
      />
    </Modal>
  )
}
