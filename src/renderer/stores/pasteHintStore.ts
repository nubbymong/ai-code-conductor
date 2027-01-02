import { create } from 'zustand'
import { TOAST_LEAVE_MS, TOAST_MS, type ToastHintPart, type ToastTone } from '../lib/tab-toast-words'

// A tab's short notices (Unit 5 W2: Alt+V is a global shortcut with no button
// to flash, so a miss writes a short note here). The bar puts its own notes
// here too: a prompt button's answer, a send to many sessions (#399, #538),
// a partner button pressed while an SSH partner is still connecting (#86).
//
// 2.1.3-beta.32 (lane L19): what is here is drawn as the tab's
// toast (components/TabToast.tsx), a lip that rises out of the top-left corner
// of the tab's status line and takes no room, in place of the bar that sat in
// the page between the status line and the command row and pushed the status
// line up each time it came and went. One notice at a time in a tab: a newer
// one takes its place. A notice with no time (one that needs an answer, or
// Disconnected) is held: a notice with a time shown over it gives way to it
// again when its time is up, as the approved mockup's expire() does.

/** What a notice offers: one action, drawn as the first part of its capsule. */
export interface ToastAction {
  label: string
  run: () => void
}

/** One notice of a tab. */
export interface TabNotice {
  /** This notice's own number: a newer notice never has an older one's. */
  key: number
  /** Its words (a state), or the sentence a giver of show() handed over. */
  text: string
  /** A short hint after a hairline. */
  hint?: readonly ToastHintPart[]
  /** The toast's hover, when it is not its words: the sentence behind a state
   *  (Disconnected's: utils/heldTerminalLost.ts LOST_AGAIN_NOTES). A sentence
   *  handed over as `raw` has its own (lib/tab-toast-words.ts wordsOfNote). */
  title?: string
  tone: ToastTone
  /** The mark in place of the tone's: Disconnected's; 2.1.3-beta.34
   *  (Restart session v2): an update's. */
  icon?: 'off' | 'up'
  /** 2.1.3-beta.34 (Restart session v2): the machine it happens on, drawn as
   *  a chip after its words (a tab on another machine). */
  where?: string
  action?: ToastAction
  /** Told of the user's own Dismiss (More), never of a resolve: for a giver that says it elsewhere too. */
  onDismiss?: () => void
  /** 2.1.3-beta.34 (Restart session v2): the More menu's own items, above
   *  Copy line ("Restart without update"). */
  menu?: readonly ToastAction[]
  /** The line the More menu copies; a notice with none has no More menu. */
  copy?: string
  /** Dismiss is offered only once the line is copied (nothing else keeps it). */
  dismissAfterCopy?: boolean
  /** How long it stays up; null: until it is answered or resolved. */
  ms: number | null
  /** Handed over as a sentence (show()): the toast reads it by its words
   *  (lib/tab-toast-words.ts wordsOfNote). */
  raw?: boolean
  /** The tab's run when it was raised (TabToast tabRunStamp): a Restart of
   *  the tab resolves it. */
  run?: string
  /** What raised it ('prompt', 'broadcast', 'lost'): a newer notice from the
   *  same giver, or its resolve(), takes the place of one that waits. */
  origin?: string
  /** Lane L19 recheck MINOR 2: a start's note (a terminal started again, an
   *  account switch, arguments left out, Plan mode, the usual SSH path),
   *  once a bar above the terminal. One given while another such note is up
   *  waits its turn behind it (queued), so each is seen. */
  queue?: boolean
  /** #853: given while another giver's notice is up, it waits its turn behind
   *  that one in place of taking its place (an older broadcast's count). */
  behind?: boolean
  /** Its time starts only once the tab's toast draws it on screen (seen()):
   *  a note given to a tab not on show, or to the tab on show while a page
   *  (Machines, Accounts, Settings) hides the sessions column, waits there
   *  until the tab is looked at. */
  untilSeen?: boolean
}

/** A notice as it is given, before it has a number. */
export type TabNoticeInput = Omit<TabNotice, 'key'>

interface PasteHintState {
  /** Each tab's notice on show, by its text. */
  hints: Record<string, string>
  /** Each tab's notice on show. */
  notices: Record<string, TabNotice>
  /** Each tab's notice that waits for an answer (it has no time). */
  held: Record<string, TabNotice>
  /** Each tab's start notes that wait for the one on show to go (`queue`). */
  queued: Record<string, TabNotice[]>
  /** A note in a sentence, as before. `ms` is how long it stays up: by
   *  default the approved mockup's 5 s (it was 3 s). */
  show: (sessionId: string, text: string, ms?: number) => void
  /** A notice in the toast's own words. */
  notify: (sessionId: string, notice: TabNoticeInput) => void
  /** The notice on show goes; one that waits comes back in its place. A
   *  notice that waits, cleared while it is on show, goes for good. */
  clear: (sessionId: string) => void
  /** Answered: the notice goes for good, the one on show and the one that
   *  waits alike; `key` names one, and then only that one goes. */
  dismiss: (sessionId: string, key?: number) => void
  /** What `origin` raised is over (a prompt sent after all): its notice
   *  goes, the one on show and the one that waits alike. */
  resolve: (sessionId: string, origin: string) => void
  /** The pointer is on the notice: its time stops. */
  hold: (sessionId: string) => void
  /** The pointer left it: a notice with a time goes TOAST_LEAVE_MS later. */
  release: (sessionId: string) => void
  /** The tab's toast drew the notice `key`: an `untilSeen` one's time starts
   *  (once). */
  seen: (sessionId: string, key: number) => void
  /** The notice `key` on show is not the one the tab's toast draws (a canvas
   *  decision not delivered has its place, waitsBehind): its time stops, and
   *  seen() gives it the whole of it once it is drawn. */
  cover: (sessionId: string, key: number) => void
}

let lastKey = 0
const timers = new Map<string, ReturnType<typeof setTimeout>>()
/** The `untilSeen` notices whose time has started. */
const seenKeys = new Set<number>()
/** The notices a canvas decision covers (cover()), until they are drawn. */
const coveredKeys = new Set<number>()

function stopTimer(sessionId: string): void {
  const t = timers.get(sessionId)
  if (t !== undefined) clearTimeout(t)
  timers.delete(sessionId)
}

function without<T>(map: Record<string, T>, id: string): Record<string, T> {
  if (!(id in map)) return map
  const next = { ...map }
  delete next[id]
  return next
}

/** 2.1.3-beta.44: a start's note with a time never covers a notice that needs
 *  an answer, whichever of the two came first; the tab's canvas decision not
 *  delivered is one too (components/TabToast.tsx). From one giver, the newer
 *  word is the answer and takes its place. */
export function waitsBehind(note: TabNotice, answer: TabNotice | undefined): boolean {
  return !!answer && answer.ms === null && !!note.queue && note.ms !== null
    && (note.origin === undefined || note.origin !== answer.origin)
}

export const usePasteHintStore = create<PasteHintState>((set, get) => {
  /** What comes on show when the notice up goes: the next start note that
   *  waits its turn (taken from the queue), else the one that waits for an
   *  answer, else nothing. #853: one that waits behind comes after that one. */
  const next = (sessionId: string, held: TabNotice | undefined): TabNotice | undefined => {
    const q = get().queued[sessionId]
    if (!q || q.length === 0 || (held && (q[0].behind || waitsBehind(q[0], held)))) return held
    set((s) => ({ queued: q.length > 1 ? { ...s.queued, [sessionId]: q.slice(1) } : without(s.queued, sessionId) }))
    // One that waited behind and needs an answer is held from here on.
    if (q[0].behind && q[0].ms === null) set((s) => ({ held: { ...s.held, [sessionId]: q[0] } }))
    return q[0]
  }
  /** Its time is up: the one that waits comes back, or the toast goes. */
  const expire = (sessionId: string, key: number) => {
    timers.delete(sessionId)
    seenKeys.delete(key)
    const s = get()
    if (s.notices[sessionId]?.key !== key) return
    put(sessionId, next(sessionId, s.held[sessionId]))
  }
  const startTimer = (sessionId: string, key: number, ms: number) => {
    timers.set(sessionId, setTimeout(() => expire(sessionId, key), ms))
  }
  /** Put `notice` on show in the tab (or nothing), with its time. */
  const put = (sessionId: string, notice: TabNotice | undefined) => {
    stopTimer(sessionId)
    set((s) => notice
      ? { notices: { ...s.notices, [sessionId]: notice }, hints: { ...s.hints, [sessionId]: notice.text } }
      : { notices: without(s.notices, sessionId), hints: without(s.hints, sessionId) })
    if (notice && notice.ms !== null && (!notice.untilSeen || seenKeys.has(notice.key))) startTimer(sessionId, notice.key, notice.ms)
  }
  return {
    hints: {},
    notices: {},
    held: {},
    queued: {},
    show: (sessionId, text, ms) => {
      get().notify(sessionId, { text, tone: 'info', ms: ms ?? TOAST_MS.paste, raw: true })
    },
    notify: (sessionId, input) => {
      lastKey += 1
      const notice: TabNotice = { ...input, key: lastKey }
      const up = get().notices[sessionId]
      const held = get().held[sessionId]
      const line = () => get().queued[sessionId] ?? []
      // A start note up when a notice that needs an answer arrives goes to the
      // head of the line, and the answer is on show at once. So does one a
      // canvas decision covers when another giver speaks: it is not read yet.
      const unread = !!up && coveredKeys.has(up.key) && up.origin !== notice.origin && !(notice.queue && up.queue)
      if (up && (unread || waitsBehind(up, notice))) {
        set((s) => ({ queued: { ...s.queued, [sessionId]: [up, ...line()] } }))
      } else if (waitsBehind(notice, held) || (up && ((notice.queue && up.queue) || (notice.behind && up.origin !== notice.origin)))) {
        // A start note while such a notice waits, or while another note is up,
        // or one to wait behind: it waits its turn.
        set((s) => ({ queued: { ...s.queued, [sessionId]: [...line(), notice] } }))
        return
      }
      if (notice.ms === null) set((s) => ({ held: { ...s.held, [sessionId]: notice } }))
      // A newer word from the giver of the one that waits answers it.
      else if (held && notice.origin !== undefined && held.origin === notice.origin) set((s) => ({ held: without(s.held, sessionId) }))
      put(sessionId, notice)
    },
    clear: (sessionId) => {
      const s = get()
      const shown = s.notices[sessionId]
      if (!shown) {
        // A caller that set `hints` by hand (a test) still clears it.
        if (sessionId in s.hints) set((st) => ({ hints: without(st.hints, sessionId) }))
        return
      }
      const held = s.held[sessionId]
      if (held && held.key === shown.key) {
        set((st) => ({ held: without(st.held, sessionId) }))
        put(sessionId, next(sessionId, undefined))
        return
      }
      put(sessionId, next(sessionId, held))
    },
    dismiss: (sessionId, key) => {
      const s = get()
      const shown = s.notices[sessionId]
      const held = s.held[sessionId]
      const heldGoes = !!held && (key === undefined || held.key === key)
      if (heldGoes) set((st) => ({ held: without(st.held, sessionId) }))
      const q = s.queued[sessionId]
      if (q && q.some((n) => key === undefined || n.key === key)) {
        const rest = key === undefined ? [] : q.filter((n) => n.key !== key)
        set((st) => ({ queued: rest.length > 0 ? { ...st.queued, [sessionId]: rest } : without(st.queued, sessionId) }))
      }
      if (shown && (key === undefined || shown.key === key)) put(sessionId, next(sessionId, heldGoes ? undefined : held))
    },
    resolve: (sessionId, origin) => {
      const s = get()
      const shown = s.notices[sessionId]
      const held = s.held[sessionId]
      for (const n of s.queued[sessionId] ?? []) if (n.origin === origin) get().dismiss(sessionId, n.key)
      if (held?.origin === origin) get().dismiss(sessionId, held.key)
      if (shown && shown.key !== held?.key && shown.origin === origin) get().dismiss(sessionId, shown.key)
    },
    hold: (sessionId) => stopTimer(sessionId),
    release: (sessionId) => {
      const shown = get().notices[sessionId]
      if (!shown || shown.ms === null || coveredKeys.has(shown.key)) return
      if (shown.untilSeen) seenKeys.add(shown.key)
      stopTimer(sessionId)
      startTimer(sessionId, shown.key, TOAST_LEAVE_MS)
    },
    seen: (sessionId, key) => {
      const shown = get().notices[sessionId]
      if (!shown || shown.key !== key || shown.ms === null) return
      // One that was covered starts its time again, whole.
      if (!coveredKeys.delete(key) && (!shown.untilSeen || seenKeys.has(key))) return
      seenKeys.add(key)
      stopTimer(sessionId)
      startTimer(sessionId, key, shown.ms)
    },
    cover: (sessionId, key) => {
      if (get().notices[sessionId]?.key !== key) return
      coveredKeys.add(key)
      seenKeys.delete(key)
      stopTimer(sessionId)
    },
  }
})
