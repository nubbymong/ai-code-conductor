/**
 * [host] No private text in the Feature Guide's pictures
 * (scripts/guide-walks/lib/private-text.cjs): the text on the screen is read
 * after every step and at every picture, and a user folder, a home folder, an
 * address, a private host, an e-mail outside the invented ones, the runner's
 * own user or computer name, or a name from a list of the caller's, fails the
 * walk. The failure names the rule and never the text, which goes to a public
 * log. What cannot be read (a drawing, a frame) is said.
 *
 * Every name here is made up. Pages are stand-ins that hand back strings; the
 * list and the run files are written in a folder of this test's own.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const REPO = resolve(__dirname, '..', '..', '..')
const LIB = join(REPO, 'scripts', 'guide-walks', 'lib')
const req = createRequire(join(LIB, 'private-text.cjs'))
type Hit = { rule: string; match: string }
type Page = { frames: () => unknown[]; mainFrame: () => unknown }
const P = req('./private-text.cjs') as {
  runnerNames: (who?: { user: string; computer: string }) => string[]
  findPrivate: (text: string, terms?: string[]) => Hit[]
  redact: (text: string, hits: Hit[]) => string
  reader: (page: () => Page) => { read: () => Promise<void>; text: () => string; unread: () => string[]; reset: () => void }
  judge: (where: string, text: string, terms: string[]) => { text: string; rules: string[] }
  checkRun: (dir: string, terms: string[]) => { file: string; rules: string[] }[]
  listTerms: (env: Record<string, string | undefined>) => string[]
}

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })
const folder = () => { const d = mkdtempSync(join(tmpdir(), 'guide-private-text-')); made.push(d); return d }

const TERMS = P.runnerNames({ user: 'zz-runner-user', computer: 'ZZ-RUNNER-PC' }).concat(['Quibbleton Widgets'])
const rules = (text: string) => P.findPrivate(text, TERMS).map((h) => h.rule)

describe('what is private', () => {
  it.each([
    ['a user folder', 'C:\\Users\\qrobertson\\notes', 'user-folder path'],
    ['a user folder in JSON', '{"cwd":"C:\\\\Users\\\\qrobertson"}', 'user-folder path'],
    ['a home folder', 'cd /home/qrobertson/work', 'home path'],
    ['a macOS user folder', 'open /Users/qrobertson/Desktop', 'macOS user folder'],
    ['an address', 'ssh 10.9.8.7', 'IPv4 address'],
    ['a private host', 'ping buildbox.corp', 'private host'],
    ['an e-mail', 'from q.robertson@somewhere-real.com', 'e-mail outside the example domains'],
    ['the runner’s user', 'owner: ZZ-Runner-User', 'deny-list term #1'],
    ['the runner’s computer', 'on zz-runner-pc now', 'deny-list term #2'],
    ['a name from the list', 'Quibbleton widgets ltd', 'deny-list term #3'],
  ])('%s', (_what, text, rule) => {
    expect(rules(text)).toContain(rule)
  })

  it('the made-up data of the staging is not: its own e-mails, homes, loopback and file names', () => {
    for (const text of ['alex@example.dev', 'jordan@example.co', 'sam.rivera@example.io', '/home/dev', '/home/dev/projects/shop', '/home/deploy/warehouse', 'http://127.0.0.1:5173/', 'settings.local.json', '.env.local', 'C:\\dev\\web\\storefront', 'version 2.1.1.4', 'studio.example', 'dev@studio.example · 22', 'dev@buildbox.example']) {
      expect(rules(text), text).toEqual([])
    }
  })

  it('an address that only holds the reserved name is still private', () => {
    for (const text of ['dev@studio.example.com', 'dev@example.org', 'someone@studio.example-real.net']) {
      expect(P.findPrivate(text).map((h) => h.rule), text).toContain('e-mail outside the example domains')
    }
  })

  it('a folder that only begins like an invented one is still private', () => {
    expect(rules('/home/devon/secret')).toContain('home path')
  })

  it('short names of the runner are left out: they would match everything', () => {
    expect(P.runnerNames({ user: 'ci', computer: '' })).toEqual([])
  })
})

describe('a step’s text', () => {
  it('is judged by rule, never by the words found, and is written with them taken out', () => {
    const text = 'see C:\\Users\\qrobertson\\notes and Quibbleton Widgets'
    const out = P.judge('step 3', text, TERMS)
    expect(out.rules.sort()).toEqual(['deny-list term #3', 'user-folder path'])
    expect(out.text).not.toContain('qrobertson')
    expect(out.text).not.toContain('Quibbleton')
    expect(out.text).toContain('[user-folder path]')
    expect(P.judge('step 4', 'nothing here', TERMS)).toEqual({ text: 'nothing here', rules: [] })
  })
})

describe('reading the screen', () => {
  const frame = (got: unknown) => ({ evaluate: async () => { if (got instanceof Error) throw got; return got } })

  it('takes the window’s title, its text, its fields and every frame’s, and says what it cannot read', async () => {
    const main = frame({ title: 'AI Code Conductor', text: 'Sessions\nstorefront', values: ['checkout-flow'], drawn: ['canvas'] })
    const inner = frame({ title: '', text: 'the page in the canvas', values: [], drawn: [] })
    const shut = frame(new Error('cross-origin'))
    const r = P.reader(() => ({ frames: () => [main, inner, shut], mainFrame: () => main }))
    await r.read()
    await r.read()
    for (const part of ['AI Code Conductor', 'storefront', 'checkout-flow', 'the page in the canvas']) expect(r.text()).toContain(part)
    expect(r.text().split('storefront')).toHaveLength(2)
    expect(r.unread()).toEqual(['a canvas in the window', 'a frame could not be read'])
    r.reset()
    expect(r.text()).toBe('')
    expect(r.unread()).toEqual([])
  })
})

describe('the run’s text files, checked against the caller’s list', () => {
  it('each file with a hit is named with its rules, from a list outside the repository', () => {
    const d = folder()
    const list = join(d, 'names.txt')
    writeFileSync(list, '# made up\nQuibbleton Widgets\n')
    const run = join(d, 'run', 'canvas', 'dark')
    mkdirSync(run, { recursive: true })
    writeFileSync(join(run, '01-text.txt'), 'nothing')
    writeFileSync(join(run, '02-text.txt'), 'the Quibbleton Widgets site')
    writeFileSync(join(run, 'steps.json'), '{"name":"10.1.2.3"}')
    const terms = P.listTerms({ CCC_SHOTS_DENYLIST: list })
    expect(P.checkRun(join(d, 'run'), terms).map((h) => [h.file.replace(/\\/g, '/'), h.rules])).toEqual([
      ['canvas/dark/02-text.txt', ['deny-list term #1']],
      ['canvas/dark/steps.json', ['IPv4 address']],
    ])
    expect(readFileSync(join(run, '02-text.txt'), 'utf8')).toContain('Quibbleton')
  })

  it('refuses a list kept inside the repository, and no list is no names', () => {
    expect(() => P.listTerms({ CCC_SHOTS_DENYLIST: join(REPO, 'package.json') })).toThrow(/outside the repo/)
    expect(P.listTerms({})).toEqual([])
  })
})
