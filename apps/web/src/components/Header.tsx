import type { ReactNode } from 'react'
import { useT } from '@ui/host'
import { IconButton } from '@ui/components/IconButton'
import { goBack } from '../routerActions'

/** The sticky top bar: back button, title and the actions of the screen. */
export function Header({
  title,
  titleTestId = 'page-title',
  subtitle,
  leading,
  back = false,
  actions
}: {
  title: string
  titleTestId?: string
  subtitle?: ReactNode
  /** Shown before the title (a status dot). */
  leading?: ReactNode
  back?: boolean
  actions?: ReactNode
}) {
  const t = useT()
  return (
    <header className="app-header">
      {back && (
        <IconButton icon="codicon-chevron-left" label={t.web.nav.back} data-testid="back-button" onClick={goBack} />
      )}
      {leading}
      <div className="app-header-text">
        <h1 className="app-header-title ellipsis" data-testid={titleTestId}>
          {title}
        </h1>
        {subtitle && <div className="app-header-subtitle ellipsis">{subtitle}</div>}
      </div>
      {actions && <div className="app-header-actions">{actions}</div>}
    </header>
  )
}
