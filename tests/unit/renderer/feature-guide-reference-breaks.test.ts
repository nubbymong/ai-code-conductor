/**
 * The known issues in the app's own knowledge are entries apart from each
 * other by a blank line (Ask Conductor reads them paragraph by paragraph).
 */
import { describe, it, expect } from 'vitest'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'

describe('the known issues keep the breaks between their entries', () => {
  it('the known issues are many entries, each apart from the next by a blank line', () => {
    const known = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!
    expect(known).toBeDefined()
    expect(known.body.split('\n\n').length).toBeGreaterThan(50)
  })
})
