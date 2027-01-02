/**
 * MACU42 pull request 1 (2.1.3-beta.42, #788): main's own check for a link
 * clicked in a terminal. A channel of its own, `shell:openTerminalLink`: main
 * parses the address itself (http and https only, src/shared/terminal-link.ts),
 * and for an address that names the computer it is read on (localhost,
 * 127.0.0.1) asks its own records where the terminal runs, and opens nothing
 * for a terminal on another machine. The window's word is the address and the
 * terminal's id, nothing else: there is no flag a window can set to loosen
 * anything, and the shared `shell:openExternal` stays https only for every
 * other caller.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeEach, vi } from 'vitest'

const handlers = new Map<string, (...a: any[]) => any>()
// What main's two real records hold and what the system was asked to open, for the cases that register
// the handler with no deps (the real wiring). Every other case hands its own deps in.
const real = vi.hoisted(() => ({
  helper: new Set<string>(),
  state: null as { sessions: Array<{ id: string; sessionType: 'local' | 'ssh' }> } | null,
  stateThrows: false,
  opened: [] as string[],
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => handlers.set(ch, fn) },
  shell: { openExternal: vi.fn(async (href: string) => { real.opened.push(href) }) },
}))

// The helper's record and the saved file are main's own: the cases that hand deps in never read them, and
// the real-wiring cases below set them in `real`.
vi.mock('../../../src/main/remote-helper', () => ({ isRemoteHelperTab: (id: string) => real.helper.has(id) }))
vi.mock('../../../src/main/session-state', () => ({
  peekSessionState: () => {
    if (real.stateThrows) throw new Error('session-state.json did not parse')
    return real.state
  },
}))

import { IPC } from '../../../src/shared/ipc-channels'
import { openTerminalLinkFor, registerTerminalLinkHandlers, type TerminalLinkDeps } from '../../../src/main/ipc/terminal-link-handlers'

const ROOT = path.resolve(__dirname, '../../..')
const source = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

/** The records main holds: which terminals the helper started on a machine, which sessions are saved as one on a machine. */
function world(opts: { helper?: string[]; saved?: Array<{ id: string; sessionType: 'local' | 'ssh' }> } = {}) {
  const opened: string[] = []
  const deps: TerminalLinkDeps = {
    openExternal: async (href) => { opened.push(href) },
    startedOnAMachine: (id) => (opts.helper ?? []).includes(id),
    savedSessions: () => opts.saved ?? [],
  }
  return { deps, opened }
}

const LOCAL = 's-local'
const REMOTE = 's-remote'

describe('main opens an http or https address of a terminal, and nothing else', () => {
  it('http opens, as the parsed address, once', async () => {
    const w = world()
    expect(await openTerminalLinkFor(w.deps, 'http://example.org/a b', LOCAL)).toEqual({ opened: true })
    expect(w.opened).toEqual(['http://example.org/a%20b'])
  })

  it('https opens, the parsed address', async () => {
    const w = world()
    expect(await openTerminalLinkFor(w.deps, 'HTTPS://Claude.AI/x?y=1', LOCAL)).toEqual({ opened: true })
    expect(w.opened).toEqual(['https://claude.ai/x?y=1'])
  })

  it('a dev server\'s address opens in a session on this computer, in any spelling of this computer', async () => {
    const w = world()
    for (const uri of ['http://localhost:3000', 'http://127.0.0.1:5173/', 'http://[::1]:8080/', 'http://0.0.0.0:8000/', 'https://localhost:8443/']) {
      expect(await openTerminalLinkFor(w.deps, uri, LOCAL), uri).toEqual({ opened: true })
    }
    expect(w.opened).toHaveLength(5)
  })

  it.each([
    'file:///C:/Windows/system32/calc.exe',
    'file://attacker-share/x',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'ftp://example.org/a',
    'ws://localhost:3000/',
    'ms-msdt:/id PCWDiagnostic',
    'shell:startup',
    'vscode://file/C:/x',
    'not a url',
    '',
    'http://',
    'http://user:pass@example.org/',
    'http://localhost:3000@evil.example/',
  ])('%s opens nothing, and is answered refused', async (uri) => {
    const w = world()
    expect(await openTerminalLinkFor(w.deps, uri, LOCAL)).toEqual({ opened: false, why: 'refused' })
    expect(w.opened).toEqual([])
  })

  it('what is no string opens nothing', async () => {
    const w = world()
    for (const bad of [undefined, null, 5, {}, [], { href: 'http://example.org/' }, ['http://example.org/']]) {
      expect(await openTerminalLinkFor(w.deps, bad, LOCAL)).toEqual({ opened: false, why: 'refused' })
    }
    expect(w.opened).toEqual([])
  })

  it('a window that names no terminal gets nothing, whatever the address', async () => {
    const w = world()
    for (const id of [undefined, null, '', 5, {}]) {
      expect(await openTerminalLinkFor(w.deps, 'http://example.org/', id), String(id)).toEqual({ opened: false, why: 'refused' })
    }
    expect(w.opened).toEqual([])
  })

  it('the system\'s own refusal is answered refused, never thrown', async () => {
    const deps: TerminalLinkDeps = { openExternal: async () => { throw new Error('no handler') }, startedOnAMachine: () => false, savedSessions: () => [] }
    expect(await openTerminalLinkFor(deps, 'http://example.org/', LOCAL)).toEqual({ opened: false, why: 'refused' })
  })
})

describe('an address that names this computer, printed in a terminal on another machine, is that machine\'s', () => {
  const THIS_COMPUTER = [
    'http://localhost:3000', 'http://LOCALHOST:3000/', 'http://localhost./', 'http://app.localhost:3000/',
    'http://127.0.0.1:5173/', 'http://127.1/', 'http://127.200.3.4/', 'http://2130706433/',
    'http://0.0.0.0:8000/', 'http://[::1]:3000/', 'http://[::]/', 'http://[::ffff:127.0.0.1]/',
    'https://localhost:8443/', 'https://127.0.0.1/',
  ]

  it.each(THIS_COMPUTER)('%s, in a terminal the helper started on a machine, opens nothing and says other-machine', async (uri) => {
    const w = world({ helper: [REMOTE] })
    expect(await openTerminalLinkFor(w.deps, uri, REMOTE)).toEqual({ opened: false, why: 'other-machine' })
    expect(w.opened).toEqual([])
  })

  it.each(THIS_COMPUTER)('%s, in a session saved as one on a machine (a restored tab, not started yet), opens nothing', async (uri) => {
    const w = world({ saved: [{ id: REMOTE, sessionType: 'ssh' }] })
    expect(await openTerminalLinkFor(w.deps, uri, REMOTE)).toEqual({ opened: false, why: 'other-machine' })
    expect(w.opened).toEqual([])
  })

  it('the same address in a session that runs on this computer opens', async () => {
    const w = world({ helper: [REMOTE], saved: [{ id: LOCAL, sessionType: 'local' }, { id: REMOTE, sessionType: 'ssh' }] })
    expect(await openTerminalLinkFor(w.deps, 'http://localhost:3000', LOCAL)).toEqual({ opened: true })
    expect(w.opened).toEqual(['http://localhost:3000/'])
  })

  it('a session neither record knows runs here: its address opens', async () => {
    const w = world({ helper: [REMOTE] })
    expect(await openTerminalLinkFor(w.deps, 'http://localhost:3000', 'a-new-session')).toEqual({ opened: true })
  })

  it('an address of any other computer opens from a terminal on another machine', async () => {
    const w = world({ helper: [REMOTE] })
    for (const uri of ['http://example.org/', 'https://claude.ai/login', 'http://192.168.1.20:8080/', 'http://10.0.0.5:3000/', 'http://localhost.example.org/', 'http://example.org/?next=http://localhost:3000']) {
      expect(await openTerminalLinkFor(w.deps, uri, REMOTE), uri).toEqual({ opened: true })
    }
    expect(w.opened).toHaveLength(6)
  })

  it('the helper\'s record or the saved type alone says so: neither is needed from the window', async () => {
    const byHelper = world({ helper: [REMOTE] })
    const bySaved = world({ saved: [{ id: REMOTE, sessionType: 'ssh' }] })
    expect((await openTerminalLinkFor(byHelper.deps, 'http://127.0.0.1/', REMOTE)).opened).toBe(false)
    expect((await openTerminalLinkFor(bySaved.deps, 'http://127.0.0.1/', REMOTE)).opened).toBe(false)
  })

  describe('a partner terminal is read by where it runs', () => {
    it('the partner on the session\'s machine (-partner) of a session on a machine: that machine\'s', async () => {
      const byHelper = world({ helper: [`${REMOTE}-partner`] })
      expect(await openTerminalLinkFor(byHelper.deps, 'http://localhost:3000', `${REMOTE}-partner`)).toEqual({ opened: false, why: 'other-machine' })
      // Its own record not set yet: the session it belongs to says so.
      const byParent = world({ saved: [{ id: REMOTE, sessionType: 'ssh' }] })
      expect(await openTerminalLinkFor(byParent.deps, 'http://localhost:3000', `${REMOTE}-partner`)).toEqual({ opened: false, why: 'other-machine' })
      const byParentHelper = world({ helper: [REMOTE] })
      expect(await openTerminalLinkFor(byParentHelper.deps, 'http://localhost:3000', `${REMOTE}-partner`)).toEqual({ opened: false, why: 'other-machine' })
    })

    it('this computer\'s partner (-partner-here) of a session on a machine runs here: its address opens', async () => {
      const w = world({ helper: [REMOTE], saved: [{ id: REMOTE, sessionType: 'ssh' }] })
      expect(await openTerminalLinkFor(w.deps, 'http://localhost:3000', `${REMOTE}-partner-here`)).toEqual({ opened: true })
      expect(w.opened).toEqual(['http://localhost:3000/'])
    })

    it('the partner of a session on this computer runs here: its address opens', async () => {
      const w = world({ saved: [{ id: LOCAL, sessionType: 'local' }] })
      expect(await openTerminalLinkFor(w.deps, 'http://localhost:3000', `${LOCAL}-partner`)).toEqual({ opened: true })
    })
  })

  it('a record that cannot be read leaves an address of this computer shut, not open (it fails closed for what it cannot place)', async () => {
    const deps: TerminalLinkDeps = {
      openExternal: async () => { throw new Error('must not open') },
      startedOnAMachine: () => false,
      savedSessions: () => { throw new Error('unreadable') },
    }
    expect(await openTerminalLinkFor(deps, 'http://localhost:3000', REMOTE)).toEqual({ opened: false, why: 'refused' })
  })
})

describe('the channel: its own, and no flag a window can set', () => {
  beforeEach(() => { handlers.clear() })
  /** The app's own window, its main frame, and a call as that frame makes it. */
  function appWindow() {
    const mainFrame = {}
    const webContents = { mainFrame }
    return { win: { isDestroyed: () => false, webContents }, fromApp: { sender: webContents, senderFrame: mainFrame }, webContents, mainFrame }
  }

  it('is declared once, apart from shell:openExternal', () => {
    expect(IPC.SHELL_OPEN_TERMINAL_LINK).toBe('shell:openTerminalLink')
    expect(IPC.SHELL_OPEN_TERMINAL_LINK).not.toBe('shell:openExternal')
  })

  it('registers the channel and no other', () => {
    registerTerminalLinkHandlers((() => appWindow().win) as never, world().deps)
    expect([...handlers.keys()]).toEqual([IPC.SHELL_OPEN_TERMINAL_LINK])
  })

  it('answers the app\'s own window, and only the address and the terminal\'s id count: extra arguments change nothing', async () => {
    const w = world()
    const app = appWindow()
    registerTerminalLinkHandlers((() => app.win) as never, w.deps)
    const handler = handlers.get(IPC.SHELL_OPEN_TERMINAL_LINK)!
    // A flag a window might try to send as a third argument, or in place of the terminal's id.
    expect(await handler(app.fromApp, 'file:///C:/x', LOCAL, { allowAnyScheme: true })).toEqual({ opened: false, why: 'refused' })
    expect(await handler(app.fromApp, 'file:///C:/x', LOCAL, true)).toEqual({ opened: false, why: 'refused' })
    expect(await handler(app.fromApp, 'file:///C:/x', { sessionId: LOCAL, allowAnyScheme: true })).toEqual({ opened: false, why: 'refused' })
    expect(w.opened).toEqual([])
    // A third argument is no claim that the terminal runs here: a terminal on a machine stays that machine's.
    const away = world({ helper: [REMOTE] })
    registerTerminalLinkHandlers((() => app.win) as never, away.deps)
    expect(await handlers.get(IPC.SHELL_OPEN_TERMINAL_LINK)!(app.fromApp, 'http://localhost:3000', REMOTE, { runsHere: true })).toEqual({ opened: false, why: 'other-machine' })
    // Control: the same call without the extra argument opens an ordinary address.
    expect(await handler(app.fromApp, 'http://example.org/', LOCAL)).toEqual({ opened: true })
    expect(w.opened).toEqual(['http://example.org/'])
  })

  it('a frame or a window that is not the app\'s own gets nothing', async () => {
    const w = world()
    const app = appWindow()
    registerTerminalLinkHandlers((() => app.win) as never, w.deps)
    const handler = handlers.get(IPC.SHELL_OPEN_TERMINAL_LINK)!
    expect(await handler({ sender: {}, senderFrame: app.mainFrame }, 'http://example.org/', LOCAL)).toEqual({ opened: false, why: 'refused' })
    expect(await handler({ sender: app.webContents, senderFrame: {} }, 'http://example.org/', LOCAL)).toEqual({ opened: false, why: 'refused' })
    expect(await handler({ sender: app.webContents, senderFrame: null }, 'http://example.org/', LOCAL)).toEqual({ opened: false, why: 'refused' })
    expect(w.opened).toEqual([])
    // Control: the app's own window is answered.
    expect(await handler(app.fromApp, 'http://example.org/', LOCAL)).toEqual({ opened: true })
  })

  it('no window at all: nothing opens', async () => {
    const w = world()
    registerTerminalLinkHandlers(() => null, w.deps)
    expect(await handlers.get(IPC.SHELL_OPEN_TERMINAL_LINK)!({ sender: {}, senderFrame: {} }, 'http://example.org/', LOCAL)).toEqual({ opened: false, why: 'refused' })
    expect(w.opened).toEqual([])
  })
})

describe('the real wiring: registered with no deps, the channel reads main\'s own two records and opens through the system', () => {
  beforeEach(() => {
    handlers.clear()
    real.helper.clear()
    real.state = null
    real.stateThrows = false
    real.opened.length = 0
  })
  /** The app's own window and a call from its main frame, as in the channel cases above. */
  function appCall() {
    const mainFrame = {}
    const webContents = { mainFrame }
    registerTerminalLinkHandlers((() => ({ isDestroyed: () => false, webContents })) as never)
    const handler = handlers.get(IPC.SHELL_OPEN_TERMINAL_LINK)!
    return (url: unknown, sessionId: unknown) => handler({ sender: webContents, senderFrame: mainFrame }, url, sessionId)
  }
  const OWN = ['http://localhost:3000', 'http://127.0.0.1:5173/', 'http://[::1]:8080/', 'https://localhost:8443/']

  it('a terminal the helper started on a machine: an address of this computer opens nothing and says other-machine', async () => {
    real.helper.add(REMOTE)
    const call = appCall()
    for (const uri of OWN) expect(await call(uri, REMOTE), uri).toEqual({ opened: false, why: 'other-machine' })
    expect(real.opened).toEqual([])
  })

  it('a session saved as one on a machine (not started yet): the same, from the saved file alone', async () => {
    real.state = { sessions: [{ id: REMOTE, sessionType: 'ssh' }, { id: LOCAL, sessionType: 'local' }] }
    const call = appCall()
    for (const uri of OWN) expect(await call(uri, REMOTE), uri).toEqual({ opened: false, why: 'other-machine' })
    expect(await call('http://localhost:3000', `${REMOTE}-partner`)).toEqual({ opened: false, why: 'other-machine' })
    expect(real.opened).toEqual([])
  })

  it('a session on this computer opens through the system, as the parsed address, whatever the records say of others', async () => {
    real.helper.add(REMOTE)
    real.state = { sessions: [{ id: REMOTE, sessionType: 'ssh' }, { id: LOCAL, sessionType: 'local' }] }
    const call = appCall()
    expect(await call('http://localhost:3000', LOCAL)).toEqual({ opened: true })
    expect(await call('http://localhost:3000', `${REMOTE}-partner-here`)).toEqual({ opened: true })
    expect(await call('HTTPS://Example.ORG/a b', REMOTE)).toEqual({ opened: true })
    expect(real.opened).toEqual(['http://localhost:3000/', 'http://localhost:3000/', 'https://example.org/a%20b'])
  })

  it('no saved file and no helper record: the session runs here and its address opens', async () => {
    const call = appCall()
    expect(await call('http://localhost:3000', 'a-new-session')).toEqual({ opened: true })
    expect(real.opened).toEqual(['http://localhost:3000/'])
  })

  it('a saved file that cannot be read leaves an address of this computer shut; any other address still opens', async () => {
    real.stateThrows = true
    const call = appCall()
    expect(await call('http://localhost:3000', REMOTE)).toEqual({ opened: false, why: 'refused' })
    expect(real.opened).toEqual([])
    expect(await call('http://example.org/', REMOTE)).toEqual({ opened: true })
  })

  it('main registers it at start, with no deps of its own (index.ts)', () => {
    // The source with its comments removed, so a commented-out line fails.
    const code = source('src', 'main', 'index.ts')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(/\r?\n/)
      .map((l) => l.replace(/(^|[^:])\/\/.*$/, '$1'))
      .join('\n')
    expect(code).toMatch(/import \{ registerTerminalLinkHandlers \} from '\.\/ipc\/terminal-link-handlers'/)
    expect(code.split('registerTerminalLinkHandlers(').length).toBe(2)
    expect(code).toContain('registerTerminalLinkHandlers(getWindow)')
    // Inside the ready block, with the other window-bound handlers.
    expect(code.indexOf('app.whenReady()')).toBeGreaterThan(-1)
    expect(code.indexOf('registerTerminalLinkHandlers(getWindow)')).toBeGreaterThan(code.indexOf('app.whenReady()'))
  })
})

describe('the shared door stays https only for every other caller', () => {
  it('shell:openExternal in main still takes the https-only check, and the terminal channel does not use it', () => {
    const index = source('src', 'main', 'index.ts')
    expect(index).toMatch(/ipcMain\.handle\('shell:openExternal'[\s\S]{0,400}safeExternalHttpsHref\(url\)/)
    const handlers = source('src', 'main', 'ipc', 'terminal-link-handlers.ts')
    expect(handlers).not.toContain('safeExternalHttpsHref')
    expect(handlers).toContain('terminalLinkHref')
  })

  it('the preload\'s door takes the address and the terminal\'s id, and sends no third thing', () => {
    const preload = source('src', 'preload', 'index.ts')
    expect(preload.includes('openTerminalLink: (url: string, sessionId: string) => ipcRenderer.invoke(IPC.SHELL_OPEN_TERMINAL_LINK, url, sessionId)')).toBe(true)
    expect(preload.includes('openExternal: (url: string) => ipcRenderer.invoke(\'shell:openExternal\', url)')).toBe(true)
  })
})
