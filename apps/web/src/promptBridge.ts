// Bridge between actions (outside React) and the mounted prompt: focus it and put text in it without going through the
// store. One prompt per conversation on screen, keyed like the conversation (`conversationKey`).
import { conversationKey, get } from './store'

export interface PromptHandle {
  focus(): void
  /** Replaces the whole text (a message handed back by a rewind). */
  setText(text: string): void
}

const handles = new Map<string, PromptHandle>()

/** Registers the prompt of a conversation; returns the unregister function. */
export function registerPrompt(key: string, handle: PromptHandle): () => void {
  handles.set(key, handle)
  return () => {
    if (handles.get(key) === handle) handles.delete(key)
  }
}

function shownKey(): string | null {
  const { route } = get()
  return route.name === 'conversation'
    ? conversationKey(route.desktopId, route.workspaceId, route.conversationId)
    : null
}

/** Focuses the prompt of the conversation on screen. */
export function focusShownPrompt(): void {
  const key = shownKey()
  if (key) handles.get(key)?.focus()
}

/** Puts `text` in the prompt of `key`; `false` = it is not mounted (the caller keeps the text as a draft). */
export function setPromptText(key: string, text: string): boolean {
  const handle = handles.get(key)
  handle?.setText(text)
  return handle !== undefined
}
