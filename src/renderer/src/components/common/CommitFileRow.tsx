import type { ComponentProps } from 'react'
import type { GitCommitFile } from '@shared/types'
import { relativeTo } from '../../lib/path'
import { gitStatusLabel } from '../../lib/gitStatusLabels'
import { useT } from '../../i18n'
import { FileTreeRow } from './FileTreeRow'

/** File of a commit (History and Git Graph details): icon, name, folder and the status letter, labelled for readers. */
export function CommitFileRow({
  file,
  root,
  ...rest
}: { file: GitCommitFile; root: string } & Omit<
  ComponentProps<typeof FileTreeRow>,
  'path' | 'root' | 'badge' | 'title' | 'aria-label'
>) {
  const t = useT()
  const letter = file.status[0] ?? 'M'
  const label = t.git.history.fileLabel(
    relativeTo(root, file.path),
    gitStatusLabel(letter),
    file.oldPath ? relativeTo(root, file.oldPath) : undefined
  )
  return (
    <FileTreeRow
      {...rest}
      aria-label={label}
      title={label}
      path={file.path}
      root={root}
      badge={<span className={`git-letter git-letter-${letter}`}>{letter}</span>}
    />
  )
}
