// [host] WP2 PR 4 (section 10 question 5, answered C; reviews B-S1, INT-Q3):
// the Codex resume picker hands every Codex it starts the flags the app gave
// it, unchanged, wherever it starts it (its own folder, a conversation's own
// worktree, or the fresh conversation it falls back to). The app passes no
// launch-time guidance any more (its canvas skills are in the account's own
// skills folder), so the picker has nothing to take out for another folder.
// Read from the scripts' text: nothing is started. The library's own
// functions are run on rollout files of the test's own.
import { describe, it, expect, afterAll, vi } from 'vitest'
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const lib = require('../../../scripts/lib/codex-resume-picker-lib.js') as Record<string, unknown>
const script = readFileSync(join(__dirname, '../../../scripts/codex-resume-picker.js'), 'utf8')
const launch = script.slice(script.indexOf('function launchCodex('))

// 2.1.3-beta.42 (#852): a conversation the picker RESUMES can also get the app's
// resume words (Standard, in place of the full access it may have had last);
// one it starts gets the flags alone.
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

// #852: the words go to a picked conversation only where it may have had full
// access last, by its own rollout, so every other pick is left to Codex.
describe('whether a picked conversation may have had full access last', () => {
  const mayHave = lib.mayHaveFullAccess as (file: string | undefined) => Promise<boolean>
  const root = mkdtempSync(join(tmpdir(), 'ccc-picker-rights-'))
  afterAll(() => { rmSync(root, { recursive: true, force: true }) })
  let made = 0
  const file = (...records: Array<object | string>) => {
    const p = join(root, `rollout-${++made}.jsonl`)
    writeFileSync(p, records.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n')
    return p
  }
  const turn = (payload: object) => ({ type: 'turn_context', payload })
  const settings = (thread_settings: object) => ({ type: 'event_msg', payload: { type: 'thread_settings_applied', thread_settings } })
  // As recorded: both spellings at 0.153.4, the profile alone at 0.179.0.
  const FULL = { sandbox_policy: { type: 'danger-full-access' }, permission_profile: { type: 'disabled' } }
  const FULL_PROFILE = { permission_profile: { type: 'disabled' } }
  const WORKSPACE = { sandbox_policy: { type: 'workspace-write' }, permission_profile: { type: 'managed', file_system: { type: 'restricted', entries: [] } } }
  const WORKSPACE_PROFILE = { permission_profile: { type: 'managed', file_system: { type: 'restricted', entries: [] } } }
  const READ_ONLY = { sandbox_policy: { type: 'read-only' } }
  const meta = { type: 'session_meta', payload: { id: '019dd000-0001-7000-8000-0000000000c2', cwd: '/srv/demo' } }

  it('[host] yes for full access in either spelling, and for the recorded rollout', async () => {
    for (const full of [FULL, FULL_PROFILE, { sandbox_policy: { type: 'danger-full-access' } }]) expect(await mayHave(file(meta, turn(full))), JSON.stringify(full)).toBe(true)
    expect(await mayHave(join(__dirname, '../../fixtures/codex/cli/0.153.4/rollout-edit.jsonl'))).toBe(true)
  })

  it('[host] no where the last turn shows a sandbox, whatever an earlier one had', async () => {
    for (const boxed of [WORKSPACE, WORKSPACE_PROFILE, READ_ONLY]) expect(await mayHave(file(meta, turn(FULL), turn(boxed))), JSON.stringify(boxed)).toBe(false)
    expect(await mayHave(file(meta, turn(WORKSPACE), '{"type":"turn_context","payload":{"sandbox_'))).toBe(false)
    expect(await mayHave(file(meta, turn(READ_ONLY), turn(FULL_PROFILE)))).toBe(true)
  })

  it('[host] yes where full access was set after the last turn', async () => {
    expect(await mayHave(file(meta, turn(WORKSPACE), settings(FULL_PROFILE)))).toBe(true)
    expect(await mayHave(file(meta, turn(WORKSPACE), settings(WORKSPACE_PROFILE)))).toBe(false)
    expect(await mayHave(file(meta, turn(FULL), settings(WORKSPACE_PROFILE)))).toBe(true)
  })

  it('[host] yes where it cannot be read: no turn, a shape not known, no file, or a last turn further back than is read', async () => {
    expect(await mayHave(file(meta))).toBe(true)
    expect(await mayHave(file(meta, turn({})))).toBe(true)
    expect(await mayHave(file(meta, turn({ permission_profile: { type: 'another' } })))).toBe(true)
    expect(await mayHave(join(root, 'absent.jsonl'))).toBe(true)
    expect(await mayHave(undefined)).toBe(true)
    const filler = { type: 'response_item', payload: { text: 'x'.repeat(1024 * 1024) } }
    expect(await mayHave(file(meta, turn(WORKSPACE), filler, filler))).toBe(false)
    expect(await mayHave(file(meta, turn(WORKSPACE), filler, filler, filler, filler, filler))).toBe(true)
  })

  it('[host] reads all it asked for when the drive gives it in parts, and says yes when it cannot', async () => {
    const realFs = require('fs') as typeof import('fs')
    const realOpen = realFs.promises.open
    const first = JSON.stringify(turn(WORKSPACE)) + '\n'
    // Each read gives at most the first line's length.
    let most = first.length
    const spy = vi.spyOn(realFs.promises, 'open').mockImplementation((async (...args: Parameters<typeof realOpen>) => {
      const handle = await realOpen.apply(realFs.promises, args)
      const read = handle.read.bind(handle) as (b: Buffer, o: number, l: number, p: number) => Promise<{ bytesRead: number; buffer: Buffer }>
      handle.read = ((b: Buffer, o: number, l: number, p: number) => (most > 0 ? read(b, o, Math.min(l, most), p) : Promise.resolve({ bytesRead: 0, buffer: b }))) as never
      return handle
    }) as typeof realOpen)
    try {
      expect(await mayHave(file(turn(WORKSPACE), turn(FULL)))).toBe(true)
      expect(await mayHave(file(turn(FULL), turn(WORKSPACE)))).toBe(false)
      most = 0
      expect(await mayHave(file(turn(WORKSPACE)))).toBe(true)
    } finally {
      spy.mockRestore()
    }
  })

  it('[host] a listed conversation says which file it is', async () => {
    const home = join(root, 'home')
    const now = new Date()
    const day = join(home, 'sessions', String(now.getUTCFullYear()), String(now.getUTCMonth() + 1).padStart(2, '0'), String(now.getUTCDate()).padStart(2, '0'))
    mkdirSync(day, { recursive: true })
    const at = join(day, 'rollout-listed.jsonl')
    writeFileSync(at, JSON.stringify(meta) + '\n')
    const walk = lib.walkRolloutsAsync as (home: string, days: number, where: string, platform: string) => Promise<Array<{ file?: string }>>
    expect((await walk(home, 30, '/srv/demo', 'linux')).map((r) => r.file)).toEqual([at])
  })
})

describe('the picker forwards the app\'s flags unchanged', () => {
  it('[host] every Codex it starts, the fallback included, gets the forwarded flags as they came', () => {
    expect(launch).toContain('const forwarded = getForwardedArgs()')
    expect(launch).toContain('const full = !!resumeUuid && (await lib.mayHaveFullAccess(rollout))')
    expect(launch).toContain('const words = full ? lib.resumeWords(process.env) : []')
    expect(launch).toContain('run(lib.buildResumeArgs(resumeUuid, forwarded, words))')
    expect(script).toContain('launchCodex(id, conv.sourceCwd, conv.file)')
    expect(launch).toContain('run(forwarded)')
  })

  it('[host] nothing in the picker or its library edits the flags for another folder', () => {
    expect(lib).not.toHaveProperty('flagsForFolder')
    expect(script).not.toMatch(/flagsForFolder|developer_instructions/)
    const libText = readFileSync(join(__dirname, '../../../scripts/lib/codex-resume-picker-lib.js'), 'utf8')
    expect(libText).not.toMatch(/flagsForFolder|developer_instructions/)
  })
})
