// Plan 2.1.3-beta.32, lane L9 (planning #550): the one permission-request
// handler of an account's claude.ai partition. Every surface on the partition
// installs it; it denies every request but one a webContents was granted for
// itself, by id, for as long as that grant lives. So a grant (the sign-in link
// window's clipboard write, for the code page's Copy button) survives another
// surface installing the handler after it. Three surfaces hold a grant of their
// own: the sign-in link window (its rule), and the account pane's claude.ai view
// and the artifacts window (the claude.ai page rule, claudeAiPageMayUse). Every
// other surface is granted nothing.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  allowPartitionPermissions,
  claudeAiPageMayUse,
  CLAUDE_AI_ORIGIN,
  denyPartitionPermissions,
  partitionPermissionGranted,
  _resetPartitionPermissionsForTest,
} from '../../src/main/account-web/partition-permissions'

const CODE_PAGE = 'https://platform.claude.com/oauth/code/callback?code=x'
const clipboardOnly = (permission: string, url: string) => permission === 'clipboard-sanitized-write' && url.startsWith('https://platform.claude.com/')

beforeEach(() => { _resetPartitionPermissionsForTest() })

describe('the partition\'s one request handler', () => {
  it('denies every request from a webContents granted nothing, and from none at all', () => {
    expect(partitionPermissionGranted({ id: 7 }, 'clipboard-sanitized-write', { requestingUrl: CODE_PAGE })).toBe(false)
    expect(partitionPermissionGranted(null, 'media', undefined)).toBe(false)
    expect(partitionPermissionGranted({ id: 'seven' }, 'clipboard-sanitized-write', { requestingUrl: CODE_PAGE })).toBe(false)
  })

  it('grants a webContents only what its own grant says yes to', () => {
    allowPartitionPermissions(7, clipboardOnly)
    expect(partitionPermissionGranted({ id: 7 }, 'clipboard-sanitized-write', { requestingUrl: CODE_PAGE })).toBe(true)
    expect(partitionPermissionGranted({ id: 7 }, 'clipboard-read', { requestingUrl: CODE_PAGE })).toBe(false)
    expect(partitionPermissionGranted({ id: 7 }, 'media', { requestingUrl: CODE_PAGE })).toBe(false)
    expect(partitionPermissionGranted({ id: 7 }, 'clipboard-sanitized-write', { requestingUrl: 'https://example.org/' })).toBe(false)
    // Another webContents on the same partition: nothing.
    expect(partitionPermissionGranted({ id: 8 }, 'clipboard-sanitized-write', { requestingUrl: CODE_PAGE })).toBe(false)
  })

  it('with no requesting URL, reads the webContents\' own page; one that throws, or a grant that throws, is a no', () => {
    allowPartitionPermissions(7, clipboardOnly)
    expect(partitionPermissionGranted({ id: 7, getURL: () => CODE_PAGE }, 'clipboard-sanitized-write', {})).toBe(true)
    expect(partitionPermissionGranted({ id: 7, getURL: () => { throw new Error('gone') } }, 'clipboard-sanitized-write', {})).toBe(false)
    allowPartitionPermissions(9, () => { throw new Error('bad grant') })
    expect(partitionPermissionGranted({ id: 9 }, 'clipboard-sanitized-write', { requestingUrl: CODE_PAGE })).toBe(false)
  })

  it('a grant ends when its forget runs; a later grant for the same id is not ended by an earlier forget', () => {
    const forget = allowPartitionPermissions(7, clipboardOnly)
    forget()
    expect(partitionPermissionGranted({ id: 7 }, 'clipboard-sanitized-write', { requestingUrl: CODE_PAGE })).toBe(false)
    const forgetOld = allowPartitionPermissions(7, clipboardOnly)
    const again = (p: string, u: string) => clipboardOnly(p, u)
    allowPartitionPermissions(7, again)
    forgetOld()
    expect(partitionPermissionGranted({ id: 7 }, 'clipboard-sanitized-write', { requestingUrl: CODE_PAGE })).toBe(true)
  })

  it('every surface installs the same rule: the grant holds whichever surface installed the handler last', () => {
    const handlers: Array<(wc: unknown, permission: string, cb: (ok: boolean) => void, details?: unknown) => void> = []
    const ses = { setPermissionRequestHandler: vi.fn((fn: never) => { handlers.push(fn) }) }
    allowPartitionPermissions(7, clipboardOnly)
    denyPartitionPermissions(ses as never) // the sign-in link window
    denyPartitionPermissions(ses as never) // the artifacts window, opened after it
    const last = handlers[handlers.length - 1]
    const yes = vi.fn()
    last({ id: 7 }, 'clipboard-sanitized-write', yes, { requestingUrl: CODE_PAGE })
    expect(yes).toHaveBeenCalledExactlyOnceWith(true)
    const no = vi.fn()
    last({ id: 8 }, 'clipboard-sanitized-write', no, { requestingUrl: CODE_PAGE })
    expect(no).toHaveBeenCalledExactlyOnceWith(false)
    const media = vi.fn()
    last(null, 'media', media)
    expect(media).toHaveBeenCalledExactlyOnceWith(false)
  })
})

// Plan 2.1.3-beta.33, lane V4 (the review of the released beta.32, finding 1):
// a Copy button on claude.ai calls navigator.clipboard.writeText, which asks
// the partition's REQUEST handler for `clipboard-sanitized-write`; the
// account's pane view and artifacts window refused it. They are now granted
// that one permission, for a frame on exactly https://claude.ai, and nothing
// else.
describe('the claude.ai page rule (the pane view and the artifacts window)', () => {
  /** Every permission name Electron's request handler can be asked, the
   *  clipboard write aside. */
  const OTHER_PERMISSIONS = [
    'ar', 'automatic-fullscreen', 'background-fetch', 'background-sync', 'captured-surface-control',
    'clipboard-read', 'deprecated-sync-clipboard-read', 'display-capture', 'fileSystem', 'fullscreen',
    'geolocation', 'geolocation-approximate', 'hand-tracking', 'hid', 'idle-detection', 'keyboardLock',
    'local-fonts', 'local-network', 'local-network-access', 'loopback-network', 'media', 'mediaKeySystem',
    'midi', 'midiSysex', 'nfc', 'notifications', 'openExternal', 'payment-handler',
    'periodic-background-sync', 'persistent-storage', 'pointerLock', 'screen-wake-lock', 'sensors',
    'serial', 'smart-card', 'speaker-selection', 'storage-access', 'system-wake-lock',
    'top-level-storage-access', 'usb', 'vr', 'web-app-installation', 'web-printing', 'window-management',
    'unknown', 'clipboard-write', '',
  ]
  const PAGE = 'https://claude.ai/chat/0123'
  const ask = (permission: string, details: unknown, page = PAGE) =>
    partitionPermissionGranted({ id: 21, getURL: () => page }, permission, details)

  beforeEach(() => { allowPartitionPermissions(21, claudeAiPageMayUse) })

  it('names exactly https://claude.ai', () => {
    expect(CLAUDE_AI_ORIGIN).toBe('https://claude.ai')
  })

  it('grants a clipboard write asked by a frame on https://claude.ai', () => {
    expect(ask('clipboard-sanitized-write', { requestingUrl: 'https://claude.ai/', isMainFrame: true })).toBe(true)
    expect(ask('clipboard-sanitized-write', { requestingUrl: 'https://claude.ai/artifacts', isMainFrame: true })).toBe(true)
    expect(ask('clipboard-sanitized-write', { requestingUrl: 'https://claude.ai:443/chat/x?y=1#z', isMainFrame: true })).toBe(true)
    expect(ask('clipboard-sanitized-write', { requestingUrl: 'https://CLAUDE.AI/chat', isMainFrame: true })).toBe(true)
    expect(claudeAiPageMayUse('clipboard-sanitized-write', 'https://claude.ai/', true)).toBe(true)
  })

  it('refuses a clipboard read and every other permission, from https://claude.ai itself', () => {
    for (const permission of OTHER_PERMISSIONS) {
      expect(ask(permission, { requestingUrl: 'https://claude.ai/', isMainFrame: true }), permission).toBe(false)
      expect(claudeAiPageMayUse(permission, 'https://claude.ai/', true), permission).toBe(false)
    }
  })

  it('refuses the same write from any other origin: another scheme, host, port, a look-alike, a suffix match', () => {
    for (const url of [
      'https://example.org/',
      'http://claude.ai/',
      'https://claude.ai.example/',
      'https://claude.ai.example.org/x',
      'https://xclaude.ai/',
      'https://notclaude.ai/x',
      'https://www.claude.ai/',
      'https://api.claude.ai/',
      'https://claude.ai:8443/',
      'https://claude.ai./',
      'https://claude.com/',
      'https://platform.claude.com/oauth/code/callback?code=x',
      'wss://claude.ai/',
      'blob:https://claude.ai/0b6c2a3e-1111-2222-3333-444455556666',
      'about:blank',
      'about:srcdoc',
      'data:text/html,<p>x</p>',
      'file:///C:/x.html',
      'not a url',
    ]) {
      expect(ask('clipboard-sanitized-write', { requestingUrl: url, isMainFrame: true }), url).toBe(false)
    }
  })

  it('refuses a sub-frame of another origin inside a claude.ai page (the request names its own frame)', () => {
    expect(ask('clipboard-sanitized-write', { requestingUrl: 'https://embed.example/frame', isMainFrame: false })).toBe(false)
    expect(ask('clipboard-sanitized-write', { requestingUrl: 'https://claude.ai.example/frame', isMainFrame: false })).toBe(false)
  })

  it('refuses a request that names no URL of its own: the claude.ai page never stands in for the frame that asked', () => {
    expect(ask('clipboard-sanitized-write', { isMainFrame: false })).toBe(false)
    expect(ask('clipboard-sanitized-write', { requestingUrl: '', isMainFrame: true })).toBe(false)
    expect(ask('clipboard-sanitized-write', {})).toBe(false)
    expect(ask('clipboard-sanitized-write', undefined)).toBe(false)
    expect(claudeAiPageMayUse('clipboard-sanitized-write', 'https://claude.ai/', false)).toBe(false)
  })

  it('tells a grant whether the URL is the request\'s own or the page standing in', () => {
    const seen: Array<[string, string, boolean]> = []
    allowPartitionPermissions(22, (permission, url, named) => { seen.push([permission, url, named]); return false })
    partitionPermissionGranted({ id: 22, getURL: () => PAGE }, 'clipboard-sanitized-write', { requestingUrl: 'https://claude.ai/x' })
    partitionPermissionGranted({ id: 22, getURL: () => PAGE }, 'clipboard-sanitized-write', {})
    expect(seen).toEqual([
      ['clipboard-sanitized-write', 'https://claude.ai/x', true],
      ['clipboard-sanitized-write', PAGE, false],
    ])
  })

  it('is granted only to the webContents it was given to', () => {
    expect(partitionPermissionGranted({ id: 23 }, 'clipboard-sanitized-write', { requestingUrl: 'https://claude.ai/' })).toBe(false)
  })
})
