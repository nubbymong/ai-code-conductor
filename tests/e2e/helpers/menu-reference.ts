/**
 * When D12's page pictures of the Snap menu's box are fit to read a Snap's
 * picture against (tests/e2e/snap-windows.spec.ts D12). Imports no Playwright
 * and touches no file, so tests/unit/e2e-menu-reference.test.ts runs it as the
 * spec does (the spec runs only in CI).
 *
 * D12 reads each press's picture of the menu's box against two pictures the
 * page takes of that box (webContents.capturePage): the menu open, and the
 * menu closed again. Run 49382108133 (windows-2025, d8695663c) failed D12 on
 * one box while the Snap was right, and showed a second weakness that would
 * have failed it later in the same run:
 *
 * - x20-whole-1: its two page pictures did not differ (0 pixels), while its
 *   Snap picture showed the bar under the menu. Each picture came from the
 *   frame before the change it was taken for, though the page had run two
 *   animation frames after the change: the open one held the menu before its
 *   Rectangle was hovered, the closed one the menu hovered. That part read a
 *   slowing of 37.2 times.
 * - control-whole-2: its open picture caught Rectangle's hover further into
 *   its 220 ms fade (styles.css .svc-mi transition) than the other boxes did,
 *   enough to cross the gap on the whole row (5261 pixels differing against
 *   3337), so the control's copy of the menu, never hovered, read nearer the
 *   closed picture there: seen false.
 *
 * So, in the spec:
 *
 * - the open picture is taken with the pointer off the menu, once the menu's
 *   own transitions have ended, so no hover sits in it (the copy and a menu
 *   left in a picture are read against the menu as it is drawn unhovered);
 * - each picture waits REFERENCE_FRAMES animation frames scaled by the
 *   slowing its part read (referenceFrames, the rule the overlay's waits
 *   follow: a part slowed 10 times or less keeps two);
 * - the open picture is taken again until two in a row agree, and the closed
 *   picture again until it differs from the open one, each at most
 *   REFERENCE_TRIES times (pictureUntil). A box whose open pictures never
 *   agree, or whose closed picture never differs, fails D12 as such: a page
 *   picture that never settled or never repainted, never as the menu in a
 *   Snap's picture. Every try is counted in the box's reading.
 */
import { scaledWaitMs } from './cpu-slowing'

/** The animation frames a page picture waits on a page not slowed (and on
 *  a part slowed 10 times or less). */
export const REFERENCE_FRAMES = 2
/** The most page pictures taken for one reference. */
export const REFERENCE_TRIES = 5

/** The animation frames a page picture waits in a part that read `factor`:
 *  REFERENCE_FRAMES scaled as the overlay's waits are (scaledWaitMs: times
 *  the factor over 10, never fewer, at most 6 times as many). */
export const referenceFrames = (factor: number): number => scaledWaitMs(REFERENCE_FRAMES, factor)

/** A reference as taken: the last picture, how many were taken, and
 *  whether the last one met the test. */
export type PictureTake<T> = { picture: T; tries: number; met: boolean }

/**
 * Takes a picture, each after `settle`, until `met` holds for it (given the
 * picture before it, none for the first), at most `tries` times. Answers the
 * last picture taken, the count, and whether it met the test: a reference
 * that never does is the caller's to fail, by name.
 */
export async function pictureUntil<T>(
  take: () => Promise<T>,
  met: (picture: T, previous: T | undefined) => boolean | Promise<boolean>,
  settle: () => Promise<void>,
  tries: number = REFERENCE_TRIES,
): Promise<PictureTake<T>> {
  let previous: T | undefined
  for (let n = 1; ; n++) {
    await settle()
    const picture = await take()
    if (await met(picture, previous)) return { picture, tries: n, met: true }
    if (n >= tries) return { picture, tries: n, met: false }
    previous = picture
  }
}
