/**
 * The restore run (2.1.3-beta.42, WAIT42 PR 7, #825): how a start brings every saved session back behind one cover.
 *
 * A plain object with its clock, its readings and its starter given to it: no React, no store, no loop in a component. The tabs the restore has just
 * put in the store go in, one state for the cover comes out (each session waiting, on its way, ready, or kept with a word), and it ends once.
 *
 *   ORDER    the tab that was in front first and alone, until the one rule of terminal widths has its first measure (#848,
 *            components/terminal/terminalSize.ts: the front tab starts by itself, it is the one on screen, and its first fit gives the measure);
 *            then the rest in tab order, three under way at a time, the front tab counted. No start is handed a size: each tab's view takes the
 *            rule's. When the tab in front is not one of the run's own (a tab already back, as in the second run after a crash) nothing waits
 *            for it: the run's tabs start at once.
 *   LIMITS   10 s a session; for the cover a round of 10 s for every three sessions of the run, never under 30 s (coverMsFor). A session that does
 *            not come back is KEPT with a word and left as it was: nothing the run started is cancelled (the deps have no way to stop a start), it
 *            goes on and comes back by itself. Back means drawn at its own size with its status (lib/restore-run-app.ts, 2.1.3-beta.43, #877).
 *   UPDATES  while a machine's helper is being updated for a tab, the tab's own 10 s do not count and it holds none of the three places; it has its
 *            10 s from the update's end. It is no answer of the machine, which may not be reached yet. The cover's time runs on as it is.
 *   MACHINES a machine is asked once: its first tab begins alone; while it has not answered its other tabs wait, except while that tab's helper
 *            is updated (one update serves them all, so they are begun then); when it does not answer
 *            (10 s, or it says it was not reached) that tab and every other tab of it are kept at once, none of the others begun. A tab whose
 *            machine has answered but that has printed nothing yet lets the machine's other tabs go, and says Not ready if its time runs out.
 *            At the cover's end a tab says No answer only when its machine was asked and has answered nothing, and Not ready otherwise. A machine
 *            already known not to answer (`silent`, 2.1.3-beta.43: the Resume sessions window heard it) is not asked: its tabs are kept at once, and the
 *            cover is drawn so their word is read.
 *   ASKS     a session whose first click would ask the user something (an account to choose, a sign-in to confirm) is kept and its start is not
 *            begun: it starts at the user's click, as today. A dialog a started tab opens is read the same way.
 *   COVER    not drawn for the first 300 ms (a run that ends before is never drawn); late after 5 s with nothing back; held whole 0.5 s after the end
 *            (2 s when one was kept; at least 0.8 s under a splash, coverHoldMs).
 *   SLEEP    the limits read the clock, so a time that passed asleep is given back, once for each sleep, by whatever is heard first after the wake
 *            (the run's timer fired an arbitrary time late, or a store's change).
 *   ONE RUN  at a time. A run asked for while one is under way begins when that one has ended: it is neither refused nor run beside it, so
 *            two runs never count their three each. Three is what a run has under way at a time, not a ceiling on what is starting: a start past
 *            its 10 s goes on by itself and gives its place on, by design, so more than three can be starting at once.
 *
 * It adds no way to start a CLI. `start` is the one call that leaves it, and the app's own is useStartNowStore.start: the tab's own view builds its
 * terminal and spawns exactly as at a first click.
 */

/** What the app knows of a tab now, read from its stores. */
export type Reading =
  /** Not started, or started and not yet back. */
  | 'pending'
  /** Back: the spawn answered, the tab's link is live, its screen is drawn at its own size and its card has the status it had; or it cannot start
   *  by rule (Not started), which is settled too. */
  | 'ready'
  /** The tab was closed meanwhile. */
  | 'gone'
  /** The machine of the tab was not reached. */
  | 'unreached'
  /** Not back, but the machine of the tab has answered: its CLI runs there, or its helper update passed and its new start has not come back (any
   *  tab, a terminal-only one included). */
  | 'answered'
  /** The tab's start waits while its machine's helper is updated: its own time does not count. No word of the machine: the update may not reach it. */
  | 'updating'
  /** The tab's start opened a question for the user (an account, a sign-in, a password): the word that says which. */
  | { asks: string }

export interface RunDeps {
  now: () => number
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
  read: (id: string) => Reading
  /** Begin the tab's start behind the one in front, as a first click would begin it. */
  start: (id: string) => void
  /** Whether the rule of terminal widths has its first measure, so a tab started now takes the width it will be shown at. */
  sized: () => boolean
  /** Which machine a tab is on; null for this computer. */
  machineOf: (id: string) => string | null
  /** The word of what a first click on this tab would ask the user, or null when it asks nothing. */
  wouldAsk: (id: string) => string | null
  /** Be told when a reading of these tabs may have changed. Returns the way to stop listening. */
  watch: (ids: readonly string[], listener: () => void) => () => void
}

export const RESTORE_LIMITS = Object.freeze({
  concurrency: 3,
  tabMs: 10_000,
  coverMs: 30_000,
  drawAfterMs: 300,
  lateAfterMs: 5_000,
  wholeHoldMs: 500,
  keptHoldMs: 2_000,
  /** Under a splash the cover stands at least this long after the run ends, so a hand-over already begun lands on a cover that is there. */
  splashHoldMs: 800,
  namesMax: 24,
  /** The longest a timer of the run sleeps, so a wake is noticed soon and a reading no store announces (a start answered) is found soon. */
  tickMs: 100,
  /** A timer that fires this much later than it was set for is a computer that slept. */
  wakeGapMs: 2_000,
})

/** How long the cover stays at most, for a run of `count` sessions: the rounds there are, three under way at a time, times one session's own time,
 *  and never under coverMs (2.1.3-beta.43, #877: a start that takes longer after an update is fine as long as every session is right at its end). */
export function coverMsFor(count: number): number {
  return Math.max(RESTORE_LIMITS.coverMs, Math.ceil(count / RESTORE_LIMITS.concurrency) * RESTORE_LIMITS.tabMs)
}

/** What the cover says of a session that did not come back, by what ended its wait. */
export const KEPT_WORDS = Object.freeze({
  /** A machine that did not answer (10 s, or not reached); at the cover's end, one that was asked and has answered nothing. */
  noAnswer: 'No answer',
  /** A session of this computer, or one its machine answered, that was not back in time; at the cover's end also one whose machine had answered
   *  another tab, or was not asked. */
  notReady: 'Not ready',
})

export type ChipState = 'waiting' | 'starting' | 'ready' | 'kept'

export interface Chip {
  id: string
  state: ChipState
  /** The word of a kept session. */
  word: string | null
}

/** The one state the cover is drawn from. */
export interface RestoreView {
  /** The run is under way; false once it has ended (the cover may stand a while longer, coverHoldMs). */
  running: boolean
  /** When the run began (epoch ms; moved by what a sleep gave back), so the cover's seconds count from it. */
  since: number
  /** The cover is drawn: the run was 300 ms old while under way. Stays true for the hold after an end. */
  drawn: boolean
  total: number
  back: number
  kept: number
  /** 5 s gone with nothing back. */
  late: boolean
  /** At most RESTORE_LIMITS.namesMax. */
  chips: Chip[]
  /** Sessions not named in `chips`. */
  more: number
}

export interface RunInput {
  /** The tabs the restore put in the store, in tab order. */
  ids: readonly string[]
  /** The tab that was in front (the one on screen). It need not be one of `ids`: a tab already back then only gives its size. */
  front: string | null
  /** Tabs whose machine is already known not to answer. */
  silent?: readonly string[]
}

export interface RunEnd {
  total: number
  ready: number
  kept: number
  keptIds: string[]
}

export interface RestoreRunner {
  /** Run once, when it is the run's turn; resolves when it has ended. */
  run: (input: RunInput) => Promise<RunEnd>
  /** The cover's state: that of the run under way, else of the last one, until `release`. Stable between changes. */
  view: () => RestoreView | null
  subscribe: (listener: () => void) => () => void
  /** Whether a run is under way or waiting for its turn. */
  busy: () => boolean
  /** The cover is gone: forget the last run's state. */
  release: () => void
}

/**
 * How long after its end the cover stands: 0.5 s whole, 2 s when one session was kept. Under a splash at least 0.8 s, so a hand-over that has
 * already begun lands on a cover that is there; if the splash is gone sooner (`goneAfterMs` after the end) it is not held for it.
 */
export function coverHoldMs(o: { kept: number; splashUp: boolean; goneAfterMs?: number }): number {
  const own = o.kept > 0 ? RESTORE_LIMITS.keptHoldMs : RESTORE_LIMITS.wholeHoldMs
  if (!o.splashUp) return own
  const splash = o.goneAfterMs === undefined ? RESTORE_LIMITS.splashHoldMs : Math.min(RESTORE_LIMITS.splashHoldMs, Math.max(0, o.goneAfterMs))
  return Math.max(own, splash)
}

interface Rec {
  id: string
  state: ChipState
  word: string | null
  /** When its start began (the front tab's: the run's), counted for its 10 s. */
  startedAt: number | null
  machine: string | null
  /** Its machine has answered it (Reading 'answered'). */
  answered: boolean
  /** Its machine's helper is being updated (Reading 'updating'). */
  updating: boolean
}

interface MachineState {
  state: 'asking' | 'answered' | 'silent'
  /** The tab that was asked. */
  by: string | null
}

interface Pending {
  input: RunInput
  resolve: (end: RunEnd) => void
}

export function createRestoreRunner(deps: RunDeps): RestoreRunner {
  const listeners = new Set<() => void>()
  const queue: Pending[] = []
  let current: Active | null = null
  let shown: RestoreView | null = null

  function show(next: RestoreView | null): void {
    if (next === shown) return
    if (next !== null && shown !== null && sameView(shown, next)) return
    shown = next
    for (const l of [...listeners]) {
      try { l() } catch { /* a listener never stops the run */ }
    }
  }

  function begin(p: Pending): void {
    current = new Active(deps, p.input, {
      show,
      ended: (end) => {
        current = null
        p.resolve(end)
        const next = queue.shift()
        if (next) begin(next)
      },
    })
    current.start()
  }

  return {
    run: (input) => new Promise<RunEnd>((resolve) => {
      const p: Pending = { input, resolve }
      if (current !== null || queue.length > 0) queue.push(p)
      else begin(p)
    }),
    view: () => shown,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    busy: () => current !== null || queue.length > 0,
    release: () => { if (current === null) show(null) },
  }
}

interface Hooks {
  show: (v: RestoreView | null) => void
  ended: (end: RunEnd) => void
}

function sameView(a: RestoreView, b: RestoreView): boolean {
  if (a.running !== b.running || a.since !== b.since || a.drawn !== b.drawn || a.total !== b.total || a.back !== b.back || a.kept !== b.kept || a.late !== b.late || a.more !== b.more) return false
  if (a.chips.length !== b.chips.length) return false
  for (let i = 0; i < a.chips.length; i++) {
    const x = a.chips[i]
    const y = b.chips[i]
    if (x.id !== y.id || x.state !== y.state || x.word !== y.word) return false
  }
  return true
}

/** One run. Everything it owns is released when it ends: its timer, its listening. */
class Active {
  private readonly recs: Rec[]
  /** The tab on screen, whose size is handed on. It is the run's front tab only when it is one of the run's own (a record of it exists). */
  private readonly front: string | null
  private readonly machines = new Map<string, MachineState>()
  private t0 = 0
  private drawn = false
  private finished = false
  private timer: unknown = null
  private lastTick = 0
  private lastDelay = 0
  private unwatch: (() => void) | null = null
  private working = false
  /** This run's cover time, from the count it began with. */
  private readonly coverMs: number
  private readonly silent: ReadonlySet<string>

  constructor(private readonly deps: RunDeps, input: RunInput, private readonly hooks: Hooks) {
    const seen = new Set<string>()
    const ids = input.ids.filter((id) => (seen.has(id) ? false : (seen.add(id), true)))
    this.front = input.front
    this.recs = ids.map((id) => ({ id, state: 'waiting' as ChipState, word: null, startedAt: null, machine: deps.machineOf(id), answered: false, updating: false }))
    this.coverMs = coverMsFor(this.recs.length)
    this.silent = new Set(input.silent ?? [])
  }

  start(): void {
    const { deps } = this
    this.t0 = deps.now()
    this.lastTick = this.t0
    for (const r of this.recs) if (this.silent.has(r.id) && r.machine !== null) this.machines.set(r.machine, { state: 'silent', by: r.id })
    for (const r of this.recs) {
      if (r.machine === null || this.machines.get(r.machine)?.state !== 'silent') continue
      r.state = 'kept'
      r.word = KEPT_WORDS.noAnswer
      this.drawn = true
    }
    // The tab in front starts by itself (it is the one on screen): it is under way from the first moment, and the first tab its machine is asked of.
    const front = this.recs.find((r) => r.id === this.front)
    if (front && front.state === 'waiting') {
      front.state = 'starting'
      front.startedAt = this.t0
      if (front.machine !== null) this.machines.set(front.machine, { state: 'asking', by: front.id })
    }
    this.unwatch = deps.watch(this.recs.map((r) => r.id), () => this.evaluate())
    this.evaluate()
  }

  private evaluate(): void {
    if (this.finished || this.working) return
    this.working = true
    try {
      const { deps } = this
      const n = deps.now()
      this.giveBackSleep(n)
      this.readAll()
      this.applyLimits(n)
      this.launch(n)
      this.readAll()
      if (!this.drawn && n - this.t0 >= RESTORE_LIMITS.drawAfterMs && this.recs.some((r) => r.state !== 'ready' && r.state !== 'kept')) this.drawn = true
      if (this.recs.every((r) => r.state === 'ready' || r.state === 'kept')) {
        this.finish()
        return
      }
      this.hooks.show(this.build(n, true))
      this.arm(n)
    } finally {
      this.working = false
    }
  }

  /** What the stores say of each tab that is not settled. */
  private readAll(): void {
    for (const r of [...this.recs]) {
      if (r.state === 'ready' || r.state === 'kept') continue
      const reading = this.deps.read(r.id)
      r.updating = reading === 'updating'
      if (r.updating) this.updatingIt(r)
      else if (reading === 'gone') this.drop(r)
      else if (reading === 'ready') this.ready(r)
      else if (reading === 'unreached') this.keep(r, KEPT_WORDS.noAnswer, 'silence')
      else if (reading === 'answered') this.answeredIt(r)
      else if (typeof reading === 'object' && reading !== null) this.keep(r, reading.asks, 'asks')
    }
  }

  private ready(r: Rec): void {
    r.state = 'ready'
    r.word = null
    const m = r.machine === null ? undefined : this.machines.get(r.machine)
    if (m && m.by === r.id) m.state = 'answered'
  }

  /** The tab's machine has answered: its other tabs go, and the tab itself, should its time run out, is not ready rather than unanswered. */
  private answeredIt(r: Rec): void {
    r.answered = true
    if (r.machine !== null && this.machines.get(r.machine)?.state !== 'answered') this.machines.set(r.machine, { state: 'answered', by: r.id })
  }

  /** Its machine's helper is being updated: a start under way is counted from now for as long as that lasts. */
  private updatingIt(r: Rec): void {
    if (r.startedAt !== null) r.startedAt = this.deps.now()
  }

  private drop(r: Rec): void {
    const i = this.recs.indexOf(r)
    if (i >= 0) this.recs.splice(i, 1)
    const m = r.machine === null ? undefined : this.machines.get(r.machine)
    if (m && m.by === r.id && m.state === 'asking') this.machines.delete(r.machine as string)
  }

  /** Keep a session: it is left as it was, with a word. `silence`: its machine did not answer; `asks`: the user is needed; `late`: its own time. */
  private keep(r: Rec, word: string, why: 'silence' | 'asks' | 'late'): void {
    r.state = 'kept'
    r.word = word
    if (r.machine === null) return
    const m = this.machines.get(r.machine)
    if (why === 'silence') {
      // The machine that was asked did not answer (or this one was begun after it answered and went quiet): the rest of its tabs are kept at once.
      if (m === undefined || m.by === r.id || m.state === 'asking') {
        this.machines.set(r.machine, { state: 'silent', by: r.id })
        for (const o of this.recs) {
          if (o.machine === r.machine && o.state === 'waiting') { o.state = 'kept'; o.word = KEPT_WORDS.noAnswer }
        }
      }
    } else if (m && m.by === r.id && m.state === 'asking') {
      // It asked the user, so no word of its machine: the next tab of it asks again.
      this.machines.delete(r.machine)
    }
  }

  private applyLimits(n: number): void {
    /** Whether a tab's own time ran out with its machine having said nothing to it. */
    const unanswered = (r: Rec): boolean => r.machine !== null && !r.answered
    for (const r of this.recs) {
      if (r.state === 'starting' && r.startedAt !== null && n - r.startedAt >= RESTORE_LIMITS.tabMs) {
        this.keep(r, unanswered(r) ? KEPT_WORDS.noAnswer : KEPT_WORDS.notReady, unanswered(r) ? 'silence' : 'late')
      }
    }
    if (n - this.t0 >= this.coverMs) {
      // At the cover's end No answer is said only of a machine that was asked and has answered nothing. Every word is read before any tab is kept:
      // keeping the tab that was asking takes its machine's mark away.
      const askedAndSilent = (r: Rec): boolean => {
        const state = r.machine === null ? undefined : this.machines.get(r.machine)?.state
        return !r.answered && (state === 'asking' || state === 'silent')
      }
      const open = this.recs
        .filter((r) => r.state === 'waiting' || r.state === 'starting')
        .map((r) => ({ r, word: askedAndSilent(r) ? KEPT_WORDS.noAnswer : KEPT_WORDS.notReady }))
      for (const { r, word } of open) this.keep(r, word, 'late')
    }
  }

  /** The tab in front, when it is one of the run's own, alone until the rule has its measure (or it has settled); then the rest in tab order, up to three under way. */
  private launch(n: number): void {
    const { deps } = this
    const front = this.recs.find((r) => r.id === this.front)
    const sized = deps.sized()
    if (front && front.state === 'starting' && !sized) {
      // A front tab that would ask the user is kept at once: its own view asks (held under the cover), the run goes on without it.
      const word = deps.wouldAsk(front.id)
      if (word) this.keep(front, word, 'asks')
    }
    const frontAlone = front !== undefined && front.state === 'starting' && !sized
    if (frontAlone) return
    const under = (): number => this.recs.filter((r) => r.state === 'starting' && !r.updating).length
    for (const r of this.recs) {
      if (r.state !== 'waiting') continue
      if (under() >= RESTORE_LIMITS.concurrency) break
      if (r.machine !== null) {
        const m = this.machines.get(r.machine)
        if (m?.state === 'silent') { r.state = 'kept'; r.word = KEPT_WORDS.noAnswer; continue }
        // It waits for the tab that asked its machine, unless that tab's helper is being updated: they are all waiting for the same update.
        if (m?.state === 'asking' && !this.recs.some((o) => o.id === m.by && o.updating)) continue
      }
      const word = deps.wouldAsk(r.id)
      if (word) { this.keep(r, word, 'asks'); continue }
      if (r.machine !== null && !this.machines.has(r.machine)) this.machines.set(r.machine, { state: 'asking', by: r.id })
      r.state = 'starting'
      r.startedAt = n
      deps.start(r.id)
    }
  }

  private build(n: number, running: boolean): RestoreView {
    const back = this.recs.filter((r) => r.state === 'ready').length
    const kept = this.recs.filter((r) => r.state === 'kept').length
    const max = RESTORE_LIMITS.namesMax
    return {
      running,
      since: this.t0,
      drawn: this.drawn,
      total: this.recs.length,
      back,
      kept,
      late: running && back === 0 && n - this.t0 >= RESTORE_LIMITS.lateAfterMs,
      chips: this.recs.slice(0, max).map((r) => ({ id: r.id, state: r.state, word: r.word })),
      more: Math.max(0, this.recs.length - max),
    }
  }

  /** The next moment something changes by the clock: a deadline of its own, never later than one tick, so that a wake is noticed. */
  private arm(n: number): void {
    let d: number = RESTORE_LIMITS.tickMs
    const at = (ms: number): void => { d = Math.min(d, ms - n) }
    if (!this.drawn) at(this.t0 + RESTORE_LIMITS.drawAfterMs)
    if (!this.recs.some((r) => r.state === 'ready')) at(this.t0 + RESTORE_LIMITS.lateAfterMs)
    at(this.t0 + this.coverMs)
    for (const r of this.recs) if (r.state === 'starting' && r.startedAt !== null) at(r.startedAt + RESTORE_LIMITS.tabMs)
    d = Math.max(1, d)
    this.lastDelay = d
    this.lastTick = n
    if (this.timer !== null) this.deps.clearTimer(this.timer)
    this.timer = this.deps.setTimer(() => { this.timer = null; this.tick() }, d)
  }

  private tick(): void {
    if (this.finished) return
    this.evaluate()
  }

  /**
   * The computer slept, or the window was held: that time was not the run's, so every limit moves by it, once. Read by every evaluation, not by the
   * timer's alone: after a wake a store's change can be heard first, and the limits it applies must not count the sleep. The timer is armed again
   * after each evaluation, so the gap is measured from the last one and never given twice.
   */
  private giveBackSleep(n: number): void {
    const late = n - this.lastTick - this.lastDelay
    if (late < RESTORE_LIMITS.wakeGapMs) return
    this.t0 += late
    for (const r of this.recs) if (r.startedAt !== null) r.startedAt += late
  }

  private finish(): void {
    if (this.finished) return
    this.finished = true
    if (this.timer !== null) this.deps.clearTimer(this.timer)
    this.timer = null
    this.unwatch?.()
    this.unwatch = null
    const view = this.build(this.deps.now(), false)
    const end: RunEnd = {
      total: this.recs.length,
      ready: view.back,
      kept: view.kept,
      keptIds: this.recs.filter((r) => r.state === 'kept').map((r) => r.id),
    }
    // A run that ended before it was drawn is never drawn: the hold after an end is for a cover that was there.
    this.hooks.show(view)
    this.hooks.ended(end)
  }
}
