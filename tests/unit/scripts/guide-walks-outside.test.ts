/**
 * [host] What the walks of a web page, of Excalidraw and of Snap bring to a
 * recording: a made-up web page served inside the run, the sample CLI's answer
 * to a pasted picture, and Snap's screen, which only a GitHub-hosted Windows
 * runner is given; and the figures two walks leave off the status line.
 *
 * The server here listens on this computer's own addresses, on a port of the
 * system's choosing, and is closed by the test. Nothing sets a screen: the
 * command is a stand-in that only keeps what it was asked.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import type { AddressInfo, Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { Script } from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'
import { claudeImagePasteKey } from '../../../src/main/providers/claude/clipboard-paste'
import { SNAP_RECTANGLE_SENTENCE } from '../../../src/shared/clipboard-paste'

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

  it('reads the key the app presses for an image paste on Windows, and nothing else of it reaches the prompt', () => {
    const handler = /process\.stdin\.on\('data', \(d\) => \{([\s\S]*?)\r?\n {2}\}\)/.exec(made())![1]
    // `answered` takes the console's own answers out of what arrived; none arrives here.
    const typed = new Function('d', 'process', 'submit', 'drawBlock', 'answered', `let input = ''\n${handler}\nreturn input`) as (...given: unknown[]) => string
    expect(typed(claudeImagePasteKey('win32', null).bytes, { exit: () => {} }, () => {}, () => {}, (text: string) => text)).toBe('[Image #1] ')
  })

  it('answers Snap’s sentence where the walk asks, and no other prompt', () => {
    const copy = made({ answer: true })
    expect(copy).toContain(paste().ANSWER)
    // The copy runs on its own: nothing of the stand-in's names is left in it.
    expect(copy).not.toContain('ANSWER_MS')
    expect(() => new Script(copy.replace(/^#!.*/, ''))).not.toThrow()
    expect(paste().ASKS.test(`[Image #1]  ${SNAP_RECTANGLE_SENTENCE}`)).toBe(true)
    expect(paste().ASKS.test('Snap the screen')).toBe(false)
  })

  it('stops when the sample CLI no longer reads as expected', () => {
    expect(() => paste().copy('const nothing = 1')).toThrow(/does not read as expected/)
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

// One recorder takes several walks, each in the dark theme and then each in the
// light one, and every walk shows the storefront session. Its folder is a
// repository for the GitHub walk only.
describe('the sample repository of the GitHub walk', () => {
  type Given = { stage: { DEV: string }; refusal?: string | null; wait?: () => Promise<void> }
  const states = require(join(WALKS, 'states/github.cjs')) as (given: Given) => void
  const hooks = require(join(WALKS, 'lib/hooks.cjs')) as { run: (kind: string, id: string, given: Given) => Promise<void> }
  /** As the recorder asks for it: by the kind of hook and the walk's name. */
  const after = (given: Given): Promise<void> => hooks.run('after', 'github', given)
  /** The storefront folder with a repository in it, as the walk's first theme leaves it. */
  const made = (): { stage: { DEV: string }; repo: string } => {
    const DEV = mkdtempSync(join(tmpdir(), 'github-walk-'))
    folders.push(DEV)
    const repo = join(DEV, 'web', 'storefront')
    mkdirSync(join(repo, '.git'), { recursive: true })
    writeFileSync(join(repo, '.git', 'config'), 'the sample repository')
    return { stage: { DEV }, repo }
  }

  it('is no repository for the walks taken after it, and the same one again for its other theme', async () => {
    const { stage, repo } = made()
    await after({ stage })
    expect(existsSync(join(repo, '.git'))).toBe(false)
    states({ stage, refusal: null })
    expect(readFileSync(join(repo, '.git', 'config'), 'utf8')).toBe('the sample repository')
    await after({ stage })
    expect(existsSync(join(repo, '.git'))).toBe(false)
  })

  it('leaves a folder with no repository as it is', async () => {
    const { stage, repo } = made()
    rmSync(join(repo, '.git'), { recursive: true })
    await after({ stage })
    expect(readdirSync(repo)).toEqual([])
  })

  it('waits for a process that still holds it, and says so when that does not end', async () => {
    const { stage, repo } = made()
    // What stands in the way here is a folder that is not empty: moving onto it is refused, as a held file is.
    mkdirSync(join(repo, '.git-kept'))
    writeFileSync(join(repo, '.git-kept', 'held'), '')
    let waited = 0
    await after({ stage, wait: async () => { if (++waited === 2) rmSync(join(repo, '.git-kept'), { recursive: true }) } })
    expect(waited).toBe(2)
    expect(existsSync(join(repo, '.git'))).toBe(false)

    mkdirSync(join(repo, '.git'))
    await expect(after({ stage, wait: async () => { waited++ } })).rejects.toThrow()
    expect(waited).toBe(22)
  })

  it('is made on the recorder only', () => {
    expect(() => states({ stage: made().stage, refusal: 'this is not a runner' })).toThrow('refusing: this is not a runner')
  })
})
