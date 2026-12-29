import type { GitCommitFile, GitGraphCommit } from '@shared/types'
import { formatDate } from '@ui/lib/relativeTime'
import { loadCommitFiles } from '../../gitHistoryActions'
import { readCommitMessage, revealCommitInGraph } from '../../gitGraphActions'
import { openCommitDiff } from '../../tabActions'
import { useT } from '../../i18n'
import { CommitFileRow } from '../common/CommitFileRow'
import { CopyButton } from '@ui/components/CopyButton'
import { IconButton } from '@ui/components/IconButton'
import { useAsync } from '@ui/components/useAsync'

function GraphCommitFile({ hash, file, root }: { hash: string; file: GitCommitFile; root: string }) {
  return (
    <CommitFileRow
      role="button"
      tabIndex={0}
      className="commit-file graph-file"
      file={file}
      root={root}
      onClick={() => openCommitDiff(hash, file)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        openCommitDiff(hash, file)
      }}
    />
  )
}

/** Panel under the graph: full message, metadata, parents and the files of the selected commit. */
export function GitGraphDetails({
  commit,
  root,
  onClose
}: {
  commit: GitGraphCommit
  root: string
  onClose: () => void
}) {
  const t = useT()
  const m = t.git.graph.details
  const message = useAsync(() => readCommitMessage(commit.hash), [commit.hash])
  const files = useAsync(() => loadCommitFiles(commit.hash), [commit.hash, root])
  const text = message.value?.trim() || commit.subject

  return (
    <section className="graph-details" aria-label={m.label}>
      <div className="graph-details-main">
        <div className="graph-details-head">
          <span className="graph-details-title">{commit.subject}</span>
          <IconButton icon="codicon-close" label={m.close} onClick={onClose} />
        </div>
        <pre className="graph-details-message">{text}</pre>
        <dl className="graph-details-meta">
          <dt>{m.hash}</dt>
          <dd className="graph-details-hash">
            <code>{commit.hash}</code>
            <CopyButton text={commit.hash} label={t.git.graphMenu.copyHash} />
          </dd>
          <dt>{m.author}</dt>
          <dd>
            {commit.author} &lt;{commit.email}&gt;
          </dd>
          <dt>{m.date}</dt>
          <dd>{formatDate(commit.date)}</dd>
          <dt>{m.parents}</dt>
          <dd>
            {commit.parents.length === 0
              ? m.noParents
              : commit.parents.map((parent) => (
                  <button
                    key={parent}
                    type="button"
                    className="graph-parent"
                    onClick={() => void revealCommitInGraph(parent)}
                  >
                    {parent.slice(0, 7)}
                  </button>
                ))}
          </dd>
        </dl>
      </div>
      <div className="graph-details-files">
        <div className="graph-details-files-title">{files.value ? m.files(files.value.length) : t.common.loading}</div>
        {files.value?.length === 0 && <div className="empty-line">{m.noFiles}</div>}
        {files.value?.map((file) => (
          <GraphCommitFile key={`${file.status}:${file.path}`} hash={commit.hash} file={file} root={root} />
        ))}
      </div>
    </section>
  )
}
