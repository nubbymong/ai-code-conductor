import { create } from 'zustand'
import { saveConfigDebounced, saveConfigNow } from '../utils/config-saver'
import { logCanvasPane } from '../utils/logMarks'
import { readFailureLockReason, useConfigWriteLockStore } from './configWriteLockStore'
import { generateId } from '../utils/id'

/**
 * Per-session Excalidraw library.
 *
 * Each session keeps its own collection of drawings. Drawings are
 * autosaved on every change (debounced 400 ms) and named — users can
 * rename via the pane header. The pane itself replaces the previous
 * fixed-overlay modal so it occupies only the same content area as
 * Claude/Partner/Webview, not the whole app window.
 *
 * Persistence: serialised under config key `excalidraw` as
 *   { bySessionId: { [sid]: { drawings, activeDrawingId } } }
 * It is not part of the start's bulk load (2.1.3-beta.43): it is read when a
 * canvas is first opened, and until then nothing is written, so the file is
 * never written over with less than it holds.
 *
 * `isOpen` is intentionally session-scoped so the user can have
 * Excalidraw open in one session and Claude in another without the
 * panes fighting.
 */
export interface ExcalidrawDrawing {
  id: string
  name: string
  // Stored as-is from `serializeAsJSON` — keeps elements + appState +
  // files together. Treated opaquely here; the pane re-hydrates it.
  scene: unknown
  createdAt: number
  updatedAt: number
}

export interface ExcalidrawSessionState {
  drawings: ExcalidrawDrawing[]
  activeDrawingId: string | null
  isOpen: boolean
}

interface PersistedShape {
  bySessionId: Record<string, Omit<ExcalidrawSessionState, 'isOpen'>>
}

interface State {
  bySessionId: Record<string, ExcalidrawSessionState>
  /** Sessions whose submit-triggered return-to-terminal is in flight (#478).
   *  While set, the submit transition is the ONLY driver of pane state: the
   *  toggles disable, and the landing CLOSES rather than toggles, so a user
   *  click racing the timer cannot double-flip the pane. Volatile — never
   *  persisted. */
  submitReturnBySession: Record<string, boolean>
  /** Whether the saved drawings have been read. */
  drawingsRead: 'not-read' | 'reading' | 'read'
  /** The sessions the last sweep before the read found open: the read sweeps
   *  the saved ones by them. */
  liveBeforeRead: string[] | null
}

interface Actions {
  /** Read the saved drawings once; a later call returns the same read. */
  readDrawings: () => Promise<void>
  /** A start over (the stores hydrate again): nothing is read until a canvas is opened. */
  forgetDrawings: () => void
  togglePane: (sessionId: string) => void
  setOpen: (sessionId: string, open: boolean) => void
  /** Arm the submit hand-off (#478): mark the session in flight and schedule
   *  the landing. On fire the pane is CLOSED if still open — never toggled,
   *  so a pane something else already closed stays closed. */
  beginSubmitReturn: (sessionId: string, delayMs?: number) => void
  /** Leave early / tear down: clear the flag and the pending landing without
   *  touching pane state (the caller does its own navigation). */
  cancelSubmitReturn: (sessionId: string) => void
  newDrawing: (sessionId: string, name?: string) => string
  selectDrawing: (sessionId: string, drawingId: string) => void
  renameDrawing: (sessionId: string, drawingId: string, newName: string) => void
  deleteDrawing: (sessionId: string, drawingId: string) => void
  /** Autosave-friendly scene update (debounced persistence). */
  updateScene: (sessionId: string, drawingId: string, scene: unknown) => void
  /** Drop entries for any sessionId not in the provided live set. Use to
   * sweep orphans left behind by removed/expired sessions so the
   * persisted JSON doesn't grow unbounded. No-op when nothing to drop. */
  reconcile: (liveSessionIds: string[]) => void
}

const defaultState = (): ExcalidrawSessionState => ({
  drawings: [],
  activeDrawingId: null,
  isOpen: false,
})

const persist = (state: Pick<State, 'bySessionId'>, immediate = false) => {
  // Not read yet: a write now would lose what the file holds.
  if (useExcalidrawStore.getState().drawingsRead !== 'read') return
  // Strip the volatile `isOpen` flag — pane visibility shouldn't carry
  // across app restarts (we always restore with everything closed).
  const persisted: PersistedShape = { bySessionId: {} }
  for (const [sid, s] of Object.entries(state.bySessionId)) {
    persisted.bySessionId[sid] = {
      drawings: s.drawings,
      activeDrawingId: s.activeDrawingId,
    }
  }
  if (immediate) saveConfigNow('excalidraw', persisted)
  else saveConfigDebounced('excalidraw', persisted, 400)
}

/** The saved sessions as the store holds them, every pane closed. */
const savedSessions = (value: unknown): Record<string, ExcalidrawSessionState> => {
  const next: Record<string, ExcalidrawSessionState> = {}
  const by = (value as Partial<PersistedShape> | null)?.bySessionId
  for (const [sid, s] of Object.entries(by && typeof by === 'object' ? by : {})) {
    next[sid] = { drawings: s?.drawings ?? [], activeDrawingId: s?.activeDrawingId ?? null, isOpen: false }
  }
  return next
}

/** What was read, with what the store took in while it was not: nothing on either side is lost. */
const mergeSessions = (
  saved: Record<string, ExcalidrawSessionState>,
  held: Record<string, ExcalidrawSessionState>,
): Record<string, ExcalidrawSessionState> => {
  const next = { ...saved }
  for (const [sid, now] of Object.entries(held)) {
    const was = saved[sid]
    if (!was) { next[sid] = now; continue }
    const made = now.drawings.filter((d) => !was.drawings.some((w) => w.id === d.id))
    next[sid] = { drawings: [...was.drawings, ...made], activeDrawingId: now.activeDrawingId ?? was.activeDrawingId, isOpen: now.isOpen }
  }
  return next
}

/** The read in flight, and which start it belongs to. */
let reading: Promise<void> | null = null
let readStart = 0

const nextUntitledName = (drawings: ExcalidrawDrawing[]): string => {
  const used = new Set(drawings.map((d) => d.name))
  for (let i = 1; i < 1000; i++) {
    const name = `Untitled ${i}`
    if (!used.has(name)) return name
  }
  return `Untitled ${Date.now()}`
}

/** Pending submit-return landings, outside the store state — timer handles are
 *  not renderable data. Keyed like the flag; begin replaces, cancel clears. */
const submitReturnTimers = new Map<string, ReturnType<typeof setTimeout>>()

/** How long the post-submit confirmation stays up before the hand-back (#478).
 *  Long enough to read as deliberate, short enough not to strand the user. */
export const SUBMIT_RETURN_DELAY_MS = 1200

export const useExcalidrawStore = create<State & Actions>((set, get) => ({
  bySessionId: {},
  submitReturnBySession: {},
  drawingsRead: 'not-read',
  liveBeforeRead: null,

  readDrawings: () => {
    if (get().drawingsRead === 'read') return Promise.resolve()
    if (reading) return reading
    const start = readStart
    set({ drawingsRead: 'reading' })
    reading = (async () => {
      let answer: { value: unknown; failed: boolean }
      try {
        answer = await window.electronAPI.config.load('excalidraw')
      } catch {
        answer = { value: null, failed: true }
      }
      if (start !== readStart) return // started over meanwhile
      reading = null
      // As a failed read at the start does: writes are held until the user says otherwise.
      const lock = useConfigWriteLockStore.getState()
      if (answer.failed && !lock.lockedReason) lock.lock(readFailureLockReason({ failedKeys: ['excalidraw'] })!)
      const held = get().bySessionId
      const live = get().liveBeforeRead
      set({ bySessionId: mergeSessions(savedSessions(answer.value), held), drawingsRead: 'read', liveBeforeRead: null })
      if (live) get().reconcile(live)
      if (Object.values(held).some((s) => s.drawings.length > 0)) persist(get(), true)
    })()
    return reading
  },

  forgetDrawings: () => {
    readStart++
    reading = null
    set({ bySessionId: {}, drawingsRead: 'not-read', liveBeforeRead: null })
  },

  beginSubmitReturn: (sessionId, delayMs = SUBMIT_RETURN_DELAY_MS) => {
    const prior = submitReturnTimers.get(sessionId)
    if (prior) clearTimeout(prior)
    set((s) => ({ submitReturnBySession: { ...s.submitReturnBySession, [sessionId]: true } }))
    submitReturnTimers.set(
      sessionId,
      setTimeout(() => {
        submitReturnTimers.delete(sessionId)
        const flags = { ...get().submitReturnBySession }
        delete flags[sessionId]
        const cur = get().bySessionId[sessionId]
        // CLOSE, never toggle: if anything else closed the pane inside the
        // window, a toggle here would REOPEN it — the double-flip this exists
        // to prevent.
        if (cur?.isOpen) {
          set((s) => ({
            submitReturnBySession: flags,
            bySessionId: { ...s.bySessionId, [sessionId]: { ...cur, isOpen: false } },
          }))
        } else {
          set({ submitReturnBySession: flags })
        }
      }, delayMs),
    )
  },

  cancelSubmitReturn: (sessionId) => {
    const prior = submitReturnTimers.get(sessionId)
    if (prior) clearTimeout(prior)
    submitReturnTimers.delete(sessionId)
    if (!get().submitReturnBySession[sessionId]) return
    set((s) => {
      const flags = { ...s.submitReturnBySession }
      delete flags[sessionId]
      return { submitReturnBySession: flags }
    })
  },

  togglePane: (sessionId) => {
    const cur = get().bySessionId[sessionId] ?? defaultState()
    set((s) => ({
      bySessionId: { ...s.bySessionId, [sessionId]: { ...cur, isOpen: !cur.isOpen } },
    }))
    if (!cur.isOpen) void get().readDrawings()
  },

  setOpen: (sessionId, open) => {
    const cur = get().bySessionId[sessionId] ?? defaultState()
    set((s) => ({
      bySessionId: { ...s.bySessionId, [sessionId]: { ...cur, isOpen: open } },
    }))
    if (open) void get().readDrawings()
  },

  newDrawing: (sessionId, name) => {
    const cur = get().bySessionId[sessionId] ?? defaultState()
    const id = generateId()
    const drawing: ExcalidrawDrawing = {
      id,
      name: name?.trim() || nextUntitledName(cur.drawings),
      scene: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    const newState: Pick<State, 'bySessionId'> = {
      bySessionId: {
        ...get().bySessionId,
        [sessionId]: {
          ...cur,
          drawings: [...cur.drawings, drawing],
          activeDrawingId: id,
        },
      },
    }
    set(newState)
    persist(newState, true)
    return id
  },

  selectDrawing: (sessionId, drawingId) => {
    const cur = get().bySessionId[sessionId] ?? defaultState()
    const next: Pick<State, 'bySessionId'> = {
      bySessionId: {
        ...get().bySessionId,
        [sessionId]: { ...cur, activeDrawingId: drawingId },
      },
    }
    set(next)
    persist(next, true)
  },

  renameDrawing: (sessionId, drawingId, newName) => {
    const cur = get().bySessionId[sessionId] ?? defaultState()
    const trimmed = newName.trim()
    if (!trimmed) return
    const next: Pick<State, 'bySessionId'> = {
      bySessionId: {
        ...get().bySessionId,
        [sessionId]: {
          ...cur,
          drawings: cur.drawings.map((d) =>
            d.id === drawingId ? { ...d, name: trimmed, updatedAt: Date.now() } : d,
          ),
        },
      },
    }
    set(next)
    persist(next, true)
  },

  deleteDrawing: (sessionId, drawingId) => {
    const cur = get().bySessionId[sessionId] ?? defaultState()
    const remaining = cur.drawings.filter((d) => d.id !== drawingId)
    const next: Pick<State, 'bySessionId'> = {
      bySessionId: {
        ...get().bySessionId,
        [sessionId]: {
          ...cur,
          drawings: remaining,
          activeDrawingId: cur.activeDrawingId === drawingId
            ? (remaining[0]?.id ?? null)
            : cur.activeDrawingId,
        },
      },
    }
    set(next)
    persist(next, true)
  },

  updateScene: (sessionId, drawingId, scene) => {
    const cur = get().bySessionId[sessionId] ?? defaultState()
    if (!cur.drawings.some((d) => d.id === drawingId)) return
    const next: Pick<State, 'bySessionId'> = {
      bySessionId: {
        ...get().bySessionId,
        [sessionId]: {
          ...cur,
          drawings: cur.drawings.map((d) =>
            d.id === drawingId ? { ...d, scene, updatedAt: Date.now() } : d,
          ),
        },
      },
    }
    set(next)
    persist(next) // debounced
  },

  reconcile: (liveSessionIds) => {
    if (get().drawingsRead !== 'read') set({ liveBeforeRead: [...liveSessionIds] })
    const live = new Set(liveSessionIds)
    const current = get().bySessionId
    const orphanIds = Object.keys(current).filter((sid) => !live.has(sid))
    if (orphanIds.length === 0) return
    const next: Record<string, ExcalidrawSessionState> = {}
    for (const [sid, s] of Object.entries(current)) {
      if (live.has(sid)) next[sid] = s
    }
    const ns: Pick<State, 'bySessionId'> = { bySessionId: next }
    set(ns)
    persist(ns, true)
  },
}))

// #849: the pane opening and closing are marks of the app log's minute line, whatever opened or closed it (its button, its
// own Close, another surface opening over it, the hand-back after a submit). A tab that went away is no close.
useExcalidrawStore.subscribe((now, before) => {
  for (const [sid, pane] of Object.entries(now.bySessionId)) {
    if (pane.isOpen !== !!before.bySessionId[sid]?.isOpen) logCanvasPane(pane.isOpen)
  }
})
