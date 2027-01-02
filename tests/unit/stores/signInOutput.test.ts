// @vitest-environment jsdom
// The one reader of a running sign-in's output (stores/signInOutput.ts): the
// lines kept, the address and the device code read from them, and the door an
// address opens through.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  SIGN_IN_MAX_LINES, appendSignInOutput, openSignInAddress, signInAddress, signInAddressOpens, signInCode, signInHost,
} from '../../../src/renderer/stores/signInOutput'

const toSystem = vi.fn()
const toDoor = vi.fn()
const api = window as unknown as { electronAPI: Record<string, unknown> }

beforeEach(() => {
  toSystem.mockReset()
  toDoor.mockReset()
  api.electronAPI = { shell: { openExternal: toSystem }, accountWeb: { openRegistrySignInLink: toDoor } }
})

describe('the lines kept', () => {
  it('splits what was printed, leaves blank lines out and keeps the newest', () => {
    expect(appendSignInOutput(['one'], 'two\r\n\r\n   \nthree\n')).toEqual(['one', 'two', 'three'])
    const many = appendSignInOutput([], Array.from({ length: SIGN_IN_MAX_LINES + 5 }, (_, i) => `l${i}`).join('\n'))
    expect(many).toHaveLength(SIGN_IN_MAX_LINES)
    expect(many[0]).toBe('l5')
    expect(many.at(-1)).toBe(`l${SIGN_IN_MAX_LINES + 4}`)
  })
})

describe('the address and the code', () => {
  const lines = [
    'Starting local login server on http://localhost:1455.',
    'https://auth.example/first',
    'Open this: https://auth.example/oauth?state=abc and enter ABCD-EFGH',
  ]

  it('reads the newest address on a line of its own, else the last one the output carries', () => {
    expect(signInAddress(lines.filter((l) => l !== lines[1]), 'browser')).toBe('https://auth.example/oauth?state=abc')
    expect(signInAddress(['no address here'], 'browser')).toBeUndefined()
    const said = ['Starting local login server on http://localhost:1455.', 'https://auth.example/oauth?state=abc', 'WARN https://api.example/x failed']
    expect(signInAddress(said, 'browser')).toBe('https://auth.example/oauth?state=abc')
    expect(signInAddress([...said, '  https://auth.example/oauth?state=def'], 'browser')).toBe('https://auth.example/oauth?state=def')
  })

  it('a device sign-in\'s address is the one above its code', () => {
    const said = ['Open https://auth.example/device', '   ABCD-EFGHI']
    for (const after of [[], ['https://help.example/'], ['WARN https://api.example/x failed']]) {
      expect(signInAddress([...said, ...after], 'device'), after.join()).toBe('https://auth.example/device')
    }
    // No code yet, or one above it.
    expect(signInAddress(said.slice(0, 1), 'device')).toBe('https://auth.example/device')
    expect(signInAddress([said[1], said[0]], 'device')).toBe('https://auth.example/device')
  })

  it('reads a code for a device sign-in only', () => {
    expect(signInCode(lines, 'device')).toBe('ABCD-EFGH')
    expect(signInCode(lines, 'browser')).toBeUndefined()
    expect(signInCode(lines, null)).toBeUndefined()
  })

  it('reads the code that follows the address, not one printed later', () => {
    const said = ['Open https://auth.example/device', '   ABCD-EFGHI', 'request id REQ12345-AAAA1111-BBBB2222']
    expect(signInCode(said, 'device')).toBe('ABCD-EFGHI')
    // Asked again in the same output: the newest address and its code.
    expect(signInCode([...said, 'Open https://auth.example/device', '   JKLM-NOPQR'], 'device')).toBe('JKLM-NOPQR')
    // Capitals inside the address are no code, and one printed before it still is.
    expect(signInCode(['https://auth.example/d?id=AAAA-BBBB'], 'device')).toBeUndefined()
    expect(signInCode(['Enter ABCD-EFGHI at', 'https://auth.example/device'], 'device')).toBe('ABCD-EFGHI')
  })

  it('takes a line that holds only a code before one inside a sentence, whatever address is printed around it', () => {
    const said = ['1. Open this link', '   https://auth.example/device', '2. Enter this one-time code', '   ABCD-EFGHI', 'Never share this code.']
    const id = '9F8E7D6C-AB12-CD34'
    for (const lines of [
      [...said, `WARN https://api.example/x failed, request id ${id}`],
      [...said, 'note http://auth.example/device', 'TRACE-ID0-REQ12345-AAAA1111-BBBB2222'],
      [said[1], `request id ${id}`, said[3]],
      [`${said[1]} (session 9F8E-7D6C)`, said[3]],
      [...said, 'Still waiting at https://auth.example/device', `request id ${id}`],
      ['TOOLS-0153 build', ...said, id],
      [said[3], said[1]],
      [said[3], `${said[1]} (request id ${id})`],
    ]) {
      expect(signInCode(lines, 'device'), lines.join(' | ')).toBe('ABCD-EFGHI')
      expect(signInAddress(lines, 'device'), lines.join(' | ')).toBe('https://auth.example/device')
    }
    // Asked again: the code below the newest address that has one.
    expect(signInCode([...said, said[1], '   JKLM-NOPQR', 'see https://help.example/'], 'device')).toBe('JKLM-NOPQR')
  })

  it('names the host an address goes to', () => {
    expect(signInHost('https://auth.example/oauth?state=abc')).toBe('auth.example')
    expect(signInHost('https://auth.example@elsewhere.example/login')).toBe('elsewhere.example')
    expect(signInHost('not an address')).toBe('')
    // As the browser reads it, with the port.
    expect(signInHost('https://auth.example:8443/x')).toBe('auth.example:8443')
    expect(signInHost('https://elsewhere.example\\@auth.example/x')).toBe('elsewhere.example')
    expect(signInHost('https://%65lsewhere.example/x')).toBe('elsewhere.example')
  })

  it('opens no address that carries a name or a password before its host', () => {
    expect(signInAddressOpens('https://auth.example@elsewhere.example/login')).toBe(false)
    expect(signInAddressOpens('https://a:b@elsewhere.example/')).toBe(false)
    expect(signInAddressOpens('https://:b@elsewhere.example/')).toBe(false)
    expect(signInAddressOpens('https://')).toBe(false)
  })

  it('opens an https address only', () => {
    expect(signInAddressOpens('https://auth.example/x')).toBe(true)
    expect(signInAddressOpens('http://localhost:1455')).toBe(false)
    expect(signInAddressOpens('file:///etc/x')).toBe(false)
    expect(signInAddressOpens(undefined)).toBe(false)
  })
})

describe('the door an address opens through', () => {
  const url = 'https://auth.example/oauth'

  it('is main\'s door for the account, and says why a normal window was used', async () => {
    toDoor.mockResolvedValue({ ok: true, via: 'system', reason: 'no private window' })
    const note = vi.fn()

    openSignInAddress('acct-1', url, note)
    await vi.waitFor(() => expect(note).toHaveBeenCalledWith('no private window'))

    expect(toDoor).toHaveBeenCalledWith('acct-1', url)
    expect(toSystem).not.toHaveBeenCalled()
  })

  it('takes the note away for a private window', async () => {
    toDoor.mockResolvedValue({ ok: true, via: 'private' })
    const note = vi.fn()

    openSignInAddress('acct-1', url, note)

    await vi.waitFor(() => expect(note).toHaveBeenCalledWith(null))
    expect(toSystem).not.toHaveBeenCalled()
  })

  it('is the system browser where the door is missing, fails or has no account', async () => {
    toDoor.mockResolvedValue({ ok: false, error: 'no' })
    openSignInAddress('acct-1', url, () => {})
    await vi.waitFor(() => expect(toSystem).toHaveBeenCalledTimes(1))

    toDoor.mockRejectedValue(new Error('gone'))
    openSignInAddress('acct-1', url, () => {})
    await vi.waitFor(() => expect(toSystem).toHaveBeenCalledTimes(2))

    openSignInAddress(null, url, () => {})
    expect(toSystem).toHaveBeenCalledTimes(3)

    api.electronAPI = { shell: { openExternal: toSystem } }
    openSignInAddress('acct-1', url, () => {})
    expect(toSystem).toHaveBeenCalledTimes(4)
    expect(toSystem).toHaveBeenLastCalledWith(url)
  })

  it('opens nothing for an address that is not https', () => {
    openSignInAddress('acct-1', 'http://auth.example/x', () => {})
    expect(toDoor).not.toHaveBeenCalled()
    expect(toSystem).not.toHaveBeenCalled()
  })
})
