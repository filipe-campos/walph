// What leaves the desktop for the relay is bounded: frames over `REMOTE_MAX_FRAME_BYTES` make the relay drop the
// connection. Large images become a note, long texts are cut. The window keeps the full content.

import { t } from '@shared/i18n'
import type { ClaudeConversation } from '@shared/claude/conversation'
import type { ClaudeBlock, ClaudeEvent, ClaudeMessage, ClaudePermissionRequest } from '@shared/types'

/** Base64 characters (~384 KB of image): a phone screenshot fits, a raw camera photo does not. */
const MAX_IMAGE_CHARS = 512 * 1024
const MAX_TEXT_CHARS = 256 * 1024
/** An edit proposal is shown as a diff: both sides of a large file still fit in a frame. */
const MAX_EDIT_CHARS = 1024 * 1024
const MAX_DEPTH = 8

export function clipText(text: string, max = MAX_TEXT_CHARS): string {
  return text.length > max ? `${text.slice(0, max)}${t().remote.host.truncated}` : text
}

/** Tool inputs are arbitrary JSON: every string in them is clipped, the shape stays. */
function clipJson(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return clipText(value)
  if (depth >= MAX_DEPTH || value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((item) => clipJson(item, depth + 1))
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clipJson(item, depth + 1)]))
}

function projectBlock(block: ClaudeBlock): ClaudeBlock {
  switch (block.type) {
    case 'text':
    case 'thinking':
      return block.text.length > MAX_TEXT_CHARS ? { ...block, text: clipText(block.text) } : block
    case 'toolUse':
      return { ...block, input: clipJson(block.input) }
    case 'toolResult':
      return block.content.length > MAX_TEXT_CHARS ? { ...block, content: clipText(block.content) } : block
    case 'image':
      return block.data.length > MAX_IMAGE_CHARS ? { type: 'text', text: t().remote.host.imageOmitted } : block
  }
}

export function projectMessage(message: ClaudeMessage): ClaudeMessage {
  return { ...message, blocks: message.blocks.map(projectBlock) }
}

export function projectRequest(request: ClaudePermissionRequest): ClaudePermissionRequest {
  switch (request.kind) {
    case 'edit':
      return {
        ...request,
        original: clipText(request.original, MAX_EDIT_CHARS),
        proposed: clipText(request.proposed, MAX_EDIT_CHARS)
      }
    case 'tool':
      return { ...request, input: clipJson(request.input) }
    case 'plan':
      return { ...request, plan: clipText(request.plan) }
    default:
      return request
  }
}

export function projectEvent(event: ClaudeEvent): ClaudeEvent {
  switch (event.type) {
    case 'message':
      return { ...event, message: projectMessage(event.message) }
    case 'permission':
      return { ...event, request: projectRequest(event.request) }
    default:
      return event
  }
}

export function projectConversation(conversation: ClaudeConversation): ClaudeConversation {
  return {
    ...conversation,
    messages: conversation.messages.map(projectMessage),
    permissions: conversation.permissions.map(projectRequest)
  }
}
