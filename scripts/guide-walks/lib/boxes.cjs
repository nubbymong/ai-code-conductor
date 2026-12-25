// The view rules of a recorded step, on the boxes the recorder writes: how the
// approved page's stage looks at the window, where its pointer stands, and what
// makes a step one that cannot be shown. The recorder runs these on every
// walk, and a fault stops the walk by the step's name. Boxes are [x, y, w, h]
// in the CSS pixels of the recorded window.
'use strict'

const WINDOW = { width: 1500, height: 940 }
/** The stage of the guide's page in a window of that size, inside its border. */
const STAGE = { w: 948, h: 618 }
const SCALE = { least: 0.6, most: 1.25 }
/** A picture at rest where more than this share of the stage is one colour is nearly empty. */
const FLAT_MOST = 0.85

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

/** What is ringed at rest, each with the view it is seen through. */
function ringsOf(step) {
  if (step.shows && step.shows.length) return step.shows
  // A step that cuts to another screen and rests on it rings only what it
  // names: the part pressed is not in that picture.
  if (step.cut && restsOn(step) === 'after') return []
  const act = [...step.acts].reverse().find((a) => a.target)
  return act ? [act.target] : []
}

/** What is wrong with a recorded step, or nothing. */
function faultsOf(step, views, stage = STAGE) {
  const view = pickView(step.view, views, stage)
  if (!view) return [`no part of its views (${step.view.join(', ')}) was on the screen`]
  const faults = []
  const used = new Map([[view.name, view]])
  const picture = restsOn(step)
  for (const t of ringsOf(step)) {
    const named = `"${t.name}"`
    if (t.in && !t.in.includes(picture === 'after' ? 'after' : 'before')) { faults.push(`${named} is not in the picture at rest`); continue }
    const through = t.view ? pickView([t.view], views, stage) : view
    if (!through) { faults.push(`${named}: its view ${t.view} was not on the screen`); continue }
    used.set(through.name, through)
    const box = (picture !== 'after' && t.boxBefore) || t.box
    if (!box) faults.push(`${named} has no box`)
    else if (!inside(box, through, stage)) faults.push(`${named} is not wholly inside the picture`)
  }
  // A list that is open in the picture at rest is never cut by its edge.
  for (const list of step.lists || []) {
    if (!inside(list.box, view, stage)) faults.push(`the open list "${list.name}" is not wholly inside the picture`)
  }
  for (const [name, v] of used) {
    if (v.s < SCALE.least - 0.001 || v.s > SCALE.most + 0.001) faults.push(`the view ${name} is at size ${v.s.toFixed(2)}, not between ${SCALE.least} and ${SCALE.most}`)
  }
  // The pointer goes to each part pressed: it is in view, but where the step
  // cuts to another screen, or rests on the screen after.
  if (!step.cut && step.rest !== 'after') {
    for (const act of step.acts) {
      if (act.target && act.target.box && !inside(act.target.box, view, stage)) faults.push(`"${act.target.name}", pressed at step ${step.n}, is not wholly inside the picture`)
    }
  }
  return faults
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

module.exports = { WINDOW, STAGE, SCALE, FLAT_MOST, pickView, inside, aim, restsOn, restPicture, ringsOf, unionOf, faultsOf, oneColourShare, stageShare, shown, themesAgree }
