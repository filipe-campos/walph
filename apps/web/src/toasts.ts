import { set } from './store'

const MAX_TOASTS = 3
const DURATION_MS = { info: 4_000, error: 8_000 } as const

let nextId = 0

export function dismissToast(id: number): void {
  set((s) => ({ toasts: s.toasts.filter((toast) => toast.id !== id) }))
}

/** A short message over the screen: the only way an action tells the user something. */
export function notify(text: string, tone: 'info' | 'error' = 'info'): void {
  const id = ++nextId
  set((s) => ({ toasts: [...s.toasts.slice(1 - MAX_TOASTS), { id, text, tone }] }))
  setTimeout(() => dismissToast(id), DURATION_MS[tone])
}
