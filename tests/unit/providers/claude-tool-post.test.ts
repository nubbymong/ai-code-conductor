// 2.1.3-beta.43 (ADR-061): when a Claude Code launch's two tool events may go
// by http to its holder (providers/claude/tool-post.ts). The files are real
// ones in the test worker's own temp folder; nothing is started.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { TOOL_POST_SETTINGS_MAX, claudeManagedSettingsDirs, claudeToolPostRefusal } from '../../../src/main/providers/claude/tool-post'
import { CLAUDE_MIN_MANAGED_CLI_VERSION } from '../../../src/main/providers/claude/managed-launch'
import { ClaudeProvider } from '../../../src/main/providers/claude'
import { CodexProvider } from '../../../src/main/providers/codex'

let root: string
let home: string
let cwd: string
let managed: string
let settingsPath: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tool-post-'))
  home = join(root, 'home')
  cwd = join(root, 'work')
  managed = join(root, 'managed')
  settingsPath = join(root, 'app', 'settings-abc.json')
  for (const d of [home, cwd, managed, dirname(settingsPath)]) mkdirSync(d, { recursive: true })
  writeFileSync(settingsPath, JSON.stringify({ hooks: {} }))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function put(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
}

const env = (more: Record<string, string> = {}): Record<string, string> => ({ HOME: home, USERPROFILE: home, ...more })

function refusal(o: { version?: string | null; env?: Record<string, string> } = {}): Promise<string | null> {
  return claudeToolPostRefusal(
    { settingsPath, cwd, env: o.env ?? env(), version: o.version === undefined ? CLAUDE_MIN_MANAGED_CLI_VERSION : o.version },
    { platform: process.platform, managedDirs: [managed] },
  )
}

describe('the version', () => {
  it('the floor and newer are taken, an older or an unknown one is not', async () => {
    expect(await refusal()).toBeNull()
    expect(await refusal({ version: '2.1.358' })).toBeNull()
    expect(await refusal({ version: '2.1.277' })).toBe(`the Claude Code it will run is older than ${CLAUDE_MIN_MANAGED_CLI_VERSION}`)
    // Older than http hooks themselves (2.1.63).
    expect(await refusal({ version: '2.1.62' })).toBe(`the Claude Code it will run is older than ${CLAUDE_MIN_MANAGED_CLI_VERSION}`)
    expect(await refusal({ version: null })).toBe('the version of Claude Code it will run is not known yet')
  })

  it('the floor is the package\'s own, so it moves when the package\'s moves', async () => {
    const launchModule = '../../../src/main/providers/claude/managed-launch'
    vi.resetModules()
    vi.doMock(launchModule, async (real) => ({ ...(await real<typeof import('../../../src/main/providers/claude/managed-launch')>()), CLAUDE_MIN_MANAGED_CLI_VERSION: '9.0.0' }))
    try {
      const moved = await import('../../../src/main/providers/claude/tool-post')
      const answer = await moved.claudeToolPostRefusal({ settingsPath, cwd, env: env(), version: '2.1.358' }, { platform: process.platform, managedDirs: [managed] })
      expect(answer).toBe('the Claude Code it will run is older than 9.0.0')
    } finally {
      vi.doUnmock(launchModule)
      vi.resetModules()
    }
  })
})

describe('the settings files the CLI reads', () => {
  const places: Array<[string, () => string]> = [
    ["the session's own settings file", () => settingsPath],
    ["the account's settings.json", () => join(home, '.claude', 'settings.json')],
    ["the account's managed settings cache", () => join(home, '.claude', 'remote-settings.json')],
    ["the project's settings.json", () => join(cwd, '.claude', 'settings.json')],
    ["the project's settings.local.json", () => join(cwd, '.claude', 'settings.local.json')],
    ['the managed settings file', () => join(managed, 'managed-settings.json')],
    ['a managed settings drop-in', () => join(managed, 'managed-settings.d', '10-hooks.json')],
  ]

  for (const [what, file] of places) {
    it(`${what}: allowedHttpHookUrls or the sandbox keeps the commands`, async () => {
      put(file(), { allowedHttpHookUrls: ['http://127.0.0.1:*'] })
      expect(await refusal()).toBe('a settings file it reads lists the addresses a hook may post to (allowedHttpHookUrls)')
      put(file(), { allowedHttpHookUrls: [] })
      expect(await refusal()).toContain('allowedHttpHookUrls')
      put(file(), { sandbox: { enabled: true } })
      expect(await refusal()).toBe('a settings file it reads has the sandbox on')
    })
  }

  it('the folder the launch names for Claude Code is the one read, not the home', async () => {
    const other = join(root, 'other-account')
    put(join(other, 'settings.json'), { sandbox: { enabled: true } })
    expect(await refusal()).toBeNull()
    expect(await refusal({ env: env({ CLAUDE_CONFIG_DIR: other }) })).toBe('a settings file it reads has the sandbox on')
  })

  it('a sandbox that is off, other settings, an empty file and no file say nothing', async () => {
    put(join(home, '.claude', 'settings.json'), { sandbox: { enabled: false }, disableAllHooks: true, permissions: {} })
    put(join(cwd, '.claude', 'settings.json'), '')
    put(join(cwd, '.claude', 'settings.local.json'), String.fromCharCode(0xfeff) + '{"model":"opus"}')
    expect(await refusal()).toBeNull()
  })

  it('a file saved as UTF-16 is read as Claude Code reads it', async () => {
    const file = join(cwd, '.claude', 'settings.json')
    const utf16 = (value: unknown): Buffer => Buffer.from(String.fromCharCode(0xfeff) + JSON.stringify(value), 'utf16le')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, utf16({ model: 'opus' }))
    expect(await refusal()).toBeNull()
    writeFileSync(file, utf16({ sandbox: { enabled: true } }))
    expect(await refusal()).toBe('a settings file it reads has the sandbox on')
  })

  it('a file that is there and cannot be read as settings keeps the commands', async () => {
    const file = join(cwd, '.claude', 'settings.json')
    put(file, '{ not json')
    expect(await refusal()).toBe('a settings file it reads could not be read')
    put(file, `{"model":"${'a'.repeat(TOOL_POST_SETTINGS_MAX)}"}`)
    expect(await refusal()).toBe('a settings file it reads could not be read')
    rmSync(file)
    mkdirSync(file)
    expect(await refusal()).toBe('a settings file it reads could not be read')
  })

  it('no answer names a path', async () => {
    put(join(cwd, '.claude', 'settings.json'), { sandbox: { enabled: true } })
    expect(await refusal()).not.toContain(root)
  })
})

describe('the managed folders, per system', () => {
  it('Windows, macOS and Linux', () => {
    expect(claudeManagedSettingsDirs('win32', { ProgramFiles: 'P:\\Files', ProgramData: 'P:\\Data' })).toEqual([join('P:\\Files', 'ClaudeCode'), join('P:\\Data', 'ClaudeCode')])
    expect(claudeManagedSettingsDirs('darwin', {})).toEqual(['/Library/Application Support/ClaudeCode'])
    expect(claudeManagedSettingsDirs('linux', {})).toEqual(['/etc/claude-code'])
  })
})

describe('who declares it', () => {
  it('the Claude package sends its tool events by http; a package that does not declare it sends none', () => {
    expect(typeof new ClaudeProvider().heldToolPost?.refusal).toBe('function')
    expect((new CodexProvider() as { heldToolPost?: unknown }).heldToolPost).toBeUndefined()
  })
})
