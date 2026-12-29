import type { GitCommit, GitGraphCommit, GitRefLabel } from '@shared/types'

/** Field (US) and record (NUL, via `log -z`) separators: neither shows up in a hash, e-mail or date. */
const LOG_FIELD_SEP = '\x1f'

/** `git log` `--format` expected by `parseLog`; the subject goes last to tolerate separators in it. */
export const LOG_FORMAT = ['%H', '%h', '%an', '%ae', '%at', '%P', '%s'].join('%x1f')

/** `LOG_FORMAT` with the decorations (`--decorate=full`) before the subject, which stays last. */
export const GRAPH_LOG_FORMAT = ['%H', '%h', '%an', '%ae', '%at', '%P', '%D', '%s'].join('%x1f')

function records(output: string): string[][] {
  const out: string[][] = []
  for (const record of output.split('\0')) {
    // Without `-z` (or after it) git may leave a line break between records.
    const text = record.replace(/^\n+/, '')
    if (text) out.push(text.split(LOG_FIELD_SEP))
  }
  return out
}

function commitOf(
  [hash, shortHash = '', author = '', email = '', timestamp, parents = '']: string[],
  subject: string[]
): GitCommit | null {
  const seconds = Number(timestamp)
  if (!hash || !Number.isFinite(seconds)) return null
  return {
    hash,
    shortHash,
    author,
    email,
    date: seconds * 1000,
    subject: subject.join(LOG_FIELD_SEP),
    parents: parents.split(' ').filter(Boolean)
  }
}

/** Parses the output of `git log -z --format=LOG_FORMAT`. Malformed records are ignored. */
export function parseLog(output: string): GitCommit[] {
  const commits: GitCommit[] = []
  for (const fields of records(output)) {
    if (fields.length < 7) continue
    const commit = commitOf(fields, fields.slice(6))
    if (commit) commits.push(commit)
  }
  return commits
}

/** The `%D` of `--decorate=full` (`HEAD -> refs/heads/main, tag: refs/tags/v1, refs/remotes/origin/main`) as labels. */
export function parseRefs(decoration: string): GitRefLabel[] {
  const refs: GitRefLabel[] = []
  for (const raw of decoration.split(', ')) {
    const item = raw.trim()
    if (!item) continue
    if (item === 'HEAD') {
      refs.push({ kind: 'head', name: 'HEAD' })
    } else if (item.startsWith('HEAD -> ')) {
      refs.push({ kind: 'head', name: 'HEAD' })
      const name = item.slice('HEAD -> '.length)
      if (name.startsWith('refs/heads/')) refs.push({ kind: 'branch', name: name.slice('refs/heads/'.length) })
    } else if (item.startsWith('tag: refs/tags/')) {
      refs.push({ kind: 'tag', name: item.slice('tag: refs/tags/'.length) })
    } else if (item.startsWith('refs/heads/')) {
      refs.push({ kind: 'branch', name: item.slice('refs/heads/'.length) })
    } else if (item.startsWith('refs/remotes/')) {
      const name = item.slice('refs/remotes/'.length)
      // `origin/HEAD` is an alias of the default branch, not a branch of its own.
      if (!name.endsWith('/HEAD')) refs.push({ kind: 'remote', name })
    }
  }
  return refs
}

/** Parses the output of `git log -z --format=GRAPH_LOG_FORMAT`. Malformed records are ignored. */
export function parseGraphLog(output: string): GitGraphCommit[] {
  const commits: GitGraphCommit[] = []
  for (const fields of records(output)) {
    if (fields.length < 8) continue
    const commit = commitOf(fields, fields.slice(7))
    if (commit) commits.push({ ...commit, refs: parseRefs(fields[6] ?? '') })
  }
  return commits
}
