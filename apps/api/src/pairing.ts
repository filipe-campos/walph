import { randomInt } from 'node:crypto'
import { PAIRING_ALPHABET, PAIRING_CODE_LENGTH } from '@shared/remote/http'

export const PAIRING_TTL_MS = 5 * 60_000

interface Pairing {
  desktopId: string
  expiresAt: number
}

/** Single-use pairing codes, in memory only: a restart simply invalidates the codes on screen. */
export class PairingCodes {
  private readonly codes = new Map<string, Pairing>()

  constructor(private readonly now: () => number) {}

  /** A fresh code for the desktop (normalized, unformatted). The desktop's previous code stops working. */
  create(desktopId: string): { code: string; expiresAt: number } {
    this.prune()
    this.dropDesktop(desktopId)
    let code: string
    do {
      code = Array.from({ length: PAIRING_CODE_LENGTH }, () =>
        PAIRING_ALPHABET.charAt(randomInt(PAIRING_ALPHABET.length))
      ).join('')
    } while (this.codes.has(code))
    const expiresAt = this.now() + PAIRING_TTL_MS
    this.codes.set(code, { desktopId, expiresAt })
    return { code, expiresAt }
  }

  /** The desktop that issued a live `code` (normalized), consuming it; `null` if unknown, used or expired. */
  redeem(code: string): string | null {
    const pairing = this.codes.get(code)
    if (!pairing) return null
    this.codes.delete(code)
    return pairing.expiresAt > this.now() ? pairing.desktopId : null
  }

  dropDesktop(desktopId: string): void {
    for (const [code, pairing] of this.codes) {
      if (pairing.desktopId === desktopId) this.codes.delete(code)
    }
  }

  private prune(): void {
    const now = this.now()
    for (const [code, pairing] of this.codes) {
      if (pairing.expiresAt <= now) this.codes.delete(code)
    }
  }
}
