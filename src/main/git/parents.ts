import { t } from '@shared/i18n'
import { UserError } from '../errors'
import { GitCommandError, isAbortedGit } from './gitErrors'
import { git } from './run'

/** Output of `rev-list --parents -n 1`: `<commit> <parent>…`. */
export function parseParents(out: string): string[] {
  return out.trim().split(' ').slice(1)
}

/** Parents of commit `rev` (empty = root commit). Rejects if `rev` does not resolve to a commit. */
export async function parentsOf(top: string, rev: string): Promise<string[]> {
  return parseParents(await git(top, ['rev-list', '--parents', '-n', '1', `${rev}^{commit}`, '--']))
}

const UNKNOWN_COMMIT = /bad revision|unknown revision|not a valid (object name|commit)|invalid object name|bad object/i

/** Like `parentsOf`, but an unknown commit is a translated error; deadlines and other failures pass through. */
export async function commitParents(top: string, rev: string): Promise<string[]> {
  try {
    return await parentsOf(top, rev)
  } catch (err) {
    if (err instanceof GitCommandError && !isAbortedGit(err) && UNKNOWN_COMMIT.test(err.stderr)) {
      throw new UserError(t().git.errors.commitNotFound)
    }
    throw err
  }
}
