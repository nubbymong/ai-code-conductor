/**
 * 2.1.3-beta.43: the daily copy (CONFIG/_backups) takes the files the app knows by name, and not every *.json of the folder. Every file the app
 * writes in CONFIG is named here with its answer: copied, or left out with why. Left out: only what is fetched or read again, and the copies
 * the app sets aside itself. A new one turns this red until it has an answer. A secret file's copy is hardened. The folder move still takes
 * everything (config-dir-follow.ts).
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, relative, resolve } from 'path'
import { transformSync } from 'esbuild'

const h = vi.hoisted(() => ({ dir: '', hardened: [] as string[], errors: [] as string[] }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.dir }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: (m: string) => { h.errors.push(m) } }))
// The folder hardening changes access lists (a host's own folders): stood in for, so this runs anywhere.
vi.mock('../../../src/main/account-profiles', () => ({
  atomicWriteSecure: vi.fn(),
  mkdirSecure: (d: string) => mkdirSync(d, { recursive: true }),
  hardenCredentialDir: vi.fn(),
  hardenCredentialDirForWrite: vi.fn(() => true),
  hardenCredentialDirOffThread: vi.fn(async () => true),
  hardenCredentialFile: (f: string) => { h.hardened.push(f) },
}))

const { snapshotConfig, isSecretConfigFileName } = await import('../../../src/main/config-manager')

type Answer = 'copied' | 'copied, owner-only' | { leftOut: string }

/** Every file the app writes in CONFIG. */
const CONFIG_WRITES: Readonly<Record<string, Answer>> = {
  // config-manager's own (CONFIG_FILES).
  'commands.json': 'copied',
  'configs.json': 'copied',
  'config-groups.json': 'copied',
  'config-sections.json': 'copied',
  'settings.json': 'copied',
  'magic-buttons.json': 'copied',
  'app-meta.json': 'copied',
  'session-state.json': 'copied',
  'window-state.json': 'copied',
  'cloud-agents.json': 'copied',
  'accounts.json': 'copied',
  'vision-global.json': 'copied',
  'command-sections.json': 'copied',
  'usage-tracking.json': 'copied',
  'usage-snapshots.json': 'copied',
  'command-bar-ui.json': 'copied',
  'excalidraw.json': 'copied',
  'browser.json': 'copied',
  'memory-reads.json': 'copied',
  'conductor-secret.json': 'copied, owner-only',
  'ssh-credentials.json': 'copied, owner-only',
  // The others: what a person chose, and what decides which account a session runs on or is counted under.
  'github-config.json': 'copied, owner-only',
  'account-dashboard.json': 'copied',
  'session-accounts.json': 'copied',
  'config-accounts.json': 'copied',
  'tab-launch-accounts.json': 'copied',
  // Fetched or read again.
  'github-cache.json': { leftOut: 'fetched from GitHub again' },
  'model-data.json': { leftOut: 'the published model list, fetched again' },
  'model-pricing.json': { leftOut: 'a price list, fetched again' },
  'openai-model-pricing.json': { leftOut: 'a price list, fetched again' },
  'codex-account-models.json': { leftOut: 'read again from each Codex account' },
  'codex-sandbox-readings.json': { leftOut: 'checked again on this computer' },
  'usage-history.json': { leftOut: 'usage readings, taken again as the app runs' },
  // Set aside by the app itself.
  'session-state.json.bak': { leftOut: 'the save before the last one; session-state.json is copied' },
  'session-state.json.clear-owed': { leftOut: 'a note that a clear of the saved sessions is still to be made' },
  'settings.json.corrupt-1700000000000': { leftOut: 'a damaged file set aside' },
  'github-config.json.v9.1a2b.0f0f0f0f.bak': { leftOut: 'a file this build cannot read, set aside; the file itself is copied' },
  'github-cache.corrupt-1700000000000-abc.json': { leftOut: 'a damaged cache set aside; the cache is fetched again' },
}
/** Files no code writes any more, which an old folder can still hold. */
const NO_LONGER_WRITTEN = ['tokenomics.json', 'notes.json', 'settings.old.json']

const names = (want: (a: Answer) => boolean): string[] => Object.entries(CONFIG_WRITES).filter(([, a]) => want(a)).map(([n]) => n)
const COPIED = names((a) => typeof a === 'string')
const OWNER_ONLY = names((a) => a === 'copied, owner-only')

const made: string[] = []
beforeEach(() => {
  h.dir = mkdtempSync(join(tmpdir(), 'cfg-daily-'))
  made.push(h.dir)
  h.hardened.length = 0
  h.errors.length = 0
  mkdirSync(join(h.dir, 'CONFIG'), { recursive: true })
})
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })

const write = (name: string): void => writeFileSync(join(h.dir, 'CONFIG', name), '{}')
const day = (): string => {
  const days = readdirSync(join(h.dir, 'CONFIG', '_backups'))
  expect(days).toHaveLength(1)
  return join(h.dir, 'CONFIG', '_backups', days[0])
}

describe('the daily copy takes the files the app knows by name', () => {
  it('every file with a copied answer that exists, and no other', () => {
    for (const name of [...Object.keys(CONFIG_WRITES), ...NO_LONGER_WRITTEN]) write(name)
    snapshotConfig()
    expect(readdirSync(day()).sort()).toEqual([...COPIED].sort())
    expect(h.errors).toEqual([])
  })

  it('the owner-only files\' copies are hardened, and only theirs', () => {
    for (const name of ['settings.json', 'session-accounts.json', ...OWNER_ONLY]) write(name)
    snapshotConfig()
    expect(h.hardened.sort()).toEqual(OWNER_ONLY.map((n) => join(day(), n)).sort())
  })

  it('the folder move hardens a copy by the same rule', () => {
    expect(Object.keys(CONFIG_WRITES).filter((n) => isSecretConfigFileName(n))).toEqual(OWNER_ONLY)
  })

  it('a file that is not there is no error, and a folder in a file\'s place is not copied', () => {
    write('settings.json')
    mkdirSync(join(h.dir, 'CONFIG', 'commands.json'))
    snapshotConfig()
    expect(readdirSync(day())).toEqual(['settings.json'])
    expect(existsSync(join(day(), 'commands.json'))).toBe(false)
    expect(h.errors).toEqual([])
  })
})

/** Each module of src/main that takes the CONFIG folder, how often its code names it (`getConfigDir` or 'CONFIG'), and the .json names it holds
 *  that are kept somewhere else. 0: it is handed the folder, or holds a name its taker writes. */
const TAKES_CONFIG: Readonly<Record<string, { uses: number; elsewhere?: readonly string[] }>> = {
  'src/main/config-dir-files.ts': { uses: 0 },
  'src/main/config-dir-follow.ts': { uses: 5 },
  'src/main/config-manager.ts': { uses: 14 },
  'src/main/credential-store.ts': { uses: 2 },
  'src/main/github/cache/cache-store.ts': { uses: 0 },
  'src/main/github/github-config-store.ts': { uses: 0 },
  'src/main/index.ts': { uses: 7, elsewhere: ['logging-gaps.json', 'decision-inbox.json'] },
  'src/main/ipc/update-handlers.ts': { uses: 2, elsewhere: ['package.json'] },
  'src/main/model-registry-service.ts': { uses: 1, elsewhere: ['registry-overlay.json'] },
  'src/main/provider-accounts.ts': { uses: 2 },
  'src/main/providers/claude/pricing.ts': { uses: 0 },
  'src/main/providers/codex/index.ts': { uses: 0 },
  'src/main/providers/codex/spawn.ts': { uses: 2, elsewhere: ['pick.json'] },
  'src/main/providers/compose.ts': { uses: 2 },
  'src/main/pty-manager.ts': { uses: 2 },
  'src/main/session-state.ts': { uses: 4 },
  'src/main/tokenomics/tk-pricing.ts': { uses: 4 },
  'src/main/usage/usage-history.ts': { uses: 2 },
}

/** Every source file of src/main, as the compiler leaves it (so a comment counts for nothing). */
function mainSources(): Map<string, string> {
  const root = resolve(__dirname, '../../..')
  const out = new Map<string, string>()
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, e.name)
      if (e.isDirectory()) walk(file)
      else if (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) {
        out.set(relative(root, file).replace(/\\/g, '/'), transformSync(readFileSync(file, 'utf8'), { loader: 'ts', format: 'esm', legalComments: 'none', minifyWhitespace: true }).code)
      }
    }
  }
  walk(join(root, 'src/main'))
  return out
}

describe('a file the app starts to write in CONFIG needs an answer', () => {
  const sources = mainSources()
  const jsonNames = (file: string): string[] => [...new Set([...(sources.get(file) ?? '').matchAll(/(["'`])([A-Za-z0-9_-][A-Za-z0-9._-]*\.json)\1/g)].map((m) => m[2]))]

  it('a module that takes the CONFIG folder, or takes it once more, is answered here', () => {
    const found: Record<string, number> = {}
    for (const [file, code] of sources) {
      const uses = (code.match(/\bgetConfigDir\b|(["'`])CONFIG\1/g) ?? []).length
      if (uses > 0) found[file] = uses
    }
    expect(found, 'a new use of the CONFIG folder: give any file it writes its answer in CONFIG_WRITES, then its count here').toEqual(
      Object.fromEntries(Object.entries(TAKES_CONFIG).filter(([, m]) => m.uses > 0).map(([file, m]) => [file, m.uses])),
    )
  })

  it('every .json name those modules hold is a file with its answer, or one kept somewhere else', () => {
    for (const [file, m] of Object.entries(TAKES_CONFIG)) {
      const unanswered = jsonNames(file).filter((n) => !(n in CONFIG_WRITES) && !m.elsewhere?.includes(n))
      expect(unanswered, `${file}: give each its answer`).toEqual([])
      expect((m.elsewhere ?? []).filter((n) => !jsonNames(file).includes(n)), `${file}: no longer holds these`).toEqual([])
    }
  })

  it('every .json name with an answer is still held by one of them', () => {
    const held = new Set(Object.keys(TAKES_CONFIG).flatMap(jsonNames))
    expect(Object.keys(CONFIG_WRITES).filter((n) => n.endsWith('.json') && !n.includes('.corrupt-') && !held.has(n))).toEqual([])
  })
})
