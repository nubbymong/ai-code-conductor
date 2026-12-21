/**
 * A Claude Code tab asked to resume a conversation whose transcript is nowhere
 * starts a new one (main: providers/claude/local-launch.ts) and says so in its
 * toast, the way every start note does: a state and one action of one to three
 * words, no sentence on screen (the sentence is only the hover, as the route
 * toasts' is).
 *
 *   Conversation not found   [Pick one]
 *
 * Pick one is the tab's existing "Pick a conversation": a Restart that opens
 * the resume list. On a tab on a machine (2.1.3-beta.42, PARI42 PR 4, D4) it is
 * the Restart menu's own door (lib/restartRun.ts, kind remote): main is asked to
 * end the CLI there first, so the session the machine keeps is over and the next
 * launch carries the pick instead of attaching to it; a refusal changes nothing
 * and the tab says Not restarted. It is not offered where main knows the list cannot start on
 * this computer (the note's word, shared/resume-not-found.ts): its script is
 * missing, or on Windows there is no node.exe to run it. There the press would
 * only start another empty conversation, so the toast is the state alone and
 * its hover gives the way out in one line. Raised on the
 * start note's own giver (`start:<tab>`), so a newer start note of the tab
 * takes its place, and with the tab's run, so a Restart of the tab resolves it.
 *
 * Only ever up while the new conversation is empty. A Restart of a Claude Code
 * tab takes the conversation the tab captured itself over the resume list, so
 * once the user has sent a message in the new conversation the press would end
 * it and resume it again, and cut off a turn that runs. The toast therefore
 * goes when the tab's first prompt is sent (utils/promptSent.ts, the listener
 * the paste hints use). The listener ends with the toast (its own time, or
 * taken away), with the tab's run and with the tab. With the hooks switch off
 * (or the gateway down) the listener is registered but hears nothing, and the
 * toast keeps its few seconds, as the paste hints do; the listener ends with
 * the toast.
 */
import { usePasteHintStore, type TabNotice, type TabNoticeInput } from '../stores/pasteHintStore'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { restartSessionNow } from '../hooks/useRestartSession'
import { runRestart } from './restartRun'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { machineLabel, sessionMachine } from '../utils/hostAccounts'
import { runHolds, tabRunStamp } from '../components/TabToast'
import { whenPromptSent } from '../utils/promptSent'
import { LAUNCH_NOTE_MS } from './tab-toast-words'
import { RESUME_NOT_FOUND_NOTE, RESUME_NOT_FOUND_NO_LIST_NOTE, type ResumeNotFoundNote } from '../../shared/resume-not-found'

/** The toast's words. */
export const CONVERSATION_NOT_FOUND_WORDS = {
  state: 'Conversation not found',
  action: 'Pick one',
  /** The hover: why the tab is on a new conversation. */
  why: 'Its transcript could not be found, so this tab started a new conversation',
  /** The hover where the resume list cannot start (no action): the way out, in the words the Feature Guide gives for the same list. */
  noListWhy: 'In the tab, type /resume to pick an earlier conversation',
} as const

/** The toast's giver: the tab's start notes (TerminalView startNoteOrigin). */
const notFoundOrigin = (tabId: string): string => `start:${tabId}`

/** What the toast reaches, given by the app (and by tests). */
export interface ConversationNotFoundDeps {
  getSession: (id: string) => Session | undefined
  notify: (tabId: string, notice: TabNoticeInput) => void
  /** The tab starts again with its resume list open; false when it could not. */
  pick: (tab: Session) => boolean
  /** The numbers of the tab's Conversation not found notices that are on show or wait their turn. */
  up: (tabId: string) => number[]
  /** One of them answered: it goes, and no other notice does. */
  dismiss: (tabId: string, key: number) => void
  /** `onChange` is called at every change to the notices or the tabs; returns how to stop it. */
  watch: (onChange: () => void) => () => void
  /** `sent` is called once when the tab's prompt is sent; returns how to end that, or null when the window has no hook feed at all. */
  onPrompt: (tabId: string, sent: () => void) => (() => void) | null
}

export function appConversationNotFoundDeps(): ConversationNotFoundDeps {
  return {
    getSession: (id) => useSessionStore.getState().getSession(id),
    notify: (tabId, notice) => { usePasteHintStore.getState().notify(tabId, notice) },
    pick: (tab) => {
      // A tab on a machine: the Restart menu's door, with its pick (main ends the CLI there first; a refusal is said on the tab). The
      // word on such a tab is said only by a start through the session helper (main: remote-helper/conversation-word.ts), so its
      // kind is `remote` by construction: the menu's own rule (restartTabKind) is given the helper's answer there, and not asked again.
      if (tab.sessionType === 'ssh') {
        const m = sessionMachine(tab, useHostAccountsStore.getState().machines)
        void runRestart({ sessionId: tab.id, kind: 'remote', update: null, machine: m ? machineLabel(m) : tab.sshConfig?.host ?? null, endsFirst: false, pick: true })
        return true
      }
      return restartSessionNow(tab, undefined, { pickConversation: true, keepPartner: true })
    },
    up: (tabId) => {
      const s = usePasteHintStore.getState()
      const mine = (n: TabNotice | undefined): n is TabNotice => n !== undefined && n.origin === notFoundOrigin(tabId) && n.text === CONVERSATION_NOT_FOUND_WORDS.state
      return [...new Set([s.notices[tabId], s.held[tabId], ...(s.queued[tabId] ?? [])].filter(mine).map((n) => n.key))]
    },
    dismiss: (tabId, key) => { usePasteHintStore.getState().dismiss(tabId, key) },
    watch: (onChange) => {
      const offNotices = usePasteHintStore.subscribe(onChange)
      const offTabs = useSessionStore.subscribe(onChange)
      return () => { offNotices(); offTabs() }
    },
    onPrompt: (tabId, sent) => whenPromptSent(tabId, sent),
  }
}

/**
 * Tab `tabId`'s toast: its conversation was not found. `note` is main's word
 * for whether the resume list can start on this computer: with Pick one where
 * it can, the state alone (and the way out as its hover) where it cannot.
 * Nothing for a tab that is gone.
 */
export function sayConversationNotFound(tabId: string, note: ResumeNotFoundNote = RESUME_NOT_FOUND_NOTE, deps: ConversationNotFoundDeps = appConversationNotFoundDeps()): void {
  const tab = deps.getSession(tabId)
  if (!tab) return
  const run = tabRunStamp(tab)
  const listCanStart = note !== RESUME_NOT_FOUND_NO_LIST_NOTE
  deps.notify(tabId, {
    text: CONVERSATION_NOT_FOUND_WORDS.state,
    title: listCanStart ? CONVERSATION_NOT_FOUND_WORDS.why : CONVERSATION_NOT_FOUND_WORDS.noListWhy,
    tone: 'info',
    ms: LAUNCH_NOTE_MS,
    origin: notFoundOrigin(tabId),
    run,
    queue: true,
    untilSeen: true,
    ...(listCanStart ? {
      action: {
        label: CONVERSATION_NOT_FOUND_WORDS.action,
        run: () => {
          const now = deps.getSession(tabId)
          if (now) deps.pick(now)
        },
      },
    } : {}),
  })
  if (deps.up(tabId).length > 0) takeAwayWhenPromptSent(tabId, run, deps)
}

/**
 * The tab's toast goes when its first prompt is sent: every Conversation not
 * found notice of the tab, the one on show and the one that waits behind another
 * start note alike (another start note stays). The watch ends with the toast, the
 * tab's run and the tab, or at the prompt, whichever comes first; one end is
 * enough, so none is left.
 */
function takeAwayWhenPromptSent(tabId: string, run: string, deps: ConversationNotFoundDeps): void {
  let done = false
  let offChanges: (() => void) | undefined
  let offPrompt: (() => void) | null = null
  const stop = (): void => {
    if (done) return
    done = true
    offChanges?.()
    offPrompt?.()
  }
  offPrompt = deps.onPrompt(tabId, () => {
    for (const key of deps.up(tabId)) deps.dismiss(tabId, key)
    stop()
  })
  if (!offPrompt) return
  offChanges = deps.watch(() => {
    const now = deps.getSession(tabId)
    if (!now || !runHolds(run, tabRunStamp(now)) || deps.up(tabId).length === 0) stop()
  })
}
