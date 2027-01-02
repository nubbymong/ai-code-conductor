// The count of token files one local Claude Code start writes, pinned to the
// code (2.1.3-beta.35). A start sets aside that
// many owner-only files before its spawn (hooks/session-token-files.ts
// TOKEN_FILES_PER_START, TOKEN_FILES_WAY_BACK, TOKEN_FILES_RESERVED_PER_START);
// a write it did not count would take the shared store's, and with tabs
// started together the store could be dry by then. So every call of a writer
// that can carry a session's token is listed here, by its text, with what it
// adds to one start, and this fails when a writer or a call is added, moved
// or changed: count it into the constants, then list it here.
//
// Reads source files only: nothing is started, and no file's access list is
// read or written.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import {
  TOKEN_FILES_PER_START, TOKEN_FILES_WAY_BACK, TOKEN_FILES_RESERVED_PER_START, TOKEN_FILES_PER_TAKE_OVER,
} from '../../../src/main/hooks/session-token-files'

const MAIN = resolve(__dirname, '..', '..', '..', 'src', 'main')

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.ts$/.test(e.name)) out.push(p)
  }
  return out
}

/** The source with its comments removed (a block comment, and a line
 *  comment not inside a URL's `//`). */
function code(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
    .join('\n')
}

/** Every call of `name` in `src` (not its definition), its text from the
 *  name to the matching parenthesis, spaces made single. */
function callsOf(src: string, name: string): string[] {
  const out: string[] = []
  const re = new RegExp(`(?<![\\w$.])${name}\\(`, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(src)) !== null) {
    const before = src.slice(Math.max(0, m.index - 9), m.index)
    if (/function\s*$/.test(before)) continue
    let depth = 0
    let end = m.index + name.length
    for (; end < src.length; end++) {
      if (src[end] === '(') depth++
      else if (src[end] === ')') { depth--; if (depth === 0) break }
    }
    out.push(src.slice(m.index, end + 1).replace(/\s+/g, ' '))
  }
  return out
}

const files = walk(MAIN).map((abs) => [relative(MAIN, abs).split(sep).join('/'), code(readFileSync(abs, 'utf8'))] as const)
/** `name`'s calls across src/main, as `<file> :: <call>`, sorted. */
function sitesOf(name: string, only?: string): string[] {
  return files
    .filter(([rel]) => only === undefined || rel === only)
    .flatMap(([rel, src]) => callsOf(src, name).map((c) => `${rel} :: ${c}`))
    .sort()
}

describe('the token files one local Claude Code start writes', () => {
  it('are counted in the constants: five at a start under the helper, two more when its holder refuses the launch, one at a take-over', () => {
    expect(TOKEN_FILES_PER_START).toBe(5)
    expect(TOKEN_FILES_WAY_BACK).toBe(2)
    expect(TOKEN_FILES_RESERVED_PER_START).toBe(TOKEN_FILES_PER_START + TOKEN_FILES_WAY_BACK)
    // What a take-over writes. A start sets aside a whole start's all the same:
    // the take-over can be refused, and the
    // start then goes on as a fresh launch.
    expect(TOKEN_FILES_PER_TAKE_OVER).toBe(1)
  })

  // Each writer of a token file, and each call of it, with what that call
  // adds to one start: [start, way back, take-over].
  const WRITES: ReadonlyArray<readonly [string, readonly [number, number, number]]> = [
    // The one writer every token goes through, and its two callers.
    ['hooks/per-session-settings.ts :: writeSessionTokenFile(filePath, statusUrl, { sessionId })', [0, 0, 0]],
    ['hooks/per-session-settings.ts :: writeSessionTokenFile(filePath, JSON.stringify(data, null, 2), { holdsSecret, sessionId })', [0, 0, 0]],
    ['hooks/session-hooks-writer.ts :: writeSessionTokenFile(file, JSON.stringify(data, null, 2), { holdsSecret, sessionId })', [0, 0, 0]],
  ]
  it('every token goes through writeSessionTokenFile, called in two files only', () => {
    expect(sitesOf('writeSessionTokenFile').filter((s) => !s.startsWith('hooks/session-token-files.ts'))).toEqual(WRITES.map(([s]) => s).sort())
  })

  // per-session-settings.ts's own JSON writer: which calls carry a secret.
  const JSON_SECURELY: ReadonlyArray<readonly [string, readonly [number, number, number]]> = [
    // The settings file before its hooks: no token.
    ['hooks/per-session-settings.ts :: writeJsonSecurely(sesPath, sesCfg, false, sessionId)', [0, 0, 0]],
    // The MCP config's own write (atomicJsonWrite), with the server in it: counted below.
    ['hooks/per-session-settings.ts :: writeJsonSecurely(filePath, data, holdsSecret, sessionId)', [0, 0, 0]],
    // 5. its MCP config switched to the helper's relay.
    ['hooks/per-session-settings.ts :: writeJsonSecurely(cfgPath, next, true, a.sessionId)', [1, 0, 0]],
    // and back, when the holder refuses the launch.
    ['hooks/per-session-settings.ts :: writeJsonSecurely(cfgPath, { ...(now as Record<string, unknown>), mcpServers: { ...(nowServers as Record<string, unknown>), conductor: loopback } }, true, a.sessionId)', [0, 1, 0]],
  ]
  // 3. its MCP config with the app's server in it.
  const ATOMIC_JSON: ReadonlyArray<readonly [string, readonly [number, number, number]]> = [
    ["hooks/per-session-settings.ts :: atomicJsonWrite(cfgPath, cfg, 'conductor' in mcpServers, sessionId)", [1, 0, 0]],
  ]
  // session-hooks-writer.ts's own JSON writer.
  const HOOKS_JSON: ReadonlyArray<readonly [string, readonly [number, number, number]]> = [
    // 2. the hooks (injectHooks) and 4. the hooks switched to the helper
    // (switchHooksToHelper): the same text, twice.
    ['hooks/session-hooks-writer.ts :: writeJson(a.settingsPath, settings, true, a.sessionId)', [1, 0, 0]],
    ['hooks/session-hooks-writer.ts :: writeJson(a.settingsPath, settings, true, a.sessionId)', [1, 0, 0]],
    // and back, when the holder refuses the launch.
    ['hooks/session-hooks-writer.ts :: writeJson(a.settingsPath, now, true, a.sessionId)', [0, 1, 0]],
    // The hooks taken out (removeHooks): no token.
    ['hooks/session-hooks-writer.ts :: writeJson(a.settingsPath, settings, false, undefined)', [0, 0, 0]],
  ]
  // 1. its status line's address: at a start (writeLocalSessionSettings), and
  // at a take-over of a session the update kept; the kept session's empty
  // file carries no token.
  const STATUS_URL: ReadonlyArray<readonly [string, readonly [number, number, number]]> = [
    ['hooks/per-session-settings.ts :: writeLocalSessionStatusUrl(sessionId, statusUrl)', [1, 0, 0]],
    ['providers/claude/lifecycle.ts :: writeLocalSessionStatusUrl(sessionId, url)', [0, 0, 1]],
    ["sessions/launch-bindings.ts :: writeLocalSessionStatusUrl(kept.sessionId, '')", [0, 0, 0]],
  ]

  it('each call of a writer that can carry a token is listed, with what it adds to a start; nothing else calls them', () => {
    expect(sitesOf('writeJsonSecurely', 'hooks/per-session-settings.ts')).toEqual(JSON_SECURELY.map(([s]) => s).sort())
    expect(sitesOf('atomicJsonWrite', 'hooks/per-session-settings.ts')).toEqual(ATOMIC_JSON.map(([s]) => s).sort())
    expect(sitesOf('writeJson', 'hooks/session-hooks-writer.ts')).toEqual(HOOKS_JSON.map(([s]) => s).sort())
    expect(sitesOf('writeLocalSessionStatusUrl')).toEqual(STATUS_URL.map(([s]) => s).sort())
    // The writers' own callers: one spawn each, and the helper's two
    // switches, at a holder's launch, both by Claude Code's package: the hooks
    // (SessionProvider.useHelperHooks, which the helper's wiring and manager
    // alone call) and the tool file (SessionProvider.useHelperTools, which its
    // wiring alone calls).
    expect(sitesOf('writeLocalSessionSettings').map((s) => s.split(' :: ')[0])).toEqual(['providers/claude/local-launch.ts'])
    expect(sitesOf('injectHooks').map((s) => s.split(' :: ')[0])).toEqual(['providers/claude/local-launch.ts'])
    expect(sitesOf('writeLocalSessionMcpConfig').map((s) => s.split(' :: ')[0])).toEqual(['providers/claude/local-launch.ts'])
    expect(sitesOf('switchHooksToHelper').map((s) => s.split(' :: ')[0])).toEqual(['providers/claude/hooks.ts'])
    expect(files.filter(([, src]) => /(?<!'session)\.useHelperHooks\b/.test(src)).map(([rel]) => rel).sort()).toEqual(['session-helper/app-wiring.ts', 'session-helper/manager.ts'])
    expect(sitesOf('switchMcpConfigToHelper').map((s) => s.split(' :: ')[0])).toEqual(['providers/claude/held-tools.ts'])
    expect(files.filter(([, src]) => /(?<!'session)\.useHelperTools\b/.test(src)).map(([rel]) => rel).sort()).toEqual(['session-helper/app-wiring.ts'])
  })

  it('what the listed calls add up to is what the constants say', () => {
    const all = [...WRITES, ...JSON_SECURELY, ...ATOMIC_JSON, ...HOOKS_JSON, ...STATUS_URL]
    const sum = (i: number): number => all.reduce((n, [, adds]) => n + adds[i], 0)
    expect(sum(0), 'a start').toBe(TOKEN_FILES_PER_START)
    expect(sum(1), 'its way back').toBe(TOKEN_FILES_WAY_BACK)
    expect(sum(2), 'a take-over').toBe(TOKEN_FILES_PER_TAKE_OVER)
  })

  it('the rules here can fail (verify the verifier)', () => {
    expect(callsOf(code('a(); export function a(x) { b(c(1)) }\n// a(2)'), 'a')).toEqual(['a()'])
    expect(callsOf('a(1)\n// a(2)', 'a'), 'a comment is code until code() strips it').toEqual(['a(1)', 'a(2)'])
    expect(callsOf(code('x.a(1); a(f(2), 3)\n/* a(4) */'), 'a')).toEqual(['a(f(2), 3)'])
    expect(code("const u = 'http://h/x' // a(1)")).toBe("const u = 'http://h/x' ")
  })
})
