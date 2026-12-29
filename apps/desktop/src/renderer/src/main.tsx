import { createRoot } from 'react-dom/client'
import '@ui/styles/fonts'
import '@xterm/xterm/css/xterm.css'
import './styles.css'
import { App } from './App'
import { HostProviders } from './components/HostProviders'
import { bootstrap } from './bootstrap'

// The WorkspaceBar is also the title bar: the CSS reserves the traffic lights space only on macOS.
document.documentElement.dataset.platform = window.api.platform

// Before the first render: the theme is already applied.
bootstrap()

// No StrictMode on purpose: CodeMirror and xterm are imperative and the strict mode double mount
// would discard the terminal's initial output.
// The bundled fonts load before the first render: xterm measures the cell only once, on creation, and would measure
// the fallback font. They are local files (milliseconds); the timeout only guards against a load failure.
const FONTS = ['400 13px "Geist"', '600 13px "Geist"', '400 13px "JetBrains Mono"']
void Promise.race([
  Promise.all(FONTS.map((font) => document.fonts.load(font))),
  new Promise((resolve) => setTimeout(resolve, 1500))
])
  .catch(() => {})
  .then(() => {
    const root = document.getElementById('root')!
    createRoot(root).render(
      <HostProviders>
        <App />
      </HostProviders>
    )
    // The `index.html` splash goes away with the first render; the fade-in depends on this class.
    root.removeAttribute('aria-busy')
    document.documentElement.classList.add('app-ready')
  })
