import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ClaudeSlashCommand } from '@shared/types'
import { MAX_FAVORITE_COMMANDS } from '@shared/favoriteCommands'
import {
  addFavoriteCommand,
  loadSlashCommands,
  removeFavoriteCommand,
  reorderFavoriteCommand,
  runFavoriteCommand
} from '../../claudePromptActions'
import { focusPrompt } from '../../claudePromptBridge'
import { useT } from '../../i18n'
import { useStore } from '../../store'
import { FavoriteAddPopover } from '@ui/claude/FavoriteAddPopover'
import { Icon } from '@ui/components/Icon'
import { useReorderDrag } from '../common/useReorderDrag'

const DRAG_TYPE = 'application/x-walph-favorite-command'

/**
 * Favorite commands (design system): icon strip right above the field. A click runs the command directly in the
 * conversation in view; the "x" on hover removes it from favorites; the "+" opens the panel to pin another. The list
 * belongs to the folder (stored in main), the same in every session of the workspace.
 */
export const FavoriteCommands = memo(function FavoriteCommands({
  conversationId,
  commands,
  active
}: {
  conversationId: string
  commands: ClaudeSlashCommand[]
  /** Pane in view: when hidden, the "+" panel does not stay open (nor hold the Esc). */
  active: boolean
}) {
  const t = useT()
  const m = t.claude.favorites
  const favorites = useStore((s) => s.claudeFavoriteCommands)
  const [openState, setOpen] = useState(false)
  const open = openState && active
  const taken = useMemo(() => new Set(favorites.map((f) => f.name)), [favorites])
  const rootRef = useRef<HTMLDivElement>(null)
  const names = useMemo(() => favorites.map((f) => f.name), [favorites])
  const reorder = useReorderDrag({
    containerRef: rootRef,
    type: DRAG_TYPE,
    axis: 'grid',
    ids: names,
    onMove: (name, to) => void reorderFavoriteCommand(name, to)
  })
  const addRef = useRef<HTMLButtonElement>(null)
  const loadFresh = useCallback(() => loadSlashCommands(conversationId), [conversationId])

  const close = (refocus: boolean): void => {
    setOpen(false)
    if (refocus) addRef.current?.focus()
  }

  // Esc and an outside click close (Esc returns focus to the "+"); the Esc does not reach the field (which would
  // interrupt Claude).
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      // Only the Esc from inside the strip: the rest (interrupting Claude, closing the palette) follows the normal
      // path.
      if (e.key !== 'Escape' || !rootRef.current?.contains(e.target as Node)) return
      e.stopPropagation()
      e.preventDefault()
      setOpen(false)
      addRef.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const describe = (name: string): string => {
    const info = commands.find((c) => c.name === name)
    return `/${name}${info?.description ? ` — ${info.description}` : ''}`
  }

  return (
    <div
      className={`claude-favs${reorder.dragging ? ' dragging' : ''}${reorder.settling ? ' settling' : ''}`}
      role="toolbar"
      aria-label={m.toolbar}
      ref={rootRef}
      data-testid="claude-favorite-commands"
      {...reorder.dropProps}
    >
      {favorites.map((f, i) => (
        <span
          key={f.name}
          className={`claude-fav-item${reorder.draggingId === f.name ? ' dragging' : ''}`}
          data-favorite-command={f.name}
          draggable
          style={reorder.itemStyle(i)}
          {...reorder.itemProps(f.name, i)}
        >
          <button
            type="button"
            className="claude-favbtn"
            title={m.runTitle(describe(f.name))}
            aria-label={m.run(f.name)}
            onClick={() => void runFavoriteCommand(conversationId, f.name)}
          >
            <Icon name={f.icon} />
          </button>
          <button
            type="button"
            className="claude-fav-x"
            title={m.remove}
            aria-label={m.removeCommand(f.name)}
            onClick={() => {
              void removeFavoriteCommand(f.name)
              // The focused button leaves the DOM: focus returns to the field (otherwise the `claudeFocus` context gets
              // stuck).
              focusPrompt()
            }}
          >
            <Icon name="close" />
          </button>
        </span>
      ))}
      <button
        ref={addRef}
        type="button"
        className={`claude-favbtn add${open ? ' on' : ''}`}
        title={m.addFavorite}
        aria-label={m.addFavorite}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="claude-favorite-add"
        onClick={() => setOpen(!open)}
      >
        <Icon name="plus" />
      </button>
      {favorites.length === 0 && <span className="claude-favs-hint">{m.emptyHint}</span>}
      {open && (
        <FavoriteAddPopover
          commands={commands}
          loadFresh={loadFresh}
          taken={taken}
          full={favorites.length >= MAX_FAVORITE_COMMANDS}
          onAdd={(command) => void addFavoriteCommand(command)}
          onClose={close}
        />
      )}
    </div>
  )
})
