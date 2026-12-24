/**
 * The judges of the update test (#871), on the shapes a run can give them. The
 * spec that reads those shapes from a real update runs on a GitHub runner only.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import * as J from '../../e2e/helpers/update-judges'

const ROOT = resolve(__dirname, '../../..')
const read = (file: string): string => readFileSync(resolve(ROOT, file), 'utf8').replace(/\r\n/g, '\n')

describe('the Restoring cover and the pages a new version opens with', () => {
  it('is watched by one helper in both update specs, with the sizes a window tells a session', () => {
    for (const spec of ['back-after-update.spec.ts', 'update-keeps-sessions.spec.ts']) {
      const src = read(`tests/e2e/${spec}`)
      expect(src, spec).toContain("from './helpers/restoring-cover'")
      expect(src, spec).toContain('watchCover')
      expect(src, spec).toContain('countSizesInMain')
      expect(src, spec).not.toMatch(/function watchCover\b|const countSizes\b|\.on\('pty:resize'/)
    }
  })

  it('faults a cover that never went and a page still standing, and nothing else', () => {
    const seenAndGone = { seen: true, gone: true, kept: [] }
    expect(J.coverFaults({ cover: seenAndGone, coverStillUp: false, pageStillUp: false })).toEqual([])
    expect(J.coverFaults({ cover: { seen: false, gone: false, kept: [] }, coverStillUp: false, pageStillUp: false }), 'not seen is a reading, not a fault').toEqual([])
    expect(J.coverFaults({ cover: null, coverStillUp: false, pageStillUp: false })).toEqual([])
    expect(J.coverFaults({ cover: { seen: true, gone: false, kept: [] }, coverStillUp: false, pageStillUp: false })).toEqual(['update: the Restoring cover never went'])
    expect(J.coverFaults({ cover: null, coverStillUp: true, pageStillUp: false })).toEqual(['update: the Restoring cover never went'])
    expect(J.coverFaults({ cover: seenAndGone, coverStillUp: false, pageStillUp: true })).toEqual(['update: a page the new version opened with still stands 60 s after the window is back'])
  })
})
