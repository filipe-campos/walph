import type { ClaudeEvent } from '@shared/types'

/** Appends `event` to the held ones; consecutive deltas of one block merge so a long wait stays small. */
export function holdInOrder(held: ClaudeEvent[], event: ClaudeEvent): void {
  const last = held.at(-1)
  if (event.type === 'delta' && last?.type === 'delta' && last.kind === event.kind && last.index === event.index)
    held[held.length - 1] = { ...event, text: last.text + event.text }
  else held.push(event)
}
