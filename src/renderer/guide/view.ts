// Where the Feature Guide's stage looks at a recorded window (2.1.3-beta.45,
// GUIDE45): the approved page's rule, the same one the recorder holds every
// step to (scripts/guide-walks/lib/boxes.cjs). Boxes are [x, y, w, h] in the
// pixels of the recorded window; a view is a size and where the window's top
// left corner stands in the stage. A step's view is picked from the names it
// gives, then moved where it would cut what the step points at (stepViews).
import type { WalkActKind } from '../../shared/guide/types'

export type Box = [number, number, number, number]
export interface Size { width: number; height: number }
export interface Stage { w: number; h: number }
/** A named part of the window, as a pack carries it. No box: it was not on screen. */
export interface PackView { b?: Box; max?: number; min?: number; pad?: number }
export interface View { s: number; tx: number; ty: number; name: string }

/** The largest and smallest size, of the real one, a view takes where it says none. */
export const SCALE = { least: 0.6, most: 1.25 } as const
/** The smallest size a view is brought down to, so that what a step points at is in it. */
export const HELD_LEAST = 0.5
/** The room kept round what a view holds, where the view says none. */
const EDGE = 8

/** A part a step rings: where it stands after the step's acts, where it stood before them, and a view of its own. */
export interface Shown { box?: Box | null; boxBefore?: Box | null; view?: string; name?: string }
/** A recorded step, as far as what it points at goes (a pack's, or the recorder's). */
export interface Pointing<T extends Shown = Shown> {
  view: readonly string[]
  cut?: boolean
  rest?: 'after'
  acts: readonly { do: WalkActKind; over?: unknown; target?: T }[]
  shows?: readonly T[]
  lists?: readonly { box: Box }[]
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
export const ease = (x: number): number => {
  const t = clamp(x, 0, 1)
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/** A window smaller than the stage stands in its middle; a larger one keeps the stage covered. */
function place(size: number, stage: number, want: number): number {
  return size <= stage ? (stage - size) / 2 : clamp(want, stage - size, 0)
}

function at(s: number, cx: number, cy: number, stage: Stage, window: Size, name: string): View {
  return { s, tx: place(window.width * s, stage.w, stage.w / 2 - cx * s), ty: place(window.height * s, stage.h, stage.h / 2 - cy * s), name }
}

/** The first of the named views that fits at a readable size, or null where none of them has a box. */
export function pickView(names: readonly string[], views: Readonly<Record<string, PackView>>, stage: Stage, window: Size): View | null {
  let view: (PackView & { b: Box }) | null = null
  let name = ''
  let s = 0
  for (const n of names) {
    const v = views[n]
    if (!v?.b) continue
    view = v as PackView & { b: Box }
    name = n
    const pad = v.pad ?? 8
    s = Math.min((stage.w - 2 * pad) / view.b[2], (stage.h - 2 * pad) / view.b[3])
    if (s >= (v.min ?? SCALE.least)) break
  }
  if (!view) return null
  s = clamp(s, Math.min(SCALE.least, view.min ?? SCALE.least), view.max ?? SCALE.most)
  return at(s, view.b[0] + view.b[2] / 2, view.b[1] + view.b[3] / 2, stage, window, name)
}

/** The whole window, for a step none of whose views was on screen. */
export function wholeView(stage: Stage, window: Size): View {
  return at(Math.min(stage.w / window.width, stage.h / window.height), window.width / 2, window.height / 2, stage, window, 'window')
}

export const sameView = (a: View, b: View): boolean =>
  Math.abs(a.s - b.s) < 0.002 && Math.abs(a.tx - b.tx) < 0.6 && Math.abs(a.ty - b.ty) < 0.6

/** Between two views: the size by its logarithm, and the middle of what is seen along a straight line. */
export function mixView(a: View, b: View, x: number, stage: Stage): View {
  if (x <= 0) return a
  if (x >= 1) return b
  const s = Math.exp(Math.log(a.s) + (Math.log(b.s) - Math.log(a.s)) * x)
  const middle = (v: View) => [(stage.w / 2 - v.tx) / v.s, (stage.h / 2 - v.ty) / v.s]
  const [ax, ay] = middle(a)
  const [bx, by] = middle(b)
  return { s, tx: stage.w / 2 - (ax + (bx - ax) * x) * s, ty: stage.h / 2 - (ay + (by - ay) * x) * s, name: b.name }
}

/** Whether a box stands wholly inside the stage under a view, `room` pixels from its edges (negative: may pass them by that). */
export function inside(box: Box, view: View, stage: Stage, room = -1): boolean {
  const x = view.tx + box[0] * view.s
  const y = view.ty + box[1] * view.s
  return x >= room && y >= room && x + box[2] * view.s <= stage.w - room && y + box[3] * view.s <= stage.h - room
}

const PRESSES: ReadonlySet<WalkActKind> = new Set(['press', 'right-press', 'restart'])

/** Which picture a step rests on (the recorder's rule, scripts/guide-walks/lib/boxes.cjs): a press on the press, and everything else on the screen after. */
export function restsOn(step: Pick<Pointing, 'rest' | 'acts'>): 'over' | 'before' | 'after' {
  const last = step.acts[step.acts.length - 1]
  if (step.rest === 'after' || !last || !PRESSES.has(last.do)) return 'after'
  return last.over !== undefined ? 'over' : 'before'
}

/** What is ringed at rest: what the step shows, or what its last act pointed at. */
export function ringsOf<T extends Shown>(step: Pick<Pointing<T>, 'cut' | 'rest' | 'acts' | 'shows'>): T[] {
  if (step.shows?.length) return [...step.shows]
  if (step.cut && restsOn(step) === 'after') return []
  const act = [...step.acts].reverse().find((a) => a.target)
  return act?.target ? [act.target] : []
}

/** One side of a view moved by the least that brings in the stretch from `from`,
 *  `long` of the window, `whole` long; `at` is where that side stands with the
 *  same middle seen at size `s`. A stretch longer than the stage shows its start. */
function along(at: number, from: number, long: number, whole: number, s: number, stage: number, edge: number): number {
  const start = at + from * s
  if (start >= -1 && start + long * s <= stage + 1) return place(whole * s, stage, at)
  const first = edge - from * s
  const last = stage - edge - (from + long) * s
  return place(whole * s, stage, first > last ? first : clamp(at, first, last))
}

/** The view moved by the least that holds every box: where they are longer than
 *  the stage at its size the size goes down until they fit, never under
 *  HELD_LEAST; under that their upper left part is shown. Where all are inside
 *  already it is the view itself. */
function holding(view: View, boxes: readonly Box[], edge: number, stage: Stage, window: Size): View {
  if (boxes.every((b) => inside(b, view, stage))) return view
  const x = Math.min(...boxes.map((b) => b[0]))
  const y = Math.min(...boxes.map((b) => b[1]))
  const w = Math.max(...boxes.map((b) => b[0] + b[2])) - x
  const h = Math.max(...boxes.map((b) => b[1] + b[3])) - y
  const fit = Math.min((stage.w - 2 * edge) / w, (stage.h - 2 * edge) / h)
  const s = fit < view.s ? Math.max(fit, Math.min(view.s, HELD_LEAST)) : view.s
  const at = (t: number, long: number) => (s === view.s ? t : long / 2 - ((long / 2 - t) / view.s) * s)
  return { s, tx: along(at(view.tx, stage.w), x, w, window.width, s, stage.w, edge), ty: along(at(view.ty, stage.h), y, h, window.height, s, stage.h, edge), name: view.name }
}

/** The views a step is looked at through, on a stage of this size: the one its
 *  names pick, and for each ring the one it is seen through (a ring with a view
 *  of its own goes there, and those after it stay). Each is moved so that what
 *  the step points at through it is wholly inside: its rings as they stand in
 *  the picture at rest, an open list, and each part the pointer goes to (not
 *  where the step cuts to another screen or rests on the screen after). */
export function stepViews<T extends Shown>(step: Pointing<T>, views: Readonly<Record<string, PackView>>, stage: Stage, window: Size): { view: View; ofRing: View[] } {
  const picked = pickView(step.view, views, stage, window) ?? wholeView(stage, window)
  const rest = restsOn(step)
  const holds = new Map<string, { view: View; boxes: Box[] }>([[picked.name, { view: picked, boxes: [] }]])
  const first = holds.get(picked.name)!.boxes
  for (const list of step.lists ?? []) first.push(list.box)
  if (!step.cut && step.rest !== 'after') for (const act of step.acts) if (act.target?.box) first.push(act.target.box)
  let through = picked.name
  const seen = ringsOf(step).map((ring) => {
    const own = ring.view ? pickView([ring.view], views, stage, window) : null
    if (own) {
      through = own.name
      if (!holds.has(through)) holds.set(through, { view: own, boxes: [] })
    }
    const box = (rest !== 'after' && ring.boxBefore) || ring.box
    if (box) holds.get(through)!.boxes.push(box)
    return through
  })
  const done = new Map([...holds].map(([name, h]) => [name, holding(h.view, h.boxes, views[name]?.pad ?? EDGE, stage, window)]))
  return { view: done.get(picked.name)!, ofRing: seen.map((name) => done.get(name)!) }
}
