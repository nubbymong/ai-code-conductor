// Where the Feature Guide's stage looks at a recorded window (2.1.3-beta.45,
// GUIDE45): the approved page's rule, the same one the recorder holds every
// step to (scripts/guide-walks/lib/boxes.cjs). Boxes are [x, y, w, h] in the
// pixels of the recorded window; a view is a size and where the window's top
// left corner stands in the stage.

export type Box = [number, number, number, number]
export interface Size { width: number; height: number }
export interface Stage { w: number; h: number }
/** A named part of the window, as a pack carries it. No box: it was not on screen. */
export interface PackView { b?: Box; max?: number; min?: number; pad?: number }
export interface View { s: number; tx: number; ty: number; name: string }

/** The largest and smallest size, of the real one, a view takes where it says none. */
export const SCALE = { least: 0.6, most: 1.25 } as const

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
