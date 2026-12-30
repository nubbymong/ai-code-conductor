import SectionFrame from '../SectionFrame'
import NotReadSection from './NotReadSection'
import type { LocalGitRead } from '../../../hooks/useLocalGitRead'
import { WaitEdge } from '../../ui/Waiting'
import { relativeTime } from '../../../utils/relativeTime'

interface Props {
  sessionId: string
  cwd?: string
  /** The panel's one read of the session's local git (hooks/useLocalGitRead.ts). */
  read: LocalGitRead
}

export default function LocalGitSection({ sessionId, cwd, read }: Props) {
  const { state, notRead } = read

  if (!cwd) {
    return (
      <SectionFrame sessionId={sessionId} id="localGit" title="Local Git" emptyIndicator>
        <div className="text-xs text-overlay0">No working directory</div>
      </SectionFrame>
    )
  }

  // A session that runs on another machine is not read here: its git is read where it
  // runs, or not at all.
  if (notRead) return <NotReadSection sessionId={sessionId} id="localGit" title="Local Git" />

  if (!state) {
    return (
      <SectionFrame sessionId={sessionId} id="localGit" title="Local Git" emptyIndicator>
        <div className="relative flex min-h-[24px] items-center pb-1"><WaitEdge word="Loading" testId="local-git-wait" /></div>
      </SectionFrame>
    )
  }

  const dirtyCount = state.staged.length + state.unstaged.length + state.untracked.length
  const empty = !state.branch
  // Suppress summary when there's no branch — "clean" against a missing
  // repo would mislead the user. The empty indicator in the section
  // header already conveys the "no git here" state at a glance.
  // Files that were not read are never counted: neither 'clean' nor a number.
  const summary = empty || state.filesNotShown ? undefined : dirtyCount > 0 ? `${dirtyCount} changes` : state.submodulesNotRead ? 'clean, submodules not read' : 'clean'

  return (
    <SectionFrame
      sessionId={sessionId}
      id="localGit"
      title="Local Git"
      summary={summary}
      emptyIndicator={empty}
    >
      {state.branch && (
        <div className="space-y-2 text-xs">
          <div className="text-subtext0">
            On <span className="text-text">{state.branch}</span>
            {state.ahead > 0 && (
              <span className="text-green ml-2">
                {String.fromCodePoint(0x2191)}
                {state.ahead}
              </span>
            )}
            {state.behind > 0 && (
              <span className="text-teal ml-1">
                {String.fromCodePoint(0x2193)}
                {state.behind}
              </span>
            )}
          </div>
          {state.filesNotShown && (
            <div className="text-overlay1" data-testid="local-git-files-not-shown">
              Changed files are not shown here, because this project sets a git filter this panel does not read. Run git
              status in the session to see them.
            </div>
          )}
          {state.staged.length > 0 && (
            <details>
              <summary className="cursor-pointer text-green">
                Staged ({state.staged.length})
              </summary>
              <ul className="ml-4 text-overlay1">
                {state.staged.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </details>
          )}
          {state.unstaged.length > 0 && (
            <details>
              <summary className="cursor-pointer text-peach">
                Unstaged ({state.unstaged.length})
              </summary>
              <ul className="ml-4 text-overlay1">
                {state.unstaged.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </details>
          )}
          {state.untracked.length > 0 && (
            <details>
              <summary className="cursor-pointer text-overlay1">
                Untracked ({state.untracked.length})
              </summary>
              <ul className="ml-4 text-overlay1">
                {state.untracked.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </details>
          )}
          {state.recentCommits.length > 0 && (
            <div className="pt-2 border-t border-surface0">
              <div className="text-subtext0 mb-1">Recent commits</div>
              <ul className="space-y-0.5">
                {state.recentCommits.map((c) => (
                  <li key={c.sha} className="flex gap-2">
                    <code className="text-mauve">{c.sha}</code>
                    <span className="text-overlay1 truncate flex-1" title={c.subject}>
                      {c.subject}
                    </span>
                    <span className="text-overlay0 shrink-0">{relativeTime(c.at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {state.stashCount > 0 && (
            <div className="text-overlay1 pt-1">Stash: {state.stashCount}</div>
          )}
        </div>
      )}
    </SectionFrame>
  )
}
