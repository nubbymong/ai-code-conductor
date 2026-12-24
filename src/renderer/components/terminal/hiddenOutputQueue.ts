import { HELD_OUTPUT_MS } from '../../../shared/held-output'

/**
 * Output for a terminal that is not on screen, written in
 * batches.
 *
 * Why, per the ticket's 2.1.2 profile and a read of xterm 6.0.0's source (not
 * re-measured: the test VM's profiles show `handleSelectionChanged` at 0 ms,
 * because its fake CLI redraws in place and does not scroll): every write
 * that scrolls an xterm terminal refreshes its selection layer, and on the
 * DOM renderer (every terminal but the active one) that redraw rebuilds the
 * whole viewport, through a path that ignores xterm's own pause for a hidden
 * terminal. What the VM did measure is xterm's write and parse loop, which
 * fell by about three quarters with this queue. A hidden terminal takes its
 * output in one write per HIDDEN_OUTPUT_FLUSH_MS; the visible one still
 * writes every chunk at once.
 *
 * Order is the whole contract: `push` on a visible terminal writes what is
 * queued before the new chunk, and callers flush before they write a line of
 * their own (an exit line, a launch failure), before the resume nudge, and
 * when the terminal is shown.
 *
 * A screen read (the gate a command or a canvas marker is typed behind) is
 * the one reader of a hidden terminal's buffer. xterm parses a write on a
 * later task, so a batch is on the screen only once xterm reports it parsed
 * (the write's callback). Until then the screen can be up to
 * HIDDEN_OUTPUT_FLUSH_MS old: `prepareScreenRead` writes anything queued and
 * says whether a batch is still waiting to be parsed (`behind`), and the
 * reader answers "no screen" for that read. The terminal then writes each
 * chunk at once for SCREEN_READ_LIVE_MS, so the reads that follow (the gates
 * poll) see it as current as a visible terminal. A chunk written at once
 * (visible, or live after a read) is not waited for: that is how every
 * terminal was read before batching. A batch xterm has not reported parsed
 * PARSE_WAIT_MAX_MS after it was handed over no longer holds reads back
 * (2.1.3-beta.31: a report that never came left a tab with
 * no screen to read for good).
 *
 * A check that reads every tab on a timer, hidden ones too, reads QUIETLY
 * (quietScreenRead, 2.1.3-beta.31 L5r): the queue and the live window are
 * left as they are, so the tab keeps its batches, and the screen it reads
 * can be up to HIDDEN_OUTPUT_FLUSH_MS old.
 *
 * A terminal takes a size only once xterm has parsed all it was given
 * (#848, `settle`): output made for one width and parsed at another draws a
 * screen no program drew. A replay waits the same way, and holds its place:
 * nothing received after it is written before it (`flush` stops at it,
 * `drain` writes it now).
 */
export const HIDDEN_OUTPUT_FLUSH_MS = 1000

/** How long after a piece arrives main can still be holding more of that terminal: its quarter second, and the time
 *  a late timer and the hand-over take. */
const HELD_MAY_BE_MS = HELD_OUTPUT_MS + 100

/** How long a size of a hidden terminal waits for what main was just asked for (#848: output made for one width is
 *  parsed at that width). */
export const HELD_HANDOVER_MS = 50

/** How long after a screen read a hidden terminal writes each chunk at once. */
export const SCREEN_READ_LIVE_MS = 3000

/**
 * 2.1.3-beta.31 (RC1 candidate c): how long a batch handed to
 * xterm holds screen reads back while xterm has not reported it parsed. A
 * report that never comes (a write callback xterm dropped, a terminal reset
 * or re-created under a batch) used to answer "no screen" to every read of
 * the tab from then on, so no marker was typed and no paste's placeholder
 * was seen while the tab sat idle. Past this bound the batch is either parsed
 * or lost, and reads go on with the screen as it is (one console line says
 * so, with no output text).
 */
export const PARSE_WAIT_MAX_MS = 5000

/** A size waits at the most this long for xterm to say it has parsed what it was given (#848). */
export const SETTLE_WAIT_MAX_MS = 500

export interface HiddenOutputQueueOptions {
  /** Writes output to the terminal (the caller's full per-chunk write path:
   *  the follow decision, the write and the repaint scheduling). For a batch
   *  it passes `parsed`, which the caller hands to xterm's write callback. */
  write: (chunk: string, parsed?: () => void) => void
  /** Whether the terminal's output must be written at once now (it is on
   *  screen, or its screen is read). */
  isVisible: () => boolean
  /** An empty write whose callback is xterm's word that it has parsed all it
   *  was given before; none: `write('', parsed)`. */
  mark?: (parsed: () => void) => void
  /** 2.1.3-beta.43: asks main for what it holds of a terminal nobody sees (offScreenTerminals); true when that is not
   *  here yet. */
  wake?: () => boolean
}

export interface HiddenOutputQueue {
  /** Output for the terminal: written now when visible (after anything
   *  queued), queued when hidden. */
  push(chunk: string): void
  /** Write what is queued, now; nothing while a replay waits (settle), which
   *  all of it follows. */
  flush(): void
  /** Write everything, now, a replay that waits with what followed it: for a
   *  line of the app's own, which comes after all that was received. That
   *  replay takes its size without the parse it waited for: output written
   *  before it and not yet parsed is then parsed at the holder's width (the
   *  write order is kept, the width of those lines is not). */
  drain(): void
  /** Write what is queued, and run `then` once xterm has parsed all it was
   *  given (at once when it has): output that comes meanwhile stays queued
   *  and is written after `then`. A later call replaces an earlier one that
   *  still waits. A write xterm refuses, or no word within
   *  SETTLE_WAIT_MAX_MS, runs it all the same. `replay`: `then` writes a
   *  replay, which is not replaced: a later settle runs it first, at once,
   *  as `drain` does. */
  settle(then: () => void, replay?: boolean): void
  /** Something was written to the terminal outside this queue. */
  noteWrite(): void
  /** A screen read is about to happen: write everything queued, and write
   *  each chunk at once for the next SCREEN_READ_LIVE_MS. `behind` is true
   *  while a batch is not yet parsed, or a replay waits: the screen read now
   *  does not show it.
   *  Inside quietScreenRead it writes nothing and opens no live window, and
   *  `behind` is the same. */
  prepareScreenRead(): { behind: boolean }
  /** The terminal is gone: drop the timer and what is queued. */
  dispose(): void
}

/** How many quiet reads are under way (quietScreenRead): more than 0 only
 *  while one runs, which is synchronous. */
let quietReads = 0

/**
 * 2.1.3-beta.31 lane L5r: run `read`, a screen read through the registry
 * (readSessionScreen), as a QUIET read. The account-prompt check
 * (SwitchAccountChoice) reads every Claude Code tab on a timer, hidden tabs
 * too; an ordinary read wrote what a hidden tab had queued and kept it
 * writing each chunk at once for SCREEN_READ_LIVE_MS, so with a read every
 * 3 s a hidden tab never batched. A quiet read leaves the queue, its timer
 * and the live window as they are: it reads the screen as xterm has it, up to
 * HIDDEN_OUTPUT_FLUSH_MS behind the output, and answers no screen while a
 * batch is not yet parsed (a screen half drawn). Every other read (the gates
 * a command or a marker is typed behind) is unchanged. Returns what `read`
 * returns.
 *
 * `read` must be synchronous: the quiet scope ends when it returns, so an
 * async reader would call `prepareScreenRead` after the scope was over, as an
 * ordinary read, and the batching would be lost without a sign. The signature
 * refuses a `read` that returns a Promise (a type error, not a runtime one;
 * pinned by quiet-screen-read-type.test.ts).
 */
export function quietScreenRead<T>(read: () => T extends PromiseLike<unknown> ? never : T): T {
  quietReads++
  try {
    return read()
  } finally {
    quietReads--
  }
}

export function createHiddenOutputQueue(opts: HiddenOutputQueueOptions): HiddenOutputQueue {
  let queued = ''
  let timer: ReturnType<typeof setTimeout> | null = null
  let liveUntil = Number.NEGATIVE_INFINITY
  /** Batches handed to the terminal that xterm has not reported parsed, each
   *  by when it was handed over (a steady clock). */
  const unparsed = new Map<object, number>()
  let disposed = false
  /** When output last arrived, by the steady clock. */
  let arrivedAt = Number.NEGATIVE_INFINITY
  /** A refused batch has been logged. */
  let warned = false
  /** A batch past PARSE_WAIT_MAX_MS has been logged. */
  let warnedUnparsed = false
  /** Writes given to xterm, and how many of them it has said it parsed. */
  let handed = 0
  let confirmed = 0
  /** The write the outstanding mark answers for. */
  let marked = 0
  /** What waits for the parse (settle). */
  let waiter: (() => void) | null = null
  /** The waiter writes a replay: all that is queued follows it. */
  let holding = false
  let waitTimer: ReturnType<typeof setTimeout> | null = null
  /** A size that waits for what main was asked for (HELD_HANDOVER_MS). */
  let handover: ReturnType<typeof setTimeout> | null = null
  /** A size that did not wait out its parse has been logged. */
  let warnedSettle = false

  /** Whether a batch handed over less than PARSE_WAIT_MAX_MS ago is still
   *  not parsed. An older one stops counting (RC1 candidate c). */
  const behind = (): boolean => {
    const now = performance.now()
    let waiting = false
    for (const [batch, at] of unparsed) {
      if (now - at < PARSE_WAIT_MAX_MS) { waiting = true; continue }
      unparsed.delete(batch)
      if (!warnedUnparsed) {
        warnedUnparsed = true
        console.warn(`[hiddenOutputQueue] a batch was not reported parsed within ${PARSE_WAIT_MAX_MS} ms; screen reads no longer wait for it`)
      }
    }
    return waiting
  }

  const flush = (): void => {
    if (holding) return
    if (timer !== null) { clearTimeout(timer); timer = null }
    if (disposed || queued === '') return
    const chunk = queued
    queued = ''
    const batch = {}
    const n = ++handed
    const parsed = (): void => {
      unparsed.delete(batch)
      confirmed = Math.max(confirmed, n)
    }
    unparsed.set(batch, performance.now())
    try {
      opts.write(chunk, parsed)
    } catch (err) {
      // xterm refused the batch (it throws once about 50 MB is waiting to be
      // parsed): it never reaches the screen, so there is nothing to wait
      // for. Not rethrown: every caller is a cleanup or bookkeeping path
      // (shown, exit, spawn end, launch failure, the timer) that must finish,
      // and the batch is lost either way. Logged on the first refusal only,
      // so a flood does not fill the console.
      parsed()
      if (!warned) {
        warned = true
        console.warn('[hiddenOutputQueue] xterm refused a batch', err)
      }
    }
  }

  const stopWaiting = (): void => {
    if (waitTimer !== null) clearTimeout(waitTimer)
    waitTimer = null
  }
  /** The parse is in (or is not coming): the size goes, then what is held. */
  const release = (): void => {
    const then = waiter
    if (then === null) return
    waiter = null
    holding = false
    stopWaiting()
    try { then() } catch (err) { console.warn('[hiddenOutputQueue] the size after a parse failed', err) }
    flush()
  }
  const giveUp = (why: string, err?: unknown): void => {
    if (!warnedSettle) {
      warnedSettle = true
      console.warn(`[hiddenOutputQueue] ${why}; the terminal takes its size now`, err ?? '')
    }
    confirmed = handed
    release()
  }
  /** An empty write: its callback says that all handed over before it is parsed. */
  const ask = (): void => {
    marked = handed
    const n = handed
    const parsed = (): void => {
      confirmed = Math.max(confirmed, n)
      if (waiter === null || confirmed < marked) return
      // Written since it was asked (a flush, a line of the app's own): that is parsed first too.
      if (handed > marked) ask()
      else release()
    }
    try {
      if (opts.mark) opts.mark(parsed)
      else opts.write('', parsed)
    } catch (err) {
      giveUp('xterm refused a write', err)
    }
  }
  const drain = (): void => {
    if (holding) release()
    flush()
  }
  const settle = (then: () => void, replay = false): void => {
    if (disposed) return
    if (handover !== null) { clearTimeout(handover); handover = null }
    // 2.1.3-beta.43: main may hold the last of a hidden terminal's output; a size waits for it.
    if (!replay && !opts.isVisible() && performance.now() - arrivedAt < HELD_MAY_BE_MS && opts.wake?.() === true) {
      handover = setTimeout(() => { handover = null; take(then, false) }, HELD_HANDOVER_MS)
      return
    }
    take(then, replay)
  }
  const take = (then: () => void, replay: boolean): void => {
    if (disposed) return
    // A replay still waiting is not replaced: it goes now, in its place.
    if (holding) release()
    flush()
    waiter = then
    holding = replay
    if (handed === confirmed) { release(); return }
    // A mark already out answers for all given so far.
    if (marked === handed && waitTimer !== null) return
    // The bound is from the first ask: a later one takes the waiter's place, not more time.
    waitTimer ??= setTimeout(() => giveUp(`no word of a parse within ${SETTLE_WAIT_MAX_MS} ms`), SETTLE_WAIT_MAX_MS)
    ask()
  }

  return {
    push(chunk) {
      if (disposed) return
      arrivedAt = performance.now()
      // Held while a size waits for the parse: written after it, on screen too.
      if (waiter !== null) {
        queued += chunk
        return
      }
      if (opts.isVisible() || performance.now() < liveUntil) {
        flush()
        handed++
        opts.write(chunk)
        return
      }
      queued += chunk
      if (timer === null) timer = setTimeout(flush, HIDDEN_OUTPUT_FLUSH_MS)
    },
    flush,
    drain,
    settle,
    noteWrite() {
      handed++
    },
    prepareScreenRead() {
      if (disposed) return { behind: false }
      // L5r: a quiet read writes nothing and opens no live window.
      if (quietReads > 0) return { behind: behind() || holding }
      // 2.1.3-beta.43: main may hold up to a quarter second of a terminal nobody sees. It is asked for each piece at
      // once; this read is behind only if what it held can still be on its way. A terminal that has been quiet holds
      // nothing back, so a single read of it (a command typed into a tab nobody sees) is answered as before.
      const asked = !opts.isVisible() && opts.wake?.() === true
      const onItsWay = asked && performance.now() - arrivedAt < HELD_MAY_BE_MS
      // A steady clock: a wall clock set back or forward (time sync, a manual
      // change) must not stretch or cut the live window.
      liveUntil = performance.now() + SCREEN_READ_LIVE_MS
      flush()
      return { behind: onItsWay || behind() || holding }
    },
    dispose() {
      if (timer !== null) { clearTimeout(timer); timer = null }
      if (handover !== null) { clearTimeout(handover); handover = null }
      stopWaiting()
      waiter = null
      holding = false
      queued = ''
      unparsed.clear()
      disposed = true
    },
  }
}
