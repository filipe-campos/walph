import type { RawData, WebSocket } from 'ws'
import { decodeFrame, REMOTE_MAX_FRAME_BYTES, type RelayToDesktop, type RelayToWeb } from '@shared/remote/protocol'

/** A peer that lets this much pile up unread is not keeping up: dropping it beats growing the relay's memory. */
const MAX_BUFFERED_BYTES = 4 * REMOTE_MAX_FRAME_BYTES

export const isOpen = (socket: WebSocket): boolean => socket.readyState === socket.OPEN

export function sendText(socket: WebSocket, text: string): void {
  if (!isOpen(socket)) return
  if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
    socket.terminate()
    return
  }
  socket.send(text)
}

export const sendFrame = (socket: WebSocket, frame: RelayToDesktop | RelayToWeb): void =>
  sendText(socket, JSON.stringify(frame))

export function closeSocket(socket: WebSocket, code: number, reason: string): void {
  if (isOpen(socket)) socket.close(code, reason)
}

/** The JSON object of a text frame; `null` for binary frames and anything that is not an object. */
export function frameBytes(data: RawData): number {
  if (Buffer.isBuffer(data)) return data.length
  return Array.isArray(data) ? data.reduce((sum, chunk) => sum + chunk.length, 0) : data.byteLength
}

export function readFrame(data: RawData, isBinary: boolean): Record<string, unknown> | null {
  if (isBinary) return null
  const buffer = Buffer.isBuffer(data) ? data : Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data)
  return decodeFrame(buffer.toString('utf8'))
}
