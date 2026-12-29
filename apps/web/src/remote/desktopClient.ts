// A typed `DesktopRpcApi` for one desktop, built from the method list of `desktopRpcSpec`: every call goes through
// the relay socket. The desktop validates the arguments; the answers are trusted as the desktop's own data.

import { desktopRpcSpec, type DesktopRpcApi, type DesktopRpcMethod } from '@shared/remote/rpc'
import type { RelaySocket } from './socket'

export function desktopClient(socket: Pick<RelaySocket, 'rpc'>, desktopId: string): DesktopRpcApi {
  const methods = Object.keys(desktopRpcSpec) as DesktopRpcMethod[]
  return Object.fromEntries(
    methods.map((method) => [method, (...args: unknown[]) => socket.rpc(desktopId, method, args)])
  ) as unknown as DesktopRpcApi
}
