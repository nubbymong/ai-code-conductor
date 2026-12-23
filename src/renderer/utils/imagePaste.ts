/**
 * The renderer's half of the clipboard image paste (ADR-032 decision 4; plan
 * 2.1.3-beta.21 phase 2, 2.1.4). The renderer reports the press and applies
 * main's answer; it never sends clipboard content or a path. Main reads the
 * clipboard, writes a picture when it has to and sends the CLI's own paste
 * key (src/main/paste).
 *
 * WHICH KEYS ARE TAKEN.
 * - An agent session on this computer, or a tab through the
 *   session helper on its machine: Alt+V wherever the focus is, and Ctrl+V
 *   (Cmd+V on a Mac) when the clipboard holds no text, so main pastes a
 *   picture if it holds one (plan Q2). Text paste is unchanged (ADR-008).
 * - The partner view of a session (its partner shell on screen) and a plain
 *   terminal: Alt+V goes to the program there as a key, ESC v (plan Q3); a
 *   CLI started there by hand reads the clipboard itself. No path is typed.
 *   Ctrl+V with no text there says nothing to paste, as before.
 */
import { writeSessionInput } from '../components/terminal/tmuxWheelScroll'
import { ACTIVITY_GRACE_MS, noteUserInput } from '../stores/activeStore'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { useSessionStore } from '../stores/sessionStore'
import { hasSpawned } from '../ptyTracker'
import { whenPromptSent } from './promptSent'
import { partnerPtyIdOf, type PartnerPlace } from '../../shared/multi-spawn-rule'
import { PASTE_MAY_BE_SENT_WHY, PASTE_SENTENCE, type PasteKeyResult, type PasteNotPastedReason, type SnapItem } from '../../shared/clipboard-paste'
import { pictureRow } from '../../shared/picture-words'
import { TOAST_MS } from '../lib/tab-toast-words'
import { PICTURE_NOTE_ORIGIN, pictureNoteAction } from '../lib/pictureToast'
import type { Session } from '../stores/sessionStore'

/** Alt+V as a terminal sends it: what a plain terminal or a partner shell gets. */
export const ALT_V_KEY = '\u001bv'

/** The hint for a terminal that is not running. */
export const NOT_RUNNING_NOTE = 'This terminal is not running, so nothing was typed.'

/** The facts about a session the rules read. */
export type PasteSession = Pick<Session, 'id' | 'shellOnly' | 'sessionType'> & Partial<Pick<Session, 'ptyExited' | 'neverStarted'>>

/** Where a press of Alt+V from outside the terminal goes: the program in a
 *  plain terminal or a partner shell, as a key; or main, for a Claude Code or
 *  agent session. */
export type OutsidePasteTarget = { kind: 'key'; ptyId: string; running: boolean } | { kind: 'main' }

/** `partnerInView`: the partner shell on show, which takes the key (true:
 *  the session's own, as before Command buttons v1; 'here': this computer's
 *  partner of a session on another machine). */
export function outsidePasteTarget(session: PasteSession, partnerInView: boolean | PartnerPlace | null): OutsidePasteTarget {
  if (partnerInView) {
    const ptyId = partnerPtyIdOf(session.id, partnerInView === 'here' ? 'here' : 'session')
    return { kind: 'key', ptyId, running: hasSpawned(ptyId) }
  }
  if (session.shellOnly) return { kind: 'key', ptyId: session.id, running: !session.ptyExited && !session.neverStarted }
  return { kind: 'main' }
}

/** Whether a focused terminal's capture handler takes Alt+V, or Ctrl+V with
 *  no text, and reports it to main: an agent session on this
 *  computer, or a tab main says runs through the session helper
 *  (`throughHelper`); never a plain terminal, a partner pane, or a tab on
 *  the old SSH path. */
export function terminalTakesImagePaste(session: PasteSession | undefined, opts: { partnerPane: boolean; throughHelper: boolean }): boolean {
  if (!session || opts.partnerPane || session.shellOnly) return false
  if (session.sessionType === 'ssh') return opts.throughHelper
  return true
}

/** 2.1.3-beta.31 (lane L7f): the hints about a picture that
 *  may be at the session's prompt (not seen there, it may already be there or
 *  sent, or it is there unsent), which the prompt being sent makes stale. */
const PROMPT_PICTURE_HINTS: ReadonlySet<PasteNotPastedReason> = new Set<PasteNotPastedReason>(['no-placeholder', 'sentence-not-sent'])

/**
 * 2.1.3-beta.31 (lane L7f; the owner's report of 2026-12-08):
 * the paste hint `note`, just shown for `sessionId`, goes as soon as the
 * session's prompt is sent: its main agent's UserPromptSubmit hook event (an
 * agent's, with an agent id, is not the user's prompt), while `note` is still
 * the hint shown. The watch ends when the hint goes, by its own timer or a
 * newer hint. With the hooks switch off the listener hears nothing and the
 * hint keeps its few seconds, as before. The one-shot listener for the prompt is
 * utils/promptSent.ts (2.1.3-beta.40: shared with a tab's Conversation not
 * found toast).
 */
export function clearHintWhenPromptSent(sessionId: string, note: string): void {
  if (usePasteHintStore.getState().hints[sessionId] !== note) return
  let stopFeed: (() => void) | null = null
  const offHint = usePasteHintStore.subscribe((s) => { if (s.hints[sessionId] !== note) stop() })
  function stop(): void {
    offHint()
    stopFeed?.()
  }
  stopFeed = whenPromptSent(sessionId, () => {
    if (usePasteHintStore.getState().hints[sessionId] === note) usePasteHintStore.getState().clear(sessionId)
    offHint()
  })
  if (!stopFeed) offHint()
}

/**
 * Main's answer to a press (or to Snap's capture) applied: the hint line for
 * what was not pasted. (The path route's answer, behind the test switch, went
 * in 2.1.3-beta.22; the old SSH path's fetch request went in 2.1.3-beta.40.)
 * `textChord`: the press was Ctrl+V with
 * no text, whose "nothing to paste" the caller shows itself. Returns whether
 * the press found nothing to paste. 2.1.3-beta.31 (lane L7f): a hint about a
 * picture that may be at the prompt goes once that prompt is sent
 * (clearHintWhenPromptSent); where that prompt was sent already, since the
 * press (`how.promptSent`), one that says the picture may be at it or sent
 * with it is not shown at all (#869): it would be stale at once.
 */
export function applyPasteResult(sessionId: string, result: PasteKeyResult, how: { focused: boolean; textChord: boolean; promptSent?: boolean }): boolean {
  switch (result.outcome) {
    case 'pasted':
    case 'sent':
      return false
    case 'not-pasted':
      if (how.textChord && result.reason === 'no-picture') return true
      if (how.promptSent && result.why === PASTE_MAY_BE_SENT_WHY) return false
      {
        // Lane MACP41: the rows a picture into a tab on another machine adds are read by their code, in the
        // toast's own words, with the sentence as the hover; every other reason is shown by its sentence.
        const row = pictureRow(result.reason)
        // Stage 9: a cause the machine's page can mend has Open Machines in place of a hint that says what to do in the tab.
        const action = pictureNoteAction(sessionId, result.reason)
        const offer = action ? { action, origin: PICTURE_NOTE_ORIGIN } : undefined
        if (row) usePasteHintStore.getState().notify(sessionId, { text: row.text, ...(offer ?? { hint: [row.hint] }), title: result.note, tone: 'info', ms: TOAST_MS.paste })
        else usePasteHintStore.getState().show(sessionId, result.note)
      }
      if (PROMPT_PICTURE_HINTS.has(result.reason)) clearHintWhenPromptSent(sessionId, result.note)
      return false
  }
}

/** How long the hold lasts should main's answer not come. A bound chosen to be
 *  well past main's own waits, not a measured figure. */
const PICTURE_TYPED_MS = 30_000

/** Ask main to type a picture into a session. What it types is the user's own
 *  input, and its echo can come before the answer: the session's output does
 *  not start the working mark from the request until a moment after the answer
 *  (stores/activeStore.ts). */
async function typedForUser(sessionId: string, ask: () => Promise<PasteKeyResult>): Promise<PasteKeyResult> {
  noteUserInput(sessionId, PICTURE_TYPED_MS)
  try {
    return await ask()
  } finally {
    noteUserInput(sessionId, ACTIVITY_GRACE_MS, true)
  }
}

/** #869 (2.1.3-beta.42): whether the session's prompt is sent from here on,
 *  for a press whose answer is still to come. `end` lets the watch go and
 *  says whether it was. */
function watchForPrompt(sessionId: string): { end(): boolean } {
  let sent = false
  const stop = whenPromptSent(sessionId, () => { sent = true })
  return {
    end: () => {
      stop?.()
      return sent
    },
  }
}

/** One press reported to main (paste:imageKey) and its answer applied.
 *  Resolves whether it found nothing to paste (Ctrl+V with no picture). */
export async function reportImagePaste(sessionId: string, chord: 'image' | 'text', focused: boolean): Promise<boolean> {
  const api = window.electronAPI?.paste
  if (typeof api?.imageKey !== 'function') return chord === 'text'
  const prompt = watchForPrompt(sessionId)
  let result: PasteKeyResult
  try {
    result = await typedForUser(sessionId, () => api.imageKey({ sessionId, chord, focused }))
  } catch {
    prompt.end()
    return chord === 'text'
  }
  return applyPasteResult(sessionId, result, { focused, textChord: chord === 'text', promptSent: prompt.end() })
}

/** Snap's picture (plan 2.1.5): the token its capture answered, reported to
 *  main on the paste channel once the capture has ended (the Snap button is
 *  usable again meanwhile), and main's answer applied. */
export async function reportSnapPaste(sessionId: string, token: string, item: SnapItem): Promise<void> {
  const api = window.electronAPI?.paste
  if (typeof api?.imageKey !== 'function') return
  const prompt = watchForPrompt(sessionId)
  let result: PasteKeyResult
  try {
    result = await typedForUser(sessionId, () => api.imageKey({ sessionId, chord: 'snap', focused: false, snap: { token, item } }))
  } catch {
    prompt.end()
    return
  }
  applyPasteResult(sessionId, result, { focused: false, textChord: false, promptSent: prompt.end() })
}

/** Alt+V with the focus outside the terminal, for the active session. */
export function pasteImageFromOutside(sessionId: string, partnerInView: boolean | PartnerPlace | null): void {
  const session = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
  if (!session) return
  const target = outsidePasteTarget(session, partnerInView)
  if (target.kind === 'key') {
    if (!target.running) usePasteHintStore.getState().show(sessionId, NOT_RUNNING_NOTE)
    else writeSessionInput(target.ptyId, ALT_V_KEY)
    return
  }
  void reportImagePaste(sessionId, 'image', false)
}
