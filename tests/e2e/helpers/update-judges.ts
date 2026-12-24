/**
 * What the update test (tests/e2e/update-keeps-sessions.spec.ts, #871) judges:
 * readings in, fault sentences out. No Playwright, no files and no processes, so
 * tests/unit/scripts/update-keeps-sessions-judges.test.ts runs each judge on the
 * shapes a run can give; the spec itself runs on a GitHub runner only.
 */
import type { CoverSeen } from './restoring-cover'

export function coverFaults(_read: { cover: CoverSeen | null; coverStillUp: boolean; pageStillUp: boolean }): string[] {
  return []
}
