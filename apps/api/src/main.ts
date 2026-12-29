import { parseConfig, type RelayConfig } from './config'
import { createServer } from './server'

function loadConfig(): RelayConfig {
  try {
    return parseConfig(process.env)
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  }
}

const server = await createServer({ config: loadConfig() })
server.app.log.info({ url: server.url }, 'relay ready')

let stopping = false
function stop(signal: NodeJS.Signals): void {
  if (stopping) return
  stopping = true
  server.app.log.info({ signal }, 'shutting down')
  server.close().then(
    () => process.exit(0),
    (err: unknown) => {
      server.app.log.error({ err }, 'shutdown failed')
      process.exit(1)
    }
  )
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
