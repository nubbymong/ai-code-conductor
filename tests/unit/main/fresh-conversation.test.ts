// 2.1.3-beta.31, planning #533 (plan D32): the main side of a Switch
// Account's "Start a new conversation", taken from open PR #651 and
// re-applied at today's resume picks. The spawn option `freshConversation`
// may only REMOVE a resume: only `true` drops a target, and nothing ever
// makes one up. The helper is pinned directly; its wiring at each pick is
// read from the source (the PR's own idiom, as
// account-profiles-owner-only-wiring.test.ts does), because the terminal
// manager's spawn and the IPC door are not started by this unit test. The
// picks are driven for real in pty-held-restart-resume.test.ts (Claude Code)
// and in the other local CLI's resume-launch test; the session helper's
// launch on another machine in claude-remote-resume.test.ts.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { resumeUnlessFresh, startsFresh } from '../../../src/main/fresh-conversation'
import { spawnOptionsSchema } from '../../../src/main/ipc/pty-handlers'

const ROOT = path.join(__dirname, '..', '..', '..')
/** A source file with its whole-line comments taken out. */
function code(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n').replace(/^[ \t]*\/\/.*$/gm, '')
}

/** Every provider's own local launch (src/main/providers/<id>/local-launch.ts). */
function localLaunchFiles(): string[] {
  const dir = path.join(ROOT, 'src', 'main', 'providers')
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'local-launch.ts')))
    .map((d) => path.posix.join('src/main/providers', d.name, 'local-launch.ts'))
}

const target = { uuid: '671210ff-e528-4528-ae98-928a2b6d68ab', cwd: 'C:/wt' }

describe('resumeUnlessFresh', () => {
  it('drops the target only for freshConversation === true', () => {
    expect(resumeUnlessFresh({ freshConversation: true }, target)).toBeUndefined()
    expect(resumeUnlessFresh({ freshConversation: false }, target)).toBe(target)
    expect(resumeUnlessFresh({}, target)).toBe(target)
    expect(resumeUnlessFresh(undefined, target)).toBe(target)
    expect(resumeUnlessFresh(null, target)).toBe(target)
    for (const v of ['true', 1, {}, [], null]) {
      expect(resumeUnlessFresh({ freshConversation: v }, target), String(v)).toBe(target)
    }
  })

  it('never invents a target', () => {
    expect(resumeUnlessFresh({ freshConversation: true }, undefined)).toBeUndefined()
    expect(resumeUnlessFresh({ freshConversation: false }, undefined)).toBeUndefined()
    expect(resumeUnlessFresh(undefined, undefined)).toBeUndefined()
  })

  it('reads a narrower view of the same options object (a provider\'s own type that does not name the field)', () => {
    const asSpawned: { resume?: typeof target; freshConversation?: boolean } = { resume: target, freshConversation: true }
    const narrowed: { resume?: typeof target } = asSpawned
    expect(resumeUnlessFresh(narrowed, narrowed.resume)).toBeUndefined()
    expect(startsFresh(narrowed)).toBe(true)
    expect(startsFresh({ resume: target })).toBe(false)
  })
})

describe('spawnOptionsSchema.freshConversation (the door)', () => {
  const base = { cwd: 'C:/proj', cols: 80, rows: 24 }
  it('accepts a boolean or nothing', () => {
    expect(spawnOptionsSchema.safeParse({ ...base, freshConversation: true }).success).toBe(true)
    expect(spawnOptionsSchema.safeParse({ ...base, freshConversation: false }).success).toBe(true)
    expect(spawnOptionsSchema.safeParse(base).success).toBe(true)
  })
  it('refuses anything else', () => {
    for (const v of ['true', 1, {}, null]) {
      expect(spawnOptionsSchema.safeParse({ ...base, freshConversation: v }).success, String(v)).toBe(false)
    }
  })
})

describe('wiring: every resume pick goes through resumeUnlessFresh, wrapping the target it had', () => {
  const mgr = code('src/main/pty-manager.ts')
  const handlers = code('src/main/ipc/pty-handlers.ts')

  it('the launch gate\'s folder check (managedLaunchGateDirs)', () => {
    const gate = mgr.slice(mgr.indexOf('function managedLaunchGateDirs('), mgr.indexOf('function managedPickerLaunch('))
    expect(gate).toContain('const target = resumeUnlessFresh(options, options?.resume ?? getLastResumeTarget(sessionId))')
    expect(gate).not.toMatch(/const target = options\?\.resume/)
  })

  it('Claude Code\'s pick: the persisted target, else the self-captured one, consumed first either way', () => {
    expect(mgr).toMatch(/clearLastResumeTarget\(sessionId\)\s*const effectiveTarget = resumableTarget\(sessionId, resumeUnlessFresh\(options, persistedTarget \?\? selfCapturedTarget\)\)/)
  })

  it('pty-manager reads the option nowhere else (the two picks only)', () => {
    expect(mgr.match(/resumeUnlessFresh\(/g)).toHaveLength(2)
    expect(mgr).not.toMatch(/options\??\.freshConversation/)
  })

  it('each provider\'s local launch: its resume pick wraps the target it had', () => {
    const files = localLaunchFiles()
    expect(files.length).toBeGreaterThan(0)
    for (const f of files) {
      const src = code(f)
      if (!/let resumeTarget = /.test(src)) continue
      expect(src, f).toMatch(/let resumeTarget = resumeUnlessFresh\(options, options\?\.resume \?\? \(/)
      expect(src.match(/resumeUnlessFresh\(/g), f).toHaveLength(1)
    }
    expect(files.some((f) => /let resumeTarget = resumeUnlessFresh\(/.test(code(f)))).toBe(true)
  })

  // Review BLOCKER 2: a tab through the session helper on another machine.
  // Driven for real in tests/unit/remote-helper/claude-remote-resume.test.ts.
  it('the session helper\'s launch: the kept conversation, a restored one and the resume all drop for it', () => {
    const helper = code('src/main/remote-helper/index.ts')
    expect(helper).toContain('const fresh = startsFresh(options)')
    expect(helper).toContain('if (fresh) conversations.delete(sessionId)')
    expect(helper).toContain('const saved = savedConversation(resumeUnlessFresh(options, options.resume))')
    expect(helper).toMatch(/const resumes = !fresh && \(marked \|\| route\.noReattach === true\s*\?/)
    expect(helper).toContain('const kept = remote.conversationOf && !pick ? resumeUnlessFresh(options, conversations.get(sessionId)) : undefined')
    expect(helper).not.toMatch(/conversations\.get\(sessionId\) : undefined/)
  })

  it('the door: a spawn that starts a new conversation carries nothing into the other account first', () => {
    expect(handlers).toContain('if (!options?.resume && !options?.useResumePicker && options?.freshConversation !== true) carry = await carryForRespawn(')
  })
})
