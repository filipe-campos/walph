// The connection to the relay as the actions see it: one object that makes calls to a desktop and follows
// conversations. The real one wraps `RelaySocket`; a test installs a fake with `setLink`.
import type { DesktopRpcApi } from '@shared/remote/rpc'
import type { RemoteTarget } from '@shared/remote/types'
import { desktopClient } from './remote/desktopClient'
import { RelaySocket, RpcError, socketUrl, type SocketListeners } from './remote/socket'

export interface Link {
  api(desktopId: string): DesktopRpcApi
  subscribe(desktopId: string, target: RemoteTarget): () => void
  reconnectNow(): void
  /** Checks that a socket that looks open still is. */
  probe(): void
  stop(): void
}

let current: Link | null = null

export function setLink(link: Link | null): void {
  current?.stop()
  current = link
}

export function createRelayLink(listeners: SocketListeners): Link {
  const socket = new RelaySocket(socketUrl(location), listeners)
  const clients = new Map<string, DesktopRpcApi>()
  socket.start()
  return {
    api: (desktopId) => {
      let client = clients.get(desktopId)
      if (!client) {
        client = desktopClient(socket, desktopId)
        clients.set(desktopId, client)
      }
      return client
    },
    subscribe: (desktopId, target) => socket.subscribe(desktopId, target),
    reconnectNow: () => socket.reconnectNow(),
    probe: () => socket.probe(),
    stop: () => socket.stop()
  }
}

/** Calls on a desktop; fails like an offline desktop when there is no connection at all. */
export function rpc(desktopId: string): DesktopRpcApi {
  if (!current) throw new RpcError({ code: 'desktopOffline', message: '' })
  return current.api(desktopId)
}

export function subscribeTo(desktopId: string, target: RemoteTarget): () => void {
  return current ? current.subscribe(desktopId, target) : () => undefined
}

export const reconnectNow = (): void => current?.reconnectNow()
export const probeLink = (): void => current?.probe()
