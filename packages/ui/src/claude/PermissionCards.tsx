import { useMemo, useState } from 'react'
import type { ClaudePermissionRequest } from '@shared/types'
import { editDiffRows } from './lib/editDiff'
import { summarizeTool, toolInputText } from './lib/claudeTools'
import { relativeTo } from '../lib/path'
import { useT } from '../host'
import { Chevron } from '../components/Chevron'
import { Segmented } from '../components/Segmented'
import { useFocusRegion } from '../components/useFocusRegion'
import { useClaudeHost } from './claudeHost'
import { ClaudeMarkdown } from './ClaudeMarkdown'
import { ElicitationCard } from './ElicitationCard'
import { QuestionCard } from './QuestionCard'
import { Button } from '../components/Button'

type Req<K extends ClaudePermissionRequest['kind']> = Extract<ClaudePermissionRequest, { kind: K }>

/** Tool request (Bash, web, MCP…): Allow / Always allow / Deny with an optional comment. */
function ToolPermissionCard({ conversationId, request }: { conversationId: string; request: Req<'tool'> }) {
  const t = useT()
  const m = t.claude.permissions
  const { root, respond } = useClaudeHost()
  const [comment, setComment] = useState('')
  const [open, setOpen] = useState(false)
  const summary = summarizeTool(request.toolName, request.input, root)
  const id = request.requestId
  const cardRef = useFocusRegion<HTMLDivElement>(`claudeCard:${id}`)

  return (
    <div
      ref={cardRef}
      className="claude-card"
      role="group"
      aria-label={m.toolAriaLabel}
      data-request-id={request.requestId}
    >
      <div className="claude-card-title">
        <i className="codicon codicon-shield" />
        <span>{request.title}</span>
      </div>
      {request.description && <div className="claude-card-text muted">{request.description}</div>}
      <button className="claude-card-summary" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Chevron open={open} />
        <i className={`codicon codicon-${summary.icon}`} />
        <span className="claude-row-title">{summary.title}</span>
        <span className="claude-row-detail">{summary.detail}</span>
      </button>
      {open && (
        <div className="claude-row-body">
          <pre>{toolInputText(request.toolName, request.input)}</pre>
        </div>
      )}
      <input
        className="claude-card-input"
        value={comment}
        aria-label={m.denyComment}
        placeholder={m.denyComment}
        onChange={(e) => setComment(e.target.value)}
      />
      <div className="claude-card-actions">
        <Button variant="primary" onClick={() => void respond(conversationId, id, { behavior: 'allow' })}>
          {m.allow}
        </Button>
        {request.canAlwaysAllow && (
          <Button
            title={m.allowAlwaysTitle}
            onClick={() => void respond(conversationId, id, { behavior: 'allow', always: true })}
          >
            {m.allowAlways}
          </Button>
        )}
        {request.canAllowInWorkspace && (
          <Button
            data-always="workspace"
            title={m.allowWorkspaceTitle}
            onClick={() => void respond(conversationId, id, { behavior: 'allow', always: 'workspace' })}
          >
            {m.allowWorkspace}
          </Button>
        )}
        <Button onClick={() => void respond(conversationId, id, deny(comment))}>{m.deny}</Button>
      </div>
    </div>
  )
}

const deny = (comment: string) =>
  comment.trim() ? ({ behavior: 'deny', message: comment.trim() } as const) : ({ behavior: 'deny' } as const)

// Lines of an inline diff shown before "Show all".
const DIFF_LINES = 200
const DIFF_SIGNS = { add: '+', del: '−', ctx: '' } as const

/** Unified diff of the proposed edit for apps that cannot open it in an editor. */
function InlineDiff({ original, proposed, label }: { original: string; proposed: string; label: string }) {
  const m = useT().claude.timelineParts
  const [all, setAll] = useState(false)
  const rows = useMemo(() => editDiffRows(original, proposed), [original, proposed])
  if (rows.length === 0) return null
  const long = rows.length > DIFF_LINES
  return (
    <div className="claude-edit-diff">
      <div className="claude-tool-detail" role="group" aria-label={label}>
        {(long && !all ? rows.slice(0, DIFF_LINES) : rows).map((row, i) =>
          row.kind === 'gap' ? (
            <div key={i} className="claude-dl muted" aria-hidden>
              ⋯
            </div>
          ) : (
            <div key={i} className={`claude-dl${row.kind === 'ctx' ? '' : ` ${row.kind}`}`}>
              <span className="claude-dl-sign">{DIFF_SIGNS[row.kind]}</span>
              {row.text}
            </div>
          )
        )}
      </div>
      {long && (
        <Button size="xs" type="button" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? m.showLess : m.showAll(rows.length)}
        </Button>
      )}
    </div>
  )
}

/**
 * Pending edit. An app with its own diff view (`editReview`) shows the summary and how to reopen the diff, where
 * Accept/Reject also live; without one the card carries the diff and decides it.
 */
function EditPermissionCard({ conversationId, request }: { conversationId: string; request: Req<'edit'> }) {
  const t = useT()
  const m = t.claude.permissions
  const { root, respond, editReview } = useClaudeHost()
  const [comment, setComment] = useState('')
  const label = root ? relativeTo(root, request.path) : request.path
  const id = request.requestId
  const cardRef = useFocusRegion<HTMLDivElement>(`claudeCard:${id}`)
  const accept = (): void => {
    if (editReview) editReview.accept(conversationId, id)
    else void respond(conversationId, id, { behavior: 'allow' })
  }
  const reject = (): void => {
    if (editReview) editReview.reject(conversationId, id, '')
    else void respond(conversationId, id, deny(comment))
  }
  return (
    <div
      ref={cardRef}
      className="claude-card"
      role="group"
      aria-label={m.editAriaLabel}
      data-request-id={request.requestId}
    >
      <div className="claude-card-title">
        <i className="codicon codicon-diff" />
        <span>{request.isNewFile ? m.create : m.edit}</span>
        <span className="claude-row-detail">{label}</span>
      </div>
      {!editReview && <InlineDiff original={request.original} proposed={request.proposed} label={label} />}
      {!editReview && (
        <input
          className="claude-card-input"
          value={comment}
          aria-label={m.denyComment}
          placeholder={m.denyComment}
          onChange={(e) => setComment(e.target.value)}
        />
      )}
      <div className="claude-card-actions">
        {editReview && <Button onClick={() => editReview.openDiff(conversationId, request)}>{m.viewDiff}</Button>}
        <Button variant="primary" onClick={accept}>
          {m.accept}
        </Button>
        <Button onClick={reject}>{m.reject}</Button>
      </div>
    </div>
  )
}

const PLAN_MODES: readonly { id: 'default' | 'acceptEdits'; label: string }[] = [
  { id: 'default', label: 'Manual' },
  { id: 'acceptEdits', label: 'Edit automatically' }
]

/** Plan (ExitPlanMode): a markdown document to review; approving picks the execution mode. */
function PlanPermissionCard({ conversationId, request }: { conversationId: string; request: Req<'plan'> }) {
  const t = useT()
  const m = t.claude.permissions
  const { respond } = useClaudeHost()
  const [mode, setMode] = useState<'default' | 'acceptEdits'>('default')
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedback, setFeedback] = useState('')
  const id = request.requestId
  const cardRef = useFocusRegion<HTMLDivElement>(`claudeCard:${id}`)

  return (
    <div
      ref={cardRef}
      className="claude-card plan"
      role="group"
      aria-label={m.plan}
      data-request-id={request.requestId}
    >
      <div className="claude-card-title">
        <i className="codicon codicon-checklist" />
        <span>{m.planTitle}</span>
      </div>
      <div className="claude-plan">
        <ClaudeMarkdown text={request.plan} />
      </div>
      <div className="claude-card-text muted">{m.runWith}</div>
      <Segmented className="claude-segments" label={m.runMode} value={mode} options={PLAN_MODES} onChange={setMode} />
      {feedbackOpen && (
        <textarea
          className="claude-card-input"
          rows={3}
          autoFocus
          value={feedback}
          aria-label={m.planFeedback}
          placeholder={m.planFeedback}
          onChange={(e) => setFeedback(e.target.value)}
        />
      )}
      <div className="claude-card-actions">
        <Button variant="primary" onClick={() => void respond(conversationId, id, { behavior: 'allow', mode })}>
          {m.approve}
        </Button>
        {feedbackOpen ? (
          <Button onClick={() => void respond(conversationId, id, deny(feedback))}>{m.sendAndKeepPlanning}</Button>
        ) : (
          <Button onClick={() => setFeedbackOpen(true)}>{m.keepPlanning}</Button>
        )}
      </div>
    </div>
  )
}

export function PermissionCard({
  conversationId,
  request
}: {
  conversationId: string
  request: ClaudePermissionRequest
}) {
  switch (request.kind) {
    case 'tool':
      return <ToolPermissionCard conversationId={conversationId} request={request} />
    case 'edit':
      return <EditPermissionCard conversationId={conversationId} request={request} />
    case 'plan':
      return <PlanPermissionCard conversationId={conversationId} request={request} />
    case 'question':
      return <QuestionCard conversationId={conversationId} request={request} />
    case 'elicitation':
      return <ElicitationCard conversationId={conversationId} request={request} />
  }
}
