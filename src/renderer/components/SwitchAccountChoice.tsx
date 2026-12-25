// Plan 3.3, L5.1 to L5.4: what a Claude Code tab shows
// around a Switch Account, now that Claude Code stops a conversation resumed
// on another account at its own prompt ("This session belongs to another
// account", Exit selected).
//  - L5.1: before anything is killed, the question: carry this conversation
//    (Claude Code then asks to copy it, which shares its history with that
//    account) or start a new conversation there. Cancel changes nothing; no
//    choice is remembered (plan D23). 2.1.3-beta.33 (D48): its title and three
//    actions only.
//  - L5.3: while Claude Code's prompt is on the tab's screen, a short note of
//    what each of its answers does, advising against Change login. The app
//    never types into that prompt.
//  - L5.4: when Claude Code ended at that prompt, the end note says why and
//    offers Switch back (when the app switched the tab and knows from where)
//    and Start a new conversation.
//  - L5r: the screen reads for the prompt are quiet (quietScreenRead), so a
//    hidden tab keeps writing its output in batches.
// App mounts SwitchAccountTabHost once per tab, beside the terminal pane.
import React, { useCallback, useEffect, useId, useReducer, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSessionStore } from '../stores/sessionStore'
import { useSessionBesidesFigures } from '../lib/sessionsOn'
import { lastPrintedAt } from '../stores/activeStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useRestartSession } from '../hooks/useRestartSession'
import {
  answerSwitchChoice,
  answerSwitchWork,
  claudeAccountName,
  claudeSwitchBackTarget,
  forgetClosedTabSwitch,
  isClaudeCodeTab,
  startClaudeTabAfresh,
  switchClaudeTabBack,
  useSwitchChoiceStore,
  type SwitchChoiceRequest,
  type SwitchWorkQuestion,
} from '../hooks/useSwitchAccount'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { PortalOnScreen } from '../stores/paneOcclusionStore'
import { readSessionScreen } from './terminal/screenRegistry'
import { HIDDEN_OUTPUT_FLUSH_MS, quietScreenRead } from './terminal/hiddenOutputQueue'
import { readClaudeScreen } from '../../shared/claude-screen'
import {
  claudeAccountPromptEndNote,
  claudeAccountPromptNote,
  readClaudeAccountPrompt,
  type ClaudeAccountPromptReading,
} from '../../shared/claude-account-prompt'
import { DialogButton, DialogFooter, DialogOverlay, DialogPanel } from './ui/Dialog'
import { useRowAccounts } from './MachineRows'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import { CANCEL, CARRY_CONVERSATION, NEW_CONVERSATION, QUESTION_OPEN, SWITCH_NOW, SWITCH_TO, WAIT_FOR_IT, WORK_RUNNING } from './accounts/words'

/** How often a tab's screen is read for Claude Code's account prompt: the
 *  tab in front, and the others. L5r: a read is quiet (readTabScreen), so a
 *  hidden tab's screen can be one HIDDEN_OUTPUT_FLUSH_MS behind its output;
 *  a hidden tab is read that much more often than the 3 s it was read at, so
 *  the prompt there is still found within ACCOUNT_PROMPT_FOUND_HIDDEN_MS. */
export const ACCOUNT_PROMPT_POLL_MS = 1000
export const ACCOUNT_PROMPT_FOUND_HIDDEN_MS = 3000

/** The hidden tab's read period: the found-within bound less the flush
 *  interval its screen can lag by, and never below the front tab's period.
 *  HIDDEN_OUTPUT_FLUSH_MS lives in hiddenOutputQueue.ts (#303): raised to
 *  2000 or more, the plain difference would be 1000 or less, down to 0 or
 *  negative, and a setInterval at that period reads every hidden Claude Code
 *  tab almost continuously. The floor holds that cost at the front tab's; the
 *  found-within bound then no longer holds (the test pins the pair, so a
 *  change to the flush interval fails there, loudly). */
export function accountPromptHiddenPollMs(foundMs: number, flushMs: number): number {
  return Math.max(ACCOUNT_PROMPT_POLL_MS, foundMs - flushMs)
}
export const ACCOUNT_PROMPT_POLL_HIDDEN_MS = accountPromptHiddenPollMs(ACCOUNT_PROMPT_FOUND_HIDDEN_MS, HIDDEN_OUTPUT_FLUSH_MS)
/** How long after the prompt was last seen an end of Claude Code still counts
 *  as an end there, when the reads since found neither the prompt nor Claude
 *  Code going on (its last frame, a blank screen, the shell): an answer of
 *  Exit, then its exit, can fall either side of a read. */
export const ACCOUNT_PROMPT_END_GRACE_MS = 5000

/** L5r: the tab's screen, read quietly: a hidden tab's queued output stays
 *  queued and the tab is not made to write each chunk at once (#303's
 *  batching holds). null: no screen to read now (no terminal, or a batch
 *  xterm has not parsed yet). */
function readTabScreen(sessionId: string): ReturnType<typeof readSessionScreen> {
  return quietScreenRead(() => readSessionScreen(sessionId))
}

/** The screen shows Claude Code going on (its prompt box, or a turn running):
 *  whatever the prompt was answered, it did not end there. */
function claudeWentOn(rows: ReturnType<typeof readSessionScreen>): boolean {
  const screen = readClaudeScreen(rows).screen
  return screen === 'ready' || screen === 'busy'
}

/** The two readings name the same answers and the same selected one. */
function sameReading(a: ClaudeAccountPromptReading | null, b: ClaudeAccountPromptReading | null): boolean {
  if (a === null || b === null) return a === b
  return a.selected === b.selected && a.answers.length === b.answers.length && a.answers.every((x, i) => x === b.answers[i])
}

/** Left and Right step through a question's buttons, as the mockup's. */
function stepButtons(panel: React.RefObject<HTMLDivElement | null>, e: React.KeyboardEvent<HTMLDivElement>): void {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
  const stops = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])
  const i = stops.indexOf(document.activeElement as HTMLElement)
  if (!stops.length) return
  e.preventDefault()
  stops[e.key === 'ArrowRight' ? (i + 1) % stops.length : i <= 0 ? stops.length - 1 : i - 1].focus()
}

/** 2.1.3-beta.44: before a switch ends running work, or the assistant's own
 *  open question, in the same frame: the chips of Restart's warning, then
 *  Cancel, Switch now and Wait for it, which has the focus (it ends nothing). */
function RunningWorkDialog({ question }: { question: SwitchWorkQuestion }) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const waitRef = useRef<HTMLButtonElement>(null)
  const cancel = useCallback(() => answerSwitchWork('cancel'), [])
  useFocusTrap(panelRef, true, cancel, { onBody: true })
  useEffect(() => { waitRef.current?.focus() }, [])
  return createPortal(
    <PortalOnScreen>
      <DialogOverlay z="z-[70]" testId="switch-work-overlay" className="pane-fade-in">
        <DialogPanel labelledBy={titleId} panelRef={panelRef} width="w-[400px]" role="alertdialog" testId="switch-work-dialog" onKeyDown={(e) => stepButtons(panelRef, e)}>
          <div className="px-[18px] pt-4">
            <h2 id={titleId} className="text-sm font-semibold leading-5" style={{ color: 'var(--text-primary)' }}>{question.questionOnly ? QUESTION_OPEN : WORK_RUNNING}</h2>
            <div className="restart-dlg-chips">
              {question.chips.map((c) => <span key={c.kind} className="restart-chip" data-kind={c.kind} data-tone={c.tone}>{c.text}</span>)}
            </div>
          </div>
          <DialogFooter plain>
            <DialogButton variant="secondary" onClick={cancel} testId="switch-work-cancel">{CANCEL}</DialogButton>
            <DialogButton variant="secondary" onClick={() => answerSwitchWork('now')} testId="switch-work-now">{SWITCH_NOW}</DialogButton>
            <DialogButton ref={waitRef} variant="primary" onClick={() => answerSwitchWork('wait')} testId="switch-work-wait">{WAIT_FOR_IT}</DialogButton>
          </DialogFooter>
        </DialogPanel>
      </DialogOverlay>
    </PortalOnScreen>,
    document.body,
  )
}

/** L5.1: the question before a Switch Account of a tab on a conversation.
 *  2.1.3-beta.33 (plan D48; the approved
 *  "Switch Account menu and dialog" mockup v3): cut to its title, "Switch to
 *  <account>?" with the account's dot, and its three actions: Cancel, New
 *  conversation, and Carry conversation, which has the focus as the mockup
 *  draws it. Claude Code itself still asks before it copies a conversation to
 *  the other account, so nothing is copied unasked. It sits above the Switch
 *  Account dialog, which stays behind it until the switch goes. */
export function SwitchChoiceDialog({ request }: { request: SwitchChoiceRequest }) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const carryRef = useRef<HTMLButtonElement>(null)
  const cancel = useCallback(() => answerSwitchChoice('cancel'), [])
  useFocusTrap(panelRef, true, cancel, { onBody: true })
  useEffect(() => { carryRef.current?.focus() }, [])
  const dot = useToAccountColour(request.toId)
  return createPortal(
    <PortalOnScreen>
      <DialogOverlay z="z-[70]" testId="switch-choice-overlay" className="pane-fade-in">
        <DialogPanel labelledBy={titleId} panelRef={panelRef} width="w-[400px]" role="alertdialog" testId="switch-choice-dialog" onKeyDown={(e) => stepButtons(panelRef, e)}>
          <div className="px-[18px] pt-4 pb-1">
            <h2 id={titleId} className="text-sm font-semibold leading-5 truncate" style={{ color: 'var(--text-primary)' }} title={`${SWITCH_TO} ${request.toName}?`} data-testid="switch-choice-title">
              {SWITCH_TO}{' '}
              {dot && <span aria-hidden className="inline-block rounded-full align-middle mr-1.5 -mt-px" style={{ width: 7, height: 7, background: dot }} data-testid="switch-choice-dot" />}
              {request.toName}?
            </h2>
          </div>
          <DialogFooter plain>
            <DialogButton variant="secondary" onClick={cancel} testId="switch-choice-cancel">{CANCEL}</DialogButton>
            <DialogButton variant="secondary" onClick={() => answerSwitchChoice('new')} testId="switch-choice-new">{NEW_CONVERSATION}</DialogButton>
            <DialogButton ref={carryRef} variant="primary" onClick={() => answerSwitchChoice('carry')} testId="switch-choice-carry">{CARRY_CONVERSATION}</DialogButton>
          </DialogFooter>
        </DialogPanel>
      </DialogOverlay>
    </PortalOnScreen>,
    document.body,
  )
}

/** The colour of the account the question names, as the Accounts page draws
 *  it, looked up by the account's id (two accounts can share a name, as
 *  Primary and Default tell apart). None for the default account (no
 *  profile) or an id the app does not hold: the title then names it without
 *  a dot. */
function useToAccountColour(toId: string | undefined): string | null {
  const rowAccount = useRowAccounts()
  return rowAccount(DEFAULT_PROVIDER_ID, toId)?.colour ?? null
}

// A card does not position itself: App.tsx draws it inside PaneCornerStack,
// the pane's one top-right column, so it stacks with the other cards drawn
// there (the restore notice after an update) instead of sitting under them.
const CARD = 'w-[340px] max-w-full rounded-lg shadow-xl backdrop-blur-sm px-3 py-2.5 text-xs'
const cardStyle = (accent: string): React.CSSProperties => ({
  background: 'color-mix(in srgb, var(--surface-raised) 96%, transparent)',
  border: `1px solid color-mix(in srgb, ${accent} 40%, transparent)`,
  color: 'var(--text-primary)',
})

/**
 * One tab's Switch Account surfaces: the question before a switch ends running
 * work or an open question (any assistant's tab); and, on a Claude Code tab only, the question
 * while it asks, the note while Claude Code's account prompt is on its
 * screen, and the end note when Claude Code ended there.
 */
export function SwitchAccountTabHost({ sessionId, shown }: { sessionId: string; shown: boolean }) {
  const session = useSessionBesidesFigures((list) => list.find((x) => x.id === sessionId))
  const request = useSwitchChoiceStore((s) => (s.request?.sessionId === sessionId ? s.request : null))
  const work = useSwitchChoiceStore((s) => (s.work?.sessionId === sessionId ? s.work : null))
  const { restart } = useRestartSession(session, false)
  const claude = isClaudeCodeTab(session)
  const exited = session?.ptyExited === true
  const [reading, setReading] = useState<ClaudeAccountPromptReading | null>(null)
  const [noteHidden, setNoteHidden] = useState(false)
  const [endedThere, setEndedThere] = useState(false)
  const [endHidden, setEndHidden] = useState(false)
  // When a read of the screen, while Claude Code ran, last found the prompt
  // (0: not since Claude Code went on, or since this run began).
  const promptSeenAt = useRef(0)
  // A Switch back that did not go: drawn again, so the end note reads the
  // record afresh.
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  // Switch back is offered only to an account that can be switched to now
  // (claudeSwitchBackTarget), so the end note follows the account list.
  useAccountProfilesStore((s) => s.profiles)
  const run = session?.createdAt

  // A new run of the tab (a Restart, a Switch) starts with nothing seen.
  useEffect(() => { promptSeenAt.current = 0 }, [run])

  useEffect(() => {
    if (!claude || exited) return
    // 2.1.3-beta.43: a hidden tab's screen changes with its output, so one that printed nothing since it was last read is not
    // read again. Output reaches the screen up to HIDDEN_OUTPUT_FLUSH_MS late, and is parsed after that: a read this much later
    // than the last piece has seen it. When it printed comes from the store that listens to its output already
    // (stores/activeStore.ts); the tab in front, and one that store does not watch, are read every time.
    let readAt = 0
    let found = false
    const read = () => {
      const printed = shown ? undefined : lastPrintedAt(sessionId)
      if (printed !== undefined && readAt >= printed + 2 * HIDDEN_OUTPUT_FLUSH_MS) {
        // Nothing printed since: what that read found is still on the screen.
        if (found) promptSeenAt.current = Date.now()
        return
      }
      const rows = readTabScreen(sessionId)
      // L5r: no screen now says nothing of the prompt: what the last read
      // found stands (the note, and its Hide).
      if (rows === null) return
      readAt = Date.now()
      const next = readClaudeAccountPrompt(rows)
      found = next !== null
      if (next !== null) promptSeenAt.current = Date.now()
      else if (claudeWentOn(rows)) promptSeenAt.current = 0
      setReading((prev) => (sameReading(prev, next) ? prev : next))
      if (next === null) setNoteHidden(false)
    }
    read()
    const t = setInterval(read, shown ? ACCOUNT_PROMPT_POLL_MS : ACCOUNT_PROMPT_POLL_HIDDEN_MS)
    return () => clearInterval(t)
  }, [claude, exited, sessionId, shown, run])

  // Claude Code ended: at the prompt, when the prompt is on the screen now,
  // or was seen a moment ago and nothing since showed Claude Code going on.
  useEffect(() => {
    if (exited) {
      const atExit = claude && readClaudeAccountPrompt(readTabScreen(sessionId)) !== null
      const seen = promptSeenAt.current
      setEndedThere(atExit || (seen > 0 && Date.now() - seen <= ACCOUNT_PROMPT_END_GRACE_MS))
      setReading(null)
      promptSeenAt.current = 0
    } else {
      setEndedThere(false)
      setEndHidden(false)
    }
    // Read once, as the end arrives; the tab's kind and id stand for its run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exited])

  // A closed tab's switch ends as the tab goes: its wait, its question, and its
  // record of where a switch took it from.
  useEffect(() => () => { if (!useSessionStore.getState().getSession(sessionId)) forgetClosedTabSwitch(sessionId) }, [sessionId])

  const running = session && work ? <RunningWorkDialog question={work} /> : null
  if (!session || !claude) return running
  const back = endedThere ? claudeSwitchBackTarget(session) : null
  return (
    <>
      {running}
      {request && <SwitchChoiceDialog request={request} />}
      {reading && !exited && !noteHidden && <AccountPromptNote reading={reading} onHide={() => setNoteHidden(true)} />}
      {endedThere && exited && !endHidden && (
        <div className={CARD} style={cardStyle('var(--status-warning)')} data-testid="claude-account-prompt-end" role="status">
          <div className="font-medium mb-1" style={{ color: 'var(--status-warning)' }}>Claude Code ended at its account question</div>
          <p className="text-[11px] leading-snug mb-2" style={{ color: 'var(--text-muted)' }}>{claudeAccountPromptEndNote(back ? claudeAccountName(back.from) : null)}</p>
          <div className="flex gap-1.5 justify-end">
            <DialogButton variant="ghost" onClick={() => setEndHidden(true)} testId="claude-account-prompt-end-dismiss">Dismiss</DialogButton>
            {back && <DialogButton variant="secondary" onClick={() => { if (!switchClaudeTabBack(session, restart)) redraw() }} testId="claude-account-prompt-switch-back">Switch back</DialogButton>}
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
