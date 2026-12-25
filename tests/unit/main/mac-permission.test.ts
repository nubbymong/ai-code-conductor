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

vi.mock('electron', () => ({
  app: { getPath: () => userData },
  dialog: { showMessageBox: async (...args: unknown[]) => { shown.push(args[args.length - 1] as never); return { response: choose } } },
  shell: { openExternal: async (url: string) => { opened.push(url) } },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const mac = await import('../../../src/main/mac-permission')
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
