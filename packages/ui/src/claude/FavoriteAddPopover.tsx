import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { compareText } from '@shared/i18n'
import type { ClaudeSlashCommand } from '@shared/types'
import {
  FAVORITE_COMMAND_ICONS,
  FAVORITE_COMMAND_ICON_LABELS,
  MAX_FAVORITE_COMMANDS,
  type ClaudeFavoriteCommand,
  type FavoriteCommandIcon
} from '@shared/favoriteCommands'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'
import { useAsync } from '../components/useAsync'
import { useT } from '../host'

const SCOPE_ORDER: Record<ClaudeSlashCommand['scope'], number> = { project: 0, user: 1, builtin: 2 }

/**
 * Two-step "+" panel (design system): 1 · Command (those not yet favorites) and 2 · Icon, with a preview. `loadFresh`
 * must keep its identity: it rereads the list on open, because the `init` one may be stale (a new command file).
 */
export function FavoriteAddPopover({
  commands,
  loadFresh,
  taken,
  full,
  onAdd,
  onClose
}: {
  commands: readonly ClaudeSlashCommand[]
  loadFresh: () => Promise<ClaudeSlashCommand[] | null>
  taken: ReadonlySet<string>
  /** The list holds the most favorites there can be. */
  full: boolean
  onAdd: (command: ClaudeFavoriteCommand) => void
  onClose: (refocus: boolean) => void
}) {
  const t = useT()
  const m = t.claude.favorites
  const fresh = useAsync(loadFresh, [loadFresh]).value
  const source = fresh ?? commands
  const available = useMemo(
    () =>
      source
        .filter((c) => !taken.has(c.name))
        .sort((a, b) => SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope] || compareText(a.name, b.name)),
    [source, taken]
  )
  const searchRef = useRef<HTMLInputElement>(null)
  // `data-autofocus` only works in Modal/useMenuPopup: here focus goes to the search on open.
  const hasAvailable = available.length > 0
  useEffect(() => {
    if (hasAvailable) searchRef.current?.focus()
  }, [hasAvailable])
  const [query, setQuery] = useState('')
  const listId = useId()
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return available
    return available.filter((c) => c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q))
  }, [available, query])
  const [picked, setPicked] = useState<string | null>(null)
  const [icon, setIcon] = useState<FavoriteCommandIcon>('bolt')
  // The chosen one drops out of the list (reload or filter): falls back to the first visible one.
  const cmd = picked && shown.some((c) => c.name === picked) ? picked : (shown[0]?.name ?? null)

  const add = (): void => {
    if (!cmd || full) return
    onAdd({ name: cmd, icon })
    onClose(true)
  }

  return (
    <div className="claude-favpop" role="dialog" aria-label={m.newFavorite} data-testid="claude-favorite-add-dialog">
      <div className="claude-menu-head">{m.stepCommand}</div>
      {available.length > 0 && (
        <input
          ref={searchRef}
          role="searchbox"
          aria-controls={listId}
          className="claude-model-search"
          value={query}
          placeholder={m.searchCommand}
          aria-label={m.searchCommand}
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && shown[0]) {
              e.preventDefault()
              setPicked(shown[0].name)
            }
          }}
        />
      )}
      {available.length > 0 ? (
        <div id={listId} className="claude-favlist" role="radiogroup" aria-label={m.command}>
          {shown.length === 0 && <div className="empty-line muted">{m.noneFound}</div>}
          {shown.map((c) => (
            <button
              key={c.name}
              type="button"
              role="radio"
              aria-checked={cmd === c.name}
              className="claude-option"
              data-command={c.name}
              onClick={() => setPicked(c.name)}
            >
              <span className="claude-option-text">
                <span className="claude-option-title claude-mono">/{c.name}</span>
                {c.description && <span className="claude-option-desc">{c.description}</span>}
              </span>
              {cmd === c.name && <i className="codicon codicon-check" aria-hidden="true" />}
            </button>
          ))}
        </div>
      ) : (
        <p className="claude-favnote">{commands.length === 0 && !fresh ? m.commandsPending : m.allFavorited}</p>
      )}
      <div className="claude-favsep" />
      <div className="claude-menu-head">{m.stepIcon}</div>
      <div className="claude-favicons" role="radiogroup" aria-label={m.icon}>
        {FAVORITE_COMMAND_ICONS.map((name) => (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={icon === name}
            aria-label={FAVORITE_COMMAND_ICON_LABELS[name]}
            title={FAVORITE_COMMAND_ICON_LABELS[name]}
            data-icon={name}
            className={`claude-favicon${icon === name ? ' on' : ''}`}
            onClick={() => setIcon(name)}
          >
            <Icon name={name} />
          </button>
        ))}
      </div>
      <div className="claude-favfoot">
        {cmd ? (
          <span className="claude-favpreview">
            <span className="claude-favbtn preview" aria-hidden="true">
              <Icon name={icon} />
            </span>
            <span className="claude-mono ellipsis">/{cmd}</span>
          </span>
        ) : (
          <span />
        )}
        <Button
          variant="primary"
          size="sm"
          type="button"
          disabled={!cmd || full}
          title={full ? m.maxFavorites(MAX_FAVORITE_COMMANDS) : undefined}
          onClick={add}
        >
          {m.add}
        </Button>
      </div>
    </div>
  )
}
