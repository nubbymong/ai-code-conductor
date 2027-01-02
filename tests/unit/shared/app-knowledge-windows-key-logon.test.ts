// 2.1.3-beta.30 (lane L8 part 2, step L8.1; plan fact F19): on a Windows
// machine reached with an SSH key, Windows' own data protection answers
// Access is denied (measured on the windows-2025 leg, lane L7's fragment), so
// a CLI that keeps its sign-in that way cannot sign in there. The known
// issues say so, with the workaround (a password sign-in), now that a Windows
// machine's accounts are signed in through the app.
import { describe, it, expect } from 'vitest'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'

const flat = (s: string): string => s.replace(/\s+/g, ' ')
const knownIssues = (): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body)

describe('a Windows machine reached with an SSH key (F19) in the known issues', () => {
  it('says once who is signed out there with a key, and the way out', () => {
    const hits = knownIssues().split('On a Windows machine reached with an SSH key').length - 1
    expect(hits).toBe(1)
    expect(knownIssues()).toContain('an assistant that keeps its sign-in there is signed out. Reach that machine with its password instead.')
  })
})
