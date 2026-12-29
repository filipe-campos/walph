import { useT } from '@ui/host'
import { dismissLogout, logout } from '../accountActions'
import { useStore } from '../store'
import { ConfirmModal } from './ConfirmModal'

/** "Sign out of Claude?": it ends the account on the computer, so it is asked first (the desktop asks too). */
export function LogoutConfirm() {
  const t = useT()
  const scope = useStore((s) => s.logoutAsk)
  if (!scope) return null
  const m = t.claude.actions.logout
  return (
    <ConfirmModal
      title={m.confirm}
      text={m.detail}
      action={m.action}
      onConfirm={() => void logout(scope)}
      onClose={dismissLogout}
    />
  )
}
