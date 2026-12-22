import type { WebContents } from 'electron'
import { t } from '@shared/i18n'
import { UserError } from '../../errors'
import { GitCommandError } from '../gitErrors'
import { commitParents } from '../parents'
import { git } from '../run'
import { assertHash } from '../validateArgs'

const EMPTY_CHERRY_PICK = /previous cherry-pick is now empty/i

async function applyCommit(
  sender: WebContents,
  root: string,
  rawHash: unknown,
  command: 'cherry-pick' | 'revert'
): Promise<void> {
  const hash = assertHash(rawHash)
  const context = command === 'revert' ? 'revert' : 'cherryPick'
  // A merge commit has no single diff: without a mainline git refuses it.
  const merge = (await commitParents(root, hash)).length > 1
  const args = [command, ...(command === 'revert' ? ['--no-edit'] : []), ...(merge ? ['-m', '1'] : []), hash]
  try {
    await git(root, args, { context, localOwner: sender })
  } catch (err) {
    if (command === 'cherry-pick' && err instanceof GitCommandError && EMPTY_CHERRY_PICK.test(err.stderr)) {
      await git(root, ['cherry-pick', '--skip'], { localOwner: sender })
      throw new UserError(t().git.errors.cherryPickEmpty)
    }
    throw err
  }
}

export function cherryPick(sender: WebContents, root: string, rawHash: unknown): Promise<void> {
  return applyCommit(sender, root, rawHash, 'cherry-pick')
}

export function revert(sender: WebContents, root: string, rawHash: unknown): Promise<void> {
  return applyCommit(sender, root, rawHash, 'revert')
}
