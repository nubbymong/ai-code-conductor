/**
 * [host] What the walks of a web page and of Excalidraw bring to a recording:
 * a made-up web page served inside the run and the sample CLI's answer to a
 * pasted picture; and the figures two walks leave off the status line.
 *
 * The server here listens on this computer's own addresses, on a port of the
 * system's choosing, and is closed by the test.
 */
import { readFileSync, mkdtempSync, rmSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import type { AddressInfo, Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { Script } from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'
import { claudeImagePasteKey } from '../../../src/main/providers/claude/clipboard-paste'

const require = createRequire(import.meta.url)
const { findPrivate } = require('../../../scripts/guide-walks/lib/private-text.cjs') as { findPrivate: (text: string, terms: string[]) => unknown[] }
const WALKS = join(__dirname, '../../../scripts/guide-walks')
const STAGE = join(__dirname, '../../../scripts/readme-shots/stage')

const folders: string[] = []
afterEach(() => { for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true }) })

describe('the made-up web page of the run', () => {
  it('is served on this computer’s own addresses only, and holds nothing private', async () => {
    const shop = require(join(WALKS, 'stand-in/shop-page.cjs'))
    const servers: Server[] = await shop.serve(0)
    try {
      expect(servers.map((s) => (s.address() as AddressInfo).address).sort()).toEqual(['127.0.0.1', '::1'])
      const { port } = servers[0].address() as AddressInfo
      const body = await new Promise<string>((done, fail) => {
        get(`http://127.0.0.1:${port}/`, (res) => { let s = ''; res.on('data', (d) => { s += d }); res.on('end', () => done(s)) }).on('error', fail)
      })
      expect(body).toBe(shop.PAGE)
      expect(body).toContain(`<title>${shop.TITLE}</title>`)
      expect(body).toContain('Promo code')
      expect(findPrivate(body, [])).toEqual([])
    } finally {
      for (const s of servers) s.close()
    }
  })
})

describe('the sample CLI and a pasted picture', () => {
  const paste = () => require(join(WALKS, 'stand-in/picture-paste.cjs'))
  const made = () => {
    const folder = mkdtempSync(join(tmpdir(), 'picture-paste-'))
    folders.push(folder)
    copyFileSync(join(STAGE, 'fake-guide.js'), join(folder, 'fake-guide.js'))
    paste().add(folder)
    return readFileSync(join(folder, 'fake-guide.js'), 'utf8')
  }

  it('shows the placeholder Claude Code shows for the image paste key, in its copy alone', () => {
    const before = readFileSync(join(STAGE, 'fake-guide.js'), 'utf8')
    const copy = made()
    expect(copy).toContain('[Image #1] ')
    expect(() => new Script(copy.replace(/^#!.*/, ''))).not.toThrow()
    expect(readFileSync(join(STAGE, 'fake-guide.js'), 'utf8')).toBe(before)
  })

  it('reads the key the app presses for an image paste on Windows, and nothing else of it reaches the prompt', () => {
    const handler = /process\.stdin\.on\('data', \(d\) => \{([\s\S]*?)\r?\n {2}\}\)/.exec(made())![1]
    const typed = new Function('d', 'process', 'submit', 'drawBlock', `let input = ''\n${handler}\nreturn input`) as (...given: unknown[]) => string
    expect(typed(claudeImagePasteKey('win32', null).bytes, { exit: () => {} }, () => {}, () => {})).toBe('[Image #1] ')
  })

  it('stops when the sample CLI no longer reads as expected', () => {
    expect(() => paste().copy('const nothing = 1')).toThrow(/does not read as expected/)
  })
})

describe('what two walks share is written once', () => {
  it('the change a stand-in makes to a sample CLI: in one place, where the words stand exactly once', () => {
    const { swap } = require(join(WALKS, 'lib/swap.cjs')) as { swap: (text: string, from: string, to: string, what: string) => string }
    expect(swap('a b c', 'b', 'x', 'the middle')).toBe('a x c')
    for (const text of ['a c', 'a b b c']) expect(() => swap(text, 'b', 'x', 'the middle')).toThrow('the sample CLI does not read as expected: the middle')
    for (const name of ['picture-paste', 'review-turn']) {
      const source = readFileSync(join(WALKS, `stand-in/${name}.cjs`), 'utf8')
      expect(source, name).toContain("require('../lib/swap.cjs')")
      expect(source, name).not.toContain('function swap')
    }
  })

  it('the GitHub walk’s hook is the credits walk’s', () => {
    expect(require(join(WALKS, 'before/github.cjs'))).toBe(require(join(WALKS, 'before/credits.cjs')))
  })
})

// The status line's walk and the credits walk leave the same figures off the
// strip and differ only in its reset times.
// The drawing tool starts in black, which its dark theme turns into a pale
// grey that does not show on a light page: the step would show no drawing.
describe('the drawing of the Excalidraw walk', () => {
  it('is made in red, chosen before the drag', () => {
    const walk = JSON.parse(readFileSync(join(__dirname, '../../../src/shared/guide/walks/excalidraw.json'), 'utf8')) as {
      steps: { acts: { do: string; target?: { sketch?: string } }[] }[]
    }
    const draw = walk.steps.find((s) => s.acts.some((a) => a.do === 'drag'))
    expect(draw?.acts.map((a) => `${a.do} ${a.target?.sketch}`)).toEqual(['press rectangle', 'press red', 'drag canvas'])
  })
})

describe('the figures a walk leaves off the status line', () => {
  it.each([['status-line', true], ['credits', false]])('%s: reset times %s, the other figures off, the rest of the settings kept', (walk, reset) => {
    const res = mkdtempSync(join(tmpdir(), 'strip-settings-'))
    folders.push(res)
    mkdirSync(join(res, 'CONFIG'))
    const file = join(res, 'CONFIG', 'settings.json')
    writeFileSync(file, JSON.stringify({ theme: 'dark', statusLine: { showModel: true, showCost: true } }))
    require(join(WALKS, `states/${walk}.cjs`))({ stage: { RES: res } })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      theme: 'dark',
      statusLine: { showModel: true, showResetTime: reset, showCost: false, showTokens: false, showLinesChanged: false, showDuration: false },
    })
    expect(readFileSync(join(WALKS, `states/${walk}.cjs`), 'utf8')).toContain("require('../lib/strip-settings.cjs')")
  })
})
