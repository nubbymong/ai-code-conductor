// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the Ask
// Conductor mod's folder (src/main/ask-conductor/ask-mod.ts).
//  - Only a Claude Code that takes the mod gets it (ASK_MOD_MIN_CLAUDE_CODE,
//    2.1.337); an older or unread one runs plain Ask Conductor, nothing
//    rebuilt and no error.
//  - The folder is rebuilt from nothing before each such launch: what a
//    session (or Claude Code, which writes its type files into a plugin
//    folder it watches) left there is gone, and the app's own five files are
//    written. A link inside is removed as a link: ask-mod-links.test.ts,
//    which plants one and so runs in CI only; this file plants nothing.
//  - A folder that cannot be rebuilt gives no mod (logged by its code), never
//    a launch refused.
// The owner-only folder hardening is the app's own (account-profiles.ts) and
// is stood in for here: this file changes no permission on disk.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { APP_NAME } from '../../../src/shared/app-name'

const h = vi.hoisted(() => ({ warns: [] as string[], failWrite: null as null | string }))

vi.mock('../../../src/main/account-profiles', async () => {
  const nodeFs = await import('fs')
  return {
    mkdirSecure: (dir: string) => { nodeFs.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => {},
    atomicWriteSecure: (file: string, data: Buffer | string) => {
      if (h.failWrite && file.endsWith(h.failWrite)) throw Object.assign(new Error(`EACCES: permission denied, open '${file}'`), { code: 'EACCES' })
      nodeFs.writeFileSync(file, data)
    },
  }
})
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: (m: string) => { h.warns.push(m) }, logError: vi.fn() }))

const mod = await import('../../../src/main/ask-conductor/ask-mod')

let root = ''
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-mod-'))
  h.warns = []
  h.failWrite = null
})
afterEach(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true })
})

const list = (dir: string): string[] => {
  const out: string[] = []
  const walk = (d: string, rel: string) => {
    for (const name of fs.readdirSync(d).sort()) {
      const p = path.join(d, name)
      const r = rel ? `${rel}/${name}` : name
      if (fs.lstatSync(p).isDirectory()) walk(p, r)
      else out.push(r)
    }
  }
  walk(dir, '')
  return out
}

describe('askModAllowed: the minimum Claude Code', () => {
  it('2.1.337 and later take the mod; earlier, unread or unparseable do not', () => {
    expect(mod.ASK_MOD_MIN_CLAUDE_CODE).toBe('2.1.337')
    for (const v of ['2.1.337', '2.1.341', '2.2.0', '3.0.0', '2.1.400-rc.1']) expect(mod.askModAllowed(v), v).toBe(true)
    for (const v of ['2.1.336', '2.1.278', '2.0.999', '1.9.999', null, undefined, '', 'latest', '2.1', '2.1.x']) expect(mod.askModAllowed(v as string | null), String(v)).toBe(false)
  })
})

describe('askModForLaunch: an older Claude Code falls back to plain Ask Conductor', () => {
  it('builds the folder only for a Claude Code that takes the mod, with the app\'s version for its welcome', () => {
    const built: Array<[string, string]> = []
    const build = (dir: string, app: string) => { built.push([dir, app]); return `${dir}/ask-mod` }
    expect(mod.askModForLaunch({ claudeVersion: '2.1.341', resourcesDir: '/res', appVersion: '2.1.3-beta.34' }, build)).toBe('/res/ask-mod')
    expect(mod.askModForLaunch({ claudeVersion: '2.1.300', resourcesDir: '/res', appVersion: '2.1.3-beta.34' }, build)).toBeNull()
    expect(mod.askModForLaunch({ claudeVersion: null, resourcesDir: '/res' }, build)).toBeNull()
    expect(built).toEqual([['/res', '2.1.3-beta.34']])
  })
})

describe('askModAhead: the version read afresh and the folder hardened off the main thread, bounded', () => {
  /** A stand-in for the reads: `fresh` answers after `after` ms (never: undefined),
   *  and an answer lands in main's cache, as the real probe's does. */
  function deps(o: { known: string | null; fresh?: string | null; after?: number; hardenAfter?: number; hardenThrows?: boolean; waitMs?: number }) {
    const log: string[] = []
    let cached = o.known
    return {
      log,
      deps: {
        probe: () => {
          log.push('probe')
          if (o.after === undefined) return new Promise<string | null>(() => {})
          return new Promise<string | null>((r) => setTimeout(() => { log.push('read'); if (o.fresh) cached = o.fresh; r(o.fresh ?? null) }, o.after))
        },
        peek: () => cached,
        mkdir: (dir: string) => { log.push(`mkdir ${path.basename(dir)}`) },
        harden: (dir: string, opts: { readBackAfterWrite: boolean }) => {
          log.push(`harden ${path.basename(dir)} ${opts.readBackAfterWrite}`)
          if (o.hardenThrows) return Promise.reject(new Error('x'))
          return new Promise<boolean>((r) => setTimeout(() => { log.push('hardened'); r(true) }, o.hardenAfter ?? 0))
        },
        waitMs: o.waitMs ?? 200,
      },
    }
  }

  it('a Claude Code not read at start-up, read in time: judged by that reading, and the folder hardened after it', async () => {
    const x = deps({ known: null, fresh: '2.1.341', after: 5 })
    expect(await mod.askModAhead('/res', x.deps)).toBe('2.1.341')
    expect(x.log).toEqual(['probe', 'read', 'mkdir ask-mod', 'harden ask-mod true', 'hardened'])
  })

  /** What askModAhead settles to, or 'held' when it has not within `ms`. */
  const within = (p: Promise<string | null>, ms: number) => Promise.race([p, new Promise<string>((r) => setTimeout(() => r('held'), ms))])

  it('a version main already knows takes the mod: used as it is with no wait, the folder hardened at once, a fresh reading started beside it', async () => {
    // The reading never answers, and the wait is long: a launch held for it would be 'held' here.
    const x = deps({ known: '2.1.341', waitMs: 30_000 })
    expect(await within(mod.askModAhead('/res', x.deps), 250)).toBe('2.1.341')
    expect(x.log).toEqual(['probe', 'mkdir ask-mod', 'harden ask-mod true', 'hardened'])
  })

  it('a fresh reading that lands after the launch went on is main\'s for the next one: rolled back below the floor, the next launch is judged by it', async () => {
    const back = deps({ known: '2.1.341', fresh: '2.1.300', after: 30 })
    expect(await within(mod.askModAhead('/res', back.deps), 250)).toBe('2.1.341')
    expect(back.log).not.toContain('read')
    await new Promise((r) => setTimeout(r, 120))
    expect(back.log).toContain('read')
    expect(await mod.askModAhead('/res', back.deps)).toBe('2.1.300')
    // And no folder is hardened for it.
    expect(back.log.filter((l) => l.startsWith('harden '))).toHaveLength(1)
  })

  it('Claude Code updated since start-up (main\'s reading is older, or none): the fresh reading wins, waited for', async () => {
    expect(await mod.askModAhead('/res', deps({ known: '2.1.330', fresh: '2.1.341', after: 1 }).deps)).toBe('2.1.341')
    expect(await mod.askModAhead('/res', deps({ known: null, fresh: '2.1.341', after: 1 }).deps)).toBe('2.1.341')
  })

  it('no answer in time, or none at all: main\'s last reading (unknown stays plain Ask Conductor), and nothing hardened for a Claude Code that takes no mod', async () => {
    const slow = deps({ known: null, waitMs: 30 })
    const t0 = Date.now()
    expect(await mod.askModAhead('/res', slow.deps)).toBeNull()
    expect(Date.now() - t0).toBeLessThan(2000)
    expect(slow.log).toEqual(['probe'])
    expect(await mod.askModAhead('/res', deps({ known: '2.1.341', fresh: null, after: 1 }).deps)).toBe('2.1.341')
    const old = deps({ known: '2.1.300', fresh: '2.1.300', after: 1 })
    expect(await mod.askModAhead('/res', old.deps)).toBe('2.1.300')
    expect(old.log).toEqual(['probe', 'read'])
  })

  it('a hardening that fails or runs past the wait never holds the launch or throws', async () => {
    expect(await mod.askModAhead('/res', deps({ known: '2.1.341', fresh: '2.1.341', after: 1, hardenThrows: true }).deps)).toBe('2.1.341')
    const t0 = Date.now()
    expect(await mod.askModAhead('/res', deps({ known: '2.1.341', fresh: '2.1.341', after: 1, hardenAfter: 5_000, waitMs: 30 }).deps)).toBe('2.1.341')
    expect(Date.now() - t0).toBeLessThan(2000)
  })
})

describe('ensureAskMod: rebuilt from nothing', () => {
  it('writes exactly the plugin manifest, the hooks list, the app\'s version and the two module files', () => {
    const dir = mod.ensureAskMod(root, '2.1.3-beta.34')
    expect(dir).toBe(path.join(root, 'ask-mod'))
    expect(list(dir!)).toEqual(['.claude-plugin/plugin.json', 'hooks/app.mjs', 'hooks/hooks.json', 'hooks/register.mjs', 'hooks/view.mjs'])
    expect(fs.readFileSync(path.join(dir!, 'hooks', 'app.mjs'), 'utf8')).toContain('export const APP_VERSION = "2.1.3-beta.34"')
    const manifest = JSON.parse(fs.readFileSync(path.join(dir!, '.claude-plugin', 'plugin.json'), 'utf8'))
    expect(manifest.name).toBe(mod.ASK_MOD_NAME)
    expect(JSON.parse(fs.readFileSync(path.join(dir!, 'hooks', 'hooks.json'), 'utf8'))).toEqual({ modules: ['./register.mjs'] })
    // The module files are the repository's own, byte for byte.
    const src = path.join(__dirname, '../../../src/main/ask-conductor/mod')
    expect(fs.readFileSync(path.join(dir!, 'hooks', 'register.mjs'))).toEqual(fs.readFileSync(path.join(src, 'register.mjs')))
    expect(fs.readFileSync(path.join(dir!, 'hooks', 'view.mjs'))).toEqual(fs.readFileSync(path.join(src, 'view.mjs')))
  })

  it('anything left there goes: a session\'s file, Claude Code\'s type files, a changed module', () => {
    const dir = mod.ensureAskMod(root)!
    fs.writeFileSync(path.join(dir, 'hooks', 'register.mjs'), 'export const register = () => {}')
    fs.mkdirSync(path.join(dir, '.claude-plugin', 'types', 'claude-code'), { recursive: true })
    fs.writeFileSync(path.join(dir, '.claude-plugin', 'types', 'claude-code', 'index.d.ts'), 'x')
    fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{}')
    fs.writeFileSync(path.join(dir, 'hooks', 'extra.mjs'), 'x')
    expect(mod.ensureAskMod(root)).toBe(dir)
    expect(list(dir)).toEqual(['.claude-plugin/plugin.json', 'hooks/app.mjs', 'hooks/hooks.json', 'hooks/register.mjs', 'hooks/view.mjs'])
    expect(fs.readFileSync(path.join(dir, 'hooks', 'register.mjs'), 'utf8')).not.toBe('export const register = () => {}')
  })

  it('a folder that cannot be written gives no mod, logged by its code, never its path', () => {
    h.failWrite = 'register.mjs'
    expect(mod.ensureAskMod(root)).toBeNull()
    expect(h.warns).toHaveLength(1)
    expect(h.warns[0]).toContain('EACCES')
    expect(h.warns[0]).not.toContain(root)
  })
})

describe('the app\'s version written for the welcome', () => {
  it('a version alone, as a string the module exports; anything else is no version', () => {
    expect(mod.askModAppModule('2.1.3-beta.34')).toBe(`// Written by the app before this Ask Conductor launch.\nexport const APP_NAME = "${APP_NAME}"\nexport const APP_VERSION = "2.1.3-beta.34"\n`)
    for (const bad of ['', '2.1', 'x"; process.exit(1); "', '2.1.3\nexport const y = 1', '1.2.3-' + 'a'.repeat(40)]) {
      expect(mod.askModAppModule(bad), bad).toContain('export const APP_VERSION = ""')
    }
    const app = mod.askModFiles('2.1.3-beta.34').find(([rel]) => rel === path.join('hooks', 'app.mjs'))
    expect(app?.[1].toString('utf8')).toBe(mod.askModAppModule('2.1.3-beta.34'))
  })
})

describe('the mod names no other session and no secret', () => {
  it('its files reach only the conductor server\'s read-only app_state tool', () => {
    const files = mod.askModFiles().map(([, b]) => b.toString('utf8')).join('\n')
    // The one tool it calls, on the session's own conductor connection.
    expect(files).toContain("const SERVER = 'conductor'")
    expect(files).toContain("const TOOL = 'app_state'")
    // It runs nothing, writes nothing, fetches nothing.
    for (const call of ['$.process', '$.fs.write', '$.http', '$.tool.register', '$.store', 'prompt.submit', "'tool.call'"]) expect(files, call).not.toContain(call)
  })
})
