import { createPortal } from 'react-dom'
import { IconButton } from '@ui/components/IconButton'
import { useT } from '@ui/host'
import { useStore } from '../store'
import { dismissToast } from '../toasts'

/**
 * Rendered in `body`, not in `#root`: an open sheet makes `#root` inert, and a notice shown above it must stay
 * readable and tappable. The live region is always mounted, so screen readers announce what is added to it.
 */
export function ToastStack() {
  const t = useT()
  const toasts = useStore((s) => s.toasts)
  return createPortal(
    <div className="toasts" aria-live="polite" data-testid="toasts">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.tone}`} data-testid="toast">
          <span className="toast-text">{toast.text}</span>
          <IconButton glyph="close" label={t.web.toasts.dismiss} onClick={() => dismissToast(toast.id)} />
        </div>
      ))}
    </div>,
    document.body
  )
}
