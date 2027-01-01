// 2.1.3-beta.31 (plan D32): the main side of a Switch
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
//
// The review's open point 3: a start that asks for a new conversation but is
// refused at the door (its provider is off, another copy of its config runs)
// never reaches a pick, so the door lets go of what each keeper holds for the
// tab FIRST (dropResumeAtFreshStart, registered by each keeper). The registry
// is pinned here; the door's order in pty-spawn-provider-off.test.ts; each
// keeper's own drop in pty-held-restart-resume.test.ts and
// claude-remote-resume.test.ts.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { dropResumeAtFreshStart, onFreshStart, resumeUnlessFresh, startsFresh, startsWhenStarted } from '../../../src/main/fresh-conversation'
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

describe('\'when-started\' (a config\'s New conversation each time, before the start is known to be real)', () => {
  it('is not a new conversation yet: nothing is dropped or let go of for it', () => {
    const options = { freshConversation: 'when-started' }
    expect(startsWhenStarted(options)).toBe(true)
    expect(startsFresh(options)).toBe(false)
    expect(resumeUnlessFresh(options, 'target')).toBe('target')
    const told: string[] = []
    onFreshStart((id) => { told.push(id) })
    dropResumeAtFreshStart('s-when', options)
    expect(told).not.toContain('s-when')
    for (const v of [true, false, 'true', 'whenstarted', undefined, null]) expect(startsWhenStarted({ freshConversation: v }), String(v)).toBe(false)
    expect(startsWhenStarted(undefined)).toBe(false)
  })
})

describe('dropResumeAtFreshStart (the first step of the door)', () => {
  it('tells every registered keeper, with the tab and the request, for freshConversation === true only', () => {
    const seen: Array<[string, object]> = []
    onFreshStart((id, o) => { seen.push([id, o]) })
    const asked = { freshConversation: true, cwd: 'C:/w' }
    dropResumeAtFreshStart('tab-a', asked)
    expect(seen).toEqual([['tab-a', asked]])
    seen.length = 0
    for (const o of [{ freshConversation: false }, {}, { freshConversation: 'true' }, { freshConversation: 1 }, { freshConversation: {} }, undefined, null]) {
      dropResumeAtFreshStart('tab-a', o as never)
    }
    expect(seen).toEqual([])
  })

  it('a keeper that throws leaves the others told and the door going on', () => {
    const seen: string[] = []
    onFreshStart(() => { throw new Error('this keeper could not drop') })
    onFreshStart((id) => { seen.push(id) })
    expect(() => dropResumeAtFreshStart('tab-b', { freshConversation: true })).not.toThrow()
    expect(seen).toContain('tab-b')
  })
})

describe('spawnOptionsSchema.freshConversation (the door)', () => {
  const base = { cwd: 'C:/proj', cols: 80, rows: 24 }
  it('accepts a boolean or nothing', () => {
    expect(spawnOptionsSchema.safeParse({ ...base, freshConversation: true }).success).toBe(true)
    expect(spawnOptionsSchema.safeParse({ ...base, freshConversation: false }).success).toBe(true)
    expect(spawnOptionsSchema.safeParse(base).success).toBe(true)
  })
  it('accepts its second value', () => {
    expect(spawnOptionsSchema.safeParse({ cwd: 'C:/w', freshConversation: 'when-started' }).success).toBe(true)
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
  const prepare = code('src/main/providers/claude/prepare.ts')

  it('the launch gate\'s folder check (Claude Code\'s gateDirs)', () => {
    const gate = prepare.slice(prepare.indexOf('function gateDirs('), prepare.indexOf('export function askGitCeiling('))
    // The manager's door that reads the target and keeps it (LocalLaunchCore.resumeTargetOf).
    expect(gate).toContain('const target = resumeUnlessFresh(options, options?.resume ?? core.resumeTargetOf(sessionId))')
    expect(gate).not.toMatch(/const target = options\?\.resume/)
  })

  it('Claude Code\'s pick: the persisted target, else the self-captured one, consumed first either way', () => {
    // S2.10: the launch bindings' door by its own name (pty-manager.ts's takeLastResumeTarget, a pass-through, went).
    // The pick is Claude Code's start's (its package's local launch), moved from the manager with the rest of that branch.
    expect(code('src/main/providers/claude/local-launch.ts')).toMatch(/const selfCapturedTarget = resumeTargetTaken\(sessionId\)\s*const effectiveTarget = resumableTarget\(sessionId, resumeUnlessFresh\(options, persistedTarget \?\? selfCapturedTarget\)\)/)
  })

  it('the terminal manager reads the option nowhere (Claude Code\'s two picks are its preparation\'s and its start\'s)', () => {
    expect(mgr).not.toMatch(/resumeUnlessFresh\(/)
    expect(prepare.match(/resumeUnlessFresh\(/g)).toHaveLength(1)
    expect(code('src/main/providers/claude/local-launch.ts').match(/resumeUnlessFresh\(/g)).toHaveLength(1)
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
    expect(helper).toMatch(/const resumes = !fresh && !whenStarted && \(marked \|\| route\.noReattach === true\s*\?/)
    // 2.1.3-beta.42 (PARI42 PR 4): the record holds an id or none (an empty one holds none), and only an id is handed on, with its machine.
    expect(helper).toContain('const kept = remote.conversationOf && !pick && !whenStarted ? resumeUnlessFresh(options, held?.id ? { id: held.id, cwd: held.cwd, ...(held.did ? { did: held.did } : {}) } : undefined) : undefined')
    expect(helper).not.toMatch(/conversations\.get\(sessionId\) : undefined/)
  })

  // The review's open point 3: each keeper registers its drop, and the door runs them FIRST.
  it('each keeper of a conversation registers its drop: the target the terminal manager captured, the one a Restart kept, the conversation the session helper kept', () => {
    // S2.7, second part: the target is the Claude Code tab slot's; the fresh start's drop goes through the launch bindings.
    // S2.10: registered by the door's own name (pty-manager.ts's dropLastResumeTarget, a pass-through to it, went).
    expect(mgr).toMatch(/import \{[^}]*\bresumeTargetDropped\b[^}]*\} from '\.\/sessions\/launch-bindings'/)
    expect(mgr).toMatch(/onFreshStart\(resumeTargetDropped\)/)
    expect(code('src/main/restart-resume-target.ts')).toContain('onFreshStart((sessionId) => { keptByRestart.delete(sessionId) })')
    const helper = code('src/main/remote-helper/index.ts')
    expect(helper).toMatch(/onFreshStart\(\(sessionId, options\) => \{\s*conversations\.delete\(sessionId\)\s*if \(\(options as \{ readonly ssh\?: unknown \}\)\.ssh\) freshAsked\.add\(sessionId\)\s*\}\)/)
  })

  it('the door tells them first: after the schema, before the provider rule, the one-at-a-time rule and every other refusal', () => {
    const at = (s: string): number => {
      const i = handlers.indexOf(s)
      expect(i, s).toBeGreaterThan(-1)
      return i
    }
    // Once at the door, for a new conversation asked outright. One asked once it starts ('when-started', a config's New
    // conversation each time) is let go of by the start itself, where its process runs, and never for a session taken over.
    expect(handlers.match(/dropResumeAtFreshStart\(/g)).toHaveLength(1)
    expect(mgr).toContain('if (!takenOver) dropResumeAtFreshStart(sessionId, options)')
    expect(mgr.indexOf('if (!takenOver) dropResumeAtFreshStart(sessionId, options)')).toBeGreaterThan(mgr.indexOf('run = adoptRun('))
    const drop = at('dropResumeAtFreshStart(sessionId, options)')
    expect(at('spawnOptionsSchema.parse(')).toBeLessThan(drop)
    expect(drop).toBeLessThan(at('providerLaunchRefusal(launchProvider)'))
    expect(drop).toBeLessThan(at('claimConfigLaunch(sessionId, options,'))
  })

  it('a tab that asked and has no conversation of its own yet asks again at the session helper, until a hook event names one', () => {
    const helper = code('src/main/remote-helper/index.ts')
    expect(helper).toContain('if (freshAsked.has(sessionId) && !startsFresh(options)) options = { ...options, freshConversation: true } as RemoteSpawnOptions')
    // 2.1.3-beta.42 (PARI42 PR 4): one place keeps it (id, folder and machine), and a conversation of its own ends the ask.
    expect(helper).toMatch(/conversations\.set\(appPtyId, \{ id, cwd, did \}\)\s*freshAsked\.delete\(appPtyId\)/)
    expect(helper).toMatch(/if \(restart\) return[\s\S]*freshAsked\.delete\(sessionId\)/)
  })

  it('the door: a spawn that starts a new conversation carries nothing into the other account first', () => {
    expect(handlers).toContain('if (!options?.resume && !options?.useResumePicker && !options?.freshConversation) carry = await carryForRespawn(')
  })
})
