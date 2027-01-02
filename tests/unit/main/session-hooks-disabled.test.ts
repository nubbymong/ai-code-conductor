// A run whose settings turn every hook off (disableAllHooks) runs no hook and no status line, so neither counts as something
// that can report a move to another conversation. The real settings writer and hooks writer; the token file writer is a plain
// write into this test's own folder, so no folder's access list is touched, and nothing is started.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const h = vi.hoisted(() => ({ dir: '' }))
vi.mock('../../../src/main/hooks/session-token-files', () => ({
  writeSessionTokenFile: (file: string, data: string) => { require('node:fs').writeFileSync(file, data) },
  isTokenFileNotReady: () => false,
  TOKEN_FILE_NOT_READY: '',
}))
vi.mock('../../../src/main/hooks/local-session-files-dir', () => ({ localSessionFilesDir: () => h.dir }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, issueMcpSessionToken: () => 'tok' }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
vi.mock('../../../src/main/providers', () => {
  const provider = {
    statusPostUrl: () => '',
    statuslineSetting: (_res: string, sid: string) => ({ type: 'command', command: `node "/res/scripts/claude-multi-statusline.js" ${sid}` }),
  }
  return {
    getProvider: () => provider,
    tryGetProvider: () => provider,
    providerMembers: (members: readonly string[]) => (members.includes('statuslineSetting') ? [{ id: 'claude', member: 'statuslineSetting', call: provider.statuslineSetting }] : []),
  }
})

const settings = await import('../../../src/main/hooks/per-session-settings')
const { injectHooks } = await import('../../../src/main/hooks/session-hooks-writer')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-hooks-off-'))
const home = path.join(root, 'home')
const project = path.join(home, 'work')
const shared = (value: unknown): void => { fs.writeFileSync(path.join(h.dir, 'settings.json'), JSON.stringify(value)) }
const launch = (sid: string): { statusLineCounted: boolean; hooksCounted: boolean } => {
  const file = settings.writeLocalSessionSettings(sid, { resourcesDir: path.join(root, 'res') })
  return {
    statusLineCounted: !settings.sessionLaunchedWithoutAppStatusLine(sid),
    hooksCounted: injectHooks({ sessionId: sid, settingsPath: file, port: 4545, secret: 'secret', cwd: project, homeDir: home }),
  }
}

beforeEach(() => {
  h.dir = fs.mkdtempSync(path.join(root, 'claude-'))
  fs.mkdirSync(project, { recursive: true })
})
afterAll(() => { fs.rmSync(root, { recursive: true, force: true }) })

describe('a run whose settings turn every hook off', () => {
  it('counts neither its hooks nor its status line, at its launch and when it is taken over', () => {
    shared({ disableAllHooks: true })
    expect(launch('sid-off')).toEqual({ statusLineCounted: false, hooksCounted: false })
    expect(settings.sessionHooksDisabled('sid-off')).toBe(true)
    // The file an update kept: read back when its tab takes the run over.
    settings.noteKeptLaunchStatusLine('sid-off')
    expect(settings.sessionLaunchedWithoutAppStatusLine('sid-off')).toBe(true)
    expect(settings.sessionHooksDisabled('sid-off')).toBe(true)
  })

  it('counts both with hooks left on (the control)', () => {
    shared({ disableAllHooks: false })
    expect(launch('sid-on')).toEqual({ statusLineCounted: true, hooksCounted: true })
    expect(settings.sessionHooksDisabled('sid-on')).toBe(false)
    settings.noteKeptLaunchStatusLine('sid-on')
    expect(settings.sessionLaunchedWithoutAppStatusLine('sid-on')).toBe(false)
  })

  it('follows the file: a later launch rewrites it, and the session\'s end removes it', () => {
    shared({ disableAllHooks: true })
    launch('sid-again')
    shared({})
    launch('sid-again')
    expect(settings.sessionHooksDisabled('sid-again')).toBe(false)
    shared({ disableAllHooks: true })
    launch('sid-again')
    settings.removeLocalSessionSettings('sid-again')
    expect(settings.sessionHooksDisabled('sid-again')).toBe(false)
  })
})
