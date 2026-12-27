// What the recorder does with the pointer and the keys for one act of a walk
// (src/shared/guide/types.ts, WalkAct), and how it tells a screen has stopped
// changing when a part of it changes by itself.
'use strict'

const crypto = require('crypto')

/** Every kind of act a walk may name. `restart` is done by lib/again.cjs: what
 *  the recorder does with its target is a press. */
const ACTS = ['press', 'right-press', 'rest', 'type', 'key', 'wait', 'drag', 'scroll', 'restart']
/** How long between two keys typed, so a picture can catch the text growing. */
const KEY_MS = 45

/** The point of a box, at shares of its width and height (default its middle). */
const pointIn = (box, at = [0.5, 0.5]) => [box.x + box.width * at[0], box.y + box.height * at[1]]

/** The act as two moves: the pointer to the part, then what is done there.
 *  `find(ref, {press})` gives the one element a part names and its box, or
 *  fails saying why. */
async function prepare(page, act, find) {
  if (act.do === 'wait') return { move: null, go: async () => {} }
  if (act.do === 'key') return { move: null, go: async () => { await page.keyboard.press(act.key) } }
  if (act.do === 'restart' || !ACTS.includes(act.do)) throw new Error(`this recorder cannot do "${act.do}" yet`)
  const from = await find(act.target, { press: act.do !== 'rest' })
  const point = pointIn(from.box, act.at)
  const move = async () => { await page.mouse.move(point[0], point[1], { steps: 8 }) }
  const to = act.do === 'drag' ? await find(act.to, { press: false }) : null
  const go = async () => {
    if (act.do === 'rest') return
    if (act.do === 'scroll') { await page.mouse.wheel(act.by[0], act.by[1]); return }
    const button = act.do === 'right-press' ? 'right' : 'left'
    await page.mouse.down({ button })
    if (to) {
      const end = pointIn(to.box, act.toAt)
      await page.mouse.move(end[0], end[1], { steps: 16 })
    }
    await page.mouse.up({ button })
    if (act.do === 'type') await page.keyboard.type(act.text, { delay: KEY_MS })
  }
  return { one: from.one, move, go }
}

/** A frame's hash with the parts that change by themselves blacked out: boxes
 *  in CSS pixels, the picture drawn at `scale`. */
async function maskedHash(page, data, boxes, scale) {
  const pixels = await page.evaluate(async ([b64, rects, k]) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const g = canvas.getContext('2d', { willReadFrequently: true })
    g.drawImage(bitmap, 0, 0)
    g.fillStyle = '#000'
    for (const [x, y, w, h] of rects) g.fillRect(Math.floor(x * k), Math.floor(y * k), Math.ceil(w * k) + 1, Math.ceil(h * k) + 1)
    const words = new Uint32Array(g.getImageData(0, 0, canvas.width, canvas.height).data.buffer)
    let h = 2166136261
    for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words[i], 16777619) >>> 0
    return `${canvas.width}x${canvas.height}-${h}`
  }, [data.toString('base64'), boxes, scale])
  return crypto.createHash('sha1').update(pixels).digest('hex')
}

module.exports = { ACTS, prepare, pointIn, maskedHash }
