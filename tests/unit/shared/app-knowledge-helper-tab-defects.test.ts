/**
 * 2.1.3-beta.25 plan phase 6 (aicc_planning#484): three small defects of a
 * tab through the session helper are fixed, so the Feature Guide (and Ask
 * Conductor, which reads it) no longer lists them as known issues.
 *
 * - Restart on a helper tab whose Connection is SSH keeps its conversation:
 *   its known issue (and its /resume workaround) is gone.
 */
import { describe, it, expect } from 'vitest'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'

const body = (id: string): string => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body

describe('the helper-tab defects fixed in 2.1.3-beta.25 are not known issues any more', () => {
  it('Restart on a helper tab whose Connection is SSH: no known issue says it starts a new conversation', () => {
    const k = body('known-issues')
    expect(k).not.toContain('Restart on a tab whose Connection is SSH starts a new conversation')
    expect(k).not.toContain('type /resume in the tab to pick the earlier conversation up')
  })
})
