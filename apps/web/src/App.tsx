import { Logo } from '@ui/components/Logo'
import { Button } from '@ui/components/Button'
import { useT } from '@ui/host'
import { loadSession } from './bootstrap'
import { routeHref } from './lib/route'
import { useStore } from './store'
import { ConnectionPill } from './components/ConnectionPill'
import { ConversationPage } from './components/ConversationPage'
import { HomePage } from './components/HomePage'
import { LoginSheet } from './components/LoginSheet'
import { LogoutConfirm } from './components/LogoutConfirm'
import { McpSheet } from './components/McpSheet'
import { UiHostProvider } from './components/UiHostProvider'
import { PairPage } from './components/PairPage'
import { SettingsPage } from './components/SettingsPage'
import { ToastStack } from './components/ToastStack'
import { UsageSheet } from './components/UsageSheet'
import { WorkspacePage } from './components/WorkspacePage'

function Splash() {
  return (
    <div className="splash" aria-busy="true">
      <Logo variant="full" size={34} />
    </div>
  )
}

function BootError() {
  const t = useT()
  return (
    <div className="splash" role="alert" data-testid="boot-error">
      <Logo variant="symbol" size={34} />
      <p className="muted">{t.web.pair.errors.network}</p>
      <Button variant="primary" onClick={() => void loadSession()}>
        {t.common.retry}
      </Button>
    </div>
  )
}

function Screen() {
  const boot = useStore((s) => s.boot)
  const route = useStore((s) => s.route)
  if (boot === 'booting') return <Splash />
  if (boot === 'error') return <BootError />
  if (boot === 'unpaired' || route.name === 'pair') return <PairPage />
  switch (route.name) {
    case 'home':
      return <HomePage />
    case 'settings':
      return <SettingsPage />
    case 'workspace':
      return <WorkspacePage desktopId={route.desktopId} workspaceId={route.workspaceId} />
    case 'conversation':
      return (
        <ConversationPage
          key={routeHref(route)}
          desktopId={route.desktopId}
          workspaceId={route.workspaceId}
          conversationId={route.conversationId}
        />
      )
  }
}

export function App() {
  return (
    <UiHostProvider>
      <div className="app">
        <Screen />
        <ConnectionPill />
      </div>
      <UsageSheet />
      <McpSheet />
      <LoginSheet />
      <LogoutConfirm />
      <ToastStack />
    </UiHostProvider>
  )
}
