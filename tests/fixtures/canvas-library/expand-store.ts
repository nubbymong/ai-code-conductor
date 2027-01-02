// Writes the anonymised canvas fixture (store.anon.json) into a folder in the
// canvas store's own layout, so the real store code can read it back:
//
//   <root>/<canvas id>/canvas.json   the record, signed with `macOf`
//   <root>/<canvas id>/reviews.json  the rounds and notes, when the canvas has any
//
// The fixture holds no signature (the anonymiser drops it: it would be the
// owner's); a test signs each record with the store's own test seam under a
// mocked install key, so the record reads as one this build wrote. Nothing here
// reads or writes anywhere but the folder it is given.

import * as fs from 'fs'
import * as path from 'path'

export interface CanvasFixtureEntry {
  id: string
  canvas: Record<string, unknown>
  reviews: Record<string, unknown> | null
}

export interface CanvasFixture {
  schema: number
  asOf: string
  words: string[]
  canvases: CanvasFixtureEntry[]
}

/** Read the committed fixture. */
export function readFixture(file: string): CanvasFixture {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as CanvasFixture
}

/** Lay the fixture out under `root`, one folder per canvas. `macOf` signs a
 *  record the way the store does. Returns how many files it wrote. */
export function expandStore(
  fixture: CanvasFixture,
  root: string,
  macOf: (record: unknown) => string,
): { canvases: number; reviewFiles: number } {
  let reviewFiles = 0
  for (const entry of fixture.canvases) {
    const dir = path.join(root, entry.id)
    fs.mkdirSync(dir, { recursive: true })
    const record = { ...entry.canvas }
    fs.writeFileSync(path.join(dir, 'canvas.json'), JSON.stringify({ ...record, mac: macOf(record) }))
    if (entry.reviews) {
      fs.writeFileSync(path.join(dir, 'reviews.json'), JSON.stringify(entry.reviews))
      reviewFiles++
    }
  }
  return { canvases: fixture.canvases.length, reviewFiles }
}
