import { create } from 'zustand'
import type { TkSummary, TkSessionRow, TkSessionsPage, TkSessionDetail, TkIndexStatus, TkAccountPresent, TkProvider, TkSummaryFilter } from '../../shared/types'

export type TkRange = '7d' | '30d' | 'all'
/** Usage track MP12: `provider` (only when both have data) and `account`
 *  (an account under its provider: "Not recorded" is '' under either). */
export interface TkUiFilter {
  configId?: string | null
  range: TkRange
  model?: string
  search?: string
  provider?: TkProvider
  account?: { provider: TkProvider; key: string }
}

/** The query a filter makes (MP12): an account's provider comes with it. */
export function tkQueryFilter(filter: TkUiFilter, now: number): TkSummaryFilter {
  const provider = filter.provider ?? filter.account?.provider
  return {
    ...(filter.configId !== undefined ? { configId: filter.configId } : {}),
    ...(filter.model ? { model: filter.model } : {}),
    ...(provider ? { provider } : {}),
    ...(filter.account ? { accountKey: filter.account.key } : {}),
    ...rangeToWindow(filter.range, now),
  }
}

interface TokenomicsState {
  summary: TkSummary | null
  /** MP12: the providers and accounts the stored usage has. */
  accounts: TkAccountPresent[]
  sessions: TkSessionRow[]
  nextCursor: { lastTs: number; sessionId: string } | null
  indexStatus: TkIndexStatus | null
  filter: TkUiFilter
  selected: TkSessionDetail | null
  loadingSummary: boolean
  loadingSessions: boolean
  indexJustCompleted: boolean
  /** 2.1.3-beta.4: a Rescan was asked for and has not read every file to
   *  its end yet. The figures stay up while it runs. */
  rescanning: boolean
  /** Set when a read-surface IPC call rejects (worker crash/restart-backoff or
   *  the 15s query timeout). Surfaced by TokenomicsPage so a fault clears the
   *  spinner and shows a retryable error instead of spinning forever. */
  error: string | null
  _unsubs: Array<() => void>

  /** The page's start. `keepList`: it is shown again after a hide, not opened, so the rows the reader loaded stay (and are read afresh). */
  init: (opts?: { keepList?: boolean }) => Promise<void>
  /** The figures and the list, read again. `keepList`: as many rows as the reader had loaded, not the first page (a new filter, or the page opened, starts from the first). */
  refresh: (opts?: { keepList?: boolean }) => Promise<void>
  refreshIndexStatus: () => Promise<void>
  /** 2.1.3-beta.4: read every transcript again from its first byte. What is
   *  stored stays; the figures refresh as the passes finish. */
  rescan: () => Promise<void>
  setConfig: (configId: string | null | undefined) => void
  /** MP12: one provider, or all (an account under the other is let go). */
  setProvider: (provider: TkProvider | undefined) => void
  /** MP12: one account under its provider, or all. */
  setAccount: (account: { provider: TkProvider; key: string } | undefined) => void
  setRange: (range: TkRange) => void
  setSearch: (search: string) => void
  loadMore: () => Promise<void>
  selectSession: (id: string) => Promise<void>
  /** 2.1.3-beta.4: the open session's detail asked for again (the accounts
   *  left out changed); closed when main has none for it now, or the
   *  question fails. An answer for a session no longer open changes nothing. */
  refreshSelected: () => Promise<void>
  clearSelected: () => void
  clearIndexBadge: () => void
  dispose: () => void
}

function rangeToWindow(range: TkRange, now: number): { from?: number } {
  if (range === '7d') return { from: now - 7 * 86_400_000 }
  if (range === '30d') return { from: now - 30 * 86_400_000 }
  return {}
}

/** Which start of the store is the current one: every init and every
 *  dispose moves it on. An init that was waiting for main's answer when it
 *  moved has been let go (the page was closed, or Tokenomics was switched
 *  off, or another init began), and subscribes to nothing. */
let generation = 0

/** Which refresh is the newest: every refresh takes the next number. A refresh
 *  that is not the newest when its answers come has been overtaken (a newer
 *  filter, a newer pass) and shows nothing, so an older answer never replaces
 *  a newer one. A list read in turn (past 200 rows) takes several answers, so
 *  it can be overtaken between two of them. */
let refreshSeq = 0

/** TK1 (2.1.3-beta.39): tell main the page is on screen, or is not. Main
 *  keeps the usage worker watching only while it is, and lets it sleep
 *  after. Never waited for and never a failure: a main that refuses or has
 *  no such channel leaves the page reading as before (it wakes the worker
 *  for each read). Calls reach main in the order they are made. */
function tellMain(onScreen: boolean): void {
  try {
    void Promise.resolve(window.electronAPI.tokenomics.setOnScreen?.(onScreen)).catch(() => {})
  } catch { /* no bridge, or one that threw: nothing to tell */ }
}

export const useTokenomicsStore = create<TokenomicsState>((set, get) => ({
  summary: null,
  accounts: [],
  sessions: [],
  nextCursor: null,
  indexStatus: null,
  filter: { range: 'all' },
  selected: null,
  loadingSummary: false,
  loadingSessions: false,
  indexJustCompleted: false,
  rescanning: false,
  error: null,
  _unsubs: [],

  init: async (opts) => {
    const tk = window.electronAPI.tokenomics
    const started = ++generation

    // On screen, said before anything is asked: main holds the worker
    // watching first, so the status below comes from a worker that is.
    tellMain(true)

    // Fetch initial index status
    let status: TkIndexStatus
    try {
      status = await tk.indexStatus()
    } catch (err) {
      if (started !== generation) return
      console.error('[tokenomicsStore] init: indexStatus failed', err)
      set({ error: err instanceof Error ? err.message : String(err) })
      return
    }
    // Disposed, or started again, while main was answering: this start
    // leaves no listener behind (they would stay on after the dispose, and
    // the next start would add three more).
    if (started !== generation) return
    // A Rescan ends with a pushed completion; a page that was hidden heard none.
    // Main says it is not indexing now: the Rescan is over.
    set({ indexStatus: status, error: status.error ?? null, ...(status.indexing === false ? { rescanning: false } : {}) })

    // Subscribe to pushed status updates — carries the worker's fatal `error`
    // (e.g. a failed DB open) so the page leaves the 'indexing' gate instead
    // of spinning forever with zero diagnostics.
    const unsubStatus = tk.onIndexStatus((st) => {
      const had = get().indexStatus?.firstIndexComplete === true
      set({ indexStatus: st, error: st.error ?? null })
      // 2.1.3-beta.4: a worker that comes up says what the index already
      // holds (Tokenomics switched on while the page is open). The figures
      // recorded before are loaded then, not after a whole pass.
      if (st.firstIndexComplete && !had) void get().refresh({ keepList: true })
    })

    // Subscribe to progress events — update filesDone/filesTotal
    const unsubProgress = tk.onIndexProgress((p) => {
      set((s) => ({
        // MP12: the one-off attribution's progress rides the progress events.
        indexStatus: s.indexStatus
          ? { ...s.indexStatus, filesDone: p.filesDone, filesTotal: p.filesTotal, accountReread: p.accountReread ?? null }
          : s.indexStatus,
      }))
    })

    // Subscribe to complete events
    const unsubComplete = tk.onIndexComplete((e) => {
      set((s) => ({
        // Only a DRAINED sweep means the numbers are whole. A sweep can finish
        // with a multi-GB rollout barely started, and taking that as completion
        // swapped the honest spinner for a confidently wrong total.
        indexStatus: s.indexStatus && e.drained
          ? { ...s.indexStatus, firstIndexComplete: true, indexing: false, filesFailed: e.filesFailed }
          : s.indexStatus
            ? { ...s.indexStatus, filesFailed: e.filesFailed }
            : s.indexStatus,
        indexJustCompleted: e.firstIndex ? true : s.indexJustCompleted,
        // A Rescan is over once a pass has read every file to its end.
        rescanning: e.drained ? false : s.rescanning,
      }))
      // Always refresh after an index completion (the rows the reader loaded stay)
      get().refresh({ keepList: true })
    })

    set((s) => ({ _unsubs: [...s._unsubs, unsubStatus, unsubProgress, unsubComplete] }))

    // If the first index is already done, load data now
    if (status.firstIndexComplete) {
      await get().refresh({ keepList: opts?.keepList })
    }
  },

  refreshIndexStatus: async () => {
    // Idempotent re-fetch for the indexing-gate Retry button (no resubscribe).
    const tk = window.electronAPI.tokenomics
    try {
      const status = await tk.indexStatus()
      set({ indexStatus: status, error: status.error ?? null })
    } catch (err) {
      console.error('[tokenomicsStore] refreshIndexStatus failed', err)
      set({ error: err instanceof Error ? err.message : String(err) })
    }
  },

  rescan: async () => {
    const tk = window.electronAPI.tokenomics
    if (!tk.rescan) return
    try {
      const res = await tk.rescan()
      if (res.ok) set({ rescanning: true, error: null })
      else set({ rescanning: false, error: res.reason === 'off' ? 'Tokenomics is off.' : 'Tokenomics is not running, so nothing was read again.' })
    } catch (err) {
      console.error('[tokenomicsStore] rescan failed', err)
      set({ rescanning: false, error: err instanceof Error ? err.message : String(err) })
    }
  },

  refresh: async (opts) => {
    const { filter } = get()
    const tk = window.electronAPI.tokenomics

    const base = tkQueryFilter(filter, Date.now())
    const mine = ++refreshSeq
    const startedIn = generation
    /** A newer refresh has begun: its answer is the one to show. */
    const overtaken = (): boolean => mine !== refreshSeq
    /** The page went off screen (dispose moved `generation`): a hidden page asks main for nothing more. */
    const left = (): boolean => startedIn !== generation
    // As many rows as the reader had loaded (Load more), up to what one answer
    // holds (200) at a time; the first page otherwise.
    const want = opts?.keepList ? get().sessions.length : 0
    const readRows = async (): Promise<TkSessionsPage> => {
      const rows: TkSessionRow[] = []
      let cursor: TkSessionsPage['nextCursor'] = null
      do {
        const page: TkSessionsPage = await tk.sessions({ ...base, search: filter.search, ...(cursor ? { cursor } : {}), limit: Math.min(200, Math.max(50, want - rows.length)) })
        rows.push(...page.rows)
        cursor = page.nextCursor
        if (page.rows.length === 0) break
      } while (cursor && rows.length < want && !overtaken() && !left())
      return { rows, nextCursor: cursor }
    }
    /** An answer that is not to be shown: overtaken (the newer refresh owns the flags), or the page left (nothing to show it on, so the spinner is let go). */
    const dropped = (): boolean => {
      if (overtaken()) return true
      if (!left()) return false
      set({ loadingSummary: false, loadingSessions: false })
      return true
    }

    set({ loadingSummary: true, loadingSessions: true, error: null })

    try {
      const [summary, page, accounts] = await Promise.all([
        tk.summary(base),
        readRows(),
        // The filters' choices; an answer lost keeps the last ones.
        (tk.accounts ? tk.accounts() : Promise.resolve([] as TkAccountPresent[])).catch(() => get().accounts),
      ])

      if (dropped()) return
      const present = Array.isArray(accounts) ? accounts : []
      set({
        summary,
        accounts: present,
        sessions: page.rows,
        nextCursor: page.nextCursor,
        loadingSummary: false,
        loadingSessions: false,
      })
      // The Provider control shows only while both providers have usage; a
      // choice made there does not outlive it (MP12 round 1).
      if (get().filter.provider !== undefined && new Set(present.map((a) => a.provider)).size < 2) {
        get().setProvider(undefined)
      }
    } catch (err) {
      // Worker crash / restart-backoff / 15s timeout: clear the loading flags so
      // the page leaves its spinner and surfaces a retryable error instead of
      // hanging forever (and never raising an unhandled rejection).
      if (dropped()) return
      console.error('[tokenomicsStore] refresh failed', err)
      set({
        loadingSummary: false,
        loadingSessions: false,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  },

  setConfig: (configId) => {
    set((s) => ({ filter: { ...s.filter, configId } }))
    get().refresh()
  },

  setProvider: (provider) => {
    set((s) => ({
      filter: {
        ...s.filter,
        provider,
        account: provider && s.filter.account && s.filter.account.provider !== provider ? undefined : s.filter.account,
      },
    }))
    get().refresh()
  },

  setAccount: (account) => {
    set((s) => ({ filter: { ...s.filter, account } }))
    get().refresh()
  },

  setRange: (range) => {
    set((s) => ({ filter: { ...s.filter, range } }))
    get().refresh()
  },

  setSearch: (search) => {
    set((s) => ({ filter: { ...s.filter, search } }))
    get().refresh()
  },

  loadMore: async () => {
    const { nextCursor, filter } = get()
    if (!nextCursor) return

    const tk = window.electronAPI.tokenomics

    const base = tkQueryFilter(filter, Date.now())

    try {
      const page = await tk.sessions({
        ...base,
        search: filter.search,
        cursor: nextCursor,
        limit: 50,
      })

      set((s) => ({
        sessions: [...s.sessions, ...page.rows],
        nextCursor: page.nextCursor,
      }))
    } catch (err) {
      console.error('[tokenomicsStore] loadMore failed', err)
      set({ error: err instanceof Error ? err.message : String(err) })
    }
  },

  selectSession: async (id) => {
    try {
      const detail = await window.electronAPI.tokenomics.sessionDetail(id)
      set({ selected: detail })
    } catch (err) {
      console.error('[tokenomicsStore] selectSession failed', err)
      set({ error: err instanceof Error ? err.message : String(err) })
    }
  },

  refreshSelected: async () => {
    const id = get().selected?.sessionId
    if (!id) return
    let detail: TkSessionDetail | null = null
    try {
      detail = await window.electronAPI.tokenomics.sessionDetail(id)
    } catch (err) {
      // Not shown again with figures that may hold an account left out.
      console.error('[tokenomicsStore] refreshSelected failed', err)
    }
    if (get().selected?.sessionId !== id) return
    set({ selected: detail })
  },

  clearSelected: () => set({ selected: null }),

  clearIndexBadge: () => set({ indexJustCompleted: false }),

  dispose: () => {
    // The page is off screen (closed, hidden, or Tokenomics switched off):
    // the worker may sleep. Said every time; main lets go of a hold once.
    tellMain(false)
    // An init still waiting for main's answer is let go with it.
    generation++
    const { _unsubs } = get()
    _unsubs.forEach((fn) => fn())
    set({ _unsubs: [] })
  },
}))
