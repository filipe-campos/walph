import type { RemoteTarget } from '@shared/remote/types'

export const targetKey = (target: RemoteTarget): string => JSON.stringify([target.workspaceId, target.conversationId])

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** Every target of the groups once, ordered by workspace then conversation (equal unions compare equal). */
export function unionTargets(groups: Iterable<Iterable<RemoteTarget>>): RemoteTarget[] {
  const byKey = new Map<string, RemoteTarget>()
  for (const group of groups) {
    for (const { workspaceId, conversationId } of group) {
      byKey.set(targetKey({ workspaceId, conversationId }), { workspaceId, conversationId })
    }
  }
  return [...byKey.values()].sort(
    (a, b) => compare(a.workspaceId, b.workspaceId) || compare(a.conversationId, b.conversationId)
  )
}
