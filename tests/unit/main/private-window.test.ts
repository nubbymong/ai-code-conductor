// The sign-in guard (owner, 12 Dec 2026): a sign-in link opens in a PRIVATE
// window of the default browser where the browser is known, else in the
// normal browser with one short reason. The pure table per system and browser
// family, each fall-back with its reason, the arguments exactly [switch, link]
// with the link whole and last, no shell, and https links only.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'node:events'

const electronApp = vi.hoisted(() => ({
  getApplicationInfoForProtocol: vi.fn(async (_u: string) => ({ path: '', name: '' })),
  getApplicationNameForProtocol: vi.fn((_u: string) => ''),
}))
vi.mock('electron', () => ({ app: electronApp }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn() }))

const {
  browserFamilyOf, privateWindowCommand, privateWindowArgs, privateWindowHref, openPrivateWindow, privateWindowCommandNow,
  PRIVATE_SWITCH, PRIVATE_WINDOW_REASONS,
} = await import('../../../src/main/account-web/private-window')
const { getLinuxPrivateBrowserPaths } = await import('../../../src/main/browser-paths')
const { logInfo, logWarn } = await import('../../../src/main/debug-logger')

const LINK = 'https://claude.ai/oauth/authorize?code=true&client_id=MASKED&state=MASKED'
const all = () => true
const none = () => false

describe('the table: Windows, by the default handler\'s program', () => {
  it.each([
    ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'chrome', '--incognito'],
    ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'edge', '--inprivate'],
    ['C:\\Users\\u\\AppData\\Local\\BraveSoftware\\Brave-Browser\\Application\\brave.exe', 'brave', '--incognito'],
    ['C:\\Program Files\\Mozilla Firefox\\firefox.exe', 'firefox', '-private-window'],
    ['C:\\Program Files\\Google\\Chrome\\Application\\CHROME.EXE', 'chrome', '--incognito'],
  ])('%s', (p, family, flag) => {
    expect(privateWindowCommand('win32', { path: p }, all)).toEqual({ ok: true, family, program: p, flag })
  })

  it('an unknown program, a relative path, a share path or no path falls back: default browser not known', () => {
    for (const handler of [{ path: 'C:\\Program Files\\Opera\\opera.exe' }, { path: 'chrome.exe' }, { path: '\\\\server\\share\\chrome.exe' }, { path: '' }, {}, null]) {
      expect(privateWindowCommand('win32', handler, all), JSON.stringify(handler)).toEqual({ ok: false, reason: PRIVATE_WINDOW_REASONS.notKnown })
    }
  })

  it('a program that is not there falls back: browser program not found', () => {
    expect(privateWindowCommand('win32', { path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' }, none)).toEqual({ ok: false, reason: PRIVATE_WINDOW_REASONS.notFound })
  })
})

describe('the table: macOS, by the default handler\'s bundle', () => {
  it.each([
    ['/Applications/Google Chrome.app', 'chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '--incognito'],
    ['/Applications/Microsoft Edge.app', 'edge', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '--inprivate'],
    ['/Applications/Brave Browser.app/', 'brave', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '--incognito'],
    ['/Applications/Firefox.app', 'firefox', '/Applications/Firefox.app/Contents/MacOS/firefox', '-private-window'],
    ['/Users/u/Applications/Chromium.app/Contents/MacOS/Chromium', 'chromium', '/Users/u/Applications/Chromium.app/Contents/MacOS/Chromium', '--incognito'],
  ])('%s', (p, family, program, flag) => {
    expect(privateWindowCommand('darwin', { path: p }, all)).toEqual({ ok: true, family, program, flag })
  })

  it('Safari has no private window switch: the normal browser, with that reason', () => {
    expect(privateWindowCommand('darwin', { path: '/Applications/Safari.app' }, all)).toEqual({ ok: false, reason: 'Safari has no private window switch' })
  })

  it('another bundle, a program inside a bundle that is not its own, or a relative path: not known', () => {
    for (const p of ['/Applications/Arc.app', '/Applications/Google Chrome.app/Contents/MacOS/other', 'Applications/Firefox.app']) {
      expect(privateWindowCommand('darwin', { path: p }, all), p).toEqual({ ok: false, reason: PRIVATE_WINDOW_REASONS.notKnown })
    }
  })
})

describe('the table: Linux, by the default handler\'s desktop file', () => {
  it.each([
    ['google-chrome.desktop', 'chrome', '/usr/bin/google-chrome', '--incognito'],
    ['chromium_chromium.desktop', 'chromium', '/usr/bin/chromium', '--incognito'],
    ['microsoft-edge.desktop', 'edge', '/usr/bin/microsoft-edge', '--inprivate'],
    ['brave-browser.desktop', 'brave', '/usr/bin/brave-browser', '--incognito'],
    ['firefox_firefox.desktop', 'firefox', '/usr/bin/firefox', '-private-window'],
    ['org.mozilla.firefox.desktop', 'firefox', '/usr/bin/firefox', '-private-window'],
  ])('%s', (desktop, family, program, flag) => {
    expect(privateWindowCommand('linux', { desktop }, all)).toEqual({ ok: true, family, program, flag })
  })

  it('the program comes from the fixed install list, the first one there (a snap Firefox)', () => {
    const there = (p: string) => p === '/snap/bin/firefox'
    expect(privateWindowCommand('linux', { desktop: 'firefox.desktop' }, there)).toEqual({ ok: true, family: 'firefox', program: '/snap/bin/firefox', flag: '-private-window' })
  })

  it('the desktop file only picks the family: a path in its place is not known', () => {
    expect(privateWindowCommand('linux', { desktop: '/tmp/evil/firefox.desktop' }, all)).toEqual({ ok: false, reason: PRIVATE_WINDOW_REASONS.notKnown })
    expect(privateWindowCommand('linux', { path: '/usr/bin/firefox' }, all)).toEqual({ ok: false, reason: PRIVATE_WINDOW_REASONS.notKnown })
  })

  it('no program of the family installed: browser program not found', () => {
    expect(privateWindowCommand('linux', { desktop: 'brave-browser.desktop' }, none)).toEqual({ ok: false, reason: PRIVATE_WINDOW_REASONS.notFound })
  })

  it('every install path is absolute with no space (one program, one switch)', () => {
    for (const f of ['chrome', 'chromium', 'edge', 'brave', 'firefox'] as const) {
      for (const p of getLinuxPrivateBrowserPaths(f)) expect(p, p).toMatch(/^\/[^\s:%]+$/)
    }
  })

  it('a family of an unknown system is not known', () => {
    expect(browserFamilyOf('freebsd' as NodeJS.Platform, { path: '/usr/local/bin/firefox' })).toBeNull()
  })
})

describe('the arguments: [switch, link], the link whole and last', () => {
  it('exactly the switch then the link', () => {
    expect(privateWindowArgs({ flag: '--incognito' }, LINK)).toEqual(['--incognito', LINK])
    expect(privateWindowArgs({ flag: '-private-window' }, LINK)).toEqual(['-private-window', LINK])
  })

  it('a link that is not https is refused', () => {
    for (const bad of ['http://claude.ai/x', 'file:///etc/passwd', 'javascript:alert(1)', '--incognito', '-private-window', '', 42, null, 'ms-msdt:/id', 'https:']) {
      expect(privateWindowArgs({ flag: '--incognito' }, bad), String(bad)).toBeNull()
    }
  })

  it('a link shaped to look like a switch or to split stays one normalised argument, or is refused', () => {
    const args = privateWindowArgs({ flag: '--incognito' }, 'https://example.org/a b"c --no-sandbox')
    expect(args).toEqual(['--incognito', 'https://example.org/a%20b%22c%20--no-sandbox'])
    expect(args?.[1].startsWith('https:')).toBe(true)
    expect(privateWindowHref('https://example.org/#x`y')).toBe('https://example.org/#x%60y')
    expect(privateWindowHref('https://example.org/?x`y')).toBeNull()
  })

  it('a switch that is not one of the families\' own is refused', () => {
    expect(privateWindowArgs({ flag: '--remote-debugging-port=9222' }, LINK)).toBeNull()
  })

  it('the switches are the known ones', () => {
    expect(PRIVATE_SWITCH).toEqual({ chrome: '--incognito', chromium: '--incognito', brave: '--incognito', edge: '--inprivate', firefox: '-private-window' })
  })
})

class FakeChild extends EventEmitter {
  unref = vi.fn()
}

describe('the thin launcher', () => {
  beforeEach(() => {
    vi.mocked(logInfo).mockClear()
    vi.mocked(logWarn).mockClear()
    electronApp.getApplicationInfoForProtocol.mockClear()
    electronApp.getApplicationNameForProtocol.mockClear()
  })

  it('starts the browser\'s own program: no shell, detached, nothing piped, the link last', async () => {
    const child = new FakeChild()
    const spawn = vi.fn(() => { setTimeout(() => child.emit('spawn'), 0); return child })
    const r = await openPrivateWindow(LINK, {
      platform: 'win32',
      exists: all,
      defaultBrowser: async () => ({ path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' }),
      spawn: spawn as never,
    })
    expect(r).toEqual({ ok: true, family: 'chrome' })
    expect(spawn).toHaveBeenCalledTimes(1)
    const [program, args, opts] = spawn.mock.calls[0] as unknown as [string, string[], Record<string, unknown>]
    expect(program).toBe('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
    expect(args).toEqual(['--incognito', LINK])
    expect(opts).toMatchObject({ shell: false, detached: true, stdio: 'ignore' })
    expect(child.unref).toHaveBeenCalled()
  })

  it('a start that fails answers why, so the caller opens the normal browser', async () => {
    const child = new FakeChild()
    const spawn = vi.fn(() => { setTimeout(() => child.emit('error', new Error('spawn ENOENT')), 0); return child })
    const r = await openPrivateWindow(LINK, { platform: 'linux', exists: all, defaultBrowser: async () => ({ desktop: 'firefox.desktop' }), spawn: spawn as never })
    expect(r).toEqual({ ok: false, reason: PRIVATE_WINDOW_REASONS.notStarted })
  })

  it('a link that is not https starts nothing', async () => {
    const spawn = vi.fn()
    expect(await openPrivateWindow('http://claude.ai/x', { platform: 'linux', exists: all, defaultBrowser: async () => ({ desktop: 'firefox.desktop' }), spawn: spawn as never })).toEqual({ ok: false, reason: PRIVATE_WINDOW_REASONS.notHttps })
    expect(spawn).not.toHaveBeenCalled()
  })

  it('an unknown default browser starts nothing and says so', async () => {
    const spawn = vi.fn()
    expect(await openPrivateWindow(LINK, { platform: 'darwin', exists: all, defaultBrowser: async () => ({ path: '/Applications/Safari.app' }), spawn: spawn as never })).toEqual({ ok: false, reason: 'Safari has no private window switch' })
    expect(spawn).not.toHaveBeenCalled()
  })

  it('never logs the link', async () => {
    const child = new FakeChild()
    const spawn = vi.fn(() => { setTimeout(() => child.emit('spawn'), 0); return child })
    await openPrivateWindow(LINK, { platform: 'linux', exists: all, defaultBrowser: async () => ({ desktop: 'google-chrome.desktop' }), spawn: spawn as never })
    await openPrivateWindow(LINK, { platform: 'linux', exists: none, defaultBrowser: async () => ({ desktop: 'google-chrome.desktop' }), spawn: spawn as never })
    const lines = [...vi.mocked(logInfo).mock.calls, ...vi.mocked(logWarn).mock.calls].map((c) => c.map(String).join(' '))
    expect(lines.length).toBeGreaterThan(0)
    for (const l of lines) { expect(l).not.toContain('claude.ai'); expect(l).not.toContain('MASKED') }
  })

  it('asks Electron for the handler: its info on Windows and macOS, its desktop name on Linux', async () => {
    electronApp.getApplicationInfoForProtocol.mockResolvedValueOnce({ path: '/Applications/Firefox.app', name: 'Firefox' })
    expect(await privateWindowCommandNow({ platform: 'darwin', exists: all })).toEqual({ ok: true, family: 'firefox', program: '/Applications/Firefox.app/Contents/MacOS/firefox', flag: '-private-window' })
    expect(electronApp.getApplicationInfoForProtocol).toHaveBeenCalledWith('https://')
    electronApp.getApplicationNameForProtocol.mockReturnValueOnce('microsoft-edge.desktop')
    expect(await privateWindowCommandNow({ platform: 'linux', exists: all })).toEqual({ ok: true, family: 'edge', program: '/usr/bin/microsoft-edge', flag: '--inprivate' })
    electronApp.getApplicationInfoForProtocol.mockRejectedValueOnce(new Error('no handler'))
    expect(await privateWindowCommandNow({ platform: 'win32', exists: all })).toEqual({ ok: false, reason: PRIVATE_WINDOW_REASONS.notKnown })
  })
})

// The seam main registers its lookup through, for a sign-in that may not
// import Electron (private-window-source.ts).
describe('the private-window lookup seam', () => {
  it('holds the one lookup main registers, and null clears it', async () => {
    const { setPrivateWindowSource, privateWindowSource } = await import('../../../src/main/account-web/private-window-source')
    expect(privateWindowSource()).toBeNull()
    const fn = async () => ({ program: '/usr/bin/firefox', flag: '-private-window' })
    setPrivateWindowSource(fn)
    expect(privateWindowSource()).toBe(fn)
    setPrivateWindowSource('not a function' as never)
    expect(privateWindowSource()).toBeNull()
    setPrivateWindowSource(fn)
    setPrivateWindowSource(null)
    expect(privateWindowSource()).toBeNull()
  })
})
