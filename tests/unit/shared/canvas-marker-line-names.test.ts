// 2.1.3-beta.31 (planning #536, RC3 and the fetching lead; plan section 3.4,
// lane L7): a marker line names its canvas and its review (or its version),
// because review ids repeat across canvases and `canvas_review R1` alone fell
// back to the session's newest completed canvas after a completion. The lines
// stay short enough for a line and its Enter to reach Claude Code as one read
// it takes the Enter of as a key (2.1.332, measured: under 64 characters).
// Mutants this must catch: a line that drops its canvas; a line too long for
// one read; a ref read out of a line of another shape.
import { describe, it, expect } from 'vitest'
import {
  approvalMarkerLineFor,
  markerLineFitsOneRead,
  markerRefOf,
  MARKER_ONE_READ_MAX,
  reviewMarkerLineFor,
} from '../../../src/shared/canvas-marker-line'

const C = 'cb62c42e6367e49333d8ba7e'

describe('the lines name their review or version, and their canvas', () => {
  it('a review: its id, its notes counted in the right number, and its canvas', () => {
    expect(reviewMarkerLineFor('R1', 1, C)).toBe(`Review R1 · 1 note · canvas ${C}`)
    expect(reviewMarkerLineFor('R3', 5, C)).toBe(`Review R3 · 5 notes · canvas ${C}`)
  })

  it('an approval: its version and its canvas', () => {
    expect(approvalMarkerLineFor('v3', C)).toBe(`Approved v3 · canvas ${C}`)
  })

  it('each fits one read with its Enter for a 24-character id and counts up to 9999', () => {
    expect(markerLineFitsOneRead(reviewMarkerLineFor('R9999', 9999, C))).toBe(true)
    expect(markerLineFitsOneRead(approvalMarkerLineFor('v9999', C))).toBe(true)
    expect(new TextEncoder().encode(`${reviewMarkerLineFor('R9999', 9999, C)}\r`).length).toBeLessThanOrEqual(MARKER_ONE_READ_MAX)
  })

  it('a line too long for one read is said so', () => {
    expect(markerLineFitsOneRead('x'.repeat(62))).toBe(true)
    expect(markerLineFitsOneRead('x'.repeat(63))).toBe(false)
    // Counted in UTF-8 bytes: a middle dot is two.
    expect(markerLineFitsOneRead(`${'x'.repeat(60)}\u00b7`)).toBe(true)
    expect(markerLineFitsOneRead(`${'x'.repeat(61)}\u00b7`)).toBe(false)
  })
})

describe('what a line names, read back', () => {
  it('reads the review or the version, and the canvas, of the two shapes', () => {
    expect(markerRefOf(reviewMarkerLineFor('R12', 3, C))).toEqual({ reviewId: 'R12', canvasId: C })
    expect(markerRefOf(approvalMarkerLineFor('v7', C))).toEqual({ versionId: 'v7', verdict: 'approved', canvasId: C })
  })

  it('reads nothing from any other line, the shapes before beta.31 included', () => {
    for (const line of [
      'Review #3 — 5 notes · canvas_review R3',
      'Approved v2 on the canvas · canvas_version_verdict recorded',
      `Review R3 · 5 notes · canvas ${C} and more`,
      `Rejected v3 · canvas ${C}`,
      `Review R3 · 5 notes · canvas ../${C}`,
    ]) expect(markerRefOf(line)).toBeNull()
  })
})
