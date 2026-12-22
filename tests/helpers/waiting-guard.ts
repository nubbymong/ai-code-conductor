/**
 * No test file ends with a moment of a waiting part still registered (#836, 2.1.3-beta.42, lane FLAKE42).
 *
 * The waiting part (src/renderer/components/ui/Waiting.tsx) keeps ONE module-level timer for every mounted part. A part takes its moments back
 * only when it unmounts. A test that leaves one mounted leaves that timer armed, and when the file ends first and its page is torn down, the
 * timer fires into no window ("window is not defined"): the run reports one unhandled error with every test green, and names the file that
 * happened to be running, which is the one that leaked (each file has a process of its own). This is registered as a setup file, so every
 * file gets it: a file that ends with a moment still registered fails there, in its own afterAll, where its own leak is. What is read is the
 * moments, not the parts: a mounted part with no moment left is not counted and fails nothing, as it cannot fire.
 *
 * It runs after the file's own afterAll hooks (hooks of a setup file are registered first and after-hooks run in reverse), and only in a
 * file whose environment has a window: a node file mounts nothing.
 *
 * THE ONE LIMIT. The guard reads the copy of Waiting.tsx an import gets when the file ends. A file that calls vi.resetModules() gets a fresh
 * copy, with a timer and a count of its own, from its next import: a part it left mounted on the copy loaded before is not read. Such a file
 * that mounts a waiting part checks its own copy in an afterEach, against its own static import of waitDeadlinesLeft (logs-follow.test.tsx
 * does). The guard cannot take that copy at the start of every file: importing Waiting.tsx imports lib/windowMotion.ts, which starts the
 * window's focus, blur, page-show, visibility and focus-in listeners as it loads (each such event sets a settle timer), so the early import
 * changed what every jsdom file saw (four files that count timers or watch setTimeout failed on it, in the unit jobs).
 */
import { afterAll } from 'vitest'

/** How many moments of waiting parts the copy of Waiting.tsx an import gets now has registered; 0 where there is none to read (a node file, or a file that replaced one of its imports and mounts no real part). */
export async function waitingMomentsLeft(): Promise<number> {
  if (typeof window === 'undefined') return 0
  try {
    const { waitDeadlinesLeft } = await import('../../src/renderer/components/ui/Waiting')
    return typeof waitDeadlinesLeft === 'function' ? waitDeadlinesLeft() : 0
  } catch {
    return 0
  }
}

/** Throws when a moment of a waiting part is still registered (so a part is still mounted): what each file's own afterAll asks. Exported so the failing branch has a test of its own. */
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
