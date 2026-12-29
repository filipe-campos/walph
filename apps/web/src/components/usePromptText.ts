import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { HISTORY_IDLE, type HistoryNav } from '@ui/claude/lib/claudePrompt'
import { getDraft, saveDraft } from '../drafts'
import { registerPrompt } from '../promptBridge'

/**
 * The prompt's text: the conversation's draft (kept in the browser's storage), the cursor, the position in the history
 * of sent messages (↑/↓) and the bridge for actions outside React. `writeText` is the only path that edits
 * programmatically (menus, suggestion, history, a rewind handing a message back).
 */
export function usePromptText(key: string) {
  const [text, setTextState] = useState(() => getDraft(key))
  const [caret, setCaretState] = useState(text.length)
  const ref = useRef<HTMLTextAreaElement>(null)
  const nav = useRef<HistoryNav>(HISTORY_IDLE)
  const pendingCaret = useRef<number | null>(null)
  const textRef = useRef(text)

  const setCaret = useCallback((next: number) => setCaretState(next), [])

  const commit = useCallback(
    (next: string, nextCaret: number) => {
      textRef.current = next
      setTextState(next)
      setCaretState(nextCaret)
      saveDraft(key, next)
    },
    [key]
  )

  /** With `nextCaret` the cursor is placed once React has written the value; otherwise it goes to the end. */
  const writeText = useCallback(
    (next: string, nextCaret?: number) => {
      commit(next, nextCaret ?? next.length)
      pendingCaret.current = nextCaret ?? next.length
    },
    [commit]
  )

  useEffect(
    () =>
      registerPrompt(key, {
        focus: () => ref.current?.focus(),
        setText: (value) => writeText(value)
      }),
    [key, writeText]
  )

  useLayoutEffect(() => {
    const el = ref.current
    if (el && pendingCaret.current !== null) {
      el.setSelectionRange(pendingCaret.current, pendingCaret.current)
      pendingCaret.current = null
    }
  }, [text])

  return { text, caret, ref, nav, textRef, commit, writeText, setCaret }
}
