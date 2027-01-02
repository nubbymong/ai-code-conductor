/**
 * rewrite-yield.ts: a seam between the one save of the browser's stores
 * (rewrite.ts) and whatever clears one of them: a sign-out, an account delete,
 * a closed tab's browser. A clear asks first and waits, so nothing saved again
 * can come back after it.
 *
 * Keyed by the store's session object, which Electron gives once per
 * partition. Zero dependencies (sign-in.ts keeps its narrow module graph).
 * No default export (project convention).
 */

/** How long a clear waits for the value being written. A write answers at once; this is for one that never does. */
const WAIT_MS = 10_000

interface Turn { store: object; stop: () => void; over: Promise<void> }

let current: Turn | null = null

/** The save takes a store: `stopped` answers true once a clear has asked, and `end` says no more is written. */
export function beginRewriteTurn(store: object): { stopped(): boolean; end(): void } {
  let stopped = false
  let release!: () => void
  const over = new Promise<void>((r) => { release = r })
  const mine: Turn = { store, stop: () => { stopped = true }, over }
  current = mine
  return {
    stopped: () => stopped,
    end: () => {
      if (current === mine) current = null
      release()
    },
  }
}

/** Stop the save of this store, if one is under way, and answer when it writes no more; null when there is nothing to wait for. */
export function yieldRewriteOf(store: object): Promise<void> | null {
  const turn = current
  if (!turn || turn.store !== store) return null
  turn.stop()
  return new Promise((done) => {
    const timer = setTimeout(done, WAIT_MS)
    timer.unref?.()
    void turn.over.then(() => {
      clearTimeout(timer)
      done()
    })
  })
}
