import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * 2.1.3-beta.43 (lane WEBS43): in a run where this computer's key store gives
 * no key, nothing that clears or reads a kept store opens it. A sign-out, an
 * account's removal and a closed tab's browser remove the store's folder
 * unopened; a status read asks nothing and leaves the record as it is.
 */

const dir = mkdtempSync(join(tmpdir(), 'aicc-closed-run-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const state = vi.hoisted(() => ({ data: '', asked: 0, opened: [] as string[], saved: 0, errors: [] as string[], windows: 0 }))

vi.mock('electron', () => ({
  app: { isPackaged: true, getPath: () => state.data, on: () => {}, once: () => {} },
  safeStorage: { encryptStringAsync: () => { state.asked++; return Promise.reject(new Error('Encryption is not available')) } },
  session: { fromPartition: (p: string) => { state.opened.push(p); throw new Error('opened') } },
  BrowserWindow: class { constructor() { state.windows++ } },
  WebContentsView: class {},
  net: {},
  shell: {},
  webContents: { getAllWebContents: () => [] },
}))
vi.mock('../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: (l: string) => { state.errors.push(l) } }))
vi.mock('../../src/main/account-web/private-window', () => ({ openPrivateWindow: async () => ({ ok: true }), PRIVATE_WINDOW_REASONS: { notStarted: 'x' } }))
vi.mock('../../src/main/account-web/session-store', () => ({
  getWebSession: () => ({ profileId: 'profile-abc', expiresAt: 1 }),
  refreshWebSessionExpiry: () => { state.saved++; return true },
  statusOf: () => 'expired',
}))

const { clearWebSession } = await import('../../src/main/account-web/sign-in')
const { clearCodexWebSession } = await import('../../src/main/account-web/codex-web-session')
const { refreshClaudeWebExpiry } = await import('../../src/main/account-web/web-session-expiry')
const { forgetWebviewProfile } = await import('../../src/main/webview-manager')
const { openSignInLink } = await import('../../src/main/account-web/sign-in-link')

let n = 0
function store(name: string): string {
  const folder = join(state.data, 'Partitions', name)
  mkdirSync(join(folder, 'Network'), { recursive: true })
  writeFileSync(join(folder, 'Network', 'Cookies'), 'x')
  return folder
}

beforeEach(() => {
  Object.assign(state, { data: join(dir, `run-${++n}`), asked: 0, opened: [], saved: 0, errors: [], windows: 0 })
  mkdirSync(state.data, { recursive: true })
})

describe('a run whose door has not opened', () => {
  it("removes a claude.ai account's store unopened at a sign-out or a removal", async () => {
    const folder = store('claude-web-profile-abc')
    await clearWebSession('profile-abc')
    expect(existsSync(folder)).toBe(false)
    expect(state.opened).toEqual([])
    expect(state.asked).toBe(0)
  })

  it("removes a chatgpt.com account's store unopened", async () => {
    const id = `acct-${'a'.repeat(32)}`
    const folder = store(`codex-web-${id}`)
    await clearCodexWebSession(id)
    expect(existsSync(folder)).toBe(false)
    expect(state.opened).toEqual([])
    expect(state.asked).toBe(0)
  })

  it("removes a closed tab's browser unopened", async () => {
    const folder = store('webview-tab1')
    expect(await forgetWebviewProfile('tab1')).toBe(true)
    expect(existsSync(folder)).toBe(false)
    expect(state.opened).toEqual([])
    expect(state.asked).toBe(0)
  })

  it('asks for a sign-in link, and sends it to a private window with no window on the store', async () => {
    expect(await openSignInLink('profile-abc', 'https://claude.ai/oauth/authorize?code=1', { known: true, kind: 'profile' })).toEqual({ ok: true, via: 'private' })
    expect(state.asked).toBe(1)
    expect(state.windows).toBe(0)
    expect(state.opened).toEqual([])
  })

  it('reads a status without asking or opening, and leaves the record', async () => {
    await refreshClaudeWebExpiry('profile-abc')
    expect(state.opened).toEqual([])
    expect(state.asked).toBe(0)
    expect(state.saved).toBe(0)
    expect(state.errors).toEqual([])
  })
})
