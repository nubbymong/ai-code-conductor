// A recorded step as a line of times, and the playing of a feature
// (2.1.3-beta.45, GUIDE45). Times are milliseconds from the step's start, with
// the approved page's beats and lengths. A step is the view, then the pointer
// going to the part and lighting it, the press, what it does, and the rings.
// A step that rests on a press leaves what the press did to open the next one.
// Everything here is plain data in and out: usePlayer.ts runs the clock.
//
// A pack's picture of a step is a number k: its first k layers, from the last
// whole window before k (scripts/guide-walks/pack.py).
import type { WalkActKind } from '../../shared/guide/types'
import { clamp, ease, inside, mixView, pickView, sameView, wholeView, type Box, type PackView, type Size, type Stage, type View } from './view'

export interface PackLayer { i: number; x: number; y: number; w: number; h: number; plate?: number }
export interface PackAct {
  do: WalkActKind
  target?: { box: Box; name?: string }
  point?: [number, number]
  toPoint?: [number, number]
  before?: number
  over?: number
  after?: number
  frames?: { ms: number; end: number }[]
}
export interface PackShow { box: Box | null; boxBefore?: Box | null; view?: string; name?: string }
export interface PackStep { view: string[]; cut?: boolean; rest?: 'after'; acts: PackAct[]; shows?: PackShow[]; still: number }
export interface GuidePack {
  v: number
  feature: string
  theme: string
  window: Size
  views: Record<string, PackView>
  images: { name: string; bytes: number }[]
  layers: PackLayer[]
  steps: PackStep[]
}

type Point = [number, number]
export interface StepPlan {
  /** Where a step opened by a press starts: in its own view already. */
  skip: number
  /** Where the step rests, how long it is held there when the feature plays through, and its end. */
  h0: number
  end: number
  k0: number
  states: [number, number][]
  v0: View
  views: [number, number, View, View][]
  pos0: Point | null
  moves: [number, number, Point, Point, boolean][]
  hides: number[]
  presses: number[]
  rings: { t: number; box: Box; until: number | null }[]
}

const PRESSES: ReadonlySet<WalkActKind> = new Set(['press', 'right-press', 'restart'])
const VIEW_MS = 700
const VIEW_BEAT = 780
const PRESS_MS = 440
const RING_BEAT = 560
const REST_AFTER = 120

/** Which picture a step rests on (the recorder's rule, scripts/guide-walks/lib/boxes.cjs): a press on the press, and everything else on the screen after. */
export function restsOn(step: Pick<PackStep, 'rest' | 'acts'>): 'over' | 'before' | 'after' {
  const last = step.acts[step.acts.length - 1]
  if (step.rest === 'after' || !last || !PRESSES.has(last.do)) return 'after'
  return last.over !== undefined ? 'over' : 'before'
}

/** What is ringed at rest: what the step shows, or what its last act pointed at. */
export function ringsOf(step: PackStep): PackShow[] {
  if (step.shows?.length) return step.shows
  if (step.cut && restsOn(step) === 'after') return []
  const act = [...step.acts].reverse().find((a) => a.target)
  return act?.target ? [act.target] : []
}

/** How long a step is held at rest while the feature plays: by the words to read. */
export const holdOf = (title: string, says: string): number => clamp(1500 + `${title} ${says}`.length * 34, 2800, 7000)

interface Carry { k: number; pos: Point | null; view: View | null; pending: PackAct | null }

function compileStep(
  step: PackStep, words: { title: string; says: string }, from: Carry,
  views: Readonly<Record<string, PackView>>, stage: Stage, window: Size,
): { plan: StepPlan; to: Carry } {
  let view = pickView(step.view, views, stage, window) ?? wholeView(stage, window)
  const plan: StepPlan = {
    skip: 0, h0: 0, end: 0, k0: from.k, states: [], v0: view, views: [], pos0: null, moves: [], hides: [], presses: [], rings: [],
  }
  let x = 0
  if (from.view && !sameView(from.view, view)) {
    // A step that cuts to another screen goes with it, at the moment the screen changes.
    if (!step.cut) { plan.views.push([0, VIEW_MS, from.view, view]); x = VIEW_MS; plan.v0 = from.view }
    else if (from.pending) plan.v0 = from.view
  }
  plan.skip = x

  // The pointer stays from the step before only where this one points at something.
  let pos = !step.cut && step.acts.some((a) => a.point) ? from.pos : null
  plan.pos0 = pos

  const show = (t: number, k: number | undefined) => { if (k !== undefined) plan.states.push([t, k]) }
  const move = (to: Point) => {
    const start = pos ?? [clamp(to[0] + 150, 20, window.width - 20), clamp(to[1] + 120, 20, window.height - 20)] as Point
    const ms = clamp(380 + Math.hypot(to[0] - start[0], to[1] - start[1]) * 0.8, 480, 900)
    plan.moves.push([x, x + ms, start, to, pos === null])
    x += ms + 160
    pos = to
  }
  /** What an act does to the screen: its frames, then the screen after. `later`: it opens the step after its own. */
  const play = (act: PackAct, later: boolean): number => {
    const frames = act.frames ?? []
    if (frames.length === 0) {
      if (later && act.after !== undefined) x += 150
      const shown = x
      show(x, act.after)
      if (later && act.after !== undefined) x += 180
      return shown
    }
    const cap = act.do === 'type' ? 3000 : 2000
    const last = frames[frames.length - 1].ms
    const speed = last > cap ? cap / last : 1
    for (const f of frames) show(x + f.ms * speed, f.end)
    x += Math.min(last, cap) + 150
    const shown = x
    show(x, act.after)
    x += 180
    return shown
  }

  if (from.pending) {
    const shown = play(from.pending, true)
    if (step.cut && from.view && !sameView(from.view, view)) plan.views.push([shown, shown, from.view, view])
  }

  const rest = restsOn(step)
  step.acts.forEach((act, j) => {
    show(x, act.before)
    if (act.point) move(act.point)
    if (act.do !== 'drag') show(x, act.over)
    if (PRESSES.has(act.do)) {
      plan.presses.push(x)
      x += PRESS_MS
      if (rest === 'after' || j < step.acts.length - 1) play(act, false)
    } else if (act.do === 'drag') {
      // The screen follows the pointer while it moves.
      show(x, act.over)
      plan.presses.push(x)
      x += PRESS_MS
      const start = x
      if (act.toPoint) move(act.toPoint)
      const there = x
      x = start
      play(act, false)
      x = Math.max(x, there)
    } else {
      play(act, false)
    }
  })

  // A part pressed is left behind where the step rests on the screen after the press.
  const pointing = [...step.acts].reverse().find((a) => a.point)
  if (rest === 'after' && pointing && PRESSES.has(pointing.do) && pos) { plan.hides.push(x); pos = null }
  show(x, step.still)

  for (const ring of ringsOf(step)) {
    const box = (rest !== 'after' && ring.boxBefore) || ring.box
    if (!box) continue
    const next = ring.view ? pickView([ring.view], views, stage, window) : null
    if (next && !sameView(view, next)) {
      // A ring the new view would cut goes out as the view starts to move.
      for (const r of plan.rings) if (r.until === null && !inside(r.box, next, stage, 2)) r.until = x
      plan.views.push([x, x + VIEW_MS, view, next])
      x += VIEW_BEAT
      view = next
    }
    plan.rings.push({ t: x, box, until: null })
    x += RING_BEAT
  }
  plan.h0 = x + REST_AFTER
  plan.end = plan.h0 + holdOf(words.title, words.says)
  plan.states.sort((a, b) => a[0] - b[0])
  return { plan, to: { k: step.still, pos, view, pending: rest === 'after' ? null : step.acts[step.acts.length - 1] } }
}

/** The line of times of each step of a feature, each starting where the one before it ended. */
export function compileSteps(
  steps: readonly PackStep[], words: readonly { title: string; says: string }[],
  views: Readonly<Record<string, PackView>>, stage: Stage, window: Size,
): StepPlan[] {
  const first = steps[0]
  let from: Carry = { k: first?.acts.find((a) => a.before !== undefined)?.before ?? first?.still ?? 0, pos: null, view: null, pending: null }
  return steps.map((step, i) => {
    const { plan, to } = compileStep(step, words[i], from, views, stage, window)
    from = to
    return plan
  })
}

export function stateAt(plan: StepPlan, x: number): number {
  let k = plan.k0
  for (const [t, next] of plan.states) {
    if (t > x) break
    k = next
  }
  return k
}

export function viewAt(plan: StepPlan, x: number, stage: Stage): View {
  let view = plan.v0
  for (const [from, to, a, b] of plan.views) {
    if (x >= to) view = b
    else if (x >= from) return mixView(a, b, ease((x - from) / (to - from)), stage)
    else break
  }
  return view
}

/** Where the pointer is, and how strongly it shows; null where there is none. */
export function pointerAt(plan: StepPlan, x: number): [number, number, number] | null {
  let pos: Point | null = plan.pos0
  let opacity = 1
  let moved = -1
  for (const [from, to, a, b, appears] of plan.moves) {
    if (x < from) break
    const e = ease((x - from) / (to - from))
    moved = from
    pos = [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e]
    opacity = appears ? clamp((x - from) / 220, 0, 1) : 1
  }
  if (plan.hides.some((h) => h <= x && h > moved)) return null
  return pos && [pos[0], pos[1], opacity]
}

/** Whether the pointer is down, and how far the ripple of a press has spread (0: none). */
export function pressAt(plan: StepPlan, x: number): { down: boolean; ripple: number } {
  let down = false
  let ripple = 0
  for (const t of plan.presses) {
    if (x >= t && x < t + 150) down = true
    const r = (x - t) / 460
    if (r > 0 && r < 1) ripple = r
  }
  return { down, ripple }
}

export function ringsAt(plan: StepPlan, x: number): { box: Box; opacity: number }[] {
  return plan.rings
    .filter((r) => x >= r.t && (r.until === null || x < r.until))
    .map((r) => ({ box: r.box, opacity: clamp((x - r.t) / 240, 0, 1) }))
}

// --- playing ------------------------------------------------------------------

export interface PlayState {
  step: number
  t: number
  playing: boolean
  /** It goes on to the next step by itself. */
  through: boolean
  ended: boolean
}

const atRest = (plans: readonly StepPlan[], step: number): PlayState => ({ step, t: plans[step].h0, playing: false, through: false, ended: false })

/** A step opened: it plays, or with less motion it stands at rest. */
export function openStep(plans: readonly StepPlan[], step: number, { through, calm }: { through: boolean; calm: boolean }): PlayState {
  const i = clamp(step, 0, plans.length - 1)
  return calm ? atRest(plans, i) : { step: i, t: plans[i].skip, playing: true, through, ended: false }
}

/** A step chosen by hand plays once, then rests. */
export const pressStep = (plans: readonly StepPlan[], step: number, calm: boolean): PlayState => openStep(plans, step, { through: false, calm })

/** Play or pause. From rest it goes on to the next step, and from the last to the first. */
export function togglePlay(plans: readonly StepPlan[], state: PlayState, calm: boolean): PlayState {
  if (calm) return state
  if (state.playing) return { ...state, playing: false }
  let { step, t } = state
  if (t >= plans[step].h0) {
    step = step >= plans.length - 1 ? 0 : step + 1
    t = step === 0 ? plans[0].skip : 0
  }
  return { step, t, playing: true, through: true, ended: false }
}

/** `dt` milliseconds more of playing; a long frame counts as a short one. */
export function tick(plans: readonly StepPlan[], state: PlayState, dt: number, calm: boolean): PlayState {
  if (!state.playing) return state
  if (calm) return atRest(plans, state.step)
  const t = state.t + Math.min(64, dt)
  const plan = plans[state.step]
  if (!state.through && t >= plan.h0) return { ...state, t: plan.h0, playing: false }
  if (t < plan.end) return { ...state, t }
  if (state.step >= plans.length - 1) return { ...state, t: plan.end, playing: false, ended: true }
  return { ...state, step: state.step + 1, t: 0 }
}

export function playLabel(plans: readonly StepPlan[], state: PlayState): 'Play' | 'Pause' | 'Play again' {
  if (state.playing) return 'Pause'
  return state.step >= plans.length - 1 && state.t >= plans[state.step].h0 ? 'Play again' : 'Play'
}

// --- the layers of a picture ---------------------------------------------------

/** The layers picture k is drawn from: from the last whole window before it, up to it. */
export function layerRange(layers: readonly PackLayer[], k: number): [number, number] {
  let base = 0
  for (let i = 0; i < k && i < layers.length; i++) if (layers[i].plate) base = i
  return [base, k]
}

/** Every layer a step shows at any of its moments, in order. */
export function neededLayers(plan: StepPlan, layers: readonly PackLayer[]): number[] {
  const out = new Set<number>()
  for (const k of [plan.k0, ...plan.states.map((s) => s[1])]) {
    const [from, to] = layerRange(layers, k)
    for (let i = from; i < to && i < layers.length; i++) out.add(i)
  }
  return [...out].sort((a, b) => a - b)
}
