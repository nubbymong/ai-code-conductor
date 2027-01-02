// The app's side of a tab through the session helper on another machine (plan
// 2.1.3-beta.18, section 3.2), as
// registerRemoteMachinesHandlers plugs it into remote step 1 (the deps'
// `signals`):
//  - a tool stream is served as the tab's session with no credential: the
//    record a credential's first issue would make, with none made or handed
//    out (recordHeldToolSession), then serveToolStream; no token is issued;
//  - a hook event goes to the session signals module as a remote one (its
//    transcript path kept from the binder);
//  - a status line goes to the status strip's helper ingest;
//  - the tab's end ends its hook state there (endHelperHooks), and its
//    account and usage source (endHelperAccount, 2.1.3-beta.19 section 3);
//  - the account a start read goes to the status strip's helper account
//    (setHelperAccount, 2.1.3-beta.19 section 3), with
//    the provider package's usage source for it, as it came;
//  - the tools are served only while the built-in tools are on and their
//    server has a port.
//
// PURE: ipcMain is the shared mock; the tool host, the signals module, the
// status ingest and the tools switch are stand-ins that record their calls.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  calls: [] as string[],
  port: 0,
  master: false,
  deps: [] as Array<Record<string, any>>,
  usages: [] as unknown[],
}))

vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => ({}) }))
vi.mock('../../../src/main/remote-helper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper')>()),
  setRemoteHelperDeps: (d: Record<string, any>) => { h.deps.push(d) },
}))
vi.mock('../../../src/main/remote-helper/machines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper/machines')>()),
  fileStore: () => ({ read: () => null, write: () => {} }),
}))
vi.mock('../../../src/main/conductor-mcp-server', () => ({
  getConductorMcpPort: () => h.port,
  recordHeldToolSession: (id: string, provider: string) => { h.calls.push(`record ${id} ${provider}`) },
  serveToolStream: (id: string) => { h.calls.push(`serve ${id}`); return true },
  issueMcpSessionToken: (id: string) => { h.calls.push(`issue ${id}`); return 'a-token' },
}))
vi.mock('../../../src/main/conductor-tools-switch', () => ({ conductorToolsMasterOn: () => h.master, skillsSwitchedOff: () => ['conductor-vision'] }))
vi.mock('../../../src/main/session-signals/hooks', () => ({
  helperHookEvent: (id: string, _e: unknown, opts?: { remote?: boolean }) => { h.calls.push(`event ${id} ${JSON.stringify(opts ?? {})}`) },
  beginHelperHooks: (id: string) => { h.calls.push(`begin hooks ${id}`) },
  endHelperHooks: (id: string) => { h.calls.push(`end hooks ${id}`) },
}))
vi.mock('../../../src/main/session-signals/helper-status', () => ({
  dispatchHelperStatus: (id: string, line: Record<string, unknown>) => { h.calls.push(`status ${id} ${JSON.stringify(line)}`) },
  setHelperAccount: (id: string, read: Record<string, unknown>, usage: unknown) => { h.calls.push(`account ${id} ${JSON.stringify(read)}`); h.usages.push(usage) },
  endHelperAccount: (id: string) => { h.calls.push(`end account ${id}`) },
  noteHelperNoReading: (id: string) => { h.calls.push(`no reading ${id}`) },
}))

const { registerRemoteMachinesHandlers } = await import('../../../src/main/ipc/remote-machines-handlers')

const win = { isDestroyed: () => false, webContents: { mainFrame: {} } } as never

beforeEach(() => {
  h.calls = []
  h.deps = []
  h.usages = []
  h.port = 0
  h.master = false
})

function signals() {
  registerRemoteMachinesHandlers(() => win, 'win32')
  expect(h.deps).toHaveLength(1)
  const s = h.deps[0].signals
  expect(s).toBeDefined()
  return s as { toolsServed(): boolean; status(id: string, l: unknown): void; event(id: string, e: unknown): void; serve(id: string, p: string, link: unknown): boolean; ended(id: string): void; account(id: string, read: unknown, usage: unknown): void }
}

describe('the app\'s side of a helper tab', () => {
  it('a tool stream is served as the tab\'s session with no credential: recorded, then served, and no token issued', () => {
    const s = signals()
    const link = { send() {}, take() {}, close() {} }
    expect(s.serve('tab-remote', 'claude', link)).toBe(true)
    expect(h.calls).toEqual(['record tab-remote claude', 'serve tab-remote'])
    expect(h.calls.some((c) => c.startsWith('issue'))).toBe(false)
  })

  it('a hook event goes to the session signals module as a remote one; a status line to the helper ingest', () => {
    const s = signals()
    s.event('tab-remote', { seq: 1, kind: 'Stop', payload: { hook_event_name: 'Stop' } })
    s.status('tab-remote', { model: 'Opus' })
    expect(h.calls).toEqual(['event tab-remote {"remote":true}', 'status tab-remote {"model":"Opus"}'])
  })

  it('the tab\'s end ends its hook state in the session signals module (its ring and marks), for the tab only', () => {
    const s = signals()
    expect(typeof s.ended).toBe('function')
    s.ended('tab-remote')
    expect(h.calls).toEqual(['end hooks tab-remote', 'end account tab-remote'])
  })

  it('the account a start read on the host goes to the status strip helper account, for the tab only (2.1.3-beta.19 section 3)', () => {
    const s = signals()
    expect(typeof s.account).toBe('function')
    // The provider package's usage source goes on as it came, and none as none.
    const source = { profiles: async () => [], usage: async () => { throw new Error('not asked') } }
    s.account('tab-remote', { account: 'me@example.com' }, source)
    s.account('tab-remote', { notShown: 'not-read' }, undefined)
    expect(h.calls).toEqual(['account tab-remote {"account":"me@example.com"}', 'account tab-remote {"notShown":"not-read"}'])
    expect(h.usages).toHaveLength(2)
    expect(h.usages[0]).toBe(source)
    expect(h.usages[1]).toBeUndefined()
  })

  // 2.1.3-beta.42 (PARI42 PR 6, D35): the word that no limits are coming goes to the status strip's helper side for the tab only.
  it('the word that no limits are coming goes to the helper status side, for the tab only', () => {
    const s = signals() as unknown as { noReading(id: string): void }
    expect(typeof s.noReading).toBe('function')
    s.noReading('tab-remote')
    expect(h.calls).toEqual(['no reading tab-remote'])
  })

  it('the tools are served only while the built-in tools are on and their server has a port', () => {
    const s = signals()
    const answers: boolean[] = []
    for (const [master, port] of [[false, 0], [true, 0], [false, 4123], [true, 4123]] as const) {
      h.master = master
      h.port = port
      answers.push(s.toolsServed())
    }
    expect(answers).toEqual([false, false, false, true])
  })

  it('a start there is told which skills the switches keep back, by the switches\' own rule', () => {
    expect((signals() as unknown as { skillsOff(): readonly string[] }).skillsOff()).toEqual(['conductor-vision'])
  })

  // 2.1.3-beta.30 (plan step L2.2): until then off Windows
  // nothing was plugged in.
  it('on macOS and Linux the same signals are plugged in as on Windows', () => {
    for (const p of ['darwin', 'linux'] as const) {
      h.deps = []
      registerRemoteMachinesHandlers(() => win, p)
      expect(h.deps, p).toHaveLength(1)
      const s = h.deps[0].signals as Record<string, unknown>
      for (const k of ['toolsServed', 'status', 'event', 'serve', 'ended', 'account']) expect(typeof s[k], `${p} ${k}`).toBe('function')
      h.calls = []
      ;(s.event as (id: string, e: unknown) => void)('tab-remote', { seq: 1, kind: 'Stop', payload: { hook_event_name: 'Stop' } })
      expect(h.calls, p).toEqual(['event tab-remote {"remote":true}'])
    }
  })
})
