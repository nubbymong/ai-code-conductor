// @vitest-environment jsdom
/**
 * Fact F11's click probe (tests/integration/b32-capture-xterm.ts, plan
 * 2.1.3-beta.32 lane L11 step L11.1) on synthetic bytes: it must tell apart
 * the three things a click on a sign-in address can do in the app's xterm
 * (no linkHandler option, the app's finder loaded as TerminalView loads it),
 * or the capture's answer to "which candidate of section 3.8 holds" means
 * nothing: a marked link (OSC 8) raises xterm's confirm question; a plain
 * address on one row opens through the app's own door, whole; a plain
 * address the program broke across two rows of its own gives the app's
 * finder a piece of it only.
 */
import { describe, it, expect } from 'vitest'
import { linkProbe } from '../../integration/b32-capture-xterm'

const URL = 'https://claude.ai/oauth/authorize?code=true&client_id=abc&state=xyz'

describe('the F11 click probe tells a marked link, a plain address and a broken one apart', () => {
  it('a marked link (OSC 8): xterm\'s own provider gives it, and a click raises the confirm question, not the app\'s open', async () => {
    const r = await linkProbe([{ text: `Visit:\r\n\u001b]8;;${URL}\u0007${URL}\u001b]8;;\u0007\r\n` }], 120, 10, [1], [{ row: 1, col: 3 }])
    expect(r.providers).toBe(2)
    expect(r.links.filter((l) => l.by === 'marked').map((l) => l.text)).toEqual([URL])
    expect(r.clicks).toHaveLength(1)
    expect(r.clicks[0].outcome).toBe('confirm')
    expect(r.clicks[0].question).toContain(URL)
    // By the mouse, as a user clicks: not the probe's fallback.
    expect(r.clicks[0].via).toBe('mouse')
  })

  it('a plain address on one row: only the app\'s finder gives it, whole, and a click opens it through the app', async () => {
    const r = await linkProbe([{ text: `Visit:\r\n${URL}\r\n` }], 120, 10, [1], [{ row: 1, col: 3 }])
    expect(r.links.map((l) => [l.by, l.text])).toEqual([['app', URL]])
    expect(r.clicks[0]).toMatchObject({ outcome: 'app-open', uri: URL, via: 'mouse' })
  })

  it('a plain address the program broke across two rows: the app\'s finder gives the first piece only, and the second row opens nothing', async () => {
    const r = await linkProbe([{ text: `Visit:\r\n${URL.slice(0, 40)}\r\n${URL.slice(40)}\r\n` }], 120, 10, [1, 2], [{ row: 1, col: 3 }, { row: 2, col: 3 }])
    expect(r.links.map((l) => [l.by, l.text])).toEqual([['app', URL.slice(0, 40)]])
    expect(r.clicks.map((c) => c.outcome)).toEqual(['app-open', 'nothing'])
    expect(r.clicks[0].uri).toBe(URL.slice(0, 40))
  })

  it('a plain address xterm wrapped itself: the app\'s finder joins the rows and gives it whole', async () => {
    const r = await linkProbe([{ text: `${URL}\r\n` }], 40, 10, [0, 1], [{ row: 1, col: 2 }])
    expect(r.links.map((l) => [l.by, l.text])).toEqual([['app', URL]])
    expect(r.clicks[0]).toMatchObject({ outcome: 'app-open', uri: URL })
  })
})
