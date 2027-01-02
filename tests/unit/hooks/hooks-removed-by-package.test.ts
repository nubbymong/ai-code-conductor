// The app's hooks are taken out of a session's settings file by each package
// that writes such a file (SessionProvider.removeSessionHooks), at the start-up
// sweep and when the hooks are switched off: a package that throws never stops
// the others. The home is this test's own temp folder; the owner-only writer is
// replaced by a plain write, so nothing but that folder is touched.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const h = vi.hoisted(() => ({
  home: '',
  warnings: [] as string[],
  live: [] as string[],
  handlers: new Map<string, (e: unknown, a: unknown) => unknown>(),
  /** Set: the package that throws is the only one the registry holds. */
  onlyThrowing: false,
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: (e: unknown, a: unknown) => unknown) => { h.handlers.set(channel, fn) } },
  BrowserWindow: { getAllWindows: () => [] },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: (m: unknown) => { h.warnings.push(String(m)) }, logError: () => {} }))
vi.mock('../../../src/main/pty-manager', () => ({ getActivePtySessionIds: () => h.live }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, issueMcpSessionToken: () => '' }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.home }))
vi.mock('../../../src/main/session-signals', () => ({ dropHeardHooks: () => {}, hooksHeard: () => false }))
vi.mock('../../../src/main/hooks/session-token-files', async (importOriginal) => {
  const nodeFs = await import('node:fs')
  return {
    ...(await importOriginal<typeof import('../../../src/main/hooks/session-token-files')>()),
    writeSessionTokenFile: (file: string, data: string) => { nodeFs.writeFileSync(file, data) },
  }
})
// Two packages as the registry holds them, the first of which throws.
vi.mock('../../../src/main/providers', async () => {
  const claude = await import('../../../src/main/providers/claude/hooks')
  return {
    getProvider: () => { throw new Error('not used in this file') },
    tryGetProvider: () => null,
    providerMembers: (members: readonly string[]) => (members.includes('removeSessionHooks')
      ? [
          { id: 'codex', member: 'removeSessionHooks', call: () => { throw new Error('made up') } },
          ...(h.onlyThrowing ? [] : [{ id: 'claude', member: 'removeSessionHooks', call: claude.claudeRemoveSessionHooks }]),
        ]
      : []),
  }
})

import { cleanupStaleHookEntries } from '../../../src/main/hooks/boot-cleanup'
import { registerHooksHandlers } from '../../../src/main/ipc/hooks-handlers'
import { IPC } from '../../../src/shared/ipc-channels'

const SID = 'abcdef0123456789abcdef71'
const HOOKS = { other: 'kept', hooks: { PreToolUse: [{ hooks: [{ type: 'http', url: 'http://localhost:19334/hook/x' }] }] } }
let file = ''

beforeEach(() => {
  h.home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-by-package-')))
  h.warnings.length = 0
  h.live = []
  h.onlyThrowing = false
  h.handlers.clear()
  fs.mkdirSync(path.join(h.home, '.claude'))
  file = path.join(h.home, '.claude', `settings-${SID}.json`)
  fs.writeFileSync(file, JSON.stringify(HOOKS))
  vi.spyOn(os, 'homedir').mockReturnValue(h.home)
})

afterEach(() => {
  vi.restoreAllMocks()
  // TEST CLEANUP GUARD: only this test's own folder directly under the temp folder.
  if (path.basename(h.home).startsWith('hooks-by-package-') && path.dirname(h.home) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(h.home, { recursive: true, force: true })
})

const left = (): unknown => JSON.parse(fs.readFileSync(file, 'utf8'))

describe("the app's hooks are taken out by each package that writes such a file", () => {
  it('at the start-up sweep: a package that throws is said in the log and the next one still takes them out', () => {
    // MUTATION: the sweep's per-package try removed (the first throw ends the file's turn).
    expect(cleanupStaleHookEntries(new Set())).toBe(1)
    expect(left()).toEqual({ other: 'kept' })
    expect(h.warnings).toEqual([`[hooks] settings-${SID}.json: codex could not take the app's hooks out of it (Error)`])
  })

  it('at the start-up sweep: a file no package could take them out of is left as it was and not counted', () => {
    // MUTATION: the sweep counts the file whatever the packages did with it.
    h.onlyThrowing = true
    expect(cleanupStaleHookEntries(new Set())).toBe(0)
    expect(left()).toEqual(HOOKS)
  })

  it('when the hooks are switched off: the same for each live session', async () => {
    // MUTATION: the switch-off handler's per-package try around all packages in one.
    h.live = [SID]
    registerHooksHandlers({ start: async () => ({ enabled: true, listening: true, port: 19334 }), stop: async () => {}, status: () => ({ enabled: false, listening: false, port: null }) } as never)
    await h.handlers.get(IPC.HOOKS_TOGGLE)!({}, { enabled: false })
    expect(left()).toEqual({ other: 'kept' })
    expect(h.warnings).toEqual([`[hooks] ${SID}: codex could not take the app's hooks out of its settings file (Error)`])
  })
})
