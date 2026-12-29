import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FAVORITE_COMMAND_ICON_LABELS, MAX_FAVORITE_COMMANDS } from '@shared/favoriteCommands'
import type { ClaudeSlashCommand } from '@shared/types'
import { FavoriteAddPopover } from '@ui/claude/FavoriteAddPopover'
import { Icon } from '@ui/components/Icon'
import { IconButton } from '@ui/components/IconButton'
import { useT } from '@ui/host'
import {
  addFavoriteCommand,
  loadFavoriteCommands,
  moveFavoriteCommand,
  removeFavoriteCommand,
  selectFavorites,
  selectFavoritesLoaded
} from '../favoritesActions'
import { loadSlashCommands } from '../conversationCommands'
import { sendPrompt } from '../promptActions'
import { selectOnline, useStore } from '../store'
import { CommandArgsModal } from './CommandArgsModal'

/**
 * The favorite commands of the workspace, the same list as the desktop panel: one tap runs one (asking first for the
 * arguments it expects), "+" pins another and the pencil edits the list (remove, move). Edits go to the computer and
 * the list it saves is the one shown.
 */
export const FavoriteCommands = memo(function FavoriteCommands({
  desktopId,
  workspaceId,
  conversationId,
  commands
}: {
  desktopId: string
  workspaceId: string
  conversationId: string
  commands: ClaudeSlashCommand[]
}) {
  const t = useT()
  const m = t.claude.favorites
  const w = t.web.favorites
  const scope = useMemo(() => ({ desktopId, workspaceId }), [desktopId, workspaceId])
  const online = useStore(selectOnline(desktopId))
  const linkOpen = useStore((s) => s.link === 'open')
  const favorites = useStore(selectFavorites(scope))
  // Until the computer's list was read, an edit would start from nothing.
  const loaded = useStore(selectFavoritesLoaded(scope))
  const canEdit = online && loaded
  const [asking, setAsking] = useState<{ name: string; hint: string } | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(false)
  // With the last favorite gone there is nothing to edit: the strip is back, whatever `editing` says.
  const editMode = editing && favorites.length > 0
  const rootRef = useRef<HTMLDivElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const editRef = useRef<HTMLButtonElement>(null)
  const taken = useMemo(() => new Set(favorites.map((f) => f.name)), [favorites])
  const loadFresh = useCallback(() => loadSlashCommands(scope, conversationId), [scope, conversationId])

  useEffect(() => {
    if (online && linkOpen) void loadFavoriteCommands(scope)
  }, [scope, online, linkOpen])

  // A control that left (a removed row, the edit list itself) takes the focus with it: it goes to one that stayed.
  const before = useRef({ editMode, count: favorites.length })
  useEffect(() => {
    const was = before.current
    before.current = { editMode, count: favorites.length }
    const left = (was.editMode && !editMode) || was.count > favorites.length
    if (left && document.activeElement === document.body) (editMode ? editRef : addRef).current?.focus()
  }, [editMode, favorites.length])

  // A tap outside closes the "+" panel, like the desktop's.
  useEffect(() => {
    if (!adding) return
    const onDown = (e: PointerEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setAdding(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [adding])

  const run = (name: string): void => {
    const hint = commands.find((c) => c.name === name)?.argumentHint.trim()
    if (hint) setAsking({ name, hint })
    else void sendPrompt(scope, conversationId, `/${name}`, [])
  }
  const closeAdd = (refocus: boolean): void => {
    setAdding(false)
    if (refocus) addRef.current?.focus()
  }

  return (
    <div
      ref={rootRef}
      className={`claude-favs${editMode ? ' web-favs-editing' : ''}`}
      role="toolbar"
      aria-label={m.toolbar}
      data-testid="claude-favorite-commands"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !adding) return
        // Closes the panel only: the same Esc must not reach the prompt and interrupt Claude.
        e.stopPropagation()
        e.preventDefault()
        closeAdd(true)
      }}
    >
      {editMode ? (
        <ul className="web-fav-rows">
          {favorites.map((favorite, index) => (
            <li key={favorite.name} className="web-fav-row" data-favorite-command={favorite.name}>
              <span className="claude-favbtn preview" aria-hidden="true">
                <Icon name={favorite.icon} />
              </span>
              <span className="web-fav-name mono ellipsis">/{favorite.name}</span>
              <IconButton
                icon="codicon-arrow-up"
                label={w.earlier(favorite.name)}
                busy={index === 0}
                data-testid={`favorite-earlier-${favorite.name}`}
                onClick={() => void moveFavoriteCommand(scope, favorite.name, index - 1)}
              />
              <IconButton
                icon="codicon-arrow-down"
                label={w.later(favorite.name)}
                busy={index === favorites.length - 1}
                data-testid={`favorite-later-${favorite.name}`}
                onClick={() => void moveFavoriteCommand(scope, favorite.name, index + 1)}
              />
              <IconButton
                icon="codicon-trash"
                label={m.removeCommand(favorite.name)}
                data-testid={`favorite-remove-${favorite.name}`}
                onClick={() => {
                  // The last one: nothing is left to edit, and editing must not come back with the next favorite.
                  if (favorites.length === 1) setEditing(false)
                  void removeFavoriteCommand(scope, favorite.name)
                }}
              />
            </li>
          ))}
        </ul>
      ) : (
        favorites.map((favorite) => (
          <span key={favorite.name} className="claude-fav-item" data-favorite-command={favorite.name}>
            <button
              type="button"
              className="claude-favbtn"
              title={FAVORITE_COMMAND_ICON_LABELS[favorite.icon]}
              aria-label={m.run(favorite.name)}
              onClick={() => run(favorite.name)}
            >
              <Icon name={favorite.icon} />
            </button>
          </span>
        ))
      )}
      {!editMode && (
        <button
          ref={addRef}
          type="button"
          className={`claude-favbtn add${adding ? ' on' : ''}`}
          title={m.addFavorite}
          aria-label={m.addFavorite}
          aria-haspopup="dialog"
          aria-expanded={adding}
          disabled={!canEdit}
          data-testid="claude-favorite-add"
          onClick={() => setAdding(!adding)}
        >
          <Icon name="plus" />
        </button>
      )}
      {favorites.length === 0 && <span className="claude-favs-hint">{m.emptyHint}</span>}
      {favorites.length > 0 && (
        <IconButton
          ref={editRef}
          glyph="pencil"
          label={editMode ? w.done : w.edit}
          pressed={editMode}
          className="web-favs-edit"
          disabled={!canEdit}
          data-testid="favorites-edit"
          onClick={() => {
            setAdding(false)
            setEditing(!editMode)
          }}
        />
      )}
      {adding && !editMode && (
        <FavoriteAddPopover
          commands={commands}
          loadFresh={loadFresh}
          taken={taken}
          full={favorites.length >= MAX_FAVORITE_COMMANDS}
          onAdd={(command) => void addFavoriteCommand(scope, command)}
          onClose={closeAdd}
        />
      )}
      {asking && (
        <CommandArgsModal
          name={asking.name}
          hint={asking.hint}
          onSend={(args) => {
            void sendPrompt(scope, conversationId, `/${asking.name} ${args}`.trimEnd(), [])
          }}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  )
})
