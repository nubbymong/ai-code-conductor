/**
 * The guide's stand-in (scripts/readme-shots/stage/fake-guide.js) draws its
 * screen again where its console moved it.
 *
 * A console of Windows keeps a session's screen itself. The app has a resumed
 * session draw again by taking a row away and giving it back 60 ms later. The
 * console then holds the text one row higher, and where the program looked
 * only afterwards its size reads as before: it is told of no resize, so
 * nothing draws the screen again, and whether that happened is a race. A walk
 * recorded that way has its dark and light pictures a row apart.
 *
 * Here the console is a terminal of xterm's with its rule for such consoles (a
 * row added is added at the bottom); it answers where its cursor is, as the
 * console does. guide-stand-in-conpty.test.ts holds the same on a real one.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, type ChildProcess } from 'child_process'
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'
import { Terminal } from '@xterm/headless'

const STAGE_DIR = resolve(__dirname, '..', '..', '..', 'scripts', 'readme-shots', 'stage')
const PRELOAD = resolve(__dirname, '..', '..', 'helpers', 'stand-in-console.cjs')
const content = createRequire(__filename)(join(STAGE_DIR, 'content.js')) as { SESSIONS: { id: string; label: string; resumeUuid?: string }[] }
const sample = (label: string) => content.SESSIONS.find((s) => s.label === label)!
const COLUMNS = 150
/** What the app waits for, with nothing drawn, before it has a session draw again (TerminalView). */
const QUIET_MS = 600

let root: string
let bin: string
const children: ChildProcess[] = []
/** The cases are over and their programs are being ended: the console has nobody left to answer. */
let ending = false

beforeAll(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'guide-stand-in-screen-')))
  bin = join(root, 'bin')
  for (const d of [bin, join(root, 'home'), join(root, 'status')]) mkdirSync(d, { recursive: true })
  for (const f of ['fake-claude.js', 'fake-guide.js', 'fake-mode.js', 'content.js']) copyFileSync(join(STAGE_DIR, f), join(bin, f))
  const states = { [sample('api-gateway').id]: 'needs-you', [sample('pipeline').id]: 'idle' }
  writeFileSync(join(bin, 'fake-stage.json'), JSON.stringify({ mode: 'guide', root, home: join(root, 'home'), statusDir: join(root, 'status'), guide: { theme: 'dark', states } }))
})

afterAll(async () => {
  ending = true
  await Promise.all(children.map((child) => new Promise<void>((done) => {
    if (child.exitCode !== null || child.signalCode !== null) return done()
    child.once('close', () => done())
    child.kill()
  })))
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

/** The stand-in on a sample conversation, with the console that shows it. `pieces`: an answer arrives in two. */
function start(label: string, { rows = 30, platform = 'win32', pieces = false, before = [] as number[] } = {}) {
  const term = new Terminal({ cols: COLUMNS, rows: before[0] ?? rows, scrollback: 1000, convertEol: true, allowProposedApi: true, windowsPty: { backend: 'conpty', buildNumber: 26100 } })
  for (const r of before.slice(1)) term.resize(COLUMNS, r)
  const home = join(root, 'home')
  const session = sample(label)
  const child = spawn(process.execPath, ['-r', PRELOAD, join(bin, 'fake-claude.js'), '--resume', session.resumeUuid!], {
    cwd: root,
    env: { ...process.env, CLAUDE_MULTI_SESSION_ID: session.id, CCC_E2E_DATA_DIR: join(root, 'e2e-data'), HOME: home, USERPROFILE: home, APPDATA: join(root, 'appdata'), LOCALAPPDATA: join(root, 'localappdata'), STAND_IN_COLUMNS: String(COLUMNS), STAND_IN_ROWS: String(term.rows), STAND_IN_PLATFORM: platform },
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
  })
  children.push(child)
  // An answer already on its way as the program is ended finds no reader; before that, a failed write fails the run.
  child.stdin!.on('error', (e) => { if (!ending) throw e })
  const send = (text: string): void => { if (!ending) child.stdin!.write(text) }
  let said = ''
  let drewAt = Date.now()
  const onQuestion: (() => void)[] = []
  let kept: string[] | null = null // the console's answers, while they are kept back
  child.stdout!.on('data', (d) => {
    const s = String(d)
    said += s
    // A question about the cursor draws nothing.
    if (s.split('\x1b[6n').join('')) drewAt = Date.now()
    term.write(s)
    if (s.includes('\x1b[6n')) for (const done of onQuestion.splice(0)) done()
  })
  term.onData((answer) => {
    if (kept) return void kept.push(answer)
    if (!pieces) return send(answer)
    send(answer.slice(0, 2))
    setTimeout(() => send(answer.slice(2)), 20)
  })
  const lines = (): string[] => Array.from({ length: term.rows }, (_, i) => term.buffer.active.getLine(term.buffer.active.viewportY + i)?.translateToString(true) ?? '')
  /** How many rows stand under the last one that says `words`. */
  const under = (words: string): number => {
    const at = lines().map((l) => l.includes(words)).lastIndexOf(true)
    return at < 0 ? -1 : term.rows - 1 - at
  }
  /** The console takes another number of rows; `told`: the program is told. */
  const rowsNow = async (next: number, told: boolean): Promise<void> => {
    await new Promise<void>((done) => term.write('', done))
    term.resize(COLUMNS, next)
    // A console's rows are there to be read at once: the program has them before anything else happens.
    const has = new Promise<void>((done) => void child.once('message', () => done()))
    child.send({ rows: next, told })
    await has
    drewAt = Date.now()
  }
  /** The screen holds `words`, and nothing has been drawn and no row has changed for as long as the app waits. */
  const stands = async (words: string): Promise<void> => {
    await expect.poll(() => under(words) >= 0 && Date.now() - drewAt >= QUIET_MS, { timeout: 15000, interval: 50 }).toBe(true)
  }
  /** Resolves as the program next asks where its cursor is. */
  const asks = (): Promise<void> => new Promise<void>((done) => onQuestion.push(done))
  /** From now the console's answers are kept back; `release` sends what was kept, and every later one goes at once. */
  const keep = (): string[] => (kept = [])
  const release = (): void => {
    for (const answer of kept ?? []) send(answer)
    kept = null
  }
  const type = send
  return { lines, under, rowsNow, stands, asks, keep, release, type, said: () => said }
}

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
/** What the app's redraw leaves between the row it takes and the row it gives back (TerminalView). */
const APP_GAP_MS = 60

describe('the guide’s stand-in, when its console loses a row and has it back', () => {
  it('stands where it was drawn when the rows changed before it wrote', async () => {
    const s = start('api-gateway', { before: [30, 29, 30] })
    await s.stands('3. No')
    expect(s.under('3. No')).toBe(2)
  })

  it('draws its screen again when they change after it wrote, with no resize told', async () => {
    const s = start('api-gateway')
    await s.stands('3. No')
    expect(s.under('3. No')).toBe(2)
    await s.rowsNow(29, false)
    await s.rowsNow(30, false)
    await expect.poll(() => s.under('3. No'), { timeout: 5000, interval: 50 }).toBe(2)
    await s.stands('3. No')
    expect(s.under('3. No')).toBe(2)
  })

  // The stand-in asks every 100 ms, so the app's own gap can hold a whole question and its answer: it then draws while
  // the row is away, and that drawing is a row up once the row is back, with the cursor where the drawing left it. The
  // row is taken a little before the next question is due, so that one falls in the gap, three times over.
  it('draws it again where the row is away for the app’s own 60 ms, in which it draws, with no resize told', async () => {
    const s = start('api-gateway')
    await s.stands('3. No')
    for (let round = 1; round <= 3; round++) {
      await s.asks()
      await wait(70)
      await s.rowsNow(29, false)
      await wait(APP_GAP_MS)
      await s.rowsNow(30, false)
      await s.stands('3. No')
      expect(s.under('3. No'), `round ${round}`).toBe(2)
    }
  }, 60_000)

  // A key is typed while the row is away, just after a question: only the lines at the bottom are drawn for it, and by
  // the next question the row is back.
  it('draws all of it again where a key is typed while the row is away', async () => {
    const s = start('pipeline')
    await s.stands('accept edits on')
    const stood = s.under('accept edits on')
    for (let round = 1; round <= 3; round++) {
      await s.asks()
      await s.rowsNow(29, false)
      s.type('x')
      await wait(APP_GAP_MS)
      await s.rowsNow(30, false)
      await s.stands('accept edits on')
      expect(s.under('accept edits on'), `round ${round}`).toBe(stood)
    }
  }, 60_000)

  it('draws it again on a resize it is told of', async () => {
    const s = start('api-gateway')
    await s.stands('3. No')
    await s.rowsNow(29, true)
    await s.rowsNow(30, true)
    await s.stands('3. No')
    expect(s.under('3. No')).toBe(2)
  })

  // A question put before the last write is answered with the row the cursor stood on then. Taken for the row it
  // stands on now, the next answer would differ from it and the whole screen would be drawn again for nothing. The
  // console here has room for every row, so the cursor goes down with what is typed.
  it('takes no answer to a question it put before its last write', async () => {
    const s = start('pipeline', { rows: 200 })
    await s.stands('accept edits on')
    const kept = s.keep()
    await expect.poll(() => kept.length, { timeout: 5000, interval: 20 }).toBe(1)
    const from = s.said().length
    s.type('/effort max\r')
    await expect.poll(() => s.said().slice(from), { timeout: 5000, interval: 20 }).toContain('Set effort level to max')
    s.release()
    await s.stands('accept edits on')
    // The screen is cleared only where all of it is drawn again.
    expect(s.said().slice(from)).not.toContain('\x1b[2J')
  })

  it('writes nothing more while its screen stands', async () => {
    const s = start('api-gateway')
    await s.stands('3. No')
    const from = s.said().length
    await new Promise((done) => setTimeout(done, QUIET_MS))
    expect(s.said().slice(from).split('\x1b[6n').join('')).toBe('')
  })

  it('types nothing of the console’s answers at its prompt, whole or in two pieces', async () => {
    const s = start('pipeline', { rows: 16, pieces: true })
    await s.stands('accept edits on')
    await s.rowsNow(15, false)
    await s.rowsNow(16, false)
    await expect.poll(() => s.under('accept edits on'), { timeout: 5000, interval: 50 }).toBe(1)
    await s.stands('accept edits on')
    // The prompt stands between the two rules above the last drawn row.
    expect(s.lines()[16 - 4].trim()).toBe('>')
  })

  it('asks nothing where the terminal keeps the screen itself', async () => {
    const s = start('api-gateway', { platform: 'linux' })
    await s.stands('3. No')
    expect(s.said()).not.toContain('\x1b[6n')
  })
})
