import type { WebContents } from 'electron'
import { flattenControl } from '@shared/controlChars'
import { isNonEmptyString } from '@shared/guards'
import { t } from '@shared/i18n'
import type { GitGraphAction, GitGraphMenuOptions } from '@shared/types'
import { menuLiteral } from '../menu/literal'
import { record } from '../validate/args'
import { popupChoice, type ChoiceEntry } from '../window/nativeUi'
import { assertHash } from './validateArgs'

const MAX_BRANCHES = 50

/** The renderer is untrusted: the hash must be a commit hash and the branch names only label menu items. */
export function parseGraphMenuOptions(value: unknown): GitGraphMenuOptions {
  const o = record(value)
  const branches = Array.isArray(o.branches) ? o.branches.filter(isNonEmptyString).slice(0, MAX_BRANCHES) : []
  return {
    hash: assertHash(o.hash),
    branches,
    currentBranch: isNonEmptyString(o.currentBranch) ? o.currentBranch : null
  }
}

export function graphMenuItems(options: GitGraphMenuOptions): ChoiceEntry<GitGraphAction>[] {
  const m = t().git.graphMenu
  const checkout: ChoiceEntry<GitGraphAction>[] =
    options.branches.length > 0
      ? options.branches.map((branch) => ({
          label: menuLiteral(m.checkoutBranch(flattenControl(branch))),
          enabled: branch !== options.currentBranch,
          value: { kind: 'checkoutBranch', branch }
        }))
      : [{ label: m.checkoutDetached, value: { kind: 'checkoutDetached' } }]
  return [
    ...checkout,
    { label: m.createBranch, value: { kind: 'createBranch' } },
    { label: m.cherryPick, value: { kind: 'cherryPick' } },
    { label: m.revert, value: { kind: 'revert' } },
    { type: 'separator' },
    { label: m.copyHash, value: { kind: 'copyHash' } },
    { label: m.copyMessage, value: { kind: 'copyMessage' } }
  ]
}

export function showGraphMenu(wc: WebContents, raw: unknown): Promise<GitGraphAction | null> {
  return popupChoice<GitGraphAction>(wc, graphMenuItems(parseGraphMenuOptions(raw)))
}
