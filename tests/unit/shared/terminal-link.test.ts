/**
 * MACU42 pull request 1 (2.1.3-beta.42, #788): which addresses a link in a
 * terminal may open. http and https, and nothing else, ever; the shared
 * safeExternalHttpsHref (sign-in, artifacts, GitHub, the in-app pages) stays
 * https only and is held by its own test (safe-url.test.ts).
 *
 * The rule is pure and shared: the window asks it before it calls main, and
 * main asks it again (ipc/terminal-link-handlers.ts), so a window that asks
 * for another scheme gets nothing.
 */
import { describe, it, expect } from 'vitest'
import { terminalLinkHref, isThisMachinesOwnAddress } from '../../../src/shared/terminal-link'
import { safeExternalHttpsHref } from '../../../src/shared/safe-url'

describe('terminalLinkHref: http and https open, parsed and normalised', () => {
  it('an http address passes (a dev server\'s, the most common address a session prints)', () => {
    expect(terminalLinkHref('http://localhost:3000')).toBe('http://localhost:3000/')
    expect(terminalLinkHref('http://localhost:3000/app?x=1#top')).toBe('http://localhost:3000/app?x=1#top')
    expect(terminalLinkHref('http://example.org/a b')).toBe('http://example.org/a%20b')
  })

  it('an https address passes, as before', () => {
    expect(terminalLinkHref('https://claude.ai/oauth/authorize?x=1')).toBe('https://claude.ai/oauth/authorize?x=1')
    expect(terminalLinkHref('https://example.org')).toBe('https://example.org/')
  })

  it('the scheme and the host are read in any case, and the address comes back in one spelling', () => {
    expect(terminalLinkHref('HTTP://Example.ORG/Path')).toBe('http://example.org/Path')
    expect(terminalLinkHref('HtTpS://Example.ORG/')).toBe('https://example.org/')
    expect(terminalLinkHref('HTTP://LOCALHOST:8080')).toBe('http://localhost:8080/')
  })

  it('the address the browser goes to is the one handed on: a host in another script is its punycode, an IPv4 short form its dotted one', () => {
    expect(terminalLinkHref('http://b\u00FCcher.example/')).toBe('http://xn--bcher-kva.example/')
    expect(terminalLinkHref('http://127.1:3000/')).toBe('http://127.0.0.1:3000/')
    expect(terminalLinkHref('http://2130706433/')).toBe('http://127.0.0.1/')
    expect(terminalLinkHref('http://0x7f.0.0.1/')).toBe('http://127.0.0.1/')
  })

  it('a tab, a line feed or a carriage return inside the address is dropped by the parser, never handed on', () => {
    expect(terminalLinkHref('http://exa\tmple.org/a\nb\rc')).toBe('http://example.org/abc')
    expect(terminalLinkHref('  http://example.org/ ')).toBe('http://example.org/')
  })

  it('a very long address is read once, in a moment', () => {
    const long = 'http://example.org/' + 'a'.repeat(200_000)
    const start = Date.now()
    expect(terminalLinkHref(long)).toBe(long)
    expect(Date.now() - start).toBeLessThan(1000)
  })
})

describe('terminalLinkHref: no other scheme opens, ever', () => {
  it.each([
    'file:///C:/Windows/system32/calc.exe',
    'file://attacker-share/x',
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox',
    'ftp://example.org/a',
    'ws://localhost:3000/',
    'wss://example.org/',
    'blob:http://example.org/uuid',
    'about:blank',
    'mailto:a@b.com',
    'ms-msdt:/id PCWDiagnostic',
    'shell:startup',
    'vscode://file/C:/x',
    'steam://run/1',
    'tel:+123',
    'sms:+123',
  ])('%s opens nothing', (uri) => {
    expect(terminalLinkHref(uri)).toBeNull()
  })

  it('a scheme hidden behind a lookalike, a space or a control character is no http', () => {
    expect(terminalLinkHref('ht\u0074p\u200B://example.org/')).toBeNull()
    expect(terminalLinkHref('\u0000http://example.org/')).toBe('http://example.org/')
    expect(terminalLinkHref('http://example.org/\u0001x')).not.toMatch(/[\u0000-\u001f]/)
    expect(terminalLinkHref('http //example.org/')).toBeNull()
    expect(terminalLinkHref('http:\\\\example.org')).toBe('http://example.org/')
    expect(terminalLinkHref('httpx://example.org/')).toBeNull()
    expect(terminalLinkHref('xhttp://example.org/')).toBeNull()
    expect(terminalLinkHref('https+evil://example.org/')).toBeNull()
  })

  it('an address that does not parse, or is no string, opens nothing', () => {
    for (const bad of ['', ' ', 'not a url', 'example.org', '//example.org', 'http://', 'https://', 'http://:80/', 'http://exa mple.org/', 'http://[::1/', 'http://a..b:99999/']) {
      expect(terminalLinkHref(bad), JSON.stringify(bad)).toBeNull()
    }
    for (const bad of [undefined, null, 5, {}, [], () => 'http://example.org/', Symbol('x')]) {
      expect(terminalLinkHref(bad as never)).toBeNull()
    }
  })
})

describe('terminalLinkHref: an address with a user name or a password', () => {
  it('http with credentials opens nothing: they would go over the wire in the clear, and a host after them is the one the browser goes to', () => {
    expect(terminalLinkHref('http://user:pass@example.org/')).toBeNull()
    expect(terminalLinkHref('http://user@example.org/')).toBeNull()
    expect(terminalLinkHref('http://:pass@example.org/')).toBeNull()
    expect(terminalLinkHref('http://localhost:3000@evil.example/')).toBeNull()
    expect(terminalLinkHref('http://127.0.0.1@evil.example/')).toBeNull()
  })

  it('https with credentials opens as it did before this version (nothing that worked is taken away)', () => {
    expect(terminalLinkHref('https://user:pass@example.org/x')).toBe('https://user:pass@example.org/x')
  })

  it('an at sign after the host is no credential', () => {
    expect(terminalLinkHref('http://example.org/a@b')).toBe('http://example.org/a@b')
    expect(terminalLinkHref('http://example.org/?u=a@b')).toBe('http://example.org/?u=a@b')
  })
})

describe('the shared https-only check stays https only', () => {
  it('safeExternalHttpsHref refuses http, so no other door gains http by this change', () => {
    expect(safeExternalHttpsHref('http://localhost:3000')).toBeNull()
    expect(safeExternalHttpsHref('https://localhost:3000')).toBe('https://localhost:3000/')
  })
})

describe('isThisMachinesOwnAddress: an address that names the computer it is read on', () => {
  it.each([
    'http://localhost/',
    'http://localhost:3000/a',
    'https://localhost:8443/',
    'http://LOCALHOST:3000/',
    'http://localhost./',
    'http://app.localhost:3000/',
    'http://a.b.localhost/',
    'http://127.0.0.1/',
    'http://127.0.0.1:5173/',
    'http://127.1/',
    'http://127.255.255.254/',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://0.0.0.0:8000/',
    'http://0/',
    'http://[::1]/',
    'http://[::1]:3000/',
    'http://[0:0:0:0:0:0:0:1]/',
    'http://[::]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:7f00:1]:8080/',
    'http://[::ffff:0.0.0.0]/',
  ])('%s is this computer\'s own', (uri) => {
    const href = terminalLinkHref(uri)
    expect(href, uri).not.toBeNull()
    expect(isThisMachinesOwnAddress(href as string), uri).toBe(true)
  })

  it.each([
    'http://example.org/',
    'https://claude.ai/login',
    'http://localhost.example.org/',
    'http://notlocalhost/',
    'http://localhostx/',
    'http://xlocalhost/',
    'http://128.0.0.1/',
    'http://126.255.255.255/',
    'http://10.0.0.5:3000/',
    'http://192.168.1.20:8080/',
    'http://[::2]/',
    'http://[2001:db8::1]/',
    'http://[::ffff:128.0.0.1]/',
    'http://example.org/localhost',
    'http://example.org/?next=http://localhost:3000',
    'http://example.org/#127.0.0.1',
  ])('%s is another computer\'s', (uri) => {
    const href = terminalLinkHref(uri)
    expect(href, uri).not.toBeNull()
    expect(isThisMachinesOwnAddress(href as string), uri).toBe(false)
  })

  it('a value that is no address names nothing', () => {
    for (const bad of ['', 'localhost', '127.0.0.1', 'not a url', undefined, null, 5]) {
      expect(isThisMachinesOwnAddress(bad as never), String(bad)).toBe(false)
    }
  })
})
