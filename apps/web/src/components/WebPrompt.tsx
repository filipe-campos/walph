import { memo, useCallback, useId, useMemo, useRef } from 'react'
import { AttachmentChips } from '@ui/claude/AttachmentChips'
import { useClaudeHost } from '@ui/claude/claudeHost'
import { ModeChip, ModelChip } from '@ui/claude/PromptChips'
import { PromptMenu } from '@ui/claude/PromptMenu'
import { PromptSegments } from '@ui/claude/PromptSegments'
import { SendControls } from '@ui/claude/SendControls'
import { useConversationField } from '@ui/claude/useConversationField'
import { usePromptMenus } from '@ui/claude/usePromptMenus'
import { mergeAttachments } from '@ui/claude/lib/claudeAttachments'
import { mentionRefs, removeMention } from '@ui/claude/lib/claudeMentions'
import { modeInfo, nextPermissionMode } from '@ui/claude/lib/claudeModes'
import {
  HISTORY_IDLE,
  applySlash,
  historyDown,
  historyUp,
  insertAtCaret,
  promptKeyAction
} from '@ui/claude/lib/claudePrompt'
import { Icon } from '@ui/components/Icon'
import { IconButton } from '@ui/components/IconButton'
import { Toggle } from '@ui/components/Toggle'
import { useActiveDescendant } from '@ui/components/useActiveDescendant'
import { useT } from '@ui/host'
import type { ClaudeAttachment, ClaudeSlashCommand } from '@shared/types'
import { interrupt, loadSlashCommands, setMode } from '../conversationCommands'
import { getSentHistory, rememberSent } from '../drafts'
import { setAutoContext } from '../preferencesActions'
import { sendPrompt } from '../promptActions'
import { loadProjectFiles } from '../projectFiles'
import { conversationKey, useStore } from '../store'
import { useAttachments } from './useAttachments'
import { usePromptText } from './usePromptText'

/** A double tap on "send" must not land on "stop" (it takes the same place) and cancel the turn just started. */
const STOP_GUARD_MS = 300

const isCoarsePointer = (): boolean => matchMedia('(pointer: coarse)').matches

/**
 * The prompt of a conversation: text with the `@` (workspace files) and `/` (commands) menus, images from the camera,
 * the gallery, a paste or a drop, ↑/↓ over the messages sent, the mode and model chips and send/stop. On a touch screen
 * Enter breaks the line (the soft keyboard has no Shift); the button sends.
 */
export const WebPrompt = memo(function WebPrompt({
  desktopId,
  workspaceId,
  conversationId,
  commands,
  suggestion,
  working,
  loading,
  offline
}: {
  desktopId: string
  workspaceId: string
  conversationId: string
  commands: ClaudeSlashCommand[]
  suggestion: string | null
  working: boolean
  loading: boolean
  offline: boolean
}) {
  const t = useT()
  const m = t.web.prompt
  const scope = useMemo(() => ({ desktopId, workspaceId }), [desktopId, workspaceId])
  const key = conversationKey(desktopId, workspaceId, conversationId)
  const { allowBypassPermissions } = useClaudeHost()
  const mode = useConversationField(conversationId, (c) => c.permissionMode, undefined)
  const autoContext = useStore((s) => s.autoContext)
  const { text, caret, ref, nav, textRef, commit, writeText, setCaret } = usePromptText(key)
  const { chips, dragging, dropZone, onPaste, addImages, addWorkspaceFile, removeChips } = useAttachments()
  const galleryRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const sending = useRef(false)
  const sentAt = useRef(0)
  const listId = useId()
  const hintId = useId()

  const loadCommands = useCallback(() => loadSlashCommands(scope, conversationId), [scope, conversationId])
  const loadFiles = useCallback(() => loadProjectFiles(scope), [scope])
  const { menu, slashToken, allCommands, segments, menuKey, dismissMenu } = usePromptMenus({
    commands,
    text,
    caret,
    loadCommands,
    loadFiles,
    // The hint on how to add command files is about the computer, not something to do from a phone.
    customHint: false
  })
  const menuCount = menu?.items.length ?? 0
  const {
    index,
    activeId,
    onKeyDown: onMenuKeyDown
  } = useActiveDescendant({
    count: menuCount,
    resetKey: menuKey,
    idOf: (i) => `${listId}-${i}`,
    wrap: true
  })

  const focusInput = useCallback((): void => ref.current?.focus(), [ref])
  const hasContent = !!text.trim() || chips.length > 0

  const accept = (position: number): void => {
    if (!menu) return
    if (menu.kind === 'mention') {
      const candidate = menu.items[position]
      if (!candidate) return
      // The file becomes a chip: the text stays clean and the computer gets a path it can resolve.
      addWorkspaceFile(candidate.path, candidate.isDir)
      const next = removeMention(text, menu.mention)
      writeText(next.text, next.caret)
    } else {
      const command = menu.items[position]
      if (command && slashToken) {
        const next = applySlash(text, slashToken, command)
        writeText(next.text, next.caret)
      }
    }
    nav.current = HISTORY_IDLE
    focusInput()
  }

  /** The `@file` mentions typed by hand, kept only when the project's list says they exist (`@param` is not a file). */
  const typedMentions = async (value: string): Promise<ClaudeAttachment[]> => {
    // The file list can be large: a message with nothing that looks like a mention does not wait for it.
    if (!/(^|\s)@\S/.test(value)) return []
    const list = await loadProjectFiles(scope).catch(() => null)
    if (!list || list.truncated) return []
    const known = new Set([...list.files, ...list.folders.map((f) => f.slice(0, -1))])
    return mentionRefs(value, (rel) => known.has(rel))
  }

  const submit = (): void => {
    const value = textRef.current
    if ((!value.trim() && chips.length === 0) || sending.current || offline) return
    sending.current = true
    sentAt.current = Date.now()
    const sent = chips
    const images = sent.flatMap((chip) => (chip.kind === 'image' ? [chip.image] : []))
    const files = sent.flatMap((chip) => (chip.kind === 'file' ? [{ path: chip.path }] : []))
    void (async () => {
      try {
        const mentioned = await typedMentions(value)
        const ok = await sendPrompt(scope, conversationId, value, images, {
          attachments: mergeAttachments(files, mentioned),
          autoContext
        })
        if (!ok) return
        rememberSent(value)
        nav.current = HISTORY_IDLE
        removeChips(new Set(sent.map((chip) => chip.key)))
        // Only the text depends on the box being as it was: the person may already be typing the next message.
        if (textRef.current === value) commit('', 0)
      } finally {
        sending.current = false
      }
    })()
  }

  const stop = (event: React.MouseEvent): void => {
    if (event.detail > 1 && Date.now() - sentAt.current < STOP_GUARD_MS) return
    interrupt(scope, conversationId)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    const el = e.currentTarget
    const composing = e.nativeEvent.isComposing
    if (!composing && menu && menu.items.length > 0 && onMenuKeyDown(e)) return
    if (e.key === 'Enter' && !menu && isCoarsePointer()) return
    const action = promptKeyAction(
      {
        key: e.key,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        isComposing: composing
      },
      {
        text: textRef.current,
        selectionStart: el.selectionStart,
        selectionEnd: el.selectionEnd,
        commands: allCommands,
        menu: menu
          ? {
              kind: menu.kind,
              hasItems: menu.items.length > 0,
              dismissible: menu.kind === 'mention' || menu.items.length > 0
            }
          : null,
        slashToken,
        marked: menu?.kind === 'slash' ? menu.items[index] : undefined,
        hasGhost: false,
        working
      }
    )
    if (action.type === 'history') {
      const { direction } = action
      const result =
        direction === 'up'
          ? historyUp(getSentHistory(), nav.current, textRef.current)
          : historyDown(getSentHistory(), nav.current)
      if (!result) return
      e.preventDefault()
      nav.current = result.nav
      // On the first line ↑ takes the cursor to the start; at the end ↓ to the end, like in a terminal.
      writeText(result.text, direction === 'up' ? 0 : result.text.length)
      return
    }
    switch (action.type) {
      case 'submit':
        e.preventDefault()
        submit()
        break
      case 'acceptMenu':
        e.preventDefault()
        accept(index)
        break
      case 'dismissMenu':
        e.preventDefault()
        dismissMenu()
        break
      case 'interrupt':
        e.preventDefault()
        interrupt(scope, conversationId)
        break
      case 'cycleMode':
        e.preventDefault()
        setMode(scope, conversationId, nextPermissionMode(mode ?? 'default', 1, allowBypassPermissions))
        break
      default:
        break
    }
  }

  /** The `/` and `@` buttons: insert the trigger at the cursor (the menu opens from the text); a lone one clears it. */
  const toggleTrigger = (trigger: '/' | '@'): void => {
    if (textRef.current === trigger) writeText('', 0)
    else {
      const el = ref.current
      const next = insertAtCaret(textRef.current, trigger, el?.selectionStart, el?.selectionEnd)
      writeText(next.text, next.caret)
    }
    focusInput()
  }

  const placeholder = offline
    ? m.placeholderOffline
    : loading
      ? m.placeholderLoading
      : working
        ? m.placeholderWorking
        : m.placeholder

  return (
    <div
      className={`claude-prompt web-prompt${working ? ' neon-live' : ''}${dragging ? ' dragging' : ''}`}
      data-testid="claude-prompt"
      data-mode={mode}
      data-dragging={dragging || undefined}
      {...dropZone}
    >
      {menu && <PromptMenu menu={menu} listId={listId} hintId={hintId} index={index} onAccept={accept} />}
      {suggestion && text === '' && !menu && (
        <button
          type="button"
          className="web-suggestion"
          title={m.suggestion}
          aria-label={m.suggestionLabel(suggestion)}
          data-testid="claude-suggestion"
          onClick={() => {
            writeText(suggestion)
            focusInput()
          }}
        >
          <Icon name="spark" />
          <span className="ellipsis">{suggestion}</span>
        </button>
      )}
      <AttachmentChips
        chips={chips}
        onRemove={(chipKey) => {
          removeChips(new Set([chipKey]))
          focusInput()
        }}
      />
      <div className="claude-input-wrap">
        <div className="claude-input-body">
          <div className="claude-input-mirror" aria-hidden="true">
            <PromptSegments segments={segments} />
            {/* A trailing newline would collapse in the layer and misalign it from the textarea. */}
            {text.endsWith('\n') && '​'}
          </div>
          <textarea
            ref={ref}
            className="claude-input"
            rows={1}
            value={text}
            aria-label={m.label}
            role="combobox"
            aria-haspopup="listbox"
            aria-autocomplete="list"
            aria-expanded={menuCount > 0}
            aria-controls={menuCount > 0 ? listId : undefined}
            aria-activedescendant={activeId}
            aria-busy={loading || undefined}
            placeholder={placeholder}
            data-testid="claude-input"
            spellCheck={false}
            autoCapitalize="sentences"
            enterKeyHint="enter"
            onChange={(e) => {
              nav.current = HISTORY_IDLE
              commit(e.target.value, e.target.selectionStart)
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
        </div>
      </div>
      <div className="claude-prompt-actions">
        <IconButton
          icon="codicon-device-camera"
          label={m.camera}
          data-testid="prompt-camera"
          onClick={() => cameraRef.current?.click()}
        />
        <IconButton
          glyph="clip"
          label={m.gallery}
          data-testid="prompt-gallery"
          onClick={() => galleryRef.current?.click()}
        />
        <IconButton
          icon="codicon-mention"
          title={m.mentionTitle}
          label={m.mention}
          pressed={text === '@'}
          data-testid="prompt-mention"
          onClick={() => toggleTrigger('@')}
        />
        <IconButton
          className="claude-slash-button"
          title={m.commandsTitle}
          label={m.commands}
          pressed={text === '/'}
          data-testid="claude-slash-button"
          glyph="slash"
          onClick={() => toggleTrigger('/')}
        />
        <Toggle
          active={autoContext}
          label={autoContext ? m.autoContextOn : m.autoContextOff}
          icon={autoContext ? 'codicon-eye' : 'codicon-eye-closed'}
          className="web-context-toggle"
          onClick={() => setAutoContext(!autoContext)}
        >
          <span className="claude-context-label" data-testid="prompt-auto-context">
            {m.autoContext}
          </span>
        </Toggle>
        <span className="claude-prompt-spacer" />
        <ModeChip conversationId={conversationId} returnFocus={focusInput} />
        <ModelChip conversationId={conversationId} returnFocus={focusInput} />
        <SendControls working={working} hasContent={hasContent && !offline} onSend={submit} onStop={stop} />
      </div>
      {mode === 'plan' && (
        <p className="claude-mode-note" role="status">
          <Icon name={modeInfo(mode).icon} plain />
          {modeInfo(mode).note}
        </p>
      )}
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-testid="prompt-gallery-input"
        onChange={(e) => {
          if (e.target.files) addImages(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          if (e.target.files) addImages(e.target.files)
          e.target.value = ''
        }}
      />
    </div>
  )
})
