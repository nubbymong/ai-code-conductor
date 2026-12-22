/**
 * No test file ends with a waiting part still mounted (#836, 2.1.3-beta.42, lane FLAKE42).
 *
 * The waiting part (src/renderer/components/ui/Waiting.tsx) keeps ONE module-level timer for every mounted part. A part takes its moments back
 * only when it unmounts. A test that leaves one mounted leaves that timer armed, and when the file ends first and its page is torn down, the
 * timer fires into no window ("window is not defined"): the run reports one unhandled error with every test green, and names the file that
 * happened to be running, which is the one that leaked (each file has a process of its own). This is registered as a setup file, so every
 * file gets it: a file that ends with a moment still registered fails there, in its own afterAll, where its own leak is.
 *
 * It runs after the file's own afterAll hooks (hooks of a setup file are registered first and after-hooks run in reverse), and only in a
 * file whose environment has a window: a node file mounts nothing.
 *
 * A file that calls vi.resetModules() gets a fresh copy of Waiting.tsx, with a timer and a count of its own, from its next import. So the
 * count is read on TWO copies: the one the file's own imports got (taken in beforeAll, before any test can reset the modules) and the one an
 * import gets when the file ends. They are the same copy for a file that never resets. The one thing this does not see is a part left mounted
 * on a copy that was neither the first nor the last, in a file that resets its modules more than once.
 */
import { afterAll, beforeAll } from 'vitest'

type Reading = () => number

/** The count of the copy of Waiting.tsx the registry holds now; undefined where there is none to read (a node file, or a file that replaced one of its imports and mounts no real part). */
async function readingOfNow(): Promise<Reading | undefined> {
  if (typeof window === 'undefined') return undefined
  try {
    const { waitDeadlinesLeft } = await import('../../src/renderer/components/ui/Waiting')
    return typeof waitDeadlinesLeft === 'function' ? waitDeadlinesLeft : undefined
  } catch {
    return undefined
  }
}

/** The copy the file's own imports got: taken before any test of the file can reset the modules. */
let firstCopy: Reading | undefined

beforeAll(async () => { firstCopy = await readingOfNow() })

/** How many moments of waiting parts are registered now, on the copy the file started with and on the one an import gets now (once, when they are the same); 0 where no copy can be read. */
export async function waitingMomentsLeft(): Promise<number> {
  const copies = new Set<Reading>()
  if (firstCopy) copies.add(firstCopy)
  const lastCopy = await readingOfNow()
  if (lastCopy) copies.add(lastCopy)
  let left = 0
  for (const copy of copies) left += copy()
  return left
}

/** Throws when a waiting part is still mounted: what each file's own afterAll asks. Exported so the failing branch has a test of its own. */
export async function assertNoWaitingLeft(): Promise<void> {
  const left = await waitingMomentsLeft()
  if (left > 0) {
    throw new Error(
      `This file ends with a waiting part still mounted: ${left} of its moments are still registered with the one timer (components/ui/Waiting.tsx). ` +
      'Unmount what the test rendered (root.unmount(), or cleanup()) before it ends, as the file\'s own afterEach does for its roots.',
    )
  }
}

afterAll(assertNoWaitingLeft)
