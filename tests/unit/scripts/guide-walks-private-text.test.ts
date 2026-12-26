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
  reader: (page: () => Page) => { read: () => Promise<void>; text: () => string; joined: () => string[]; unread: () => string[]; reset: () => void }
  judge: (where: string, text: string, terms: string[], more?: string[]) => { text: string; rules: string[] }
  checkRun: (dir: string, terms: string[]) => { file: string; rules: string[] }[]
  command: (args: string[], env: Record<string, string | undefined>, print: (line: string) => void) => number
  listTerms: (env: Record<string, string | undefined>) => string[]
  readFrame: () => { terminals: string[][]; sizes: { cols: number; ends: number[] }[] }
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
    for (const text of ['alex@example.dev', 'jordan@example.co', 'sam.rivera@example.com', '/home/dev', '/home/dev/projects/shop', '/home/deploy/warehouse', 'http://127.0.0.1:5173/', 'settings.local.json', '.env.local', 'C:\\dev\\web\\storefront', 'version 2.1.1.4', 'studio.example', 'dev@studio.example · 22', 'dev@buildbox.example']) {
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

  it('a list of folders is judged one home at a time', () => {
    for (const text of ['PATH=/home/dev/bin:/home/qrobertson/bin', 'PATH=/home/qrobertson/bin:/home/dev/bin', 'dirs: /home/dev/a,/home/qrobertson/b', '/home/deploy/x;/home/qrobertson']) {
      expect(rules(text), text).toContain('home path')
      expect(P.redact(text, P.findPrivate(text, TERMS)), text).not.toContain('qrobertson')
    }
    expect(rules('PATH=/home/dev/bin:/home/deploy/bin')).toEqual([])
    expect(rules('/home/dev:/home/deploy,')).toEqual([])
  })

  it('a listed name is found whatever white space stands inside it', () => {
    for (const text of ['made by Quibbleton\nWidgets for the team', 'by Quibbleton\u00a0Widgets ltd', 'by Quibbleton  Widgets ltd', 'by Quibbleton\r\n   Widgets']) {
      expect(rules(text), JSON.stringify(text)).toContain('deny-list term #3')
      expect(P.judge('step 1', text, TERMS).text, JSON.stringify(text)).not.toMatch(/Quibbleton/i)
    }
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

describe('what a terminal wrapped over two rows', () => {
  /** A long line as a terminal shows it: cut at its edge, mid-word or not. */
  const wrap = (line: string, width = 24) => Array.from({ length: Math.ceil(line.length / width) }, (_, i) => line.slice(i * width, (i + 1) * width))
  /** A terminal `cols` cells wide, read at each of the pictures given: its rows,
   *  and the cells each takes where that is not its count of characters. */
  const screensOf = async (cols: number, ...pictures: (string[] | { rows: string[]; ends: number[] })[]) => {
    let now = { rows: [] as string[], ends: undefined as number[] | undefined }
    const main = { evaluate: async () => ({ title: '', text: now.rows.join('\n'), values: [], drawn: [], terminals: [now.rows], sizes: [{ cols, ends: now.ends }] }) }
    const r = P.reader(() => ({ frames: () => [main], mainFrame: () => main }))
    for (const picture of pictures) {
      now = Array.isArray(picture) ? { rows: picture, ends: undefined } : picture
      await r.read()
    }
    return r
  }
  const rulesOf = (r: Awaited<ReturnType<typeof screensOf>>) => P.judge('step', r.text(), TERMS, r.joined()).rules

  it.each([
    ['a user folder', "$ cd 'C:\\Users\\qrobertson\\work' && npm test", 'user-folder path'],
    ['the runner’s user', 'the owner of it: zz-runner-user (this pc)', 'deny-list term #1'],
    ['an e-mail', 'a change from q.robertson@somewhere-real.com today', 'e-mail outside the example domains'],
    ['a name from the list', 'a site of the Quibbleton Widgets team', 'deny-list term #3'],
  ])('%s is found in the rows joined, and none of the step’s text is kept', async (_what, line, rule) => {
    const r = await screensOf(24, wrap(line))
    const out = P.judge('step 2', r.text(), TERMS, r.joined())
    expect(out.rules).toContain(rule)
    for (const piece of ['robertson', 'runner', 'Quibbleton', 'Widgets']) expect(out.text).not.toContain(piece)
    r.reset()
    expect(r.joined()).toEqual([])
  })

  it.each([
    ['a folder under the prompt', ['$ pwd', '/home/dev', '$ ']],
    ['a command after a change of folder', ['$ cd /home/dev', '$ ls']],
    ['a signed in line', ['Signed in as alex@example.dev', 'Ready']],
    ['a local address', ['Local: http://127.0.0.1', '3 routes']],
  ])('%s: rows that end before the terminal’s edge stay apart, however short the screen', async (_what, rows) => {
    expect(rulesOf(await screensOf(80, rows))).toEqual([])
  })

  it('a listed name a program broke between its words, short of the edge, is found although its second row was seen before', async () => {
    const r = await screensOf(40, ['Widgets team', 'other'], ['x'.repeat(28) + 'Quibbleton', 'Widgets team'])
    expect(rulesOf(r)).toEqual(['deny-list term #3'])
  })

  it('and one broken between its words at the very edge: the join is judged with a space as well', async () => {
    const r = await screensOf(40, ['Widgets team', 'other'], ['x'.repeat(30) + 'Quibbleton', 'Widgets team'])
    expect(rulesOf(r)).toEqual(['deny-list term #3'])
  })

  it('a row is as wide as the cells it takes: one with wide characters fills the edge with fewer of them', async () => {
    const r = await screensOf(12, { rows: ['日本 Quibble', 'ton Widgets'], ends: [12, 11] })
    expect(rulesOf(r)).toEqual(['deny-list term #3'])
  })
})

describe('the width of a terminal, read from the page', () => {
  const CELL = 8
  /** A row as the page draws it: its text in pieces, each with the cells it takes. */
  const row = (...pieces: [text: string, cells?: number][]) => ({
    nodes: pieces.map(([data, cells]) => ({ data, cells: cells ?? data.length })),
    textContent: pieces.map(([data]) => data).join(''),
    getBoundingClientRect: () => ({ left: 100, width: 50 * CELL }),
  })
  const read = (rows: ReturnType<typeof row>[]) => {
    const held = globalThis as unknown as { document?: unknown; NodeFilter?: unknown }
    const before = { document: held.document, NodeFilter: held.NodeFilter }
    const terminal = { children: rows, checkVisibility: () => true, getBoundingClientRect: () => ({ width: 50 * CELL, height: 100 }) }
    held.NodeFilter = { SHOW_TEXT: 4 }
    held.document = {
      title: '', body: null,
      querySelectorAll: (css: string) => (css === '.xterm-rows' ? [terminal] : []),
      createTreeWalker: (of: ReturnType<typeof row>) => { let i = 0; return { nextNode: () => of.nodes[i++] ?? null } },
      createRange: () => {
        let on: { cells?: number; nodes?: { cells: number }[] } = {}
        return {
          selectNodeContents: (node: typeof on) => { on = node },
          getBoundingClientRect: () => {
            const width = CELL * (on.cells ?? on.nodes!.reduce((a, n) => a + n.cells, 0))
            return { width, right: 100 + width }
          },
        }
      },
    }
    try { return P.readFrame() } finally { Object.assign(held, before) }
  }

  it('is the width of its rows over the width of one cell, and each row’s end in cells', () => {
    const got = read([row(['$ ls'], ['  notes.txt']), row(['日本', 4], [' ready']), row()])
    expect(got.terminals).toEqual([['$ ls  notes.txt', '日本 ready', '']])
    expect(got.sizes).toEqual([{ cols: 50, ends: [15, 10, 0] }])
  })

  it('is not known where no row holds plain text: nothing is then joined without a space', () => {
    expect(read([row(['─│', 2]), row()]).sizes).toEqual([{ cols: 0, ends: [] }])
  })
})

describe('a string that holds a line end', () => {
  const SPLIT = [
    ['a user folder', "cd 'C:\\Use\nrs\\qrobertson\\work'", 'user-folder path'],
    ['the runner’s user', 'owner zz-runner\n-user', 'deny-list term #1'],
    ['an e-mail', 'from q.robertson@somewhere-r\r\neal.com', 'e-mail outside the example domains'],
  ] as const

  it.each(SPLIT)('%s split by it is found where the string stands on its own beside the text', (_what, one, rule) => {
    const out = P.judge('steps.json', 'the file as written', TERMS, [one])
    expect(out.rules).toContain(rule)
    expect(out.text).toBe(`[text not kept: ${out.rules.join(', ')}]`)
  })

  it('and in a run’s JSON file, checked against a list of names', () => {
    const run = folder()
    writeFileSync(join(run, 'steps.json'), JSON.stringify({ title: SPLIT[0][1] }))
    expect(P.checkRun(run, TERMS)).toEqual([{ file: 'steps.json', rules: ['user-folder path'] }])
  })

  it('the lines of a screen are not run together: each is a thing of its own', () => {
    expect(P.judge('step 2', 'Signed in as alex@example.dev\nReady\n/home/dev\n$ ', TERMS).rules).toEqual([])
  })
})

describe('the check as a command', () => {
  const run = (files: Record<string, string>) => {
    const d = folder()
    const dir = join(d, 'run', 'dark')
    mkdirSync(dir, { recursive: true })
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
    const list = join(d, 'names.txt')
    writeFileSync(list, 'Quibbleton Widgets\n')
    return { dir: join(d, 'run'), env: { CCC_SHOTS_DENYLIST: list } }
  }
  const call = (args: string[], env: Record<string, string | undefined>) => {
    const said: string[] = []
    return { code: P.command(args, env, (l) => said.push(l)), said: said.join('\n') }
  }

  it('ends well on a clean run, and with 1 on a run with a listed name', () => {
    const clean = run({ '01-text.txt': 'nothing' })
    expect(call([clean.dir], clean.env).code).toBe(0)
    const bad = run({ '01-text.txt': 'the Quibbleton Widgets site' })
    expect(call([bad.dir], bad.env).code).toBe(1)
    const split = run({ 'steps.json': JSON.stringify({ name: 'Quibbleton\nWidgets' }) })
    expect(call([split.dir], split.env).code).toBe(1)
  })

  it('ends with a fault where no list is named: nothing was checked', () => {
    const { dir } = run({ '01-text.txt': 'nothing' })
    const out = call([dir], {})
    expect(out.code).toBe(2)
    expect(out.said).toMatch(/no list/)
  })

  it('ends with a fault where it finds no text file', () => {
    const { dir, env } = run({ '01-after.webp': 'x' })
    const out = call([dir], env)
    expect(out.code).toBe(2)
    expect(out.said).toMatch(/no text file/)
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
