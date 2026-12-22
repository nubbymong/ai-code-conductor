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
 */
import { afterAll } from 'vitest'

/** How many moments of waiting parts are registered now; 0 where the module cannot be read (a file that replaced one of its imports mounts no real part). */
export async function waitingMomentsLeft(): Promise<number> {
  if (typeof window === 'undefined') return 0
  try {
    const { waitDeadlinesLeft } = await import('../../src/renderer/components/ui/Waiting')
    return typeof waitDeadlinesLeft === 'function' ? waitDeadlinesLeft() : 0
  } catch {
    return 0
  }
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
