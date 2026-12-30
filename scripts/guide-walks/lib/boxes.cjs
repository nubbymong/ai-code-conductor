// The view rules of a recorded step, on the boxes the recorder writes: how the
// approved page's stage looks at the window, where its pointer stands, and what
// makes a step one that cannot be shown. The recorder runs these on every
// walk, and a fault stops the walk by the step's name. Boxes are [x, y, w, h]
// in the CSS pixels of the recorded window.
'use strict'

const WINDOW = { width: 1500, height: 940 }
/** The stage of the guide's page in a window of that size, inside its border. */
const STAGE = { w: 930, h: 618 }
/** And in the smallest window the app takes, 1280 by 720 (src/main/splash-plan.ts). */
const STAGE_SMALL = { w: 738, h: 420 }
const SCALE = { least: 0.6, most: 1.25 }
/** The smallest size the page brings a view down to, so that what a step points at is in it (guide/view.ts). */
const HELD_LEAST = 0.5
/** The room kept round what a view holds, where the view says none. */
const EDGE = 8
/** A picture at rest where more than this share of the stage is one colour is nearly empty. */
const FLAT_MOST = 0.85
/** The most room, in the app's pixels, between a part of one ring and the next:
 *  more than stands between two neighbours of a strip or a form, less than
 *  between two areas of the window. */
const RING_GAP = 64

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

/** The first of a step's views that fits at a readable size, as the page takes
 *  it (its largest size 1.25 unless the view says less), or null. */
function pickView(names, views, stage = STAGE) {
  let view = null
  let s = 0
  let name = ''
  for (const n of names) {
    const v = views[n]
    if (!v || !v.b) continue
    view = v
    name = n
    const p = v.pad ?? 8
    s = Math.min((stage.w - 2 * p) / v.b[2], (stage.h - 2 * p) / v.b[3])
    if (s >= (v.min ?? SCALE.least)) break
  }
  if (!view) return null
  s = clamp(s, Math.min(SCALE.least, view.min ?? SCALE.least), view.max ?? SCALE.most)
  const w = WINDOW.width * s
  const h = WINDOW.height * s
  const tx = stage.w / 2 - (view.b[0] + view.b[2] / 2) * s
  const ty = stage.h / 2 - (view.b[1] + view.b[3] / 2) * s
  return { s, tx: w <= stage.w ? (stage.w - w) / 2 : clamp(tx, stage.w - w, 0), ty: h <= stage.h ? (stage.h - h) / 2 : clamp(ty, stage.h - h, 0), name }
}

/** Whether a box stands wholly inside the stage under a view (a pixel's slack). */
function inside(box, view, stage = STAGE) {
  const x = view.tx + box[0] * view.s
  const y = view.ty + box[1] * view.s
  return x >= -1 && y >= -1 && x + box[2] * view.s <= stage.w + 1 && y + box[3] * view.s <= stage.h + 1
}

/** A view's place on one side of the stage: a window shorter than it stands in its middle, a longer one covers it. */
const place = (size, stage, want) => (size <= stage ? (stage - size) / 2 : clamp(want, stage - size, 0))

/** One side of a view moved by the least that brings a stretch of the window in (guide/view.ts, the same). */
function along(at, from, long, whole, s, stage, edge) {
  const start = at + from * s
  if (start >= -1 && start + long * s <= stage + 1) return place(whole * s, stage, at)
  const first = edge - from * s
  const last = stage - edge - (from + long) * s
  return place(whole * s, stage, first > last ? first : clamp(at, first, last))
}

/** The view moved by the least that holds every box, as the page moves it (guide/view.ts, the same). */
function holding(view, boxes, edge, stage) {
  if (boxes.every((b) => inside(b, view, stage))) return view
  const x = Math.min(...boxes.map((b) => b[0]))
  const y = Math.min(...boxes.map((b) => b[1]))
  const w = Math.max(...boxes.map((b) => b[0] + b[2])) - x
  const h = Math.max(...boxes.map((b) => b[1] + b[3])) - y
  const fit = Math.min((stage.w - 2 * edge) / w, (stage.h - 2 * edge) / h)
  const s = fit < view.s ? Math.max(fit, Math.min(view.s, HELD_LEAST)) : view.s
  const at = (t, long) => (s === view.s ? t : long / 2 - ((long / 2 - t) / view.s) * s)
  return { s, tx: along(at(view.tx, stage.w), x, w, WINDOW.width, s, stage.w, edge), ty: along(at(view.ty, stage.h), y, h, WINDOW.height, s, stage.h, edge), name: view.name }
}

/** The views the page looks at a step through on a stage of this size (guide/view.ts stepViews, the same): the one its
 *  names pick and, for each ring, the one it is seen through, each moved to hold what the step points at through it.
 *  Null where none of the step's views was on the screen. */
function stepViews(step, views, stage = STAGE) {
  const picked = pickView(step.view, views, stage)
  if (!picked) return null
  const rest = restsOn(step)
  const holds = new Map([[picked.name, { view: picked, boxes: [] }]])
  const first = holds.get(picked.name).boxes
  for (const list of step.lists || []) first.push(list.box)
  if (!step.cut && step.rest !== 'after') for (const act of step.acts) if (act.target && act.target.box) first.push(act.target.box)
  let through = picked.name
  const seen = ringsOf(step).map((ring) => {
    const own = ring.view ? pickView([ring.view], views, stage) : null
    if (own) {
      through = own.name
      if (!holds.has(through)) holds.set(through, { view: own, boxes: [] })
    }
    const box = (rest !== 'after' && ring.boxBefore) || ring.box
    if (box) holds.get(through).boxes.push(box)
    return through
  })
  const done = new Map([...holds].map(([name, h]) => [name, holding(h.view, h.boxes, (views[name] && views[name].pad) ?? EDGE, stage)]))
  return { view: done.get(picked.name), ofRing: seen.map((name) => done.get(name)) }
}

/** Where the page's pointer stands at a part: never on the words or the mark it points at. */
function aim([x, y, w, h], how) {
  const at = {
    at: [x, y],
    by: [x + w - 2, y + h - 1],
    under: [x + w / 2, y + h + 2],
    in: [x + Math.min(w * 0.55, 260), y + h * 0.62],
    type: [x + w * 0.8, y + h * 0.65],
  }[how] || [x + w / 2 + Math.min(w * 0.22, 16), y + h / 2 + Math.min(h * 0.18, 5)]
  return at.map((v) => Math.round(v * 10) / 10)
}

const PRESSES = ['press', 'right-press', 'restart']
/** Which picture a step rests on: a press on the press (`over`; the part before
 *  it where there is no picture of the pointer on it), and everything else on
 *  the screen as it stands (`after`). */
function restsOn(step) {
  const last = step.acts[step.acts.length - 1]
  if (step.rest === 'after' || !last || !PRESSES.includes(last.do)) return 'after'
  return last.over ? 'over' : 'before'
}
/** The file of that picture. */
function restPicture(step) {
  const picture = restsOn(step)
  if (picture === 'after') return step.after
  return step.acts[step.acts.length - 1][picture]
}

/** The one box round several, or none for none. */
function unionOf(list) {
  if (!list.length) return null
  const x = Math.min(...list.map((b) => b.x))
  const y = Math.min(...list.map((b) => b.y))
  return { x, y, width: Math.max(...list.map((b) => b.x + b.width)) - x, height: Math.max(...list.map((b) => b.y + b.height)) - y }
}

/** One ring over several parts: their common frame, in the picture only where
 *  every one of them is. It is called by the first. */
function together(parts) {
  const frame = (list) => {
    if (list.some((b) => !b)) return null
    const u = unionOf(list.map(([x, y, width, height]) => ({ x, y, width, height })))
    return [u.x, u.y, u.width, u.height].map((v) => Math.round(v * 10) / 10)
  }
  const [{ boxBefore, ...first }] = parts
  const held = parts.every((p) => p.in.includes('before') && p.in.includes('after'))
  return {
    ...first,
    box: frame(parts.map((p) => p.box)),
    ...(held ? { boxBefore: frame(parts.map((p) => p.boxBefore)) } : {}),
    in: first.in.filter((at) => parts.every((p) => p.in.includes(at))),
    parts,
  }
}

/** The boxes that no chain of neighbours, at most `most` apart, joins to the first. */
function cutOff(list, most) {
  const gap = ([ax, ay, aw, ah], [bx, by, bw, bh]) => Math.max(0, bx - (ax + aw), ax - (bx + bw), by - (ay + ah), ay - (by + bh))
  const joined = list.slice(0, 1)
  let left = list.slice(1)
  for (let i = 0; i < joined.length; i++) {
    joined.push(...left.filter((b) => gap(joined[i], b) <= most))
    left = left.filter((b) => !joined.includes(b))
  }
  return left
}

/** What is ringed at rest, each with the view it is seen through. */
function ringsOf(step) {
  if (step.shows && step.shows.length) return step.shows
  // A step that cuts to another screen and rests on it rings only what it
  // names: the part pressed is not in that picture.
  if (step.cut && restsOn(step) === 'after') return []
  const act = [...step.acts].reverse().find((a) => a.target)
  return act ? [act.target] : []
}

/** What is wrong with a recorded step, or nothing. `held`: judged as the page holds it on a smaller stage (each view
 *  moved to what the step points at, down to half the real size), not by the view as it is picked. A view that is picked
 *  smaller than that there (one that may show the whole window) stands at its own size. */
function faultsOf(step, views, stage = STAGE, { held = false } = {}) {
  const moved = held ? stepViews(step, views, stage) : null
  const view = held ? moved && moved.view : pickView(step.view, views, stage)
  if (!view) return [`no part of its views (${step.view.join(', ')}) was on the screen`]
  const least = held ? HELD_LEAST : SCALE.least
  // A part longer than the stage even at half the real size cannot be held whole: the rule shows its upper left.
  const seen = (box, v) => {
    if (inside(box, v, stage)) return true
    const edge = (views[v.name] && views[v.name].pad) ?? EDGE
    const longer = box[2] * HELD_LEAST > stage.w - 2 * edge || box[3] * HELD_LEAST > stage.h - 2 * edge
    return held && longer && inside([box[0], box[1], 1, 1], v, stage)
  }
  const faults = []
  const used = new Map([[view.name, view]])
  const picture = restsOn(step)
  const at = picture === 'after' ? 'after' : 'before'
  const boxAt = (t) => (picture !== 'after' && t.boxBefore) || t.box
  for (const [i, t] of ringsOf(step).entries()) {
    const named = `"${t.name}"`
    const gone = (t.parts || [t]).filter((p) => p.in && !p.in.includes(at))
    if (gone.length) { faults.push(...gone.map((p) => `"${p.name}" is not in the picture at rest`)); continue }
    // The parts of one ring stand side by side or one under another.
    if (t.parts && t.parts.every(boxAt)) {
      const far = cutOff(t.parts.map(boxAt), RING_GAP)
      for (const p of t.parts) if (far.includes(boxAt(p))) faults.push(`"${p.name}" is more than ${RING_GAP} px from the rest of its ring`)
    }
    if (t.view && !pickView([t.view], views, stage)) { faults.push(`${named}: its view ${t.view} was not on the screen`); continue }
    const through = held ? moved.ofRing[i] : t.view ? pickView([t.view], views, stage) : view
    used.set(through.name, through)
    const box = boxAt(t)
    if (!box) faults.push(`${named} has no box`)
    else if (!seen(box, through)) faults.push(`${named} is not wholly inside the picture`)
  }
  // A list that is open in the picture at rest is never cut by its edge.
  for (const list of step.lists || []) {
    if (!seen(list.box, view)) faults.push(`the open list "${list.name}" is not wholly inside the picture`)
  }
  for (const [name, v] of used) {
    const picked = held && pickView([name], views, stage)
    const floor = picked ? Math.min(least, picked.s) : least
    if (v.s < floor - 0.001 || v.s > SCALE.most + 0.001) faults.push(`the view ${name} is at size ${v.s.toFixed(2)}, not between ${least} and ${SCALE.most}`)
  }
  // The pointer goes to each part pressed: it is in view, but where the step
  // cuts to another screen, or rests on the screen after.
  if (!step.cut && step.rest !== 'after') {
    for (const act of step.acts) {
      if (act.target && act.target.box && !seen(act.target.box, view)) faults.push(`"${act.target.name}", pressed at step ${step.n}, is not wholly inside the picture`)
    }
  }
  return faults
}

/** A step judged at both stages: the large one by the view as it is picked, so that a walk says where to look, and
 *  the small one as the page holds it. */
function faultsAt(step, views) {
  return [...faultsOf(step, views, STAGE), ...faultsOf(step, views, STAGE_SMALL, { held: true }).map((f) => `at the small stage: ${f}`)]
}

/** The share of RGBA bytes that are the most common colour, within the small
 *  noise a picture's coding leaves. */
function oneColourShare(rgba) {
  const count = new Map()
  const n = rgba.length / 4
  const keyOf = (i) => ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3)
  for (let i = 0; i < rgba.length; i += 4) count.set(keyOf(i), (count.get(keyOf(i)) || 0) + 1)
  let top = 0
  let most = 0
  for (const [key, c] of count) if (c > most) { most = c; top = key }
  const mean = [0, 0, 0]
  for (let i = 0; i < rgba.length; i += 4) if (keyOf(i) === top) for (let c = 0; c < 3; c++) mean[c] += rgba[i + c] / most
  let near = 0
  for (let i = 0; i < rgba.length; i += 4) if (Math.max(Math.abs(rgba[i] - mean[0]), Math.abs(rgba[i + 1] - mean[1]), Math.abs(rgba[i + 2] - mean[2])) <= 7) near++
  return near / n
}

/** The share of the whole stage that is one colour: the window's part of it
 *  (`covered`, of the stage's area) and the stage's own ground round it. */
const stageShare = (rgba, covered) => Math.max(oneColourShare(rgba) * covered, 1 - covered)

/** The part of the window the stage shows under a view, and how much of the stage it covers. */
function shown(view, stage = STAGE) {
  const x = Math.max(0, -view.tx / view.s)
  const y = Math.max(0, -view.ty / view.s)
  const w = Math.min(WINDOW.width, (stage.w - view.tx) / view.s) - x
  const h = Math.min(WINDOW.height, (stage.h - view.ty) / view.s) - y
  return { box: [x, y, w, h], covered: Math.min(1, (w * view.s * h * view.s) / (stage.w * stage.h)) }
}

/** What keeps dark and light from resting on the same moment of each step. */
function themesAgree(dark, light, views) {
  if (dark.length !== light.length) return [`${dark.length} steps in dark and ${light.length} in light`]
  const moment = (step, v) => {
    const view = pickView(step.view, v)
    return JSON.stringify([restsOn(step), step.acts.map((a) => a.do), ringsOf(step).length, view && view.name, view && view.s.toFixed(2)])
  }
  return dark.flatMap((step, i) => (moment(step, views.dark) === moment(light[i], views.light) ? [] : [`step ${i + 1}: dark rests on ${moment(step, views.dark)}, light on ${moment(light[i], views.light)}`]))
}

module.exports = { WINDOW, STAGE, STAGE_SMALL, SCALE, HELD_LEAST, FLAT_MOST, RING_GAP, pickView, stepViews, faultsAt, inside, aim, restsOn, restPicture, together, ringsOf, unionOf, faultsOf, oneColourShare, stageShare, shown, themesAgree }
