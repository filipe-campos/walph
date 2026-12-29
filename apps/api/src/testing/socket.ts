import { WebSocket } from 'ws'

export type Frame = Record<string, unknown>
type Predicate = (frame: Frame) => boolean

interface Waiter {
  predicate: Predicate
  resolve: (frame: Frame) => void
}

const any: Predicate = () => true

/** A `ws` client that queues the frames it receives so a test can wait for the one it expects. */
export class TestSocket {
  private readonly queue: Frame[] = []
  private readonly waiters = new Set<Waiter>()
  readonly closed: Promise<{ code: number; reason: string }>

  private constructor(readonly ws: WebSocket) {
    ws.on('message', (data) => {
      const frame = JSON.parse(String(data)) as Frame
      for (const waiter of this.waiters) {
        if (!waiter.predicate(frame)) continue
        this.waiters.delete(waiter)
        waiter.resolve(frame)
        return
      }
      this.queue.push(frame)
    })
    this.closed = new Promise((resolve) => ws.on('close', (code, reason) => resolve({ code, reason: String(reason) })))
  }

  static open(url: string, headers: Record<string, string> = {}): Promise<TestSocket> {
    const ws = new WebSocket(url, { headers })
    const socket = new TestSocket(ws)
    return new Promise((resolve, reject) => {
      ws.once('open', () => resolve(socket))
      ws.once('error', reject)
    })
  }

  /** The HTTP status that rejected the upgrade (the socket never opens). */
  static rejection(url: string, headers: Record<string, string> = {}): Promise<number> {
    const ws = new WebSocket(url, { headers })
    return new Promise((resolve, reject) => {
      ws.once('unexpected-response', (_request, response) => {
        resolve(response.statusCode ?? 0)
        ws.terminate()
      })
      ws.once('open', () => reject(new Error('the upgrade was accepted')))
      ws.on('error', () => undefined)
    })
  }

  /** The first received frame matching `predicate` that no earlier call took. */
  next(predicate: Predicate = any, timeoutMs = 2_000): Promise<Frame> {
    const index = this.queue.findIndex(predicate)
    if (index !== -1) return Promise.resolve(this.queue.splice(index, 1)[0])
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        predicate,
        resolve: (frame) => {
          clearTimeout(timer)
          resolve(frame)
        }
      }
      const timer = setTimeout(() => {
        this.waiters.delete(waiter)
        reject(new Error(`no matching frame in ${timeoutMs} ms; queued: ${JSON.stringify(this.queue)}`))
      }, timeoutMs)
      this.waiters.add(waiter)
    })
  }

  nextOf(t: string, timeoutMs?: number): Promise<Frame> {
    return this.next((frame) => frame.t === t, timeoutMs)
  }

  /** Waits `ms` and returns the frames matching `predicate` received meanwhile (and not taken), consuming them. */
  async drain(predicate: Predicate = any, ms = 150): Promise<Frame[]> {
    await new Promise((resolve) => setTimeout(resolve, ms))
    const matching = this.queue.filter(predicate)
    for (const frame of matching) this.queue.splice(this.queue.indexOf(frame), 1)
    return matching
  }

  send(frame: unknown): void {
    this.ws.send(typeof frame === 'string' ? frame : JSON.stringify(frame))
  }

  close(): Promise<{ code: number; reason: string }> {
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) this.ws.close()
    return this.closed
  }
}
