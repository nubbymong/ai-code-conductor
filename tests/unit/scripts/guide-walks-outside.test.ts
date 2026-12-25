/**
 * [host] What the walks of a web page, of Excalidraw and of Snap bring to a
 * recording: a made-up web page served inside the run, the sample CLI's answer
 * to a pasted picture, and Snap's screen, which only a GitHub-hosted Windows
 * runner is given.
 *
 * The server here listens on this computer's own addresses, on a port of the
 * system's choosing, and is closed by the test. Nothing sets a screen: the
 * command is a stand-in that only keeps what it was asked.
 */
import { readFileSync, mkdtempSync, rmSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import type { AddressInfo, Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { Script } from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'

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
  const made = (how?: object) => {
    const folder = mkdtempSync(join(tmpdir(), 'picture-paste-'))
    folders.push(folder)
    copyFileSync(join(STAGE, 'fake-guide.js'), join(folder, 'fake-guide.js'))
    paste().add(folder, how)
    return readFileSync(join(folder, 'fake-guide.js'), 'utf8')
  }

  it('shows the placeholder Claude Code shows for the image paste key, in its copy alone', () => {
    const before = readFileSync(join(STAGE, 'fake-guide.js'), 'utf8')
    const copy = made()
    expect(copy).toContain('[Image #1] ')
    expect(() => new Script(copy.replace(/^#!.*/, ''))).not.toThrow()
    expect(copy).not.toContain(paste().ANSWER)
    expect(readFileSync(join(STAGE, 'fake-guide.js'), 'utf8')).toBe(before)
  })

  it('answers Snap’s sentence where the walk asks, and no other prompt', () => {
    const copy = made({ answer: true })
    expect(copy).toContain(paste().ANSWER)
    // The copy runs on its own: nothing of this file's names is left in it.
    expect(copy).not.toContain('ANSWER_MS')
    expect(() => new Script(copy.replace(/^#!.*/, ''))).not.toThrow()
    expect(paste().ASKS.test('[Image #1]  I just snapped a region of my screen, please view it.')).toBe(true)
    expect(paste().ASKS.test('Snap the screen')).toBe(false)
  })

  it('stops when the sample CLI no longer reads as expected', () => {
    expect(() => paste().copy('const nothing = 1', {})).toThrow(/does not read as expected/)
  })
})

describe('Snap’s screen', () => {
  const snap = () => require(join(WALKS, 'before/snap.cjs'))
  const runner = { platform: 'win32', env: { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }, user: 'runneradmin', exists: () => true }

  it.each([
    ['a desktop', { ...runner, env: {} }],
    ['a desktop that says it is Actions', { ...runner, env: { GITHUB_ACTIONS: 'true' } }],
    ['another account', { ...runner, user: 'someone' }],
    ['a machine with no runner image', { ...runner, exists: () => false }],
    ['another system', { ...runner, platform: 'linux' }],
  ])('is never set on %s', (_what, facts) => {
    const ran: unknown[] = []
    expect(() => snap().setScreen({ facts, run: (...a: unknown[]) => { ran.push(a) } })).toThrow(/refusing/)
    expect(ran).toEqual([])
  })

  it('is set to 1920 by 1080 on a GitHub-hosted Windows runner', () => {
    const ran: [string, string[]][] = []
    snap().setScreen({ facts: runner, run: (program: string, args: string[]) => { ran.push([program, args]) } })
    expect(ran).toEqual([['pwsh', ['-NoProfile', '-NonInteractive', '-Command', 'Set-DisplayResolution -Width 1920 -Height 1080 -Force']]])
  })
})

// The status line's walk and the credits walk leave the same figures off the
// strip and differ only in its reset times.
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
