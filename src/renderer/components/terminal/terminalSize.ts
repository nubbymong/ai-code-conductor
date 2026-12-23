// One rule gives every terminal its size (#848, 2.1.3-beta.43, MEM43 PR 4).
//
// Before it several places told main a session's size, each from what its own
// view saw: a hidden tab kept the width it last had on screen, so a window
// widened once stayed wide in every tab it had and in the memory their lines
// hold, and each tab was resized at its first click. Here the width of every
// tab is worked out from one measure of a terminal on screen, and a session is
// told a size in one place only (send).
//
// THE WIDTH. The row holding the column of tabs and the right panel (App.tsx,
// watchRow) is observed, and each registered pane. For a tab, the pane it has
// when shown is the row less the panel that tab has (lib/githubPanelWidth,
// which GitHubPanel draws by) less the rim, measured; its
// columns are what the shipped FitAddon gives for that width: the computed
// width cut to whole pixels, less the .xterm padding and the scroll bar,
// divided by the cell. The cell, the padding, the bar and the rim are measured
// from a terminal on screen at its first fit, and again only when the font, the
// scale or the renderer changes. A hidden terminal is never measured.
//
// WHO TAKES IT WHEN. The tab on screen fits (FitAddon) once a change has
// stopped for SIZE_SETTLE_MS; when the window's own size changes, once main says
// it has settled. A tab shown because the user changed tabs keeps its columns
// and takes only its own rows. Every other started tab takes the rule's columns
// FOLLOW_AFTER_MS after the width on screen has held, one in each idle step. A
// tab starting behind another pane takes the rule's columns and its own rows.
//
// THE ORDER (one for a tab on screen, a hidden one and a replay): the queued
// output is written; xterm says it has parsed all it was given; then, in one
// go, the terminal takes the size and main is told it; output that came
// meanwhile is written after (hiddenOutputQueue's settle).
import { useSessionStore } from '../../stores/sessionStore'
import { useGitHubStore } from '../../stores/githubStore'
import { githubPanelWidth } from '../../lib/githubPanelWidth'
import { parentOfPartnerPtyId } from '../../../shared/multi-spawn-rule'

/** A change inside the window is measured once it has stopped for this long. */
export const SIZE_SETTLE_MS = 80
/** The tabs off screen follow once the width on screen has held this long. */
export const FOLLOW_AFTER_MS = 1000
/** xterm's scroll bar width where the terminal sets none (the FitAddon's). */
const DEFAULT_SCROLL_BAR_WIDTH = 14

export interface SizedTerminal {
  readonly cols: number
  readonly rows: number
  readonly element?: HTMLElement
  readonly options: {
    scrollback?: number
    overviewRuler?: { width?: number }
    fontFamily?: string
    fontSize?: number
    fontWeight?: unknown
    fontWeightBold?: unknown
    letterSpacing?: number
  }
  resize(cols: number, rows: number): void
}

/** The FitAddon, as far as the rule uses it. */
export interface Fitter {
  fit(): void
  proposeDimensions?(): { cols: number; rows: number } | undefined
}

/** One terminal view: what it has and what it does at a size. */
export interface SizeMember {
  /** The session's PTY id (a partner terminal's ends in its suffix). */
  id: string
  term: SizedTerminal
  fitAddon: Fitter
  /** The element the terminal is fitted to (the .xterm element's parent). */
  pane: HTMLElement
  /** Whether it is the terminal on screen. */
  shown(): boolean
  /** How it is drawn now: its cell width depends on it. */
  renderer(): 'webgl' | 'dom'
  /** Runs `then` once xterm has parsed all it was given (hiddenOutputQueue's settle); none: at once. `replay`: `then` writes a replay, so
   *  nothing received after it is written first. */
  settle?(then: () => void, replay?: boolean): void
  /** Just before main is told a size. */
  before?(): void
  /** Just after. */
  after?(): void
}

export interface TerminalSizes {
  /** The row holding the column of tabs and the right panel (App.tsx): the one width every tab's columns come from. A stable ref. */
  watchRow(row: HTMLElement | null): void
  /** A terminal view registers its terminal; the return takes it off. */
  add(member: SizeMember): () => void
  /** A view's first fit, its pane laid out: before its PTY is started, or as it takes over a running one. */
  firstFit(id: string, opts: { adopted: boolean }): void
  /** A PTY is about to be started: a tab left while it waited (an account to choose) takes the width of now. */
  beforeStart(id: string): void
  /** The size a PTY was started with. */
  spawned(id: string, cols: number, rows: number): void
  /** The terminal's font changed: the one on screen fits now. */
  refit(id: string): void
  /** A held terminal's replay: drawn at its holder's size, then at the rule's. */
  drawAt(id: string, at: { cols: number; rows: number }, write: (parsed: () => void) => void): void
  /** Whether `id`'s terminal is writing its replay at the holder's size still (drawAt), so main has not been told its own size (2.1.3-beta.43). */
  replaying(id: string): boolean
  /** Tell main a size: the one place of the window that does. The rows-only nudges use it with the terminal's own columns. */
  send(id: string, cols: number, rows: number, nudge?: boolean): void
  /** The size main was last told for `id`. */
  sent(id: string): { cols: number; rows: number } | undefined
  /** The columns the rule gives the tab `id`'s terminals on screen, or null before the first measure. */
  columnsFor(id: string): number | null
  /** Whether the rule has its first measure. */
  measured(): boolean
  /** Told once, at the first measure. */
  onMeasured(listener: () => void): () => void
  /** The tabs off screen take the rule's columns now, one in each idle step, instead of a second after the width has held. */
  followNow(): void
  dispose(): void
}

interface Entry {
  m: SizeMember
  fitted: boolean
  wasShown: boolean
  replay: boolean
  /** What the terminal's columns were given for. */
  key: string | null
  /** All the FitAddon read when it was last fitted on screen. */
  reads: string | null
}

interface Measure {
  font: string
  dpr: number
  renderer: 'webgl' | 'dom'
  cell: number
  pad: number
  bar: number
  rim: number
}

function whenIdle(step: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(() => step(), { timeout: 200 })
    return () => cancelIdleCallback(id)
  }
  const timer = setTimeout(step, 0)
  return () => clearTimeout(timer)
}

export function createTerminalSize(opts: { idle?: (step: () => void) => () => void } = {}): TerminalSizes {
  const idle = opts.idle ?? whenIdle
  const entries = new Map<string, Entry>()
  /** The size main was last told, by PTY id: it outlives a view, so a view that takes a PTY over knows it. */
  const lastSent = new Map<string, { cols: number; rows: number }>()
  const listeners = new Set<() => void>()
  let row: HTMLElement | null = null
  let observer: ResizeObserver | null = null
  let measure: Measure | null = null
  let generation = 0
  let announce = false
  let debounce: ReturnType<typeof setTimeout> | null = null
  let followTimer: ReturnType<typeof setTimeout> | null = null
  let cancelIdle: (() => void) | null = null
  let lastInputs = ''
  let lastWindow: { width: number; height: number } | null = null
  let asking = false
  let unsubscribe: (() => void) | null = null
  let lastPanels = ''

  const windowSize = () => ({ width: window.innerWidth, height: window.innerHeight })
  const dpr = () => window.devicePixelRatio || 1
  const widthOf = (el: HTMLElement): number => parseFloat(window.getComputedStyle(el).getPropertyValue('width')) || 0
  const hasSize = (pane: HTMLElement): boolean => {
    const r = pane.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  const onScreen = (e: Entry): boolean => e.m.shown() && hasSize(e.m.pane)
  const panelOf = (id: string): number => {
    const tab = parentOfPartnerPtyId(id) ?? id
    return githubPanelWidth(useGitHubStore.getState(), useSessionStore.getState().sessions?.find((s) => s.id === tab))
  }
  const fontOf = (e: Entry): string => {
    const o = e.m.term.options
    return [o.fontFamily, o.fontSize, o.fontWeight, o.fontWeightBold, o.letterSpacing].join('|')
  }
  const measureFits = (e: Entry): boolean => measure !== null && measure.font === fontOf(e) && measure.dpr === dpr()
  const keyOf = (e: Entry): string => {
    if (row) return `${widthOf(row)}|${panelOf(e.m.id)}|${generation}`
    const r = e.m.pane.getBoundingClientRect()
    return `${r.width}x${r.height}`
  }
  const ruleCols = (id: string): number | null => {
    if (!measure || !row) return null
    const width = widthOf(row)
    if (!(width > 0)) return null
    // The pane's width cut to whole pixels, as the FitAddon reads it (a hair over, so 999.999999 of a floating sum is 1000).
    const content = Math.floor(width - panelOf(id) - measure.rim + 1e-6)
    return Math.max(2, Math.floor((content - measure.pad - measure.bar) / measure.cell))
  }

  /** Keeps what the FitAddon read of a terminal on screen, where it could read it: with nothing of it changed, a DOM terminal is not fitted again. */
  const readsOf = (e: Entry): string => {
    const r = e.m.pane.getBoundingClientRect()
    return `${keyOf(e)}|${r.width}x${r.height}|${e.m.renderer()}|${fontOf(e)}|${dpr()}`
  }
  const keepReads = (e: Entry): void => {
    const p = e.m.fitAddon.proposeDimensions?.()
    e.reads = p && p.cols > 0 && p.rows > 0 ? readsOf(e) : null
  }

  /** The cell, the padding, the scroll bar and the rim, from the terminal on screen. */
  function measureFrom(e: Entry): void {
    if (!row || !e.m.shown()) return
    if (measure && measureFits(e) && measure.renderer === e.m.renderer()) return
    const { term, pane } = e.m
    const screen = term.element?.querySelector<HTMLElement>('.xterm-screen')
    if (!term.element || !screen) return
    const drawn = parseFloat(screen.style.width)
    const renderer = e.m.renderer()
    const scale = dpr()
    const cell = renderer === 'webgl' ? Math.round((drawn * scale) / term.cols) / scale : drawn / term.cols
    const width = widthOf(row)
    const content = widthOf(pane)
    if (!(cell > 0) || !(width > 0) || !(content > 0)) return
    const style = window.getComputedStyle(term.element)
    const pad = (parseInt(style.getPropertyValue('padding-left')) || 0) + (parseInt(style.getPropertyValue('padding-right')) || 0)
    const bar = term.options.scrollback === 0 ? 0 : (term.options.overviewRuler?.width || DEFAULT_SCROLL_BAR_WIDTH)
    const next: Measure = { font: fontOf(e), dpr: scale, renderer, cell, pad, bar, rim: width - panelOf(e.m.id) - content }
    if (measure && (Object.keys(next) as (keyof Measure)[]).every((k) => measure![k] === next[k])) return
    announce = announce || measure === null
    measure = next
    generation++
  }

  const told = (): void => {
    if (!announce) return
    announce = false
    for (const listener of [...listeners]) listener()
  }

  const sameAsSent = (id: string, cols: number, rows: number): boolean => {
    const s = lastSent.get(id)
    return !s || (s.cols === cols && s.rows === rows)
  }
  const send = (id: string, cols: number, rows: number, nudge?: boolean): void => {
    lastSent.set(id, { cols, rows })
    // A nudge is no size of the tab's terminal: main's copy of what the tab was sent keeps the terminal's (#848).
    if (nudge) window.electronAPI.pty.resize(id, cols, rows, true)
    else window.electronAPI.pty.resize(id, cols, rows)
  }
  /** Main is told the terminal's size, where it differs from what it was told (or `even` so). */
  const sendTerm = (e: Entry, even = false): void => {
    const { id, term } = e.m
    if (!(term.cols > 0 && term.rows > 0)) return
    if (!even && sameAsSent(id, term.cols, term.rows)) return
    e.m.before?.()
    send(id, term.cols, term.rows)
    e.m.after?.()
  }
  const resizeTerm = (e: Entry, cols: number, rows: number): void => {
    try { e.m.term.resize(cols, rows) } catch { /* a terminal gone meanwhile */ }
  }
  const fitTerm = (e: Entry): void => {
    try { e.m.fitAddon.fit() } catch { /* a terminal gone meanwhile */ }
  }

  /** A terminal off screen takes the rule's columns and keeps its rows. False where the rule cannot say them: it stays owed. */
  function takeColumns(e: Entry): boolean {
    const cols = measureFits(e) ? ruleCols(e.m.id) : null
    if (cols === null) return false
    if (cols !== e.m.term.cols) resizeTerm(e, cols, e.m.term.rows)
    return e.m.term.cols === cols
  }

  /** The terminal takes a size and main is told it, once xterm has parsed all it was given. The tab can be left during that wait, so what it
   *  takes is decided after it: `onScreenStep` where it is still on screen, else the rule's columns, as any tab off screen. */
  function take(e: Entry, onScreenStep: () => void): void {
    const go = (): void => {
      if (entries.get(e.m.id) !== e) return
      if (onScreen(e)) {
        onScreenStep()
        measureFrom(e)
        e.key = keyOf(e)
        keepReads(e)
      } else if (e.key !== keyOf(e) && takeColumns(e)) {
        e.key = keyOf(e)
      }
      sendTerm(e)
      armFollow()
      told()
    }
    if (e.m.settle) e.m.settle(go)
    else go()
  }

  /** The terminal on screen: its width from the FitAddon where something the rule reads changed; a tab just shown, its own rows only,
   *  where the measure is of its font, its scale and the way it is drawn (the columns of another renderer's cell are not its own). */
  function shownStep(e: Entry): void {
    const { term, fitAddon, id } = e.m
    if (!e.wasShown && row && measureFits(e) && measure?.renderer === e.m.renderer()) {
      // Worked out when it is taken, not now, whether its columns are kept too: the wait for the parse may be long and the width can
      // change in it. Both are of a pane on screen: a tab left during the wait never gets this far (take).
      const size = () => ({ cols: e.key === keyOf(e) ? term.cols : ruleCols(id) ?? term.cols, rows: fitAddon.proposeDimensions?.()?.rows ?? term.rows })
      const now = size()
      if (now.cols === term.cols && now.rows === term.rows && sameAsSent(id, now.cols, now.rows)) { e.key = keyOf(e); keepReads(e); return }
      // Whether the measure still fits is asked again when the size is taken: the scale or the renderer can change in the wait.
      take(e, () => {
        if (!measureFits(e) || measure?.renderer !== e.m.renderer()) { fitTerm(e); return }
        const at = size()
        resizeTerm(e, at.cols, at.rows)
      })
      return
    }
    // The DOM renderer's cell moves with the columns: asked again with nothing changed, the FitAddon can say a column more or less.
    // A WebGL cell does not move, so that one is always asked, whatever changed.
    if (e.wasShown && e.m.renderer() === 'dom' && e.reads === readsOf(e) && sameAsSent(id, term.cols, term.rows)) return
    const p = fitAddon.proposeDimensions?.()
    if (p && p.cols === term.cols && p.rows === term.rows && sameAsSent(id, p.cols, p.rows)) {
      measureFrom(e)
      e.key = keyOf(e)
      keepReads(e)
      told()
      return
    }
    take(e, () => fitTerm(e))
  }

  const stale = (e: Entry): boolean =>
    e.fitted && !e.replay && lastSent.has(e.m.id) && !onScreen(e) && keyOf(e) !== e.key

  function followOne(e: Entry): void {
    // A measure of another font or scale gives no width: this one waits until a terminal on screen is measured again.
    if (entries.get(e.m.id) !== e || !stale(e) || !measureFits(e)) return
    const cols = ruleCols(e.m.id)
    if (cols === null) return
    if (cols === e.m.term.cols && sameAsSent(e.m.id, cols, e.m.term.rows)) { e.key = keyOf(e); return }
    // The columns at the time it is taken. Its key is set then, so a tab shown while it waits still reads as owed.
    take(e, () => resizeTerm(e, ruleCols(e.m.id) ?? e.m.term.cols, e.m.term.rows))
  }

  function followNow(): void {
    if (followTimer !== null) { clearTimeout(followTimer); followTimer = null }
    cancelIdle?.()
    cancelIdle = null
    if (asking || !measure) return
    const turn = [...entries.values()].filter(stale)
    const step = (): void => {
      cancelIdle = null
      // Held while the window settles: run() arms the turn again after it.
      const e = asking ? undefined : turn.shift()
      if (!e) return
      followOne(e)
      if (turn.length > 0) cancelIdle = idle(step)
    }
    if (turn.length > 0) cancelIdle = idle(step)
  }

  /** The turn of the tabs off screen, a second after the width, a panel or the measure last changed. */
  function armFollow(): void {
    if (!measure || !row) return
    const width = widthOf(row)
    if (!(width > 0)) return
    const inputs = `${width}|${generation}|${[...entries.keys()].map(panelOf).join(',')}`
    const changed = inputs !== lastInputs
    lastInputs = inputs
    if (![...entries.values()].some(stale)) return
    if (followTimer !== null && !changed) return
    if (followTimer !== null) clearTimeout(followTimer)
    followTimer = setTimeout(followNow, FOLLOW_AFTER_MS)
  }

  function run(): void {
    // The sessions view off screen: its row has no size, and nothing moves.
    if (row && !(widthOf(row) > 0)) return
    for (const e of [...entries.values()]) {
      const on = onScreen(e)
      if (on && e.fitted && !e.replay) shownStep(e)
      e.wasShown = on
    }
    armFollow()
  }

  /** The window's own size is changing: ask main when it has settled, and again if it changed while asked. */
  function ask(): void {
    const at = windowSize()
    const settled = window.electronAPI?.window?.settled
    const answer: Promise<void> = settled ? Promise.resolve(settled()).catch(() => {}) : Promise.resolve()
    void answer.then(() => {
      const now = windowSize()
      if (now.width !== at.width || now.height !== at.height) { ask(); return }
      asking = false
      lastWindow = now
      run()
    })
  }

  function evaluate(): void {
    debounce = null
    if (asking) return
    const now = windowSize()
    if (lastWindow && (lastWindow.width !== now.width || lastWindow.height !== now.height)) {
      asking = true
      ask()
      return
    }
    lastWindow = now
    run()
  }

  function schedule(): void {
    if (debounce !== null) clearTimeout(debounce)
    debounce = setTimeout(evaluate, SIZE_SETTLE_MS)
  }

  /** A panel shown, hidden or dragged moves no pane of a tab off screen: the stores say it. */
  function watchPanels(): () => void {
    const signature = () => [...entries.keys()].map(panelOf).join(',')
    lastPanels = signature()
    const changed = (): void => {
      const next = signature()
      if (next === lastPanels) return
      lastPanels = next
      schedule()
    }
    const offs = [useGitHubStore, useSessionStore].map((store) => (typeof store.subscribe === 'function' ? store.subscribe(changed) : undefined))
    return () => { for (const off of offs) off?.() }
  }

  function stopTimers(): void {
    if (debounce !== null) clearTimeout(debounce)
    if (followTimer !== null) clearTimeout(followTimer)
    cancelIdle?.()
    debounce = followTimer = cancelIdle = null
  }
  function stopWatching(): void {
    observer?.disconnect()
    observer = null
    unsubscribe?.()
    unsubscribe = null
    stopTimers()
  }

  return {
    watchRow(next) {
      if (row && observer) observer.unobserve(row)
      row = next
      if (row && observer) observer.observe(row)
      if (row && entries.size > 0) schedule()
    },
    add(member) {
      const e: Entry = { m: member, fitted: false, wasShown: false, replay: false, key: null, reads: null }
      entries.set(member.id, e)
      if (!observer && typeof ResizeObserver === 'function') {
        observer = new ResizeObserver(() => schedule())
        if (row) observer.observe(row)
      }
      observer?.observe(member.pane)
      unsubscribe ??= watchPanels()
      return () => {
        if (entries.get(member.id) === e) entries.delete(member.id)
        // A closed tab is told no size again; a view that only goes leaves its tab's, for the view that takes the PTY over.
        const tab = parentOfPartnerPtyId(member.id) ?? member.id
        const open = useSessionStore.getState().sessions
        if (open && !open.some((s) => s.id === tab)) lastSent.delete(member.id)
        observer?.unobserve(member.pane)
        if (entries.size === 0) stopWatching()
      }
    },
    firstFit(id, { adopted }) {
      const e = entries.get(id)
      if (!e) return
      fitTerm(e)
      e.fitted = true
      // A PTY about to be started has been told nothing yet.
      if (!adopted) lastSent.delete(id)
      lastWindow ??= windowSize()
      const shown = e.m.shown()
      if (shown) measureFrom(e)
      else {
        const cols = measureFits(e) ? ruleCols(id) : null
        if (cols !== null && cols !== e.m.term.cols) resizeTerm(e, cols, e.m.term.rows)
      }
      e.wasShown = shown
      e.key = keyOf(e)
      if (shown) keepReads(e)
      if (adopted) {
        if (lastSent.has(id)) sendTerm(e)
        else if (e.m.term.cols > 0 && e.m.term.rows > 0) lastSent.set(id, { cols: e.m.term.cols, rows: e.m.term.rows })
      }
      armFollow()
      told()
    },
    beforeStart(id) {
      const e = entries.get(id)
      // On screen it has its width already; off screen nothing follows it while it has no PTY.
      if (e && e.fitted && !onScreen(e) && takeColumns(e)) e.key = keyOf(e)
    },
    spawned(id, cols, rows) {
      lastSent.set(id, { cols, rows })
      const e = entries.get(id)
      if (e && (e.m.term.cols !== cols || e.m.term.rows !== rows)) schedule()
      armFollow()
    },
    refit(id) {
      const e = entries.get(id)
      if (!e || !e.fitted || e.replay || asking) return
      if (onScreen(e)) {
        take(e, () => fitTerm(e))
        e.wasShown = true
      } else schedule()
    },
    drawAt(id, at, write) {
      const e = entries.get(id)
      if (!e) { write(() => {}); return }
      e.replay = true
      const go = (): void => {
        if (entries.get(id) !== e) return
        const before = { cols: e.m.term.cols, rows: e.m.term.rows }
        let finished = false
        const finish = (): void => {
          if (finished) return
          finished = true
          e.replay = false
          if (entries.get(id) !== e) return
          const cols = onScreen(e) || !measureFits(e) ? null : ruleCols(id)
          if (cols !== null) resizeTerm(e, cols, before.rows)
          else {
            fitTerm(e)
            // A pane with no size fits nothing: the terminal keeps the size it had.
            if (!hasSize(e.m.pane)) resizeTerm(e, before.cols, before.rows)
          }
          measureFrom(e)
          // Off screen with no width from the rule: it stays owed.
          e.key = cols !== null || onScreen(e) ? keyOf(e) : null
          if (onScreen(e)) keepReads(e)
          // Main sends the holder nothing until it hears the tab's size, even the size last sent.
          sendTerm(e, true)
          armFollow()
          told()
        }
        try {
          resizeTerm(e, at.cols, at.rows)
          write(finish)
        } catch (err) {
          // xterm refused it (about 50 MB waiting to be parsed): the fit and the tab's size still follow.
          console.warn('[terminalSize] xterm refused the replay at its holder\'s size', err)
          finish()
        }
      }
      if (e.m.settle) e.m.settle(go, true)
      else go()
    },
    replaying: (id) => entries.get(id)?.replay === true,
    send,
    sent: (id) => lastSent.get(id),
    columnsFor: ruleCols,
    measured: () => measure !== null,
    onMeasured(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    followNow,
    dispose() {
      entries.clear()
      lastSent.clear()
      listeners.clear()
      stopWatching()
      row = null
      measure = null
      generation = 0
      announce = false
      lastInputs = ''
      lastWindow = null
      asking = false
    },
  }
}

/** The window's one rule of terminal sizes. */
export const terminalSize: TerminalSizes = createTerminalSize()
