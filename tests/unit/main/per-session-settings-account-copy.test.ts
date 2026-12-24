// A session on an added account starts from the account's copy of the user's settings, on this computer as on another
// machine: the settings file of one session (per-session-settings.ts) takes the user's part from the same function the
// launch on another machine takes it from (session-settings.ts accountUserSettings), which asks the provider's settings
// part for what an account's copy holds (ProviderSettingsPart.compose). A session on no added account (none, or this
// computer's own: pty-claude-direct-start.test.ts) is written with the user's file whole.
//
// The owner-only folder hardening is the app's own (account-profiles.ts) and is stood in for: this file changes no
// permission on disk. Every file is made here, in a temp folder of the test's own.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

vi.mock('../../../src/main/account-profiles', async () => {
  const nodeFs = await import('node:fs')
  return {
    mkdirSecure: (dir: string) => { nodeFs.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => {},
    atomicWriteSecure: (file: string, data: string) => { nodeFs.writeFileSync(file, data) },
  }
})

const { writeLocalSessionSettings } = await import('../../../src/main/hooks/per-session-settings')
const { accountUserSettings, sessionSettings, CANVAS_TOOL_PERMISSIONS } = await import('../../../src/main/hooks/session-settings')
const { CLAUDE_SETTINGS } = await import('../../../src/main/providers/claude/managed-launch')

const PREFIX = 'per-session-account-'

/** A user's own file: names that decide who signs in, settings every session keeps, and transport settings. */
const USER = {
  apiKeyHelper: 'made-up-helper',
  forceLoginMethod: 'console',
  model: 'opus',
  permissions: { allow: ['Bash(ls)'] },
  env: {
    ANTHROPIC_API_KEY: 'made-up',
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:1',
    CLAUDE_CODE_USE_BEDROCK: '1',
    HTTPS_PROXY: 'http://proxy.example:8080',
    NODE_EXTRA_CA_CERTS: '/made/up/ca.pem',
    MY_OWN_NAME: 'kept',
  },
}
/** What an account's copy holds of it. */
const COPY = {
  model: 'opus',
  permissions: { allow: ['Bash(ls)'] },
  env: { HTTPS_PROXY: 'http://proxy.example:8080', NODE_EXTRA_CA_CERTS: '/made/up/ca.pem', MY_OWN_NAME: 'kept' },
}

let fakeHome = ''
beforeEach(() => {
  fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX))
  fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true })
  vi.spyOn(os, 'homedir').mockReturnValue(fakeHome)
})
afterEach(() => {
  vi.restoreAllMocks()
  if (path.dirname(fakeHome) === os.tmpdir() && path.basename(fakeHome).startsWith(PREFIX)) fs.rmSync(fakeHome, { recursive: true, force: true })
})

const userFile = () => path.join(fakeHome, '.claude', 'settings.json')
const put = (text: string | Buffer) => fs.writeFileSync(userFile(), text)
const read = (file: string) => JSON.parse(fs.readFileSync(file, 'utf-8'))

describe('a session on an added account takes the account\'s copy of the user\'s settings', () => {
  it('leaves out what the copy leaves out, and keeps everything the copy keeps', () => {
    put(JSON.stringify(USER))
    const cfg = read(writeLocalSessionSettings('account-1', { accountSettings: CLAUDE_SETTINGS }))
    expect(cfg).toEqual(COPY)
  })

  it('holds what the account\'s own file holds, plus what the app sets for the session', () => {
    put(JSON.stringify(USER))
    const copy = JSON.parse(CLAUDE_SETTINGS.compose(JSON.stringify(USER), null).text as string)
    const cfg = read(writeLocalSessionSettings('account-2', { accountSettings: CLAUDE_SETTINGS, disableWorkflows: true, allowCanvasTools: true }))
    expect(cfg).toEqual(sessionSettings(copy, { workflowsOff: true, allowTools: CANVAS_TOOL_PERMISSIONS }))
    expect(cfg.disableWorkflows).toBe(true)
    expect(cfg.permissions.allow).toEqual(['Bash(ls)', ...CANVAS_TOOL_PERMISSIONS])
  })

  it('reads the user\'s file as the copy reads it: a byte-order mark and UTF-16', () => {
    for (const bytes of [
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(JSON.stringify(USER), 'utf8')]),
      Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(JSON.stringify(USER), 'utf16le')]),
    ]) {
      put(bytes)
      expect(read(writeLocalSessionSettings('account-3', { accountSettings: CLAUDE_SETTINGS }))).toEqual(COPY)
    }
  })

  it.each([
    ['is not JSON', '{ "apiKeyHelper": "made-up-helper",'],
    ['is a list', '[{ "apiKeyHelper": "made-up-helper" }]'],
    ['is over the size the copy takes', JSON.stringify({ ...USER, filler: 'x'.repeat(128 * 1024) })],
  ])('takes nothing of the user\'s file when it %s, as the copy does', (_name, text) => {
    put(text)
    expect(read(writeLocalSessionSettings('account-4', { accountSettings: CLAUDE_SETTINGS }))).toEqual({})
  })

  it('takes nothing when there is no file', () => {
    expect(read(writeLocalSessionSettings('account-5', { accountSettings: CLAUDE_SETTINGS }))).toEqual({})
  })

  it('takes nothing when the provider\'s part cannot compose the file', () => {
    expect(accountUserSettings({ compose: () => { throw new Error('made-up') } }, '{"model":"opus"}')).toEqual({})
    expect(accountUserSettings({ compose: () => ({ text: null, leftOut: [], own: [] }) }, '{"model":"opus"}')).toEqual({})
  })
})

describe('a session on no added account takes the user\'s file whole', () => {
  it('takes the user\'s file whole, byte for byte', () => {
    put(JSON.stringify(USER))
    const file = writeLocalSessionSettings('plain-1', { allowCanvasTools: true })
    const expected = { ...USER, permissions: { allow: ['Bash(ls)', ...CANVAS_TOOL_PERMISSIONS] } }
    expect(fs.readFileSync(file, 'utf-8')).toBe(JSON.stringify(expected, null, 2))
  })
})
