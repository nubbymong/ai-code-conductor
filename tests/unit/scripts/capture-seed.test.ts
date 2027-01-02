/**
 * The README staging (scripts/readme-shots/stage): its Codex accounts go
 * through the app's own registry transitions (scripts/capture-seed.ts), and
 * its stand-in Claude names no real folder.
 *
 * [host] The launch environment it shares (scripts/capture-env.ts): home, app
 * data and temp folders inside the throwaway data root, and no real Claude or
 * Codex on its PATH.
 *
 * Writes only inside folders this file makes (its own prefix, directly in the
 * temp folder), removed by that prefix and parent alone. Spawns nothing.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'fs'
import { basename, delimiter, dirname, join, relative, resolve, isAbsolute } from 'path'
import { tmpdir } from 'os'
import { createRequire } from 'module'
import { buildCodexRegistry, type CodexSeedAccount } from '../../../scripts/capture-seed'
import { captureFakeBinDir, captureHomeDir, captureLaunchEnv, captureTempDir, pathWithoutAssistantClis } from '../../../scripts/capture-env'
import { codexPlainWrapperDir } from '../../../src/main/providers/codex/hooks'
import { checkRegistryInvariants } from '../../../src/shared/providers'
import { channelForVersion } from '../../../src/shared/build-identity'

const PREFIX = 'ccc-test-capture-seed-'
const made: string[] = []
afterEach(() => {
  for (const d of made.splice(0)) if (dirname(d) === tmpdir() && basename(d).startsWith(PREFIX)) rmSync(d, { recursive: true, force: true })
})
const root = (extra = ''): string => {
  const d = mkdtempSync(join(tmpdir(), PREFIX + extra))
  made.push(d)
  return d
}
const inside = (child: string, parent: string): boolean => {
  const r = relative(parent, child)
  return r !== '' && !r.startsWith('..') && !isAbsolute(r)
}
describe('the README staging (P4.11 recapture of the README images)', () => {
  const stage = resolve(__dirname, '..', '..', '..', 'scripts', 'readme-shots', 'stage')
  const C = createRequire(join(stage, 'content.js'))(join(stage, 'content.js')) as {
    CODEX_ACCOUNTS: Array<CodexSeedAccount & { key: string }>
    CONFIGS: Array<{ id: string; provider: string; codexAccountKey?: string; profileKey?: string }>
    SESSIONS: Array<{ provider?: string; codexAccountKey?: string }>
    channelOf: (version: string) => string
  }

  // Mutation to prove this can fail: the seed names a channel itself.
  it('[host] the sample install is on the update channel its version comes from', () => {
    const versions = ['2.2.0', '2.2.0-rc.2', '2.2.1-beta.1']
    expect(versions.map((v) => C.channelOf(v))).toEqual(['stable', 'beta', 'beta'])
    // The app's own rule says the same.
    expect(versions.map((v) => channelForVersion(v))).toEqual(versions.map((v) => C.channelOf(v)))
    expect(readFileSync(join(stage, 'seed.js'), 'utf8').match(/updateChannel: [^,]+,/g)).toEqual(['updateChannel: C.channelOf(APP_VERSION),'])
  })

  it('[host] its Codex accounts build a valid registry through the app\'s transitions: a default and a reviewer', () => {
    const doc = buildCodexRegistry(C.CODEX_ACCOUNTS, 1_780_000_000_000)
    expect(checkRegistryInvariants(doc)).toEqual([])
    const codex = doc.accounts.filter((a) => a.providerId === 'codex')
    expect(codex.filter((a) => a.isProviderDefault === true)).toHaveLength(1)
    expect(codex.filter((a) => a.isReviewerDefault === true)).toHaveLength(1)
    for (const a of C.CODEX_ACCOUNTS) expect(a.label).toMatch(/@example\.(com|org|net|io|co|dev)$/)
  })

  it('[host] its Codex config and session name a staged Codex account, not a Claude profile', () => {
    const keys = new Set(C.CODEX_ACCOUNTS.map((a) => a.key))
    const codexConfigs = C.CONFIGS.filter((c) => c.provider === 'codex')
    expect(codexConfigs.length).toBeGreaterThan(0)
    for (const c of codexConfigs) { expect(keys.has(c.codexAccountKey as string)).toBe(true); expect(c.profileKey).toBeUndefined() }
    for (const s of C.SESSIONS.filter((x) => x.provider === 'codex')) expect(keys.has(s.codexAccountKey as string)).toBe(true)
  })

  // The seed's staging-root guard and its C:\dev rules are behaviour-tested in
  // readme-stage.test.ts (P4.11 review C-5).
  it('[host] the fake Claude has no real default folder', () => {
    const fake = readFileSync(join(stage, 'fake-claude.js'), 'utf8')
    expect(fake).not.toMatch(/AppData\/Local\/AI Code Conductor/)
    expect(fake).not.toMatch(/C:\/Users\/User/)
  })
})

describe('the capture launch environment (P4.11, P411-3)', () => {
  it('[host] puts the app data and temp folders in the data root and the stand-in CLIs first on a PATH without any real Claude or Codex', () => {
    const r = root()
    const withClaude = join(r, 'pathdirs', 'npm')
    const withCodex = join(r, 'pathdirs', 'standalone')
    const plain = join(r, 'pathdirs', 'tools')
    for (const d of [withClaude, withCodex, plain]) mkdirSync(d, { recursive: true })
    writeFileSync(join(withClaude, 'claude.cmd'), '')
    writeFileSync(join(withCodex, 'codex.exe'), '')
    writeFileSync(join(plain, 'tool.exe'), '')
    const real = 'C:\\Users\\someone'
    const env = captureLaunchEnv(r, {
      Path: [withClaude, plain, withCodex, ''].join(delimiter), USERPROFILE: real, LOCALAPPDATA: `${real}\\AppData\\Local`, APPDATA: `${real}\\AppData\\Roaming`,
      TEMP: `${real}\\AppData\\Local\\Temp`, TMP: `${real}\\AppData\\Local\\Temp`, CODEX_HOME: `${real}\\.codex`,
    })
    const home = captureHomeDir(r)
    expect(env.LOCALAPPDATA).toBe(join(home, 'AppData', 'Local'))
    expect(env.APPDATA).toBe(join(home, 'AppData', 'Roaming'))
    expect(env.TEMP).toBe(captureTempDir(r))
    expect(env.TMP).toBe(captureTempDir(r))
    for (const k of ['LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP', 'USERPROFILE', 'HOME']) expect(inside(env[k], r)).toBe(true)
    expect(Object.keys(env).filter((k) => k.toLowerCase() === 'path')).toEqual(['PATH'])
    expect(env.PATH.split(delimiter)).toEqual([captureFakeBinDir(r), plain])
    expect(Object.keys(env).filter((k) => k.toLowerCase() === 'codex_home')).toEqual([])
    for (const d of [join(home, 'AppData', 'Local'), join(home, 'AppData', 'Roaming'), captureTempDir(r)]) expect(existsSync(d)).toBe(true)
  })

  it('[host] pathWithoutAssistantClis drops every folder holding a Claude or Codex, quoted or not', () => {
    const has = new Set(['/a/claude', '/b/codex.cmd', '/d/claude.exe'])
    const exists = (p: string) => has.has(p.replace(/\\/g, '/'))
    expect(pathWithoutAssistantClis('/a|/b||/c|"/d"', '|', exists)).toEqual(['/c'])
  })

  it('[host] P411-3: with a data root whose path has a space, Codex\'s hook copies never go under the real local app data folder', () => {
    for (const extra of ['plain-', 'with space-']) {
      const r = root(extra)
      const realLocal = process.env.LOCALAPPDATA
      const env = captureLaunchEnv(r)
      const resources = join(r, 'resources')
      const plainDir = codexPlainWrapperDir(env.LOCALAPPDATA, resources)
      // Either no plain copy at all (the path is not a plain word), or one
      // inside the data root -- never under the real folder.
      if (plainDir !== null) expect(inside(plainDir, r)).toBe(true)
      if (realLocal && plainDir !== null) expect(inside(plainDir, realLocal) && !inside(plainDir, r)).toBe(false)
      if (extra === 'with space-') expect(plainDir).toBeNull()
      // The hazard this guards: with the real folder (the environment before
      // P4.11), a data root with a space put the copies outside the root.
      if (extra === 'with space-' && process.platform === 'win32' && realLocal && !/\s/.test(realLocal)) {
        const before = codexPlainWrapperDir(realLocal, resources)
        expect(before).not.toBeNull()
        expect(inside(before as string, r)).toBe(false)
      }
    }
  })
})
