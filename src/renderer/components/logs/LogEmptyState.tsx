// src/renderer/components/logs/LogEmptyState.tsx
//
// Layout C empty states for the chat-transcript surfaces. These render in the
// pane chrome INSTEAD of the transcript when there is nothing (or nothing that
// will ever be) indexed for the current scope. Copy follows the spec
// (2026-06-06 design, decision 11 / empty-states list): each named regression
// is surfaced HONESTLY, not silently blank. A local Codex session is indexed
// as a Claude one is (P3.12). A session on another machine is a state, not a
// sentence (2.1.3-beta.39): the machine's own name over Not read, the words
// the Memory page uses for a machine it cannot read.
//
// Pure/presentational (but for logging-off, which is the page's own LogState); Catppuccin tokens; a 200ms fade matches the rest of the
// logs UI.
import LogState from './LogState'

/** The distinct empty reasons a transcript surface can render. */
export type LogEmptyReason =
  | 'shell-only'
  | 'ssh'
  | 'logging-off'
  | 'no-transcript'

export interface LogEmptyStateProps {
  reason: LogEmptyReason
  /** For 'no-transcript': the cwd CCC is watching for a transcript (diagnosable). */
  watchedCwd?: string | null
  /** For 'no-transcript': whose transcript is watched for ("Claude" when absent). */
  agentName?: string
  /** For 'ssh': the machine's short name (its own name, else its host). */
  machine?: string
  /** For 'ssh' with the machine left out on the Machines page (2.1.3-beta.44): the way there. */
  onOpenMachines?: () => void
  /** For 'logging-off': Turn on, when the global switch or the assistant's Index row (Settings, Logs) is what is off; none for a session's own opt-out. */
  onTurnOn?: () => void
  className?: string
}

interface Copy {
  title: string
  body: string
}

function copyFor(reason: LogEmptyReason, watchedCwd?: string | null, agentName = 'Claude', machine?: string): Copy {
  switch (reason) {
    case 'shell-only':
      return {
        title: 'No transcript for shell sessions',
        body: 'Shell-only sessions do not run Claude, so there is no conversation to index.',
      }
    case 'ssh':
      return { title: machine?.trim() || 'Remote', body: 'Not read' }
    case 'logging-off':
      // the page's words (LogState says them); no sentence
      return { title: 'Indexing is off', body: '' }
    case 'no-transcript':
    default:
      return {
        title: 'No conversation detected yet',
        body: watchedCwd
          ? `Watching ${watchedCwd} for ${agentName}'s transcript — turns appear here as the conversation starts.`
          : `Watching for ${agentName}'s transcript — turns appear here as the conversation starts.`,
      }
  }
}

/** A centred, muted empty state matching the Layout C transcript chrome. */
export default function LogEmptyState({ reason, watchedCwd, agentName, machine, onTurnOn, onOpenMachines, className }: LogEmptyStateProps) {
  const { title, body } = copyFor(reason, watchedCwd, agentName, machine)
  return (
    <div
      data-testid="log-empty-state"
      data-reason={reason}
      className={`flex h-full flex-1 items-center justify-center bg-[var(--surface-stage)] ${className ?? ''}`}
      style={{ transition: 'opacity 200ms ease' }}
    >
      {onOpenMachines ? (
        <LogState className="lg-off" words="Left out on the Machines page" action="Open Machines" onAction={onOpenMachines} />
      ) : reason === 'logging-off' ? (
        <LogState className="lg-off" words={title} action={onTurnOn ? 'Turn on' : undefined} onAction={onTurnOn} />
      ) : (
        <div className="max-w-[300px] px-6 text-center">
          <h3 className="mb-1.5 text-sm font-medium text-[var(--text-secondary)]">{title}</h3>
          <p className="text-xs leading-relaxed text-[var(--text-muted)] break-words">{body}</p>
        </div>
      )}
    </div>
  )
}
