import { mkdir, readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import type { FastifyBaseLogger } from 'fastify'
import { isFiniteNumber, isNonEmptyString, isRecord } from '@shared/guards'
import { parsePushSubscription, type PushSubscriptionRequest } from '@shared/remote/http'
import { writeFileAtomic } from './atomicFile'
import { tokenMatches } from './tokens'

export interface DesktopRecord {
  id: string
  name: string
  tokenHash: string
  createdAt: number
  lastSeenAt: number | null
  platform: string | null
  appVersion: string | null
}

export interface DeviceRecord {
  id: string
  name: string
  tokenHash: string
  createdAt: number
  lastSeenAt: number | null
  push: PushSubscriptionRequest | null
}

interface Credentialed {
  id: string
  tokenHash: string
}

const STATE_FILE = 'state.json'
const STATE_VERSION = 1

/** Records keyed by id, found by token. Every mutation goes through here so the store knows when to save. */
export class Collection<T extends Credentialed> {
  private readonly items: Map<string, T>

  constructor(
    items: readonly T[],
    private readonly changed: () => void
  ) {
    this.items = new Map(items.map((item) => [item.id, item]))
  }

  list(): readonly Readonly<T>[] {
    return [...this.items.values()]
  }

  get(id: string): Readonly<T> | undefined {
    return this.items.get(id)
  }

  /** Scans every record so the time taken does not depend on which one matches. */
  byToken(token: string): Readonly<T> | undefined {
    let found: T | undefined
    for (const item of this.items.values()) {
      if (tokenMatches(token, item.tokenHash)) found = item
    }
    return found
  }

  add(item: T): void {
    this.items.set(item.id, item)
    this.changed()
  }

  update(id: string, patch: Partial<Omit<T, keyof Credentialed>>): Readonly<T> | undefined {
    const item = this.items.get(id)
    if (!item) return undefined
    Object.assign(item, patch)
    this.changed()
    return item
  }

  delete(id: string): boolean {
    const deleted = this.items.delete(id)
    if (deleted) this.changed()
    return deleted
  }
}

const nullableString = (v: unknown): v is string | null => v === null || typeof v === 'string'
const nullableTime = (v: unknown): v is number | null => v === null || isFiniteNumber(v)

function parseDesktop(v: unknown): DesktopRecord | null {
  if (!isRecord(v)) return null
  const { id, name, tokenHash, createdAt, lastSeenAt, platform, appVersion } = v
  return isNonEmptyString(id) &&
    typeof name === 'string' &&
    isNonEmptyString(tokenHash) &&
    isFiniteNumber(createdAt) &&
    nullableTime(lastSeenAt) &&
    nullableString(platform) &&
    nullableString(appVersion)
    ? { id, name, tokenHash, createdAt, lastSeenAt, platform, appVersion }
    : null
}

function parseDevice(v: unknown): DeviceRecord | null {
  if (!isRecord(v)) return null
  const { id, name, tokenHash, createdAt, lastSeenAt } = v
  return isNonEmptyString(id) &&
    typeof name === 'string' &&
    isNonEmptyString(tokenHash) &&
    isFiniteNumber(createdAt) &&
    nullableTime(lastSeenAt)
    ? { id, name, tokenHash, createdAt, lastSeenAt, push: parsePushSubscription(v.push) }
    : null
}

function parseList<T>(v: unknown, parse: (item: unknown) => T | null): T[] {
  return Array.isArray(v) ? v.map(parse).filter((item): item is T => item !== null) : []
}

export interface StoreOptions {
  log: FastifyBaseLogger
  /** Mutations within this window are saved in one write. */
  debounceMs?: number
}

/** The relay state (registered desktops and paired devices) in one JSON file of the data folder. */
export class RelayStore {
  readonly desktops: Collection<DesktopRecord>
  readonly devices: Collection<DeviceRecord>
  private dirty = false
  private timer: NodeJS.Timeout | null = null
  private closed = false
  private writing: Promise<void> = Promise.resolve()

  private constructor(
    private readonly path: string,
    private readonly log: FastifyBaseLogger,
    private readonly debounceMs: number,
    desktops: DesktopRecord[],
    devices: DeviceRecord[]
  ) {
    this.desktops = new Collection(desktops, this.changed)
    this.devices = new Collection(devices, this.changed)
  }

  static async open(dir: string, { log, debounceMs = 500 }: StoreOptions): Promise<RelayStore> {
    await mkdir(dir, { recursive: true })
    const path = join(dir, STATE_FILE)
    let raw: string | null = null
    try {
      raw = await readFile(path, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      log.info('no relay state yet: starting empty')
    }
    let state: unknown = null
    if (raw !== null) {
      try {
        state = JSON.parse(raw)
      } catch {
        state = null
      }
      if (!isRecord(state)) {
        // Kept aside instead of being overwritten by the next save, so it can still be recovered by hand.
        await rename(path, `${path}.corrupt-${Date.now()}`)
        log.warn('the relay state file is corrupt: moved aside, starting empty')
      }
    }
    const record = isRecord(state) ? state : {}
    return new RelayStore(
      path,
      log,
      debounceMs,
      parseList(record.desktops, parseDesktop),
      parseList(record.devices, parseDevice)
    )
  }

  private readonly changed = (): void => {
    this.dirty = true
    if (this.timer || this.closed) return
    this.timer = setTimeout(() => void this.flush(), this.debounceMs)
    this.timer.unref()
  }

  /** Last write on shutdown: later changes are not scheduled (nothing would be left to write them). */
  close(): Promise<void> {
    this.closed = true
    return this.flush()
  }

  /** Writes the pending changes now; resolves once every write started so far is on disk. */
  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.dirty) {
      this.dirty = false
      const data = JSON.stringify(
        { version: STATE_VERSION, desktops: this.desktops.list(), devices: this.devices.list() },
        null,
        2
      )
      this.writing = this.writing
        .then(() => writeFileAtomic(this.path, data))
        .catch((err: unknown) => {
          this.dirty = true
          this.log.error({ err }, 'could not save the relay state')
        })
    }
    return this.writing
  }
}
