/**
 * TKST43: the suites over the stored turns run over both shapes of the store:
 * the old table, and the compact one an existing store is changed into. Not a
 * test file.
 */
import { beforeAll, describe } from 'vitest'
import { createHash } from 'crypto'
import { openTkDb, type TkDb } from '../../../src/main/tokenomics/tk-db'
import type { TkWorkerDeps } from '../../../src/main/tokenomics/tokenomics-worker'

type Shape = 'old' | 'compact'
/** The shape of the suite that is running. */
let shape: Shape = 'old'

/** The suite once for each shape. */
export function describeBothShapes(name: string, body: () => void): void {
  for (const each of ['old', 'compact'] as const) {
    describe(`${name} (${each} shape)`, () => {
      beforeAll(() => { shape = each })
      body()
    })
  }
}

/** openTkDb, in the running suite's shape: compact, it is changed at once. */
export function openShaped(...args: Parameters<typeof openTkDb>): TkDb {
  const db = openTkDb(...args)
  if (shape === 'compact') while (!db.compactStep(() => true).finished) { /* a page at a time */ }
  return db
}

/** The store's turns are in the compact shape. */
export const isCompact = (db: TkDb): boolean => (db.raw.prepare("SELECT type FROM sqlite_master WHERE name = 'tk_events'").get() as { type: string }).type === 'view'

/** What a worker is given to keep its store in the running suite's shape. */
export const workerDeps = (): TkWorkerDeps => (shape === 'old' ? { compact: false } : {})

/** The account of the stored turn with this key text: the compact shape keeps
 *  the key as the first 16 bytes of its SHA-256. */
export function accountOfKey(db: TkDb, dedupKey: string): unknown {
  return shape === 'old'
    ? db.raw.prepare('SELECT accountKey FROM tk_events WHERE dedupKey = ?').get(dedupKey)
    : db.raw.prepare('SELECT accountKey FROM tk_events WHERE rowid = (SELECT rid FROM tk_turn_keys WHERE k = ?)').get(createHash('sha256').update(dedupKey, 'utf8').digest().subarray(0, 16))
}
