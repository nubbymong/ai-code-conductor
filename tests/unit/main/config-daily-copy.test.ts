/**
 * 2.1.3-beta.43: the daily copy (CONFIG/_backups) takes the files the app knows by name, CONFIG_FILES with the two secret ones, and not every
 * *.json of the folder. A secret file's copy is hardened as before. The folder move still takes everything (config-dir-follow.ts).
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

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

const { snapshotConfig } = await import('../../../src/main/config-manager')

const SECRETS = ['conductor-secret.json', 'ssh-credentials.json']
/** CONFIG_FILES' names, as the app writes them. */
const KNOWN = [
  'commands.json', 'configs.json', 'config-groups.json', 'config-sections.json', 'settings.json', 'magic-buttons.json', 'app-meta.json',
  'session-state.json', 'window-state.json', 'cloud-agents.json', 'accounts.json', 'vision-global.json', 'command-sections.json',
  'usage-tracking.json', 'usage-snapshots.json', 'command-bar-ui.json', 'excalidraw.json', 'browser.json', 'memory-reads.json', ...SECRETS,
]
const STRAYS = ['model-pricing.json', 'notes.json', 'github-cache.corrupt-1700000000000-abc.json', 'settings.old.json']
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
  it('every one of them that exists, and no other .json', () => {
    for (const name of [...KNOWN, ...STRAYS]) write(name)
    snapshotConfig()
    expect(readdirSync(day()).sort()).toEqual([...KNOWN].sort())
    expect(h.errors).toEqual([])
  })

  it('the secret files\' copies are hardened, and only theirs', () => {
    for (const name of ['settings.json', ...SECRETS]) write(name)
    snapshotConfig()
    expect(h.hardened.sort()).toEqual(SECRETS.map((n) => join(day(), n)).sort())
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
