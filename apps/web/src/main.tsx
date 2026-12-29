import '@ui/styles/fonts'
import '@ui/styles/index.css'
import '@ui/styles/code-tokens.css'
import './styles/index.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { bootstrap } from './bootstrap'

// Deliberately no StrictMode: its double mount would subscribe to a conversation and read its snapshot twice.
bootstrap()
createRoot(document.getElementById('root')!).render(<App />)

// A service worker only works in a built app served over https (or localhost): the dev server has none.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => void navigator.serviceWorker.register('/sw.js'))
}
