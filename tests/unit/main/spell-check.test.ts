// 2.1.3-beta.43 (#872): the spelling check fetches no dictionary (spell-check.ts). The session is a stand-in; what the
// built app really asks the network for is tests/e2e/spell-dictionary.spec.ts (CI). The last case reads index.ts, so
// every session the app makes keeps the rule.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Session } from 'electron'
import { keepSpellCheckLocal, NO_DICTIONARY_URL } from '../../../src/main/spell-check'

const stand = () => {
  const session = { setSpellCheckerDictionaryDownloadURL: vi.fn(), setSpellCheckerEnabled: vi.fn(), setSpellCheckerLanguages: vi.fn() }
  return { session: session as unknown as Session, url: session.setSpellCheckerDictionaryDownloadURL, enabled: session.setSpellCheckerEnabled, languages: session.setSpellCheckerLanguages }
}

describe('keepSpellCheckLocal', () => {
  it('on macOS changes nothing: the system checks, and nothing is downloaded', () => {
    const s = stand()
    keepSpellCheckLocal(s.session, 'darwin')
    expect(s.url).not.toHaveBeenCalled()
    expect(s.enabled).not.toHaveBeenCalled()
    expect(s.languages).not.toHaveBeenCalled()
  })

  it("on Windows keeps the system's checker on, with no address a dictionary could come from", () => {
    const s = stand()
    keepSpellCheckLocal(s.session, 'win32')
    expect(s.url).toHaveBeenCalledWith(NO_DICTIONARY_URL)
    expect(s.enabled).not.toHaveBeenCalled()
    expect(s.languages).not.toHaveBeenCalled()
  })

  it('on Linux, where a check needs a download, drops the dictionary load already begun and turns it off, before the address is set', () => {
    const s = stand()
    keepSpellCheckLocal(s.session, 'linux')
    expect(s.languages).toHaveBeenCalledWith([])
    expect(s.enabled).toHaveBeenCalledWith(false)
    expect(s.url).toHaveBeenCalledWith(NO_DICTIONARY_URL)
    expect(s.languages.mock.invocationCallOrder[0]).toBeLessThan(s.url.mock.invocationCallOrder[0])
    expect(s.enabled.mock.invocationCallOrder[0]).toBeLessThan(s.url.mock.invocationCallOrder[0])
  })

  it('the address is one no server can have (.invalid, RFC 2606), and is a valid URL Electron accepts', () => {
    expect(new URL(NO_DICTIONARY_URL).hostname.endsWith('.invalid')).toBe(true)
    expect(NO_DICTIONARY_URL.endsWith('/')).toBe(true)
  })

  it('the main process keeps it for every session, the first one included, before any window', () => {
    const index = readFileSync(join(__dirname, '..', '..', '..', 'src', 'main', 'index.ts'), 'utf8')
    const made = index.indexOf("app.on('session-created', (made) => keepSpellCheckLocal(made))")
    const first = index.indexOf('keepSpellCheckLocal(session.defaultSession)')
    expect(made).toBeGreaterThan(-1)
    expect(first).toBeGreaterThan(made)
    expect(first).toBeLessThan(index.indexOf('createSplashWindow(', first - 1))
    expect(index.slice(index.indexOf('app.whenReady().then('), first)).not.toContain('new BrowserWindow(')
  })
})
