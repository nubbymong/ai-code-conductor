// planning #533 (plan 3.3, L5.1 to L5.4): what a Claude Code tab shows
// around a Switch Account, now that Claude Code stops a conversation resumed
// on another account at its own prompt ("This session belongs to another
// account", Exit selected).
//  - L5.1: before anything is killed, the question: carry this conversation
//    (Claude Code then asks to copy it, which shares its history with that
//    account) or start a new conversation there. Cancel, focused, changes
//    nothing; no choice is remembered (plan D23).
//  - L5.3: while Claude Code's prompt is on the tab's screen, a short note of
//    what each of its answers does, advising against Change login. The app
//    never types into that prompt.
//  - L5.4: when Claude Code ended at that prompt, the end note says why and
//    offers Switch back (when the app switched the tab and knows from where)
//    and Start a new conversation.
// App mounts SwitchAccountTabHost once per tab, beside the terminal pane.
import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSessionStore } from '../stores/sessionStore'
import { useRestartSession } from '../hooks/useRestartSession'
import {
  answerSwitchChoice,
  claudeAccountName,
  claudeSwitchBackTarget,
  isClaudeCodeTab,
  startClaudeTabAfresh,
  switchClaudeTabBack,
  useSwitchChoiceStore,
  type SwitchChoiceRequest,
} from '../hooks/useSwitchAccount'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { PortalOnScreen } from '../stores/paneOcclusionStore'
import { readSessionScreen } from './terminal/screenRegistry'
import {
  claudeAccountPromptEndNote,
  claudeAccountPromptNote,
  readClaudeAccountPrompt,
  type ClaudeAccountPromptReading,
} from '../../shared/claude-account-prompt'
import { DialogBody, DialogButton, DialogFooter, DialogHeader, DialogOverlay, DialogPanel } from './ui/Dialog'

/** How often a tab's screen is read for Claude Code's account prompt: the
 *  tab in front, and the others. */
export const ACCOUNT_PROMPT_POLL_MS = 1000
export const ACCOUNT_PROMPT_POLL_HIDDEN_MS = 3000

/** The two readings name the same answers and the same selected one. */
function sameReading(a: ClaudeAccountPromptReading | null, b: ClaudeAccountPromptReading | null): boolean {
  if (a === null || b === null) return a === b
  return a.selected === b.selected && a.answers.length === b.answers.length && a.answers.every((x, i) => x === b.answers[i])
}

/** L5.1: the question before a Switch Account of a tab on a conversation. */
export function SwitchChoiceDialog({ request }: { request: SwitchChoiceRequest }) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const cancel = useCallback(() => answerSwitchChoice('cancel'), [])
  useFocusTrap(panelRef, true, cancel, { onBody: true })
  // D23: Cancel has the focus (the trap put it on the first control).
  useEffect(() => { cancelRef.current?.focus() }, [])
  const option = (choice: 'carry' | 'new', title: string, detail: string) => (
    <button
      type="button"
      onClick={() => answerSwitchChoice(choice)}
      className="w-full text-left rounded-[10px] px-3 py-2.5 focus-ring transition-colors hover:bg-[var(--surface-overlay)]"
      style={{ border: '1px solid var(--border-subtle)' }}
      data-testid={`switch-choice-${choice}`}
    >
      <span className="block text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>{title}</span>
      <span className="block text-xs mt-0.5 leading-snug" style={{ color: 'var(--text-secondary)' }}>{detail}</span>
    </button>
  )
  return createPortal(
    <PortalOnScreen>
      <DialogOverlay testId="switch-choice-overlay">
        <DialogPanel labelledBy={titleId} panelRef={panelRef} width="w-[460px]" testId="switch-choice-dialog">
          <DialogHeader titleId={titleId} title={`Switch to ${request.toName}`} subtitle={`This tab is on a conversation that started on ${request.fromName}. Claude Code keeps each conversation with the account that started it.`} />
          <DialogBody className="flex flex-col gap-2">
            {option('carry', 'Carry this conversation', `Claude Code then asks whether to copy it to ${request.toName}. Copying shares its history, including the files Claude read, with that account.`)}
            {option('new', 'Start a new conversation', `The tab starts on ${request.toName} with a new conversation. This one stays with ${request.fromName}.`)}
          </DialogBody>
          <DialogFooter left={<span className="text-xs" style={{ color: 'var(--text-muted)' }}>Cancel changes nothing.</span>}>
            <DialogButton ref={cancelRef} variant="secondary" onClick={cancel} testId="switch-choice-cancel">Cancel</DialogButton>
          </DialogFooter>
        </DialogPanel>
      </DialogOverlay>
    </PortalOnScreen>,
    document.body,
  )
}

const CARD = 'absolute top-2 right-2 z-30 w-[340px] max-w-[70%] rounded-lg shadow-xl backdrop-blur-sm px-3 py-2.5 text-xs'
const cardStyle = (accent: string): React.CSSProperties => ({
  background: 'color-mix(in srgb, var(--surface-raised) 96%, transparent)',
  border: `1px solid color-mix(in srgb, ${accent} 40%, transparent)`,
  color: 'var(--text-primary)',
})

/**
 * One tab's Switch Account surfaces (a Claude Code tab only): the question
 * while it asks, the note while Claude Code's account prompt is on its
 * screen, and the end note when Claude Code ended there.
 */
export function SwitchAccountTabHost({ sessionId, shown }: { sessionId: string; shown: boolean }) {
  const session = useSessionStore((s) => s.sessions.find((x) => x.id === sessionId))
  const request = useSwitchChoiceStore((s) => (s.request?.sessionId === sessionId ? s.request : null))
  const { restart } = useRestartSession(session, false)
  const claude = isClaudeCodeTab(session)
  const exited = session?.ptyExited === true
  const [reading, setReading] = useState<ClaudeAccountPromptReading | null>(null)
  const [noteHidden, setNoteHidden] = useState(false)
  const [endedThere, setEndedThere] = useState(false)
  const [endHidden, setEndHidden] = useState(false)
  // Whether the last read of the screen, while Claude Code ran, found the prompt.
  const lastSawPrompt = useRef(false)

  useEffect(() => {
    if (!claude || exited) return
    const read = () => {
      const next = readClaudeAccountPrompt(readSessionScreen(sessionId))
      lastSawPrompt.current = next !== null
      setReading((prev) => (sameReading(prev, next) ? prev : next))
      if (next === null) setNoteHidden(false)
    }
    read()
    const t = setInterval(read, shown ? ACCOUNT_PROMPT_POLL_MS : ACCOUNT_PROMPT_POLL_HIDDEN_MS)
    return () => clearInterval(t)
  }, [claude, exited, sessionId, shown])

  // Claude Code ended: at the prompt, when it was the last thing it showed.
  useEffect(() => {
    if (exited) {
      setEndedThere(lastSawPrompt.current)
      setReading(null)
      lastSawPrompt.current = false
    } else {
      setEndedThere(false)
      setEndHidden(false)
    }
  }, [exited])

  if (!session || !claude) return null
  const back = endedThere ? claudeSwitchBackTarget(sessionId, session.profileId) : null
  return (
    <>
      {request && <SwitchChoiceDialog request={request} />}
      {reading && !exited && !noteHidden && <AccountPromptNote reading={reading} onHide={() => setNoteHidden(true)} />}
      {endedThere && exited && !endHidden && (
        <div className={CARD} style={cardStyle('var(--status-warning)')} data-testid="claude-account-prompt-end" role="status">
          <div className="font-medium mb-1" style={{ color: 'var(--status-warning)' }}>Claude Code ended at its account question</div>
          <p className="text-[11px] leading-snug mb-2" style={{ color: 'var(--text-muted)' }}>{claudeAccountPromptEndNote(back ? claudeAccountName(back.from) : null)}</p>
          <div className="flex gap-1.5 justify-end">
            <DialogButton variant="ghost" onClick={() => setEndHidden(true)} testId="claude-account-prompt-end-dismiss">Dismiss</DialogButton>
            {back && <DialogButton variant="secondary" onClick={() => { switchClaudeTabBack(session, restart) }} testId="claude-account-prompt-switch-back">Switch back</DialogButton>}
            <DialogButton variant="primary" onClick={() => { startClaudeTabAfresh(session, restart) }} testId="claude-account-prompt-start-new">Start a new conversation</DialogButton>
          </div>
        </div>
      )}
    </>
  )
}

/** L5.3: what each answer of Claude Code's prompt does. Words only: the app
 *  does not answer the prompt. */
function AccountPromptNote({ reading, onHide }: { reading: ClaudeAccountPromptReading; onHide: () => void }) {
  const note = claudeAccountPromptNote(reading)
  return (
    <div className={CARD} style={cardStyle('var(--brand)')} data-testid="claude-account-prompt-note" role="status">
      <div className="flex items-start gap-2 mb-1">
        <div className="font-medium flex-1" style={{ color: 'var(--text-primary)' }}>{note.title}</div>
        <DialogButton variant="ghost" onClick={onHide} testId="claude-account-prompt-hide">Hide</DialogButton>
      </div>
      <ul className="text-[11px] leading-snug flex flex-col gap-1" style={{ color: 'var(--text-muted)' }}>
        {note.lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
    </div>
  )
}
