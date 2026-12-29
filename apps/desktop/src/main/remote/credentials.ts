// The registration of this desktop with the relay: the relay URL, its desktop id and token. The token is encrypted
// with the OS keychain (`safeStorage`); without a real keychain nothing is saved (Linux `basic_text` would keep it in
// clear text).

import { app, safeStorage } from 'electron'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isNonEmptyString, isRecord } from '@shared/guards'
import { writeFileAtomic } from '../fs/atomicWrite'

export interface RemoteCredentials {
  serverUrl: string
  desktopId: string
  token: string
}

const file = (): string => join(app.getPath('userData'), 'remote', 'credentials.json')

// E2E runs the unpackaged app with an isolated profile and must not trigger a keychain prompt.
const plainText = (): boolean => !app.isPackaged && process.env.WALPH_REMOTE_PLAIN_CREDENTIALS === '1'

export async function canStoreCredentials(): Promise<boolean> {
  if (plainText()) return true
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return false
  return process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'
}

export async function loadCredentials(): Promise<RemoteCredentials | null> {
  try {
    const raw: unknown = JSON.parse(await readFile(file(), 'utf8'))
    if (!isRecord(raw) || !isNonEmptyString(raw.serverUrl) || !isNonEmptyString(raw.desktopId)) return null
    if (isNonEmptyString(raw.plain) && plainText())
      return { serverUrl: raw.serverUrl, desktopId: raw.desktopId, token: raw.plain }
    if (!isNonEmptyString(raw.encrypted) || !(await canStoreCredentials())) return null
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(raw.encrypted, 'base64'))
    const credentials = { serverUrl: raw.serverUrl, desktopId: raw.desktopId, token: result }
    if (shouldReEncrypt) await saveCredentials(credentials)
    return credentials
  } catch {
    return null
  }
}

export async function saveCredentials(credentials: RemoteCredentials): Promise<void> {
  const { token, ...rest } = credentials
  const secret = plainText()
    ? { plain: token }
    : { encrypted: (await safeStorage.encryptStringAsync(token)).toString('base64') }
  await writeFileAtomic(file(), JSON.stringify({ ...rest, ...secret }), { mkdirp: true, mode: 0o600 })
}

export async function clearCredentials(): Promise<void> {
  await rm(file(), { force: true })
}
