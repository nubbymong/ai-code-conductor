// [host] WP2 PR 4 (section 10 question 5, answered C; reviews B-S1, INT-Q3):
// the Codex resume picker hands every Codex it starts the flags the app gave
// it, unchanged, wherever it starts it (its own folder, a conversation's own
// worktree, or the fresh conversation it falls back to). The app passes no
// launch-time guidance any more (its canvas skills are in the account's own
// skills folder), so the picker has nothing to take out for another folder.
// Read from the scripts' text: nothing is started.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const lib = require('../../../scripts/lib/codex-resume-picker-lib.js') as Record<string, unknown>
const script = readFileSync(join(__dirname, '../../../scripts/codex-resume-picker.js'), 'utf8')
const launch = script.slice(script.indexOf('function launchCodex('))

// 2.1.3-beta.42 (#852): a conversation the picker RESUMES also gets the app's
// resume words (a tab leaving Unrestricted goes on as Standard there); one it
// starts gets the flags alone.
describe('the resume words the app gives for a resumed conversation', () => {
  const words = lib.resumeWords as (env: Record<string, string>) => string[]
  const args = lib.buildResumeArgs as (uuid: string | null, flags: string[], extra?: string[]) => string[]
  const childEnv = lib.childEnv as (env: Record<string, string>) => Record<string, string>
  const id = '019dd000-0001-7000-8000-0000000000c2'

  it('[host] reads a list of strings, and nothing else', () => {
    expect(words({ CCC_CODEX_RESUME_WORDS: '["--sandbox","workspace-write"]' })).toEqual(['--sandbox', 'workspace-write'])
    for (const bad of [undefined, '', 'x', '{}', '[1]', '"--sandbox"']) expect(words(bad === undefined ? {} : { CCC_CODEX_RESUME_WORDS: bad }), String(bad)).toEqual([])
  })

  it('[host] a resume takes them right after its id; a new conversation never does', () => {
    expect(args(id, ['-m', 'x'], ['--sandbox', 'read-only'])).toEqual(['resume', id, '--sandbox', 'read-only', '-m', 'x'])
    expect(args(null, ['-m', 'x'], ['--sandbox', 'read-only'])).toEqual(['-m', 'x'])
    expect(args(id, ['-m', 'x'])).toEqual(['resume', id, '-m', 'x'])
  })

  it('[host] Codex itself never sees the variable', () => {
    expect(childEnv({ CCC_CODEX_RESUME_WORDS: '[]', ccc_codex_resume_words: '[]', PATH: '/usr/bin' })).toEqual({ PATH: '/usr/bin' })
  })
})

describe('the picker forwards the app\'s flags unchanged', () => {
  it('[host] every Codex it starts, the fallback included, gets the forwarded flags as they came', () => {
    expect(launch).toContain('const forwarded = getForwardedArgs()')
    expect(launch).toContain('run(lib.buildResumeArgs(resumeUuid, forwarded, lib.resumeWords(process.env)))')
    expect(launch).toContain('run(forwarded)')
  })

  it('[host] nothing in the picker or its library edits the flags for another folder', () => {
    expect(lib).not.toHaveProperty('flagsForFolder')
    expect(script).not.toMatch(/flagsForFolder|developer_instructions/)
    const libText = readFileSync(join(__dirname, '../../../scripts/lib/codex-resume-picker-lib.js'), 'utf8')
    expect(libText).not.toMatch(/flagsForFolder|developer_instructions/)
  })
})
