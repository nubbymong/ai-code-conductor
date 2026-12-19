// 2.1.3-beta.40, lane NET40 (issue #816): the app is on Electron 44 again, which
// does not have Electron 45.3.2's fix of cookies set shortly before a quit that
// were sometimes not on the disk (electron #55773). So once a web sign-in is
// recorded, the account's partition is told to write its cookies now. It is an
// ask and nothing more: it is not waited for, it never fails a sign-in, and a
// sign-in that was not recorded is not flushed (its partition is being cleared).
import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers = new Map<string, (e: unknown, ...args: unknown[]) => Promise<{ ok: boolean; state?: { phase: string } }>>()
const flushed = vi.hoisted(() => ({ partitions: [] as string[], answer: (async () => {}) as () => Promise<void> }))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: never) => { handlers.set(ch, fn) } },
  BrowserWindow: { fromWebContents: () => null },
  session: { fromPartition: (p: string) => ({ cookies: { flushStore: () => { flushed.partitions.push(p); return flushed.answer() } } }) },
}))
const logs = vi.hoisted(() => [] as string[])
const line = (...a: unknown[]): void => { logs.push(a.map(String).join(' ')) }
vi.mock('../../src/main/debug-logger', () => ({ logInfo: line, logWarn: line, logError: line }))
vi.mock('../../src/main/data-paths', () => ({ getDataDirectory: () => 'C:/fake/data' }))
vi.mock('../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../src/main/webview-manager', () => ({ closeWebview: vi.fn() }))
vi.mock('../../src/main/account-profiles', () => ({ listProfiles: () => [{ id: 'profile-known1' }] }))
vi.mock('../../src/main/account-web/artifacts', () => ({ openArtifacts: vi.fn(), closeArtifacts: vi.fn() }))
vi.mock('../../src/main/account-web/sign-in-link', () => ({ openSignInLink: vi.fn() }))
vi.mock('../../src/main/account-web/claude-cli-auth', () => ({ readClaudeCliAuth: vi.fn(), claudeAuthCommand: vi.fn() }))
vi.mock('../../src/main/account-web/account-pane', () => ({
  openAccountPane: vi.fn(), closeAccountPane: vi.fn(), closeAccountPanesForProfile: vi.fn(), getAccountPaneState: vi.fn(), reloadAccountPane: vi.fn(),
  captureAccountPane: vi.fn(), setAccountPaneBounds: vi.fn(), setAccountPaneVisible: vi.fn(), openCodexAccountPane: vi.fn(), closeCodexAccountPanes: vi.fn(),
}))

const PROFILE = 'profile-known1'
const ACCT = 'acct-0123456789abcdef'
const run = vi.hoisted(() => ({ phase: 'done', recorded: true }))
vi.mock('../../src/main/account-web/sign-in', () => ({
  runSignIn: async () => ({ phase: run.phase, profileId: 'profile-known1', ...(run.phase === 'done' ? { session: { profileId: 'profile-known1' } } : {}) }),
  cancelSignIn: vi.fn(), clearWebSession: vi.fn(async () => {}), getSignInState: vi.fn(), detectAuthBrowsers: () => [], discardSignInRun: vi.fn(), isClaudeWebClearing: () => false,
}))
vi.mock('../../src/main/account-web/session-store', () => ({
  viewFor: vi.fn(), saveWebSession: () => run.recorded, removeWebSession: vi.fn(), setAuthMethod: vi.fn(), setAuthBrowser: vi.fn(), setWebSignInMode: vi.fn(),
  getAuthMethod: () => 'claudeai', getAuthBrowser: () => 'edge', getWebSignInMode: () => 'auto', getWebSession: () => undefined, refreshWebSessionExpiry: () => false,
  claudeWebStoreIsNewer: () => false, NEWER_WEB_STORE_REASON: '',
}))
vi.mock('../../src/main/provider-account-registry', () => ({
  getAccountRegistry: () => ({ current: () => ({ accounts: [{ id: 'acct-0123456789abcdef', providerId: 'codex', lifecycle: 'inactive' }] }) }),
  getConsumerLeases: () => ({ sessionsHolding: () => [] }),
}))
vi.mock('../../src/main/account-web/codex-web-session', () => ({
  runCodexWebSignIn: async () => ({ phase: run.phase, accountId: 'acct-0123456789abcdef', ...(run.phase === 'done' ? { session: { accountId: 'acct-0123456789abcdef' } } : {}) }),
  cancelCodexWebSignIn: vi.fn(), clearCodexWebSession: vi.fn(async () => {}), getCodexWebSignInState: vi.fn(), discardCodexWebRun: vi.fn(),
  isCodexWebArchiving: () => false, isCodexWebClearing: () => false,
}))
vi.mock('../../src/main/account-web/codex-web-store', () => ({
  codexWebViewFor: vi.fn(), saveCodexWebSession: () => run.recorded, removeCodexWebSession: vi.fn(), codexWebStoreIsNewer: () => false, NEWER_STORE_REASON: '',
}))

const { flushPartitionCookies } = await import('../../src/main/account-web/flush-cookies')
const { registerAccountWebHandlers } = await import('../../src/main/ipc/account-web-handlers')
const { registerCodexWebHandlers } = await import('../../src/main/ipc/codex-web-handlers')
const { IPC } = await import('../../src/shared/ipc-channels')
const { webPartitionForProfile, webPartitionForCodexAccount } = await import('../../src/shared/account-web-session')

const frame = { name: 'main' }
const win = { isDestroyed: () => false, webContents: { mainFrame: frame } }
const APP = { sender: win.webContents, senderFrame: frame }
const settled = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  handlers.clear()
  flushed.partitions.length = 0
  flushed.answer = async () => {}
  logs.length = 0
  run.phase = 'done'
  run.recorded = true
  registerAccountWebHandlers(() => win as never)
  registerCodexWebHandlers(() => win as never, { sessionRunsUnder: () => false })
})

const SIGN_INS = [
  ['claude.ai', IPC.ACCOUNT_WEB_SIGN_IN, PROFILE, webPartitionForProfile(PROFILE)],
  ['chatgpt.com', IPC.CODEX_WEB_SIGN_IN, ACCT, webPartitionForCodexAccount(ACCT)],
] as const

describe('a recorded web sign-in is written to the disk at once', () => {
  it.each(SIGN_INS)('%s: the account\'s own partition is flushed, once', async (_n, channel, id, partition) => {
    expect((await handlers.get(channel)!(APP, id)).state?.phase).toBe('done')
    expect(flushed.partitions).toEqual([partition])
  })

  it.each(SIGN_INS)('%s: one that ended without a session, or could not be recorded, is not flushed', async (_n, channel, id) => {
    run.phase = 'failed'
    await handlers.get(channel)!(APP, id)
    run.phase = 'done'
    run.recorded = false
    expect((await handlers.get(channel)!(APP, id)).state?.phase).toBe('failed')
    expect(flushed.partitions).toEqual([])
  })

  it.each(SIGN_INS)('%s: a flush that never ends, rejects or throws leaves the sign-in done', async (_n, channel, id) => {
    for (const answer of [() => new Promise<void>(() => {}), async () => { throw new Error('disk full') }, () => { throw new Error('no store') }]) {
      flushed.answer = answer
      expect((await handlers.get(channel)!(APP, id)).state?.phase).toBe('done')
    }
    await settled()
    expect(flushed.partitions).toHaveLength(3)
  })
})

describe('flushPartitionCookies', () => {
  it('a flush that fails is one log line with the account and the reason', async () => {
    flushed.answer = async () => { throw new Error('disk full') }
    flushPartitionCookies('persist:x', PROFILE)
    await settled()
    expect(logs).toEqual([`[account-web] ${PROFILE}: the sign-in's cookies could not be written to the disk at once (disk full)`])
  })
})
