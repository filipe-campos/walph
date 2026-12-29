import type { GitGraphAction, GitGraphCommit } from '@shared/types'
import { t } from '@shared/i18n'
import { get, onTabsClosed, set, subscribeDiff, type State } from './store'
import { attempt } from './attempt'
import { copyText } from './clipboard'
import { notify } from './toasts'
import { createLatest } from './lib/latest'
import { createReactionScope } from './lib/reactions'
import { layoutGraph, emptyLaneState } from './lib/gitGraph'
import { requestOnce } from './requests'
import { requireRepo } from './gitRepo'
import { confirmDialog } from './saveActions'
import { showPicker } from './quickInputActions'
import { checkoutBranch, onGitRefreshed, runGit } from './gitActions'
import { showTabInActiveGroup } from './tabActions'
import type { GitGraphTab } from './types/tabs'
import type { GitGraphData } from './types/git'

const api = window.api

const GRAPH_PAGE = 200
const GRAPH_MAX_PAGE = 500
// Reveal gives up after this many pages (a hash that is not in the graph, e.g. a stash or a pruned commit).
const REVEAL_MAX_PAGES = 50

const graphSeq = createLatest()
const revealSeq = createLatest()
let inFlight: { root: string; run: Promise<void> } | null = null

const findGraphTab = (): GitGraphTab | undefined =>
  get().tabs.find((tab): tab is GitGraphTab => tab.kind === 'gitGraph')

const withLayout = (
  data: Pick<GitGraphData, 'commits'>,
  from = emptyLaneState()
): Pick<GitGraphData, 'commits' | 'rows' | 'lanes'> => {
  const { rows, state } = layoutGraph(data.commits, from)
  return { commits: data.commits, rows, lanes: state }
}

/** Loads the first page, or the next one (`more`). Concurrent calls share the request in flight. */
export function loadGitGraph(more = false): Promise<void> {
  const { root, gitGraph } = get()
  if (!root) return Promise.resolve()
  if (more && (!gitGraph || !gitGraph.hasMore)) return Promise.resolve()
  if (inFlight?.root === root) return inFlight.run
  const seq = graphSeq.next()
  const stale = (): boolean => !graphSeq.isCurrent(seq) || get().root !== root
  const skip = more && gitGraph ? gitGraph.commits.length : 0
  set((s) => ({
    gitGraph: {
      commits: s.gitGraph?.commits ?? [],
      rows: s.gitGraph?.rows ?? [],
      lanes: s.gitGraph?.lanes ?? emptyLaneState(),
      hasMore: s.gitGraph?.hasMore ?? false,
      selected: s.gitGraph?.selected ?? null,
      loading: true,
      failed: false
    }
  }))
  const run = attempt(
    async () => {
      const page = await api.git.graphLog(root, skip, GRAPH_PAGE)
      if (stale()) return
      set((s) => {
        const previous = s.gitGraph
        const base = more && previous ? previous : null
        const commits = base ? [...base.commits, ...page.commits] : page.commits
        const layout = base ? layoutGraph(page.commits, base.lanes) : layoutGraph(page.commits)
        return {
          gitGraph: {
            commits,
            rows: base ? [...base.rows, ...layout.rows] : layout.rows,
            lanes: layout.state,
            hasMore: page.hasMore,
            loading: false,
            failed: false,
            selected: previous?.selected ?? null
          }
        }
      })
    },
    {
      format: (message) => t().git.graph.loadError(message),
      quiet: stale,
      onError: () => {
        if (!stale()) set((s) => ({ gitGraph: s.gitGraph && { ...s.gitGraph, loading: false, failed: true } }))
      }
    }
  ).finally(() => {
    if (inFlight?.run === run) inFlight = null
  })
  inFlight = { root, run }
  return run
}

const refsKey = (c: GitGraphCommit): string => `${c.hash}|${c.refs.map((r) => `${r.kind}:${r.name}`).join(',')}`

function sameHistory(a: readonly GitGraphCommit[], b: readonly GitGraphCommit[]): boolean {
  const n = Math.min(a.length, b.length)
  if (a.length !== b.length && Math.max(a.length, b.length) <= GRAPH_MAX_PAGE) return false
  for (let i = 0; i < n; i++) {
    const left = a[i]
    const right = b[i]
    if (!left || !right || refsKey(left) !== refsKey(right)) return false
  }
  return true
}

const isGraphTabShown = (s: State): boolean => {
  const tab = s.tabs.find((candidate) => candidate.kind === 'gitGraph')
  return !!tab && s.editorGroups.some((g) => g.activeTabId === tab.id)
}

/** With the graph tab on screen, reloads it if a commit or a ref changed (after every git status refresh). */
async function syncGitGraph(): Promise<void> {
  const { root, gitGraph } = get()
  if (!root || !gitGraph || gitGraph.loading || !isGraphTabShown(get())) return
  const limit = Math.min(GRAPH_MAX_PAGE, Math.max(GRAPH_PAGE, gitGraph.commits.length))
  const loaded = gitGraph.commits
  try {
    const page = await api.git.graphLog(root, 0, limit)
    const current = get().gitGraph
    if (get().root !== root || !current || current.loading || current.commits !== loaded) return
    if (!current.failed && sameHistory(loaded, page.commits)) return
    graphSeq.invalidate()
    set({
      gitGraph: {
        ...withLayout({ commits: page.commits }),
        hasMore: page.hasMore,
        loading: false,
        failed: false,
        selected: current.selected
      }
    })
  } catch {
    // Silent: the next refresh tries again.
  }
}

export function selectGraphCommit(hash: string | null): void {
  set((s) => (s.gitGraph && s.gitGraph.selected !== hash ? { gitGraph: { ...s.gitGraph, selected: hash } } : s))
}

/** Opens (or focuses) the single Git Graph tab. */
export async function openGitGraph(): Promise<void> {
  if (!requireRepo()) return
  const tab = findGraphTab() ?? ({ id: crypto.randomUUID(), kind: 'gitGraph' } satisfies GitGraphTab)
  showTabInActiveGroup(tab)
  const graph = get().gitGraph
  if (!graph || graph.loading || graph.failed) await loadGitGraph()
}

/** Opens the graph, loads pages until the commit shows up, selects it and scrolls to it. The latest reveal wins. */
export async function revealCommitInGraph(hash: string): Promise<void> {
  const root = requireRepo()
  if (!root) return
  const token = revealSeq.next()
  const current = (): boolean => revealSeq.isCurrent(token) && get().root === root
  await openGitGraph()
  for (let pages = 0; pages < REVEAL_MAX_PAGES; pages++) {
    const graph = get().gitGraph
    if (!current() || !graph) return
    if (graph.commits.some((c) => c.hash === hash)) {
      selectGraphCommit(hash)
      requestOnce('graphReveal', { hash })
      return
    }
    if (graph.failed) return
    if (!graph.hasMore) return notify(t().git.graph.notFound, 'info')
    const before = graph.commits.length
    await loadGitGraph(true)
    const after = get().gitGraph
    if (!after || after.failed || after.commits.length <= before) return
  }
  if (current()) notify(t().git.graph.notFound, 'info')
}

function openCreateBranchHere(hash: string): void {
  if (!requireRepo()) return
  const session = showPicker('createBranch')
  set((s) => (s.quickInput?.session === session ? { quickInput: { ...s.quickInput, branchStart: hash } } : s))
}

async function runGraphAction(commit: GitGraphCommit, action: GitGraphAction): Promise<void> {
  const short = commit.shortHash
  const done = t().git.graph.done
  switch (action.kind) {
    case 'checkoutBranch':
      await checkoutBranch(action.branch, false)
      return
    case 'checkoutDetached': {
      const m = t().git.graph.confirmDetached
      const confirmed = await confirmDialog({ message: m.message(short), detail: m.detail, confirmLabel: m.confirm })
      if (confirmed) await runGit((r) => api.git.checkoutDetached(r, commit.hash), done.detached(short))
      return
    }
    case 'createBranch':
      return openCreateBranchHere(commit.hash)
    case 'cherryPick':
      await runGit((r) => api.git.cherryPick(r, commit.hash), done.cherryPicked(short))
      return
    case 'revert': {
      const m = t().git.graph.confirmRevert
      const confirmed = await confirmDialog({ message: m.message(short), detail: m.detail, confirmLabel: m.confirm })
      if (confirmed) await runGit((r) => api.git.revert(r, commit.hash), done.reverted(short))
      return
    }
    case 'copyHash':
      if (await copyText(commit.hash)) notify(done.copiedHash, 'info')
      return
    case 'copyMessage': {
      const root = get().root
      if (!root) return
      const message = await attempt(() => api.git.lastCommitMessage(root, commit.hash), { fallback: null })
      if (message !== null && (await copyText(message.trim()))) notify(done.copiedMessage, 'info')
      return
    }
  }
}

/** Native context menu of a graph row and the execution of the chosen item. */
export async function showGraphMenu(commit: GitGraphCommit): Promise<void> {
  const { git, gitGraph } = get()
  const branches = commit.refs.flatMap((ref) => (ref.kind === 'branch' ? [ref.name] : []))
  const current = git?.branch ?? null
  const isOnBranch =
    !!current && !!gitGraph?.commits.some((c) => c.refs.some((r) => r.kind === 'branch' && r.name === current))
  const action = await attempt(() =>
    api.git.showGraphContextMenu({ hash: commit.hash, branches, currentBranch: isOnBranch ? current : null })
  )
  if (action) await runGraphAction(commit, action)
}

export function startGitGraphReactions(): () => void {
  const scope = createReactionScope()
  scope.add(onGitRefreshed(() => void syncGitGraph()))
  scope.add(
    subscribeDiff(isGraphTabShown, (shown) => {
      if (shown) void syncGitGraph()
    })
  )
  scope.add(
    onTabsClosed(() => {
      if (findGraphTab() || !get().gitGraph) return
      graphSeq.invalidate()
      inFlight = null
      set({ gitGraph: null })
    })
  )
  return scope.stop
}

/** Full message of any commit of the open folder (`null` when it cannot be read). */
export function readCommitMessage(hash: string): Promise<string | null> {
  const { root } = get()
  if (!root) return Promise.resolve(null)
  return api.git.lastCommitMessage(root, hash).catch(() => null)
}
