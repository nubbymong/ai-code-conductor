// 2.1.3-beta.34 (lane NS, review findings 1 and 3): what the user-facing
// surfaces say of the session name sync, pinned to what is built and proved.
//  - The Feature Guide: a name given to the tab reaches Claude Code at the
//    next start, and the one case not proved yet (a conversation Claude Code
//    resumes after a rename in the app may keep the name it holds) is said as
//    unproved, not as fact; the /rename sync is said for this computer, SSH
//    (both paths: the status line shims forward the name) and the session
//    helper.
//  - The changelog entry says the same of /rename, and no longer says the
//    usual SSH path is left out.
// The changelog guard checks only that CHANGELOG.md is in sync with
// changelog.ts; nothing else reads these sentences.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'

const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const guide = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')
const entry = changelog.find((e) => e.version === '2.1.3-beta.34')
const nameChange = (entry?.changes ?? []).map((c) => c.description).find((d) => d.includes('session name')) ?? ''
const EM_OR_EN_DASH = new RegExp(`[${String.fromCharCode(0x2014)}${String.fromCharCode(0x2013)}]`)

/** The Feature Guide's sentences on a session's work name, up to the next topic. */
function nameSentences(): string {
  const at = guide.indexOf('A running session can be given its own work name')
  expect(at).toBeGreaterThan(-1)
  const from = guide.slice(at)
  const end = from.indexOf('A config set in an older release')
  expect(end).toBeGreaterThan(-1)
  return from.slice(0, end)
}

describe('the Feature Guide on a session\'s name', () => {
  // Mutation to prove this can fail: put back "so a name you give the tab
  // reaches it at the next Restart" with no word of the case not proved.
  it('a name given to the tab reaches Claude Code at the next start; the resumed conversation that may keep its own name is said as not checked', () => {
    const s = nameSentences()
    expect(s).toContain('so a name you give the tab reaches it at the next start;')
    expect(s).toContain('after you rename a tab in the app, a conversation Claude Code resumes may keep the name it already holds (not checked yet), and then a /rename in that run does not reach the tab.')
    expect(s).not.toContain('reaches it at the next Restart')
  })

  // Mutation to prove this can fail: put back "(not yet over the usual SSH path;".
  it('the /rename sync is said for this computer, over SSH and through the session helper, not as left out of the usual SSH path', () => {
    const s = nameSentences()
    expect(s).toContain('the tab takes that name too, on this computer, over SSH and through the session helper (after /clear or /resume inside Claude Code, only from the next start;')
    expect(s).not.toContain('not yet over the usual SSH path')
    expect(s).toContain('not when the config\'s extra CLI arguments set --name themselves, which then names the session alone')
  })

  it('has no em dash or en dash in those sentences', () => {
    expect(EM_OR_EN_DASH.test(nameSentences())).toBe(false)
  })
})

describe('the changelog entry on a session\'s name', () => {
  // Mutation to prove this can fail: put back "(not yet over the usual SSH path)".
  it('says the tab takes a /rename on this computer, over SSH and through the session helper', () => {
    expect(nameChange).not.toBe('')
    expect(nameChange).toContain('the tab takes the new name, on this computer, over SSH and on a machine through its session helper.')
    expect(nameChange).not.toContain('not yet over the usual SSH path')
    expect(nameChange).toContain('keeps it through Restart, resume and an account switch')
    expect(EM_OR_EN_DASH.test(nameChange)).toBe(false)
  })

  it('CHANGELOG.md carries the same sentence', () => {
    const md = flat(readFileSync(resolve(__dirname, '../../../CHANGELOG.md'), 'utf8'))
    expect(md).toContain('the tab takes the new name, on this computer, over SSH and on a machine through its session helper.')
    expect(md).not.toContain('not yet over the usual SSH path')
  })
})
