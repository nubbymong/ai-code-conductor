// The hook files of a session on this computer, whole, as a record: a Claude
// Code session's settings file as its launch writes it (with and without hooks
// of the user's and the project's, and with every hook off), switched to the
// session helper, switched back, switched with its tool events by http, taken
// out when the hooks gateway is switched off, removed at the session's end and
// at the start-up sweeps, by the Claude Code versions that change what is
// written; and a Codex session's hook file: written, written again for a
// session taken over, and removed. Each write names the file and its mode.
// The record is tests/fixtures/session-hooks-record.json. Made-up names,
// folders, ports and tokens only. Windows only: the commands and paths written
// are the Windows ones.
//
// The REAL writers, packages, sweeps, toggle handler and helper wiring run; the
// app's owner-only writer is a plain write that notes the mode asked for.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const h = vi.hoisted(() => ({
  base: '',
  writes: [] as Array<[file: string, mode: number | null]>,
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  deps: null as null | Record<string, any>,
  live: [] as string[],
}))

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => h.base, getAppPath: () => h.base, getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: (channel: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(channel, fn) }, on: () => {} },
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => path.join(h.base, 'resources'),
  getDataDirectory: () => path.join(h.base, 'data'),
  registerSetupHandlers: () => {},
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const nodeFs = await import('node:fs')
  return {
    ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
    mkdirSecure: (d: string) => { nodeFs.mkdirSync(d, { recursive: true }) },
    hardenCredentialDir: () => {},
    atomicWriteSecure: (f: string, data: string, mode?: number) => { h.writes.push([f, mode ?? null]); nodeFs.writeFileSync(f, data); return true },
  }
})
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()),
  getConductorMcpPort: () => 19333,
  issueMcpSessionToken: () => 'made-up-tool-token',
}))
vi.mock('../../../src/main/pty-manager', () => ({ getActivePtySessionIds: () => h.live }))
vi.mock('../../../src/main/session-signals', () => ({ dropHeardHooks: () => {}, hooksHeard: () => false }))
vi.mock('../../../src/main/session-helper/manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/session-helper/manager')>()),
  getSessionHelper: () => null,
  setSessionHelper: () => {},
  SessionHelperManager: class {
    constructor(deps: Record<string, any>) { h.deps = deps }
    start = async (): Promise<void> => {}
    onChange(): void {}
  },
}))
vi.mock('../../../src/main/ipc/machines-handlers', () => ({ setMachinesSource: () => {} }))

import { composeProviders } from '../../../src/main/providers/compose'
import { tryGetProvider } from '../../../src/main/providers'
import { injectHooks } from '../../../src/main/hooks/session-hooks-writer'
import { getLocalSessionSettingsPath, getLocalSessionStatusUrlPath, removeLocalSessionSettings, writeLocalSessionSettings } from '../../../src/main/hooks/per-session-settings'
import { cleanupStaleHookEntries, cleanupStaleMcpConfigs } from '../../../src/main/hooks/boot-cleanup'
import { registerHooksHandlers } from '../../../src/main/ipc/hooks-handlers'
import { initSessionHelper } from '../../../src/main/session-helper/app-wiring'
import { __resetCodexHookFoldersForTests } from '../../../src/main/providers/codex/hooks'
import { __markScriptFoldersCheckedForTests } from '../../../src/main/script-folders'
import { heldAgentSessionId } from '../../../src/main/session-helper/protocol'
import { IPC } from '../../../src/shared/ipc-channels'

composeProviders()

const RECORD = path.join(__dirname, '..', '..', 'fixtures', 'session-hooks-record.json')
const recording = process.env.CCC_RECORD_SESSION_HOOKS === '1'
const recorded = recording ? null : (JSON.parse(fs.readFileSync(RECORD, 'utf8')) as Record<string, unknown>)
const produced: Record<string, unknown> = {}

const SID = 'abcdef0123456789abcdee21'
const PORT = 19334
const SECRET = 'made-up-hook-secret-0001'
const SECOND_SECRET = 'made-up-hook-secret-0002'
const VERSIONS: ReadonlyArray<string | null> = [null, '2.1.200', '2.1.278', '2.1.335']
const TARGET = { helperPath: 'C:\\made up\\helper\\aicc-helper.exe', store: 'C:\\made up\\store', sid: heldAgentSessionId(SID, 'claude'), launcher: 'git-bash' as const }

const roots: string[] = []

/** A fresh made-up home, resources and data folder. */
function freshBase(): void {
  h.base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-record-')))
  roots.push(h.base)
  for (const d of ['.claude', 'resources', path.join('resources', 'scripts'), 'data', path.join('project', '.claude')]) fs.mkdirSync(path.join(h.base, d), { recursive: true })
  // The status line's script, deployed, so the settings carry the app's status line.
  fs.writeFileSync(path.join(h.base, 'resources', 'scripts', 'claude-multi-statusline.js'), '// made up\n')
  __markScriptFoldersCheckedForTests(path.join(h.base, 'resources'))
  h.writes.length = 0
  h.live = [SID]
}

/** The test's own folder and its random names read as one word each. */
function plain(value: unknown): unknown {
  const forms = [h.base.replace(/\\/g, '\\\\'), h.base, h.base.replace(/\\/g, '/')]
  const text = (s: string): string => forms.reduce((out, form) => out.split(form).join('<base>'), s).replace(/ccc-codex-hook-[A-Za-z0-9]{6}/g, 'ccc-codex-hook-<x>')
  if (typeof value === 'string') return text(value)
  if (Array.isArray(value)) return value.map(plain)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [text(k), plain(v)]))
  return value
}

/** A settings or hook file as it stands: parsed, and whether its text is the app's own two-space JSON. */
function fileOf(file: string): unknown {
  if (!fs.existsSync(file)) return 'no file'
  const text = fs.readFileSync(file, 'utf8')
  const data = JSON.parse(text) as unknown
  return { twoSpaceJson: text === JSON.stringify(data, null, 2), data: plain(data) }
}

const taken = (): unknown => h.writes.splice(0).map(([file, mode]) => [plain(file), mode === null ? null : mode.toString(8)])

const own = (event: string, command: string): unknown => ({ [event]: [{ matcher: '', hooks: [{ type: 'command', command }] }] })

const INHERITED: ReadonlyArray<readonly [name: string, set: () => void]> = [
  ['no hooks of anyone\'s', () => {}],
  ['the user\'s and the project\'s hooks', () => {
    fs.writeFileSync(path.join(h.base, '.claude', 'settings.json'), JSON.stringify({ model: 'made-up', hooks: own('Stop', 'echo user') }))
    fs.writeFileSync(path.join(h.base, 'project', '.claude', 'settings.json'), JSON.stringify({ hooks: own('PreToolUse', 'echo project') }))
    fs.writeFileSync(path.join(h.base, 'project', '.claude', 'settings.local.json'), JSON.stringify({ hooks: own('Stop', 'echo local') }))
  }],
  ['every hook off', () => { fs.writeFileSync(path.join(h.base, '.claude', 'settings.json'), JSON.stringify({ disableAllHooks: true })) }],
]

const claudeHeld = (): Record<string, any> => {
  if (!h.deps) initSessionHelper(() => {})
  return h.deps!.hooks!.claude
}

/** A Claude Code launch's settings file, as its package's local launch writes it. */
function launchClaude(version: string | null): { settings: string; given: boolean } {
  const settings = writeLocalSessionSettings(SID, { resourcesDir: path.join(h.base, 'resources'), allowCanvasTools: true })
  const given = injectHooks({ sessionId: SID, settingsPath: settings, port: PORT, secret: SECRET, cwd: path.join(h.base, 'project'), claudeVersion: version })
  return { settings, given }
}

const run = process.platform === 'win32'

describe.skipIf(!run)('the hook files of a session on this computer: as recorded', () => {
  let homedir: ReturnType<typeof vi.spyOn>
  beforeAll(() => { homedir = vi.spyOn(os, 'homedir').mockImplementation(() => h.base) })
  afterAll(() => {
    homedir.mockRestore()
    // TEST CLEANUP GUARD: only this test's own folders directly under the temp folder.
    for (const root of roots) {
      if (path.basename(root).startsWith('hooks-record-') && path.dirname(root) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(root, { recursive: true, force: true })
    }
    if (recording) fs.writeFileSync(RECORD, JSON.stringify(produced, null, 1) + '\n')
  })

  const record = (key: string, value: unknown): void => {
    produced[key] = value
    if (!recording) expect(value).toEqual(recorded![key])
  }

  for (const [name, set] of INHERITED) {
    for (const version of VERSIONS) {
      it(`Claude Code ${version ?? 'of a version not known'}, ${name}`, () => {
        freshBase()
        set()
        const out: Record<string, unknown> = {}
        const { settings, given } = launchClaude(version)
        expect(settings).toBe(getLocalSessionSettingsPath(SID))
        out.launched = { given, file: fileOf(settings), statusAddress: fs.readFileSync(getLocalSessionStatusUrlPath(SID), 'utf8'), writes: taken() }
        const held = claudeHeld()
        for (const [how, post] of [['by command', undefined], ['by http', { port: 40000, token: 'made-up-post-token-0001' }]] as const) {
          let back: (() => boolean) | null = null
          const result = held.useHelperHooks(SID, { ...TARGET, ...(post ? { post } : {}) }, (b: () => boolean) => { back = b }, version)
          out[`switched to the helper, tool events ${how}`] = { result, file: fileOf(settings), writes: taken() }
          if (back) out[`switched back after it, ${how}`] = { back: (back as () => boolean)(), file: fileOf(settings), writes: taken() }
        }
        record(`Claude Code ${version ?? 'unknown'}, ${name}`, out)
      })
    }

    it(`Claude Code, ${name}: taken out, ended and swept`, async () => {
      freshBase()
      set()
      const out: Record<string, unknown> = {}
      const { settings } = launchClaude('2.1.335')
      h.writes.length = 0
      registerHooksHandlers({ start: async () => ({ enabled: true, listening: true, port: PORT }), stop: async () => {}, status: () => ({ enabled: false, listening: false, port: PORT }) } as never)
      await h.handlers.get(IPC.HOOKS_TOGGLE)!({}, { enabled: false })
      out['the gateway switched off'] = { file: fileOf(settings), writes: taken() }
      removeLocalSessionSettings(SID)
      out['the session ended'] = fileOf(settings)
      record(`Claude Code removed, ${name}`, out)
    })
  }

  it('the start-up sweeps of what an earlier run left', () => {
    freshBase()
    const ours = 'abcdef0123456789abcdee22'
    const helper = 'abcdef0123456789abcdee23'
    const theirs = 'abcdef0123456789abcdee24'
    const kept = 'abcdef0123456789abcdee25'
    const file = (id: string): string => path.join(h.base, '.claude', `settings-${id}.json`)
    for (const id of [ours, helper, kept]) {
      const settings = writeLocalSessionSettings(id, { resourcesDir: path.join(h.base, 'resources') })
      injectHooks({ sessionId: id, settingsPath: settings, port: PORT, secret: SECRET, cwd: path.join(h.base, 'project'), claudeVersion: '2.1.335' })
    }
    // A held session with no status line of the app's: its helper hooks alone say it was ours.
    const held = writeLocalSessionSettings(helper, {})
    injectHooks({ sessionId: helper, settingsPath: held, port: PORT, secret: SECRET, cwd: path.join(h.base, 'project'), claudeVersion: '2.1.335' })
    claudeHeld().useHelperHooks(helper, { ...TARGET, sid: heldAgentSessionId(helper, 'claude') }, undefined, '2.1.335')
    fs.writeFileSync(file(theirs), JSON.stringify({ model: 'made-up', hooks: { Stop: [{ hooks: [{ type: 'http', url: 'http://localhost:1/hook/x' }] }] } }))
    h.writes.length = 0
    const out: Record<string, unknown> = {}
    const look = (): unknown => Object.fromEntries([ours, helper, theirs, kept].map((id) => [id, fileOf(file(id))]))
    out.before = look()
    out['hooks swept'] = { count: cleanupStaleHookEntries(new Set([kept])), files: look(), writes: taken() }
    out['sidecars swept'] = { count: cleanupStaleMcpConfigs(new Set([kept])), files: look(), writes: taken() }
    record('the start-up sweeps', out)
  })

  it('Codex: written, written again for a session taken over, and removed', async () => {
    freshBase()
    __resetCodexHookFoldersForTests()
    const codex = tryGetProvider('codex')!
    const out: Record<string, unknown> = {}
    out['no hook folder prepared'] = codex.prepareSessionHooks!(SID, PORT, SECRET)
    const ready = await codex.prepareHookFolders!(path.join(h.base, 'resources'), async (dirs) => dirs.map((dir) => {
      fs.mkdirSync(dir, { recursive: true })
      return { dir, ok: true }
    }))
    out.prepared = ready
    const written = (file: string): unknown => ({ at: plain(file), file: JSON.parse(fs.readFileSync(file, 'utf8')) })
    const first = codex.prepareSessionHooks!(SID, PORT, SECRET)!
    out.written = written(first.hookFile)
    first.dispose()
    out['ended, its folder'] = fs.existsSync(path.dirname(first.hookFile))
    const second = codex.prepareSessionHooks!(SID, PORT, SECRET)!
    const dir = path.dirname(second.hookFile)
    const again = codex.rewriteSessionHooks!(dir, SID, PORT + 1, SECOND_SECRET)!
    out['written again'] = written(again.hookFile)
    again.dispose()
    out['ended again, its folder'] = fs.existsSync(dir)
    const third = codex.prepareSessionHooks!(SID, PORT, SECRET)!
    codex.removeSessionHookFolder!(path.dirname(third.hookFile))
    out['a kept one removed, its folder'] = fs.existsSync(path.dirname(third.hookFile))
    out['a folder that is not one of its own'] = codex.rewriteSessionHooks!(path.join(h.base, 'project'), SID, PORT, SECRET)
    record('Codex', out)
  })
})
