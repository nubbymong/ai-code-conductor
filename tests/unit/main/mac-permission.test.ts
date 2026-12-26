// What the app says before macOS asks, one flow with its kind as a value:
// the Screen Recording permission, a folder macOS guards, and a machine on the
// local network. macOS's answers are stood in for; the real questions show on
// a person's Mac only.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const shown: Array<{ message: string; detail: string; buttons: string[] }> = []
const opened: string[] = []
let choose = 1
let userData = ''
/** While set, a dialog waits for it before it is answered. */
let dialogGate: Promise<void> | null = null
/** The warnings logged. */
const warned: string[] = []

/** What macOS answers about the screen, and the requests made of it. */
let screenStatus = 'granted'
let screenRequests = 0

vi.mock('electron', () => ({
  systemPreferences: { getMediaAccessStatus: () => screenStatus },
  desktopCapturer: { getSources: async () => { screenRequests++; return [] } },
  app: { getPath: () => userData },
  dialog: { showMessageBox: async (...args: unknown[]) => { shown.push(args[args.length - 1] as never); if (dialogGate) await dialogGate; return { response: choose } } },
  shell: { openExternal: async (url: string) => { opened.push(url) } },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: (m: string) => { warned.push(m) }, logError: vi.fn() }))

const mac = await import('../../../src/main/mac-permission')
const { APP_NAME, MAC_FILE_NAME } = await import('../../../src/shared/app-name')
type Deps = import('../../../src/main/mac-permission').MacPermissionDeps

/** macOS's answers in turn, the last one again after that. */
function fake(answers: string[], openIt = false) {
  const calls: string[] = []
  const deps: Deps = {
    platform: 'darwin',
    status: () => (answers.length > 1 ? answers.shift()! : answers[0]),
    tell: async (message) => { calls.push(`tell: ${message}`) },
    ask: async (message, canOpen) => { calls.push(`ask(${canOpen}): ${message}`); return openIt },
    open: (url) => { calls.push(`open: ${url}`) },
    prompt: async () => { calls.push('prompt') },
    settle: async () => {},
  }
  return { deps, calls }
}

describe('the app is named by its own name', () => {
  it('where macOS is about to ask, and by the name its lists show where a person is sent to one', () => {
    for (const message of [mac.SCREEN_RECORDING_BEFORE_MESSAGE, mac.FOLDER_BEFORE_MESSAGE, mac.NETWORK_BEFORE_MESSAGE]) expect(message).toContain(`macOS may ask whether ${APP_NAME} can `)
    expect(mac.SCREEN_RECORDING_NEEDED_MESSAGE).toContain(`switch on ${MAC_FILE_NAME}, `)
    expect(mac.SCREEN_RECORDING_RESTRICTED_MESSAGE).toContain(`for ${MAC_FILE_NAME}.`)
    expect(mac.FOLDER_REFUSED_MESSAGE).toBe(`${APP_NAME} cannot open this folder. In System Settings, Privacy and Security, Files and Folders, switch it on for ${MAC_FILE_NAME}.`)
  })
})

describe('the flow, for a folder', () => {
  it('not asked yet: says so first, then makes macOS ask; granted says nothing more', async () => {
    const f = fake(['not-determined', 'granted'])
    expect(await mac.macAllowed('folder', f.deps)).toBe(true)
    expect(f.calls).toEqual([`tell: ${mac.FOLDER_BEFORE_MESSAGE}`, 'prompt'])
  })

  it('refused when asked: Refused, with the page of System Settings that opens', async () => {
    const f = fake(['not-determined', 'denied'], true)
    expect(await mac.macAllowed('folder', f.deps)).toBe(false)
    expect(f.calls).toEqual([`tell: ${mac.FOLDER_BEFORE_MESSAGE}`, 'prompt', `ask(true): ${mac.FOLDER_REFUSED_MESSAGE}`, `open: ${mac.FILES_SETTINGS_URL}`])
  })

  it('refused before: no notice, Refused at once, and nothing opens unasked', async () => {
    const f = fake(['denied'])
    expect(await mac.macAllowed('folder', f.deps)).toBe(false)
    expect(f.calls).toEqual([`ask(true): ${mac.FOLDER_REFUSED_MESSAGE}`])
  })

  it('granted, and cannot tell: nothing is said', async () => {
    for (const answer of ['granted', 'unknown']) {
      const f = fake([answer])
      expect(await mac.macAllowed('folder', f.deps), answer).toBe(true)
      expect(f.calls, answer).toEqual([])
    }
  })

  it('a read that fails says nothing', async () => {
    const f = fake(['granted'])
    f.deps.status = () => { throw new Error('no answer') }
    expect(await mac.macAllowed('folder', f.deps)).toBe(true)
    expect(f.calls).toEqual([])
  })

  it('not on another system', async () => {
    for (const platform of ['win32', 'linux'] as const) {
      const f = fake(['denied'])
      f.deps.platform = platform
      for (const kind of ['screen', 'folder', 'network'] as const) expect(await mac.macAllowed(kind, f.deps)).toBe(true)
      expect(f.calls).toEqual([])
    }
  })
})

describe('which folders and which machines', () => {
  it('a folder macOS guards: Desktop, Documents, Downloads and a disk under /Volumes', () => {
    const home = '/Users/sam'
    for (const dir of ['/Users/sam/Desktop', '/Users/sam/documents/app', '/Users/sam/Downloads/x', '~/Documents/app', '/Volumes/Data/app']) {
      expect(mac.guardedFolder(dir, home), dir).toBe(true)
    }
    for (const dir of ['/Users/sam', '/Users/sam/code', '/Users/sam/Documents-old', '/Users/other/Documents', '/tmp', '', '/Volumes']) {
      expect(mac.guardedFolder(dir, home), dir).toBe(false)
    }
  })

  it('a machine on the local network: a private or link address, a .local name or a bare name', () => {
    for (const host of ['10.1.2.3', '172.16.0.9', '172.31.255.1', '192.168.1.20', '169.254.3.4', 'fe80::1', '[fd00::2]', 'studio.local', 'buildbox']) {
      expect(mac.localNetworkHost(host), host).toBe(true)
    }
    for (const host of ['8.8.8.8', '172.32.0.1', '100.101.102.103', '127.0.0.1', '::1', 'localhost', 'example.com', '2001:db8::1', '']) {
      expect(mac.localNetworkHost(host), host).toBe(false)
    }
  })
})

describe('the two entry points, on a Mac', () => {
  const realPlatform = process.platform
  const asMac = () => Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
  const back = () => Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true })
  beforeEach(() => {
    shown.length = 0
    opened.length = 0
    choose = 1
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-mac-notices-'))
    mac.forgetMacNoticesForTest()
  })
  afterEach(() => { fs.rmSync(userData, { recursive: true, force: true }) })

  it('the local network notice is shown once, two at once included, and never again after a restart', async () => {
    asMac()
    try {
      await Promise.all([mac.beforeLocalNetwork('192.168.1.20', null), mac.beforeLocalNetwork('10.0.0.9', null)])
      await mac.beforeLocalNetwork('studio.local', null)
      expect(shown.map((s) => s.detail)).toEqual([mac.NETWORK_BEFORE_MESSAGE])
      mac.forgetMacNoticesForTest()
      await mac.beforeLocalNetwork('10.0.0.9', null)
      expect(shown).toHaveLength(1)
    } finally {
      back()
    }
  })

  it('both notices asked at once are both kept: after a restart neither is said again', async () => {
    asMac()
    try {
      const both = () => Promise.all([mac.beforeFolder(path.posix.join('/Volumes', 'not-a-disk-of-this-machine', 'app'), null), mac.beforeLocalNetwork('studio.local', null)])
      await both()
      expect(shown).toHaveLength(2)
      mac.forgetMacNoticesForTest()
      await both()
      expect(shown).toHaveLength(2)
    } finally {
      back()
    }
  })

  it('a mark that cannot be written does not stop the next one', async () => {
    asMac()
    try {
      warned.length = 0
      vi.spyOn(fs.promises, 'writeFile').mockRejectedValueOnce(Object.assign(new Error('full'), { code: 'ENOSPC' }))
      const both = () => Promise.all([mac.beforeFolder(path.posix.join('/Volumes', 'not-a-disk-of-this-machine', 'app'), null), mac.beforeLocalNetwork('studio.local', null)])
      await both()
      expect(shown).toHaveLength(2)
      expect(warned.filter((m) => m.includes('could not be kept'))).toHaveLength(1)
      mac.forgetMacNoticesForTest()
      await both()
      expect(shown).toHaveLength(3)
    } finally {
      vi.restoreAllMocks()
      back()
    }
  })

  it('once its notice was said and is off the screen there is nothing to wait for, and nothing before that', async () => {
    asMac()
    try {
      let release: () => void = () => {}
      dialogGate = new Promise<void>((r) => { release = r })
      const first = mac.beforeLocalNetwork('studio.local', null)
      await vi.waitFor(() => expect(shown).toHaveLength(1))
      expect(mac.beforeLocalNetwork('studio.local', null), 'still on the screen').not.toBeNull()
      release()
      await first
      expect(mac.beforeLocalNetwork('studio.local', null)).toBeNull()
      // Said in a run before this one: the mark is read once, then nothing waits.
      mac.forgetMacNoticesForTest()
      await mac.beforeLocalNetwork('studio.local', null)
      expect(mac.beforeLocalNetwork('studio.local', null)).toBeNull()
      expect(shown).toHaveLength(1)
    } finally {
      dialogGate = null
      back()
    }
  })

  it('a machine elsewhere, or something that is no host, shows nothing', async () => {
    asMac()
    try {
      await mac.beforeLocalNetwork('example.com', null)
      await mac.beforeLocalNetwork(undefined, null)
      expect(shown).toEqual([])
    } finally {
      back()
    }
  })

  // 2.1.3-beta.44: starts that come together share the notice only; each opens its own folder, and waits five seconds for it (sixty on the one that said the notice).
  describe('each start opens its own folder', () => {
    const GUARDED = (name: string) => path.posix.join('/Volumes', 'not-a-disk-of-this-machine', name)
    const answers = () => ({ close: async () => {} }) as never
    const opendir = () => vi.spyOn(fs.promises, 'opendir')
    beforeEach(async () => { warned.length = 0; dialogGate = null; asMac() })
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); back() })

    it('the notice is one for starts that come together, and none opens its folder before it is answered', async () => {
      let release: () => void = () => {}
      dialogGate = new Promise<void>((r) => { release = r })
      const open = opendir().mockImplementation(async () => answers())
      const both = [mac.beforeFolder(GUARDED('a'), null), mac.beforeFolder(GUARDED('b'), null)]
      await vi.waitFor(() => expect(shown).toHaveLength(1))
      for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
      expect(open).not.toHaveBeenCalled()
      release()
      await Promise.all(both)
      expect(shown.map((s) => s.detail)).toEqual([mac.FOLDER_BEFORE_MESSAGE])
      // Either may be the one that shows the notice, so either may open first.
      expect(open.mock.calls.map((c) => c[0]).sort()).toEqual([GUARDED('a'), GUARDED('b')])
    })

    it('a folder that does not answer holds no other start', async () => {
      await mac.beforeFolder(GUARDED('first'), null)
      opendir().mockImplementationOnce(() => new Promise(() => {})).mockImplementation(async () => answers())
      void mac.beforeFolder(GUARDED('stuck'), null)
      let done = false
      void mac.beforeFolder(GUARDED('other'), null)!.then(() => { done = true })
      await vi.waitFor(() => expect(done).toBe(true))
    })

    // macOS asks its question on the start that has just said the notice, and a person takes a while to answer it.
    it('the start that says the notice waits long enough for an answer: a no after twenty seconds is said', async () => {
      let refuse: (e: unknown) => void = () => {}
      const open = opendir().mockImplementation(() => new Promise((_resolve, reject) => { refuse = reject }))
      vi.useFakeTimers()
      let done = false
      void mac.beforeFolder(GUARDED('first'), null)!.then(() => { done = true })
      await vi.waitFor(() => expect(open).toHaveBeenCalled())
      await vi.advanceTimersByTimeAsync(20_000)
      expect(done).toBe(false)
      refuse(Object.assign(new Error('refused'), { code: 'EPERM' }))
      await vi.waitFor(() => expect(shown.map((s) => s.detail)).toEqual([mac.FOLDER_BEFORE_MESSAGE, mac.FOLDER_REFUSED_MESSAGE]))
    })

    it('a start that joins the notice on the screen waits five seconds for its folder, then goes ahead', async () => {
      let release: () => void = () => {}
      dialogGate = new Promise<void>((r) => { release = r })
      const open = opendir().mockImplementation(() => new Promise(() => {}))
      const first = mac.beforeFolder(GUARDED('first'), null)!
      await vi.waitFor(() => expect(shown).toHaveLength(1))
      let done = false
      void mac.beforeFolder(GUARDED('second'), null)!.then(() => { done = true })
      // The second has joined the notice before it is answered.
      for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
      vi.useFakeTimers()
      release()
      await vi.advanceTimersByTimeAsync(0)
      expect(open).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(4_999)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(done).toBe(true)
      expect(shown).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(55_000)
      await first
    })

    it('a folder that does not answer is waited for five seconds, then the start goes ahead, said once without its name', async () => {
      await mac.beforeFolder(GUARDED('first'), null)
      opendir().mockImplementation(() => new Promise(() => {}))
      vi.useFakeTimers()
      let done = false
      void mac.beforeFolder(GUARDED('secret-name'), null)!.then(() => { done = true })
      await vi.advanceTimersByTimeAsync(4_999)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(done).toBe(true)
      expect(warned).toHaveLength(1)
      expect(warned[0]).not.toContain('secret-name')
    })
  })

  it('a guarded folder is told of once; a folder that is not guarded is left alone', async () => {
    asMac()
    try {
      const guarded = path.posix.join('/Volumes', 'not-a-disk-of-this-machine', 'app')
      await mac.beforeFolder(guarded, null)
      await mac.beforeFolder(guarded, null)
      await mac.beforeFolder('/tmp', null)
      await mac.beforeFolder(undefined, null)
      expect(shown.map((s) => s.detail)).toEqual([mac.FOLDER_BEFORE_MESSAGE])
    } finally {
      back()
    }
  })
})

// 2.1.3-beta.45, the permissions page of the one short setup: the same module reads Screen Recording and asks for it.
describe('the permissions page of the setup', () => {
  function screen(status: string, asked = false) {
    const calls: string[] = []
    let now = status
    let said = asked
    const deps: import('../../../src/main/mac-permission').ScreenPermissionDeps = {
      platform: 'darwin',
      status: () => now,
      prompt: async () => { calls.push('prompt') },
      open: async (url) => { calls.push(`open: ${url}`) },
      asked: async () => said,
      noteAsked: async () => { calls.push('noted'); said = true },
    }
    return { deps, calls, set: (s: string) => { now = s } }
  }

  it('reads allowed, not asked, asked and blocked', async () => {
    expect(await mac.screenPermission(screen('granted').deps)).toBe('allowed')
    expect(await mac.screenPermission(screen('denied').deps)).toBe('none')
    expect(await mac.screenPermission(screen('not-determined').deps)).toBe('none')
    expect(await mac.screenPermission(screen('denied', true).deps)).toBe('asked')
    expect(await mac.screenPermission(screen('restricted', true).deps)).toBe('blocked')
  })

  it('a read that fails asks for nothing by itself and says it is not allowed yet', async () => {
    const f = screen('granted')
    f.deps.status = () => { throw new Error('no answer') }
    expect(await mac.screenPermission(f.deps)).toBe('none')
  })

  it('asks macOS once, noting that it did before it does', async () => {
    const f = screen('denied')
    expect(await mac.askScreenPermission(f.deps)).toBe('asked')
    expect(f.calls).toEqual(['noted', 'prompt'])
    expect(await mac.askScreenPermission(f.deps)).toBe('asked')
    expect(f.calls).toEqual(['noted', 'prompt'])
  })

  it('a request that fails leaves it asked, and asks nothing on another system', async () => {
    const f = screen('denied')
    f.deps.prompt = async () => { throw new Error('refused') }
    expect(await mac.askScreenPermission(f.deps)).toBe('asked')
    const other = screen('denied')
    other.deps.platform = 'win32'
    expect(await mac.askScreenPermission(other.deps)).toBe('allowed')
    await mac.openScreenSettings(other.deps)
    expect(other.calls).toEqual([])
  })

  it('opens the pane of System Settings', async () => {
    const f = screen('denied', true)
    await mac.openScreenSettings(f.deps)
    expect(f.calls).toEqual([`open: ${mac.SCREEN_RECORDING_SETTINGS_URL}`])
  })
})

// 2.1.3-beta.45 (a rest of beta.44): somebody who left Screen Recording out on the permissions page is told before
// macOS asks, at the first Snap, as for a folder and the local network.
describe('Snap on a Mac, with the real reading of Screen Recording', () => {
  const realPlatform = process.platform
  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-mac-'))
    shown.length = 0
    screenStatus = 'denied'
    screenRequests = 0
    mac.forgetMacNoticesForTest()
  })
  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true })
    fs.rmSync(userData, { recursive: true, force: true })
  })

  const snap = () => mac.screenCaptureAllowed({ ...mac.snapScreenDeps(null), settle: async () => {} })

  it('says its words first, lets macOS ask, and ends the press with nothing over macOS\'s own question', async () => {
    expect(await snap()).toBe(false)
    expect(shown.map((s) => s.detail)).toEqual([mac.SCREEN_RECORDING_BEFORE_MESSAGE])
    expect(screenRequests).toBe(1)
    expect(mac.SCREEN_RECORDING_BEFORE_MESSAGE).toMatch(/record your screen/)
  })

  it('the next press, still refused, says what is needed and no more words before', async () => {
    await snap()
    shown.length = 0
    expect(await snap()).toBe(false)
    expect(shown.map((s) => s.detail)).toEqual([mac.SCREEN_RECORDING_NEEDED_MESSAGE])
  })

  it('granted: nothing is said and nothing asked', async () => {
    screenStatus = 'granted'
    expect(await snap()).toBe(true)
    expect(shown).toEqual([])
    expect(screenRequests).toBe(0)
  })

  it('asked on the permissions page already: no words again, what is needed at once', async () => {
    await mac.askScreenPermission(mac.realScreenDeps())
    shown.length = 0
    expect(await snap()).toBe(false)
    expect(shown.map((s) => s.detail)).toEqual([mac.SCREEN_RECORDING_NEEDED_MESSAGE])
  })

  it('a system that has not decided after the words: the capture may try, and macOS asks there', async () => {
    await snap()
    shown.length = 0
    screenStatus = 'not-determined'
    expect(await snap()).toBe(true)
    expect(shown).toEqual([])
  })
})
