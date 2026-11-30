// Alt+V in a Claude Code tab on an app-managed account reads that account's
// keybindings from the folder Claude Code itself reads (aicc_planning#465,
// probe PK1 of ADR-032 on the 2.1.3-beta.22 VM smoke): a managed launch
// removes CLAUDE_CONFIG_DIR and makes the profile Claude Code's home
// (USERPROFILE on Windows, HOME on Linux), so Claude Code reads
// `<profile home>/.claude/keybindings.json`; on macOS HOME is not redirected,
// so it reads the real ~/.claude. The paste channel's handler
// (src/main/ipc/paste-handlers.ts, sessionAccountDir), the account folder
// helper (src/main/account-profiles.ts, profileClaudeConfigDir) and the
// Claude Code rule (src/main/providers/claude/clipboard-paste.ts) are the
// real ones here; the session's terminal, its clipboard and the door are
// fakes.
//  - The VM's file, `alt+v` taken away and `alt+q` bound to the image paste,
//    in `<profile home>/.claude`: Alt+V sends ESC q.
//  - The same file only in the profile home itself, where Claude Code reads
//    none: Alt+V sends the default ESC v, as Claude Code would act on it.
//  - The folder per OS: `<profile home>/.claude` on Windows and Linux, the
//    real ~/.claude on macOS.
// This computer's own home is a made-up folder the test sets (os.homedir),
// and the profile id is made up, so nothing comes from the machine that runs
// the suite.
// Red on 82c146fd (2.1.3-beta.22): the handler gave the rule the profile
// home, so the first case sent ESC v and the second ESC q.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import os from 'node:os'
import * as path from 'path'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (e: unknown, ...a: unknown[]) => unknown>(),
  door: [] as Array<{ id: string; key: string; sentence: string | null }>,
  profileId: null as string | null,
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (e: unknown, ...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) } },
  nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
}))
vi.mock('../../../src/main/ipc/trusted-sender', () => ({ appWindowSender: () => () => true }))
vi.mock('../../../src/main/pty-manager', () => ({ isSessionLiveOrStarting: () => true, getSshFlow: () => undefined }))
vi.mock('../../../src/main/remote-helper', () => ({ isRemoteHelperTab: () => false, remoteTabPaste: () => null }))
vi.mock('../../../src/main/session-input', () => ({
  pasteFromClipboard: async (id: string, key: string, sentence: string | null) => { h.door.push({ id, key, sentence }); return { outcome: 'placeholder' } },
  providerOfSession: () => 'claude',
}))
vi.mock('../../../src/main/clipboard-image', () => ({ readClipboardImageWithRetry: async () => ({ isEmpty: () => false, toPNG: () => Buffer.from([0x89, 0x50]) }) }))
vi.mock('../../../src/main/clipboard-file', async (orig) => ({ ...(await orig<typeof import('../../../src/main/clipboard-file')>()), readClipboardFilePaths: async () => [] }))
vi.mock('../../../src/main/paste/clipboard-writer', () => ({ writeClipboardPicture: async () => 'written' }))
vi.mock('../../../src/main/ipc/clipboard-handlers', () => ({ saveClipboardImage: async () => ({ error: 'no-image' }) }))
vi.mock('../../../src/main/claude-account-identity', () => ({ getClaudeProfileId: () => h.profileId ?? undefined }))
vi.mock('../../../src/main/screenshot-capture', () => ({ takeSnapForPaste: () => null }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
// The registered Claude Code rule, the real one.
vi.mock('../../../src/main/providers', async () => {
  const { CLAUDE_CLIPBOARD_PASTE } = await import('../../../src/main/providers/claude/clipboard-paste')
  return { tryGetProvider: (id: string) => (id === 'claude' ? { clipboardPaste: CLAUDE_CLIPBOARD_PASTE } : undefined) }
})

const { registerPasteHandlers, sessionAccountDir } = await import('../../../src/main/ipc/paste-handlers')
const { _resetPasteForTest } = await import('../../../src/main/paste')
const { _setRootsForTest, getProfileConfigDir } = await import('../../../src/main/account-profiles')
const { IPC } = await import('../../../src/shared/ipc-channels')

const PROFILE = 'profile-test0001-abc123'
const ESC_V = '\u001bv'
const ESC_Q = '\u001bq'
/** The file written on the VM for PK1 (aicc_planning#465, step 1). */
const VM_FILE = JSON.stringify({ bindings: [{ context: 'Chat', bindings: { 'alt+v': null, 'alt+q': 'chat:imagePaste' } }] })

let sandbox = ''
/** This computer's own home, as the code under test sees it (os.homedir). */
let ownHome = ''
const PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
const runsOn = (p: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: p, configurable: true })

beforeEach(() => {
  // The Windows app, as on the VM, whichever machine runs the suite (on
  // Linux the rule would look for xclip first). The paste module reads the
  // OS once, so it is set afresh after the platform.
  runsOn('win32')
  _resetPasteForTest()
  h.handlers.clear()
  h.door = []
  h.profileId = PROFILE
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'paste-kb-folder-'))
  ownHome = path.join(sandbox, 'own-home')
  vi.spyOn(os, 'homedir').mockReturnValue(ownHome)
  _setRootsForTest({ resourcesDir: path.join(sandbox, 'resources'), sharedRoot: path.join(sandbox, 'home', '.claude') })
  fs.mkdirSync(path.join(getProfileConfigDir(PROFILE), '.claude'), { recursive: true })
  registerPasteHandlers(() => null)
})
afterEach(() => {
  vi.restoreAllMocks()
  Object.defineProperty(process, 'platform', PLATFORM)
  _setRootsForTest(null)
  fs.rmSync(sandbox, { recursive: true, force: true })
})

const altVInTheTerminal = () => h.handlers.get(IPC.PASTE_IMAGE_KEY)!({}, { sessionId: 's1', chord: 'image', focused: true })

describe('Alt+V in a Claude Code tab on a managed account (PK1)', () => {
  it('the account\'s rebinding in <profile home>/.claude/keybindings.json is the key sent: ESC q', async () => {
    fs.writeFileSync(path.join(getProfileConfigDir(PROFILE), '.claude', 'keybindings.json'), VM_FILE)
    expect(await altVInTheTerminal()).toEqual({ outcome: 'pasted' })
    expect(h.door).toEqual([{ id: 's1', key: ESC_Q, sentence: null }])
  })

  it('the same file only in the profile home itself, where Claude Code reads none: the default ESC v', async () => {
    fs.writeFileSync(path.join(getProfileConfigDir(PROFILE), 'keybindings.json'), VM_FILE)
    expect(await altVInTheTerminal()).toEqual({ outcome: 'pasted' })
    expect(h.door).toEqual([{ id: 's1', key: ESC_V, sentence: null }])
  })
})

describe('the folder the handler gives the rule, per OS', () => {
  it('Windows and Linux: <profile home>/.claude; macOS: the real ~/.claude', () => {
    for (const p of ['win32', 'linux'] as const) {
      runsOn(p)
      expect(sessionAccountDir('s1'), p).toBe(path.join(getProfileConfigDir(PROFILE), '.claude'))
    }
    runsOn('darwin')
    expect(sessionAccountDir('s1')).toBe(path.join(ownHome, '.claude'))
  })

  it('this computer\'s own sign-in (no profile): none, so the rule reads Claude Code\'s own folder', () => {
    h.profileId = null
    expect(sessionAccountDir('s1')).toBeNull()
  })
})
