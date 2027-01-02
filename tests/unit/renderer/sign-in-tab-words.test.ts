// #928: what Ask Conductor and the User Guide say of the tabs a sign-in opens:
// the one Sign in again opens closes by itself once the account is signed in,
// and a new account's first tab stays.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'

const oneLine = (s: string): string => s.replace(/\s+/g, ' ')
const accounts = oneLine(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'accounts')!.body)
const guide = oneLine(fs.readFileSync(path.resolve(__dirname, '../../../docs/USER_GUIDE.md'), 'utf8'))

describe('the words for a sign-in tab', () => {
  it('Ask Conductor names the tab that closes, and says a new account\'s first tab stays', () => {
    expect(accounts).toContain('The Sign in: tab that Sign in again, or Switch account, opens for Claude Code closes by itself once you are signed in as that account')
    expect(accounts).toContain("A new account's first tab stays open, for Claude Code's own first questions.")
  })

  // The sentence names the account check: it closes once signed in as that account.
  it('the User Guide says of the Sign in: tab that it closes on a sign-in as that account', () => {
    expect(guide).toContain('The **Sign in:** tab that **Sign in again**, or **Switch account**, opens for Claude Code closes by itself once you are signed in as that account')
    expect(guide).toContain('A new account\'s first tab stays, for Claude Code\'s own first questions.')
  })
})
