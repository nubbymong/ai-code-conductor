// The app asks for an account's usage under its own name (src/shared/app-name.ts): the usage read, with the app's
// version, and the statusline script, which is written once and kept, with the name alone.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const asked = vi.hoisted(() => [] as Array<{ headers: Record<string, string> }>)
vi.mock('https', () => {
  const request = (o: { headers: Record<string, string> }, cb: (res: unknown) => void) => {
    asked.push(o)
    const res = { statusCode: 200, headers: {}, on: (e: string, f: (c?: string) => void) => { if (e === 'data') f('{}'); if (e === 'end') f() } }
    return { on: () => {}, destroy: () => {}, end: () => cb(res) }
  }
  return { request, default: { request } }
})
vi.mock('../../../../src/main/account-profiles', () => ({ getProfileConfigDir: () => '' }))

import { claudeUsageRead } from '../../../../src/main/providers/claude/usage-read'
import { SHIM_GATHER_JS } from '../../../../src/main/providers/claude/statusline-gather'

const SRC = resolve(__dirname, '..', '..', '..', '..', 'src')
const sourceFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? sourceFiles(join(dir, e.name)) : /\.(ts|tsx|js|mjs|cjs)$/.test(e.name) ? [join(dir, e.name)] : [])

afterEach(() => { vi.unstubAllGlobals(); asked.length = 0 })

describe('the name in a usage request', () => {
  it('the usage read names the app, with its version', async () => {
    vi.stubGlobal('__APP_VERSION__', '9.9.9-beta.1')
    expect(await claudeUsageRead.fetch('made-up')).toEqual({ ok: true, data: {} })
    expect(asked.map((o) => o.headers['User-Agent'])).toEqual(['AI-Dev-Conductor/9.9.9-beta.1'])
  })

  it('the statusline script names the app alone: a version would rewrite the deployed script at every release', () => {
    expect([...SHIM_GATHER_JS.matchAll(/'User-Agent':'([^']*)'/g)].map((m) => m[1])).toEqual(['AI-Dev-Conductor'])
  })

  it('no request in the source names itself as Claude Code', () => {
    const named = sourceFiles(SRC).filter((f) => /claude-code\/\d/.test(readFileSync(f, 'utf8')))
    expect(named).toEqual([])
  })
})
