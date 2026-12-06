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
  it('names the failure, its cause and the password sign-in workaround, once, as a paragraph of its own', () => {
    const body = knownIssues()
    const at = body.indexOf('Accounts on a Windows machine (preview, through the session helper): on a machine you reach with an SSH key,')
    expect(at).toBeGreaterThan(-1)
    expect(body.indexOf('Accounts on a Windows machine (preview', at + 1)).toBe(-1)
    const p = body.slice(at, body.indexOf('for the sessions that use it.', at) + 'for the sessions that use it.'.length)
    expect(p).toContain('it answers Access is denied')
    expect(p).toContain('a key sign-in never gives Windows your password')
    expect(p).toContain('A password sign-in works.')
    expect(p).toContain('Workaround: reach that machine with its password rather than a key')
    expect(p).not.toMatch(/—|–/)
    expect(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body).toContain('\n\nAccounts on a Windows machine (preview, through the session helper)')
  })
})
