import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { FastifyBaseLogger } from 'fastify'
import { generateVAPIDKeys } from 'web-push'
import { isNonEmptyString, isRecord } from '@shared/guards'
import { writeFileAtomic } from './atomicFile'
import type { VapidKeys } from './config'

const VAPID_FILE = 'vapid.json'

/**
 * The configured VAPID keys or, without them, the ones generated on the first boot. They must outlive restarts:
 * new keys invalidate every push subscription made with the old public key.
 */
export async function resolveVapidKeys(
  configured: VapidKeys | null,
  dataDir: string,
  log: FastifyBaseLogger
): Promise<VapidKeys> {
  if (configured) return configured
  const path = join(dataDir, VAPID_FILE)
  try {
    const saved: unknown = JSON.parse(await readFile(path, 'utf8'))
    if (isRecord(saved) && isNonEmptyString(saved.publicKey) && isNonEmptyString(saved.privateKey)) {
      return { publicKey: saved.publicKey, privateKey: saved.privateKey }
    }
    log.warn('the saved VAPID keys are invalid: generating new ones')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT')
      log.warn('could not read the saved VAPID keys: generating new ones')
  }
  const { publicKey, privateKey } = generateVAPIDKeys()
  await writeFileAtomic(path, JSON.stringify({ publicKey, privateKey }, null, 2))
  log.info('generated VAPID keys for Web Push')
  return { publicKey, privateKey }
}
