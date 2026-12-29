// The one waiting part (#823, 2.1.3-beta.42, WAIT42 PR 3). Every wait of the app is
// this: a 2 px line whose light travels, a word, a number where there is a real
// one, and the seconds when it takes long. Three forms on the one line:
//  - WaitCover: the app's mark, a 230 px line, the word and a line of steps (the
//    window while it closes or updates, the first window, a pane that waits);
//  - WaitColumn: the line across the top of an area, the word under it, the
//    number or the one action at the far end (a list, a page);
//  - WaitEdge: the line alone on the lower edge of a row or a card, with the word
//    the row already has (it needs a positioned parent).
// Nothing is drawn for the first 300 ms, except on a cover (the app was told to
// close or to update, so it says so at once) and for a state that is already
// known (not answering). After 5 s with no number to show for it the word turns
// late, "Still loading", and the seconds count beside it: time that has passed,
// never time left. With a number the line also fills to it.
//
// Motion: two loops, both in the stylesheet and both in windowMotion.ts's
// WAIT_LOOPS, the light (a transform) and the column of digits (a stepped
// transform). They run while the window is shown, focused or not, and stop only
// when it is hidden. No script runs per frame or per second: ONE timer serves
// every part on the page, for the three moments a part changes (drawn at 300 ms,
// late at 5 s, past 99 s), and none is left when the last part is gone. A paused
// animation loses the time it was paused, so on the return from a hidden spell
// the seconds are read from the clock again (onWindowShown). Under reduced motion
// the stylesheet stops the light and nothing else: words, numbers and seconds
// still change.
//
// One live region per part, an <output> (a status region by its own meaning,
// polite), holding the word alone: a change of word is announced once, the
// number and the seconds sit outside it and are never read out.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { onWindowShown } from '../../lib/windowMotion'
import { useOnChange } from '../../stores/paneOcclusionStore'
import { BrandMark } from '../BrandMark'

/** A wait shorter than this draws nothing (a cover and a known state excepted). */
export const WAIT_APPEAR_MS = 300
/** A wait with no number to show for it says it is late after this long. */
export const WAIT_LATE_MS = 5000
/** A wait that is the user's own (a sign-in in a browser, a code to type) is not late for a minute: it is theirs to finish. */
export const WAIT_LATE_USER_MS = 60_000
/** The splash, whose ordinary show is longer, turns late here. */
export const WAIT_LATE_SPLASH_MS = 8000
/** The column of digits holds two places; past this it says 99+ instead of wrapping. */
export const WAIT_SECONDS_CAP_MS = 100_000

export type WaitState = 'working' | 'late' | 'not-answering' | 'done'

export interface WaitProps {
  /** What the app is doing, one to three words. */
  word: string
  /** A real number: how many are done of how many. With none, the line only travels. */
  done?: number
  total?: number
  /** What the number counts: "sessions", "MB", "closed". */
  unit?: string
  /** The word after a long wait; by default "Still " and the word. */
  late?: string
  /** How long a wait with no number takes to turn late. */
  lateAfterMs?: number
  /** How long before it is drawn: 300 ms, and none on a cover. */
  appearAfterMs?: number
  /** Working by default; late forces the late look; not answering is whole, amber and still, with its one action; done is whole and green. */
  state?: WaitState
  /** The one action of a part that does not answer. */
  action?: { label: string; onClick: () => void }
  /** When the wait began (epoch ms), where it began before the part was drawn. */
  since?: number
  /** Count the seconds from the start, for a cover that counts (a number has no late word). */
  seconds?: boolean
  testId?: string
  className?: string
}

export interface WaitColumnProps extends WaitProps {
  /** A step of a form with everything in its middle: the cover's 230 px line and the word centred under it, at the size of the form's text. */
  centred?: boolean
  /** Who is told the late word. `reader`: the word on screen is the first half of what the form says under it, so it stays as it is. */
  lateOn?: 'word' | 'reader'
}

export interface WaitEdgeProps extends WaitProps {
  /** The row has its own word on screen: keep this one for a reader only. */
  showWord?: boolean
  /** The row says what it does in its own words, for the eye and for a reader (a button that
   *  changes to its busy word): draw the line alone, and no word at all. */
  lineOnly?: boolean
}

/** What a cover may say besides its word: which line turns late, and a plain fact beside the number. */
export interface CoverExtras {
  /** Which line of a cover turns late after 5 s with no number to show for it: the word (the default, "Still loading"), the line of steps
   *  (the word stays, as a close or an update names itself once and says its steps under it), or none (a step that is moving by its own count). */
  lateOn?: 'word' | 'step' | 'never'
  /** The line of steps' word after a long wait, where `lateOn` is `step`: "Still opening Setup". */
  lateStep?: string
  /** A plain fact beside the number in the line of steps ("2 kept", "12 MB"): not a count the line fills to, and a cover that has one is not late. */
  note?: string
  /** A later step of a cover that is already on screen: it is a part of its own (its light and its seconds start again) but it does not fade in again. */
  settled?: boolean
}

export interface WaitCoverProps extends WaitProps, CoverExtras {
  /** The line of steps under the word: "Saving sessions", "Downloading". */
  step?: string
  /** A version pill beside the word. */
  version?: string
}

// ── The one timer ───────────────────────────────────────────────────────────
//
// Each mounted part registers the moments it changes at; one setTimeout serves
// the nearest of them all. Re-armed from what is registered, never per part.

interface Deadline { at: number; run: (now: number) => void }
const deadlines = new Set<Deadline>()
let timer: ReturnType<typeof setTimeout> | null = null
let armedFor = Infinity
let firing = false

function arm(): void {
  if (firing) return
  let next = Infinity
  for (const d of deadlines) if (d.at < next) next = d.at
  if (next === Infinity) {
    if (timer !== null) clearTimeout(timer)
    timer = null
    armedFor = Infinity
    return
  }
  if (timer !== null && armedFor === next) return
  if (timer !== null) clearTimeout(timer)
  armedFor = next
  timer = setTimeout(fire, Math.max(0, next - Date.now()))
}

function fire(): void {
  timer = null
  armedFor = Infinity
  firing = true
  try {
    const now = Date.now()
    for (const d of [...deadlines]) {
      if (d.at > now) continue
      deadlines.delete(d)
      d.run(now)
    }
  } finally {
    firing = false
    arm()
  }
}

/** Registers one moment; answers the call that takes it back. */
function schedule(at: number, run: (now: number) => void): () => void {
  const d: Deadline = { at, run }
  deadlines.add(d)
  arm()
  return () => {
    deadlines.delete(d)
    arm()
  }
}

/** How many moments the mounted parts have registered with the one timer. For a test's reading only: a page that is torn down while one is left
 *  has the timer fire into it. A test file that ends with a moment still registered fails on it (tests/helpers/waiting-guard.ts). */
export function waitDeadlinesLeft(): number {
  return deadlines.size
}

// ── What a part shows, from its props and the clock ─────────────────────────

/** "2 of 3 closed", "339 of 1,380 sessions"; null where there is no real number. */
export function waitNumber(done: number | undefined, total: number | undefined, unit: string | undefined): string | null {
  if (total === undefined || !(total > 0)) return null
  const shown = Math.min(Math.max(done ?? 0, 0), total)
  const fmt = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: Number.isInteger(n) ? 0 : 1 })
  return `${fmt(shown)} of ${fmt(total)}${unit ? ` ${unit}` : ''}`
}

/** How full the line is: the number's share, whole for a state that is over. */
function fillOf(done: number | undefined, total: number | undefined, state: WaitState): number {
  if (state === 'not-answering' || state === 'done') return 1
  if (total === undefined || !(total > 0)) return 0
  return Math.min(Math.max((done ?? 0) / total, 0), 1)
}

/** "Still loading" for "Loading"; a word that starts with an acronym keeps its capitals. */
function lateWordOf(word: string): string {
  const keep = /^[A-Z]{2}/.test(word)
  return `Still ${keep ? word : word.charAt(0).toLowerCase() + word.slice(1)}`
}

interface Clock { shown: boolean; late: boolean; over: boolean; since: number; epoch: number }

/** The three moments of a part: drawn, late, past the digits. Registered with the one timer. */
function useWaitClock(opts: { appearMs: number; lateMs: number; lateWanted: boolean; secondsWanted: boolean; forceLate: boolean; startedAt?: number }): Clock {
  const { appearMs, lateMs, lateWanted, secondsWanted, forceLate } = opts
  const began = useRef<number | null>(null)
  if (began.current === null) began.current = opts.startedAt ?? Date.now()
  const t0 = began.current
  const [clock, setClock] = useState<Clock>(() => ({
    shown: appearMs <= 0,
    late: forceLate,
    over: false,
    since: (Date.now() - t0) / 1000,
    epoch: 0,
  }))

  // The wait's own time is read in the timer's callbacks, never in a render: a render that lands after the moment would read a later time.
  useEffect(() => {
    const undo: Array<() => void> = []
    const at = (ms: number, change: (now: number) => Partial<Clock>): void => {
      const when = t0 + ms
      const apply = (now: number): void => setClock((c) => ({ ...c, ...change(now) }))
      if (when <= Date.now()) apply(Date.now())
      else undo.push(schedule(when, apply))
    }
    if (appearMs > 0) at(appearMs, () => ({ shown: true }))
    if (lateWanted) at(lateMs, (now) => ({ late: true, since: (now - t0) / 1000 }))
    if (secondsWanted) at(WAIT_SECONDS_CAP_MS, () => ({ over: true }))
    // A paused animation lost the time it was paused: read the seconds from the clock again.
    undo.push(onWindowShown(() => {
      // Only a part whose seconds are on screen: a late one, or one that counts from the start.
      setClock((c) => (c.late || (secondsWanted && !lateWanted) ? { ...c, since: (Date.now() - t0) / 1000, epoch: c.epoch + 1 } : c))
    }))
    return () => { for (const off of undo) off() }
  }, [appearMs, lateMs, lateWanted, secondsWanted, t0])

  return clock
}

// ── The pieces ──────────────────────────────────────────────────────────────

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const asVars = (vars: Record<string, string>): CSSProperties => vars as unknown as CSSProperties

function Line({ edge, f }: { edge?: boolean; f: number }) {
  return (
    <span className={`wt-line${edge ? ' wt-edge' : ''}`} aria-hidden="true">
      <span className="wt-fill" style={asVars({ '--wt-f': String(f) })} />
      <span className="wt-light" />
    </span>
  )
}

/** The seconds that have passed: a column of digits a stepped animation moves, started
 *  at the time already passed by a negative delay in `--wt-since`, set once. Hidden from a reader. */
function Seconds({ since, over }: { since: number; over: boolean }) {
  if (over) return <span className="wt-n wt-sec" aria-hidden="true">99+ s</span>
  return (
    <span className="wt-n wt-sec" aria-hidden="true" style={asVars({ '--wt-since': String(since) })}>
      <span className="wt-d wt-d10"><i>{DIGITS.map((d) => <b key={d}>{d}</b>)}</i></span>
      <span className="wt-d"><i>{DIGITS.map((d) => <b key={d}>{d}</b>)}</i></span>
      <span className="wt-u">s</span>
    </span>
  )
}

function Action({ action }: { action: { label: string; onClick: () => void } }) {
  return <button type="button" className="wt-act" data-testid="wait-action" onClick={action.onClick}>{action.label}</button>
}

type Form = 'column' | 'edge' | 'cover'

interface Shown {
  form: Form
  dataS: 'work' | 'late' | 'stuck' | 'done'
  /** Whether the cover's line of steps (and not its word) is the late one. */
  stepLate: boolean
  /** What the live region holds: the word, empty in the commit that draws the part. */
  read: string
  number: string | null
  f: number
  clock: Clock
  secondsOn: boolean
  shown: boolean
}

/** What every form reads of its props: the clock, the word, the number. */
function useWait(form: Form, p: WaitProps & CoverExtras): Shown {
  const state = p.state ?? 'working'
  const known = state === 'not-answering' || state === 'done'
  const number = known && p.total === undefined ? null : waitNumber(p.done, p.total, p.unit)
  // Which line may turn late: the word by default; the line of steps (a close or an update says its name once and its steps under it);
  // or none (a step with a count or a fact of its own is moving, and says so).
  const lateOn = p.lateOn ?? 'word'
  const fact = number !== null || p.note !== undefined
  const lateWanted = !known && state !== 'late' && !fact && lateOn !== 'never'
  const secondsWanted = !known && (lateWanted || state === 'late' || p.seconds === true)
  const appearMs = known ? 0 : Math.max(p.appearAfterMs ?? (form === 'cover' ? 0 : WAIT_APPEAR_MS), 0)
  const clock = useWaitClock({
    appearMs,
    lateMs: p.lateAfterMs ?? WAIT_LATE_MS,
    lateWanted,
    secondsWanted,
    forceLate: state === 'late',
    startedAt: p.since,
  })
  // Late only while there is no number to show: a count that arrives after the late point ends it
  // (the word, the seconds and the count never stand together).
  const isLate = !known && (state === 'late' || (clock.late && !fact && lateOn !== 'never'))
  const word = isLate && lateOn !== 'step' ? (p.late ?? lateWordOf(p.word)) : p.word
  // A live region that is created holding its word is no change of anything, and a reader that announces only what changes in a
  // region that already exists would never say the first word: the region is drawn empty and the word put in on the next commit.
  const [said, setSaid] = useState(false)
  const drawn = known || clock.shown
  useOnChange(() => { if (drawn) setSaid(true) }, [drawn])
  return {
    form,
    dataS: state === 'not-answering' ? 'stuck' : state === 'done' ? 'done' : isLate ? 'late' : 'work',
    stepLate: isLate && lateOn === 'step',
    read: said ? word : '',
    number,
    f: fillOf(p.done, p.total, state),
    clock,
    secondsOn: !known && (isLate || p.seconds === true),
    shown: known || clock.shown,
  }
}

interface RootProps {
  className: string
  'data-wait-form': Form
  'data-s': Shown['dataS']
  'data-num': string | undefined
  'data-testid': string | undefined
}
const rootProps = (s: Shown, p: WaitProps, own: string): RootProps => ({
  className: `wt wt--${own}${p.className ? ` ${p.className}` : ''}`,
  'data-wait-form': s.form,
  'data-s': s.dataS,
  'data-num': s.number !== null ? '' : undefined,
  'data-testid': p.testId,
})

/** A list or a page: the line across the top of the area, the word under it, the number or the action at the far end. */
export function WaitColumn(props: WaitColumnProps): ReactNode {
  const steady = props.lateOn === 'reader'
  const s = useWait('column', { ...props, lateOn: 'word' })
  return (
    <div {...rootProps(s, props, props.centred === true ? 'col wt--mid' : 'col')}>
      {s.shown && (
        <>
          <Line f={s.f} />
          <span className="wt-text">
            {steady && <span className="wt-w" aria-hidden="true">{props.word}</span>}
            <output className={steady ? 'sr-only' : 'wt-w'}>{s.read}</output>
            {s.secondsOn && !steady && <Seconds key={s.clock.epoch} since={s.clock.since} over={s.clock.over} />}
            {s.number !== null && <span className="wt-n" data-wait-number="">{s.number}</span>}
            {props.action && <Action action={props.action} />}
          </span>
        </>
      )}
    </div>
  )
}

/** A row or a card: the line alone on its lower edge, with the word the row already has. The parent is positioned. */
export function WaitEdge(props: WaitEdgeProps): ReactNode {
  const s = useWait('edge', props)
  return (
    <span {...rootProps(s, props, 'edge')}>
      {s.shown && (
        <>
          {props.lineOnly !== true && <output className={props.showWord === false ? 'sr-only' : 'wt-w wt-w--quiet'}>{s.read}</output>}
          {s.secondsOn && props.showWord !== false && props.lineOnly !== true && <Seconds key={s.clock.epoch} since={s.clock.since} over={s.clock.over} />}
          <Line edge f={s.f} />
        </>
      )}
    </span>
  )
}

/** The window, or a pane, while it works: the app's mark, a 230 px line, the word, a line of steps and numbers. There at once. */
export function WaitCover(props: WaitCoverProps): ReactNode {
  const s = useWait('cover', props)
  const seconds = s.secondsOn ? <Seconds key={s.clock.epoch} since={s.clock.since} over={s.clock.over} /> : null
  const sub = props.step !== undefined || s.number !== null || props.note !== undefined
  const step = s.stepLate && props.lateStep !== undefined ? props.lateStep : props.step
  return (
    <div {...rootProps(s, props.settled === true ? { ...props, className: `${props.className ?? ''} wt--again`.trim() } : props, 'block')}>
      {s.shown && (
        <>
          {/* Two marks: the app's own colours, made for dark, and the same mark drawn from the theme, for a light cover. */}
          <BrandMark className="wt-mark wt-mark--dark" />
          <BrandMark themed className="wt-mark wt-mark--themed" />
          <Line f={s.f} />
          <span className="wt-text">
            <output className="wt-w">{s.read}</output>
            {props.version && <span className="wt-ver">{props.version}</span>}
            {!sub && seconds}
            {props.action && <Action action={props.action} />}
          </span>
          {sub && (
            <span className="wt-sub">
              {step !== undefined && <span>{step}</span>}
              {s.number !== null && <span className="wt-n" data-wait-number="">{s.number}</span>}
              {props.note !== undefined && <span className="wt-n" data-wait-note="">{props.note}</span>}
              {seconds}
            </span>
          )}
        </>
      )}
    </div>
  )
}
