// @vitest-environment node
//
// HOST QUARANTINE: plants directory junctions (links elsewhere) in a temp folder of its own. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
//
// 2.1.3-beta.43 (FLT43 PR 6): the start sweep of the browser profiles of tabs
// that are gone never removes through a link (webview-leftover-profiles.test.ts
// holds the rest of its rules).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({ sessionData: '', resources: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => h.sessionData, isPackaged: true },
  BrowserWindow: class {},
  WebContentsView: class {},
  net: { request: vi.fn() },
  session: { fromPartition: vi.fn() },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({
  getConfigDir: () => path.join(h.resources, 'CONFIG'),
  ensureConfigDir: () => {},
  migrateConfigToProviderShape: (s: unknown) => s,
}))
vi.mock('../../../src/main/account-profiles', () => ({ forgetHardenedDir: vi.fn() }))

import { sweepLeftoverWebviewProfiles } from '../../../src/main/webview-manager'
import { readSavedTabIds } from '../../../src/main/session-state'

let root = ''
const partitions = () => path.join(h.sessionData, 'Partitions')
const folder = (name: string) => path.join(partitions(), name)
const sweep = () => sweepLeftoverWebviewProfiles(readSavedTabIds)

function profile(name: string): string {
  const dir = folder(name)
  fs.mkdirSync(path.join(dir, 'Network'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'Network', 'Cookies'), 'cookie-bytes')
  return dir
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-leftover-links-'))
  h.sessionData = path.join(root, 'sessionData')
  h.resources = path.join(root, 'resources')
  fs.mkdirSync(partitions(), { recursive: true })
  fs.mkdirSync(path.join(h.resources, 'CONFIG'), { recursive: true })
  fs.writeFileSync(path.join(h.resources, 'CONFIG', 'session-state.json'), JSON.stringify({ sessions: [], detachedRemotes: [], savedAt: 1 }))
})

afterEach(() => {
  if (root.startsWith(path.join(os.tmpdir(), 'ccc-leftover-links-'))) fs.rmSync(root, { recursive: true, force: true })
})

describe('the start never removes through a link', () => {
  const outsideDir = (): string => {
    const outside = path.join(root, 'outside')
    fs.mkdirSync(outside, { recursive: true })
    fs.writeFileSync(path.join(outside, 'precious'), 'keep me')
    return outside
  }

  it('leaves a profile folder that is a link, and where it points', async () => {
    const outside = outsideDir()
    fs.symlinkSync(outside, folder('webview-linked'), 'junction')

    expect(await sweep()).toBe(0)

    expect(fs.existsSync(path.join(outside, 'precious'))).toBe(true)
    expect(fs.lstatSync(folder('webview-linked')).isSymbolicLink()).toBe(true)
  })

  it('removes a profile holding a link without following it', async () => {
    const outside = outsideDir()
    const dir = profile('webview-dead1')
    fs.symlinkSync(outside, path.join(dir, 'inner'), 'junction')

    expect(await sweep()).toBe(1)

    expect(fs.existsSync(dir)).toBe(false)
    expect(fs.existsSync(path.join(outside, 'precious'))).toBe(true)
  })

  it('removes nothing when the Partitions folder itself is a link', async () => {
    const elsewhere = path.join(root, 'elsewhere')
    fs.mkdirSync(path.join(elsewhere, 'webview-dead1'), { recursive: true })
    fs.rmSync(partitions(), { recursive: true, force: true })
    fs.symlinkSync(elsewhere, partitions(), 'junction')

    expect(await sweep()).toBe(0)

    expect(fs.existsSync(path.join(elsewhere, 'webview-dead1'))).toBe(true)
  })
})
