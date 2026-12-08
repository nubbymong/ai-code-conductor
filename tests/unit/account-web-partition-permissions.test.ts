// Plan 2.1.3-beta.32, lane L9 (planning #550): the one permission-request
// handler of an account's claude.ai partition. Every surface on the partition
// installs it; it denies every request but one a webContents was granted for
// itself, by id, for as long as that grant lives. So a grant (the sign-in link
// window's clipboard write, for the code page's Copy button) survives another
// surface installing the handler after it, and no other surface is granted
// anything.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  allowPartitionPermissions,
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
