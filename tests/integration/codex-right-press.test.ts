// [CI] 2.1.3-beta.42 (#854): what the REAL Codex does on a right press, read by
// the app's own rule. The app leaves a right click to a Codex that copies and
// pastes by itself, and where it only copies it opens its menu unless it sees a
// sign of the copy (src/renderer/utils/terminalInput.ts: programPress,
// pressCopied). Both rest on what Codex does, so it is proven here on the newest
// version the app supports, on each OS: type a word into the composer, select
// it with the mouse, press the right button, and the app's rule must see the
// copy; the same for a word in the conversation, the case that was reported.
// Then a press with nothing selected: nothing is drawn selected, so the app
// leaves it to Codex where Codex pastes (Windows, and Linux by its source).
//
// Run twice: as on this computer (no SSH variables), and as inside an SSH
// session, where Codex copies by writing a clipboard (OSC 52). No sign-in and no key: nothing
// reaches anyone, the provider named is a loopback server of this test's own
// that answers every request with an error (the conversation case submits its
// word, and the turn fails there). The clipboard on a CI runner is this test's
// own; nothing read from it is logged.
//
// And once with the one variable the app sets for Codex on another machine
// (src/main/providers/codex/over-ssh-env.ts) and no other: the press writes
// the selection (OSC 52), which is how that copy reaches this computer. Windows
// and macOS show the difference: there a press with neither writes none.
//
// WHAT IS NOT SEEN HERE: a paste on Linux. The descriptor declares it from
// Codex's source; a Linux runner has no display and so no clipboard to paste
// from, and Codex pastes nothing there.
//
// And the wheel (#874): how many rows the real Codex moves for one report, for
// one notch as the app sent it before (one report) and as it sends it now.
//
// HOST QUARANTINE: this suite starts the REAL Codex CLI on a terminal and makes temp folders. It runs only in CI's `codex-conformance` job, which installs the CLI and sets CCC_CODEX_PRESS_BIN. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { Terminal } from '@xterm/headless'
import { spawn as spawnPty, type IPty } from 'node-pty'
import { howItStands, startTerminal } from './codex-conformance-terminal'
import { readXtermScreen, readCodexScreen, codexComposerDraft, codexComposerWithoutFooter, type ScreenLine } from '../../src/shared/codex-screen'
import { isClipboardWrite, hasHighlight, pressCopied, PROGRAM_COPY_WAIT_MS, type PressScreen } from '../../src/renderer/utils/terminalInput'
import { codexOverSshEnv } from '../../src/main/providers/codex/over-ssh-env'
import { createWheelSum } from '../../src/renderer/components/terminal/wheelReports'
import { codexDescriptor } from '../../src/renderer/providers/codex'
import { NO_GIT_ASK } from './codex-conformance-lib'

const BIN = process.env.CCC_CODEX_PRESS_BIN ?? ''
const VERSION = process.env.CCC_CODEX_PRESS_VERSION ?? '?'
const LIVE = BIN.length > 0
const COLS = 120
const ROWS = 36
const READY_MS = 120_000
const CASE_MS = READY_MS + 60_000
/** How long a sign of the copy is looked for here; how long it took is logged
 *  beside what the app itself waits (PROGRAM_COPY_WAIT_MS). */
const SIGN_MS = 5_000
const WORD = 'rightpressword'

const note = (line: string): void => {
  console.log(`[codex-right-press] ${line}`)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- Codex ${VERSION} right press (${process.platform}): ${line}\n`)
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
/** An SGR mouse report, `col` and `row` from 0. */
const mouse = (button: number, col: number, row: number, release = false): string => `\u001b[<${button};${col + 1};${row + 1}${release ? 'm' : 'M'}`
const occurrences = (text: string, word: string): number => text.split(word).length - 1

/** The provider Codex is given: every request is answered at once with a 400, so a submitted word's turn fails there and then.
 *  A port nothing listens on does not do that: Codex 0.177.1 can hold such a turn while it waits for a network. */
const provider = http.createServer((req, res) => {
  req.resume()
  res.writeHead(400, { 'content-type': 'application/json', connection: 'close' })
  res.end('{"error":{"message":"right press check: no model here","type":"invalid_request_error"}}')
})
let providerPort = 0

/** The ConPTY a Windows PTY runs under: the bundled one when its files sit
 *  beside node-pty's native module, as the app chooses for Codex. */
function ptyOptions(): Record<string, unknown> {
  if (process.platform !== 'win32') return {}
  const ptyDir = path.dirname(createRequire(__filename).resolve('node-pty/package.json'))
  for (const d of ['build/Release', 'build/Debug', `prebuilds/${process.platform}-${process.arch}`]) {
    const dir = path.join(ptyDir, d)
    if (fs.existsSync(path.join(dir, 'conpty.node')) && ['conpty.dll', 'OpenConsole.exe'].every((f) => fs.existsSync(path.join(dir, 'conpty', f)))) {
      return { useConpty: true, useConptyDll: true }
    }
  }
  return { useConpty: true }
}

interface Tui {
  screen(): Promise<ScreenLine[]>
  press(): Promise<PressScreen>
  write(data: string): void
  /** The clipboard writes (OSC 52) so far, their payloads decoded. */
  writes: string[]
  mouseTracked(): boolean
  close(): Promise<void>
}

/** Codex on a terminal of its own, in a fresh home, at its ready composer. */
async function startCodex(label: string, extraEnv: Record<string, string>): Promise<Tui> {
  // The real path: on macOS the temp folder is under a link.
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-press-')))
  const dirs: Record<string, string> = {}
  for (const k of ['home', 'appdata', 'localappdata', 'codex', 'tmp', 'work']) { dirs[k] = path.join(base, k); fs.mkdirSync(dirs[k], { recursive: true }) }
  if (/'/.test(dirs.work)) throw new Error('the work folder holds a quote')
  fs.writeFileSync(path.join(dirs.codex, 'config.toml'), [
    'model = "gpt-5.5"', 'model_provider = "rightpress"', 'check_for_update_on_startup = false',
    'approval_policy = "never"', 'sandbox_mode = "danger-full-access"', '',
    '[model_providers.rightpress]', 'name = "right press check"', `base_url = "http://127.0.0.1:${providerPort}/v1"`, 'env_key = "RIGHT_PRESS_KEY"',
    'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0', '',
    '[notice]', 'hide_full_access_warning = true', '',
    // The offer of a newer model is marked as seen: it can come up after the composer is ready, over the selection
    // under test (CI run 51337658876).
    '[notice.model_migrations]', '"gpt-5.5" = "gpt-6-sol"', '',
    `[projects.'${dirs.work}']`, 'trust_level = "trusted"', '',
  ].join('\n'))
  const keep = process.platform === 'win32'
    ? ['PATH', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'SystemDrive', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'OS', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME']
    : ['PATH', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE']
  const env: Record<string, string> = {}
  for (const k of keep) { const v = process.env[k]; if (v) env[k] = v }
  Object.assign(env, {
    HOME: dirs.home, USERPROFILE: dirs.home, APPDATA: dirs.appdata, LOCALAPPDATA: dirs.localappdata, CODEX_HOME: dirs.codex,
    TEMP: dirs.tmp, TMP: dirs.tmp, RIGHT_PRESS_KEY: 'right-press-placeholder-not-a-key', ...extraEnv, ...NO_GIT_ASK,
  })
  if (process.platform !== 'win32') Object.assign(env, { TMPDIR: dirs.tmp, TERM: 'xterm-256color', XDG_CONFIG_HOME: path.join(dirs.home, '.config') })
  const args = ['-c', 'features.daemon_auto_start=false']
  // On Windows the install's launcher script, run by this Node (node-pty
  // starts a program, not a .cmd); elsewhere the CLI's own entry.
  const file = process.platform === 'win32' ? process.execPath : BIN
  const argv = process.platform === 'win32' ? [path.join(path.dirname(BIN), 'node_modules', '@openai', 'codex', 'bin', 'codex.js'), ...args] : args

  const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true, scrollback: 0 })
  const writes: string[] = []
  term.parser.registerOscHandler(52, (data) => {
    if (isClipboardWrite(data)) writes.push(Buffer.from(data.slice(data.indexOf(';') + 1), 'base64').toString('utf8'))
    return false
  })
  let exited: number | null = null
  const child: IPty = startTerminal(spawnPty, file, argv, { name: 'xterm-256color', cols: COLS, rows: ROWS, cwd: dirs.work, env, ...ptyOptions() })
  term.onData((d) => { child.write(d) })
  child.onData((d) => { term.write(d) })
  child.onExit(({ exitCode }) => { exited = exitCode })

  const screen = async (): Promise<ScreenLine[]> => { await new Promise<void>((r) => term.write('', r)); return readXtermScreen(term) }
  const tui: Tui = {
    screen,
    press: async () => ({ rows: await screen(), writes: writes.length }),
    write: (d) => child.write(d),
    writes,
    mouseTracked: () => term.modes.mouseTrackingMode !== 'none',
    close: async () => {
      try { child.kill() } catch { /* ended */ }
      await sleep(500)
      try { term.dispose() } catch { /* gone */ }
      try { fs.rmSync(base, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ }
    },
  }

  // The screens Codex may show before its composer, as the conformance suite answers them.
  const answered = new Map<string, number>()
  const answer = (key: string, keys: string): boolean => {
    const n = answered.get(key) ?? 0
    if (n >= 3) return false
    answered.set(key, n + 1)
    child.write(keys)
    return true
  }
  const end = Date.now() + READY_MS
  let ready = false
  while (!ready && Date.now() < end && exited === null) {
    await sleep(400)
    const text = (await screen()).map((l) => l.text).join('\n')
    if (/Use existing model/i.test(text)) { if (answer('offer', /^\s*[›>❯]\s*\d[.)]\s*Use existing model/im.test(text) ? '\r' : '\u001b[B')) { await sleep(1200); continue } }
    if (/trust the contents|allow Codex to work in this folder|Do you trust|Trust this folder/i.test(text)) { if (answer('trust', '\r')) { await sleep(1200); continue } }
    if (/[Pp]ress [Ee]nter to continue/.test(text)) { if (answer('enter', '\r')) { await sleep(1200); continue } }
    // Codex draws its composer first and the footer a moment later, and the composer moves up for it, on every OS:
    // a word whose place was read before that can move while it is selected, and no selection shows (#1031).
    const atRest = (rows: ScreenLine[]): boolean => readCodexScreen(rows, null).screen === 'ready' && !codexComposerWithoutFooter(rows, null)
    const rows = await screen()
    if (atRest(rows) && readCodexScreen(rows, null).text === '') {
      await settled(tui, 1_000, 5_000)
      ready = atRest(await screen())
    }
  }
  const shown = (await screen()).map((l) => l.text).filter((t) => t.trim() !== '').slice(-14)
  if (!ready) await tui.close()
  expect(ready, `${howItStands(child)}: ${label}: Codex did not reach its composer: ${JSON.stringify(shown)}`).toBe(true)
  return tui
}

/** A left click where the word starts: whatever was selected is not any more. */
async function deselect(tui: Tui, col: number, row: number): Promise<void> {
  tui.write(mouse(0, col, row))
  tui.write(mouse(0, col, row, true))
  await until(async () => (hasHighlight(await tui.screen()) ? null : true), 10_000)
  await settled(tui)
}

/** Waits until `read` gives something, at most `ms`. */
async function until<T>(read: () => Promise<T | null>, ms: number): Promise<T | null> {
  const end = Date.now() + ms
  for (;;) {
    const v = await read()
    if (v !== null) return v
    if (Date.now() >= end) return null
    await sleep(50)
  }
}

/** Waits until the screen and the clipboard writes have been still for
 *  `stillMs`, at most `ms`: what the last input did has happened. */
async function settled(tui: Tui, stillMs = 1_000, ms = 10_000): Promise<void> {
  let last = ''
  let since = Date.now()
  await until(async () => {
    const now = JSON.stringify(await tui.press())
    if (now !== last) { last = now; since = Date.now(); return null }
    return Date.now() - since >= stillMs ? true : null
  }, ms)
}

/** Selects the word at `col`, `row` with the left button, and waits for what the release does. */
async function dragOverWord(tui: Tui, col: number, row: number): Promise<void> {
  tui.write(mouse(0, col, row))
  await sleep(100)
  tui.write(mouse(32, col + WORD.length, row))
  await sleep(100)
  tui.write(mouse(0, col + WORD.length, row, true))
  const lit = await until(async () => ((await tui.screen())[row]?.inverse?.includes(WORD.slice(0, 8)) ? true : null), 10_000)
  if (!lit) note(`the selection did not show at row ${row}, column ${col}; the rows: ${JSON.stringify((await tui.screen()).map((l, i) => `${i}: ${l.text}`).filter((l) => !/^\d+: *$/.test(l)))}`)
  expect(lit, 'the selection did not show in reverse video').toBe(true)
  // Codex copies on release by default here: let that finish first.
  await settled(tui)
}

/** Types the word, selects it with the left button, and waits for what the release does to settle. */
async function typeAndSelect(tui: Tui): Promise<{ col: number; row: number }> {
  expect(tui.mouseTracked(), 'Codex tracks the mouse').toBe(true)
  tui.write(WORD)
  const at = await until(async () => {
    const rows = await tui.screen()
    const row = rows.findIndex((l) => l.text.includes(WORD))
    return row < 0 ? null : { row, col: rows[row].text.indexOf(WORD) }
  }, 10_000)
  expect(at, 'the word did not show in the composer').not.toBeNull()
  await settled(tui, 500)
  // Rows can still move as the screen settles (a late startup row): the word's place is read again for the drag.
  const rows = await tui.screen()
  const row = rows.findIndex((l) => l.text.includes(WORD))
  expect(row, 'the word is still on screen once it has settled').toBeGreaterThanOrEqual(0)
  const col = rows[row].text.indexOf(WORD)
  await dragOverWord(tui, col, row)
  return { col, row }
}

/** A right press and release on the cell, then the first sign of a copy. */
async function rightPress(tui: Tui, col: number, row: number): Promise<{ before: PressScreen; signMs: number | null; after: PressScreen }> {
  const before = await tui.press()
  const started = Date.now()
  tui.write(mouse(2, col, row))
  tui.write(mouse(2, col, row, true))
  const seen = await until(async () => {
    const now = await tui.press()
    return pressCopied(before, now) ? { now, ms: Date.now() - started } : null
  }, SIGN_MS)
  return { before, signMs: seen ? seen.ms : null, after: seen ? seen.now : await tui.press() }
}

const draftOf = async (tui: Tui): Promise<string> => codexComposerDraft(await tui.screen(), null) ?? ''

/** The screen row of each numbered line of the conversation: a row that holds the number alone, as Codex's footer
 *  shows the thread's title too. */
const numbered = async (tui: Tui): Promise<Map<string, number>> =>
  new Map((await tui.screen()).flatMap((l, row) => { const m = /^\s*wheelrow(\d\d)\s*$/.exec(l.text); return m ? [[m[1], row] as [string, number]] : [] }))

/** Wheels up by `reports`, written as the app writes them (xterm's one, then the
 *  rest in one write), and gives how many rows the numbered lines moved down. */
async function wheelUp(tui: Tui, reports: number): Promise<number> {
  const before = await numbered(tui)
  const one = mouse(64, 10, 10)
  tui.write(one)
  if (reports > 1) tui.write(one.repeat(reports - 1))
  await settled(tui, 700)
  const after = await numbered(tui)
  const moved = [...before].flatMap(([line, row]) => (after.has(line) ? [after.get(line)! - row] : []))
  const shown = JSON.stringify((await tui.screen()).map((l) => l.text).filter((t) => t.trim() !== ''))
  expect(moved.length, `too few lines to compare: ${shown}`).toBeGreaterThan(5)
  expect(new Set(moved).size, `the lines did not move together (${moved.join()}): ${shown}`).toBe(1)
  return moved[0]
}

describe.skipIf(!LIVE)(`the real Codex ${VERSION}: a right press on its own selection (${process.platform})`, () => {
  beforeAll(async () => {
    await new Promise<void>((resolve, reject) => { provider.once('error', reject); provider.listen(0, '127.0.0.1', () => resolve()) })
    providerPort = (provider.address() as { port: number }).port
  })
  afterAll(() => { provider.closeAllConnections(); provider.close() })

  it('on this computer: the press copies, the app\'s rule sees it, and an empty press pastes only where Codex does', async () => {
    const tui = await startCodex('this computer', {})
    try {
      const { col, row } = await typeAndSelect(tui)
      const press = await rightPress(tui, col + 2, row)
      const how = press.after.writes > press.before.writes ? 'a clipboard write' : 'its highlight taken off'
      note(`this computer: sign of the copy ${press.signMs === null ? 'NOT SEEN' : `after ${press.signMs} ms (${how}); the app waits ${PROGRAM_COPY_WAIT_MS.here} ms`}`)
      expect(press.signMs, `no sign of the copy: ${JSON.stringify(press.after.rows.filter((r) => r.text.trim() !== '').slice(-10))}`).not.toBeNull()
      expect(press.signMs, 'the sign came within the time the app waits for it').toBeLessThanOrEqual(PROGRAM_COPY_WAIT_MS.here)

      // Nothing selected: what a press pastes. The copy put the word on this runner's clipboard.
      await deselect(tui, col, row)
      // The app leaves a press to a Codex that pastes only where nothing is drawn selected.
      expect(hasHighlight(await tui.screen()), 'nothing drawn in reverse video with nothing selected').toBe(false)
      const before = occurrences(await draftOf(tui), WORD)
      tui.write(mouse(2, col + 2, row))
      tui.write(mouse(2, col + 2, row, true))
      const pasted = await until(async () => (occurrences(await draftOf(tui), WORD) > before ? true : null), 5_000)
      note(`this computer: a press with nothing selected ${pasted ? 'pasted' : 'pasted nothing'}`)
      if (process.platform === 'win32') expect(pasted, 'Codex pastes on Windows').toBe(true)
      // macOS has the paste off by default; a Linux runner with no display has no clipboard to read.
      if (process.platform === 'darwin') expect(pasted, 'Codex does not paste on macOS').toBeNull()
    } finally {
      await tui.close()
    }
  }, CASE_MS)

  it('over SSH: the press writes the selection to the clipboard (OSC 52), and an empty press pastes nothing', async () => {
    const tui = await startCodex('over SSH', { SSH_CONNECTION: '192.0.2.1 50000 192.0.2.2 22', SSH_TTY: '/dev/pts/9' })
    try {
      const { col, row } = await typeAndSelect(tui)
      const press = await rightPress(tui, col + 2, row)
      note(`over SSH: sign of the copy ${press.signMs === null ? 'NOT SEEN' : `after ${press.signMs} ms; clipboard writes ${press.before.writes} to ${press.after.writes}`}`)
      expect(press.after.writes, 'no clipboard write on the press').toBeGreaterThan(press.before.writes)
      expect(press.signMs, 'the write came within the time the app waits for it').toBeLessThanOrEqual(PROGRAM_COPY_WAIT_MS.anotherMachine)
      const sent = (tui.writes[tui.writes.length - 1] ?? '').trim()
      expect(sent.length >= 8 && WORD.startsWith(sent), 'the write is the selection').toBe(true)

      // With nothing selected, a press pastes nothing over SSH.
      await deselect(tui, col, row)
      const draft = await draftOf(tui)
      const writes = tui.writes.length
      tui.write(mouse(2, col + 2, row))
      tui.write(mouse(2, col + 2, row, true))
      // Watched for: it fails as soon as anything is pasted or copied.
      const happened = await until(async () => ((await draftOf(tui)) !== draft || tui.writes.length !== writes ? true : null), 2_000)
      expect(happened, 'nothing was pasted and nothing copied').toBeNull()
    } finally {
      await tui.close()
    }
  }, CASE_MS)

  it('on another machine: with the variable the app sets there, the press writes the selection (OSC 52)', async () => {
    const tui = await startCodex('another machine', codexOverSshEnv(process.platform === 'win32'))
    try {
      const { col, row } = await typeAndSelect(tui)
      const press = await rightPress(tui, col + 2, row)
      note(`another machine: sign of the copy ${press.signMs === null ? 'NOT SEEN' : `after ${press.signMs} ms; clipboard writes ${press.before.writes} to ${press.after.writes}`}`)
      expect(press.after.writes, 'no clipboard write on the press').toBeGreaterThan(press.before.writes)
      const sent = (tui.writes[tui.writes.length - 1] ?? '').trim()
      expect(sent.length >= 8 && WORD.startsWith(sent), 'the write is the selection').toBe(true)
    } finally {
      await tui.close()
    }
  }, CASE_MS)

  it('the wheel: a notch moves the conversation as far as the terminal\'s own scroll, within one row', async () => {
    const tui = await startCodex('the wheel', {})
    try {
      expect(tui.mouseTracked(), 'Codex tracks the mouse').toBe(true)
      // Sixty numbered lines in one message (under the size Codex folds a paste at); the turn then fails at this test's
      // provider. The first line is long, ordinary words: it is what the thread is titled after.
      const lead = 'sixty numbered lines follow this one long line of ordinary words, which is what the thread takes its title from'
      tui.write([lead, ...Array.from({ length: 60 }, (_, i) => `wheelrow${String(i).padStart(2, '0')}`)].join('\n'))
      // On Windows Codex takes an Enter right behind fast typed text as a line break, and a slow runner's screen is still
      // while nothing is drawn yet: the last line is waited for in the composer first, then the still screen.
      const typed = await until(async () => ((await numbered(tui)).has('59') ? true : null), 20_000)
      expect(typed, `the typed lines did not show in the composer: ${JSON.stringify((await tui.screen()).map((l) => l.text).filter((t) => t.trim() !== ''))}`).not.toBeNull()
      await settled(tui, 1_500, 20_000)
      tui.write('\r')
      const sent = await until(async () => {
        const read = readCodexScreen(await tui.screen(), null)
        return read.screen === 'ready' && read.text === '' && (await numbered(tui)).has('59') ? true : null
      }, 30_000)
      expect(sent, `the message did not reach the conversation: ${JSON.stringify((await tui.screen()).map((l) => l.text).filter((t) => t.trim() !== ''))}`).not.toBeNull()
      await settled(tui, 1_500, 20_000)

      const perReport = await wheelUp(tui, 1)
      note(`the wheel: one report (all a notch was before) moved ${perReport} row(s)`)
      expect(perReport, 'the rows the package states').toBe(codexDescriptor.wheelScroll!.rowsPerReport)
      // A notch at the cell heights of a 12, a 14 and a 20 px font, counted by the app's own sum. The distance a
      // Claude Code tab moves at the same font is the terminal's own scroll: 50 px over the cell.
      for (const cellHeight of [14, 17, 24]) {
        const reports = createWheelSum()({ deltaX: 0, deltaY: -100, wheelDeltaY: 120, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false },
          codexDescriptor.wheelScroll!, { mode: 'vt200', version: VERSION, cellHeight, most: ROWS })!
        const moved = await wheelUp(tui, reports)
        note(`the wheel, cell ${cellHeight} px: a notch sends ${reports} report(s) and moved ${moved} row(s); the terminal's own scroll is ${(50 / cellHeight).toFixed(2)} rows`)
        expect(Math.abs(moved - 50 / cellHeight)).toBeLessThanOrEqual(1)
      }
      // Several notches' worth in one write: none is lost.
      const burst = await wheelUp(tui, 12)
      note(`the wheel: 12 reports in two writes moved ${burst} row(s)`)
      expect(burst).toBe(12)
    } finally {
      await tui.close()
    }
  }, CASE_MS)

  it('a selection in the conversation is copied by the press too', async () => {
    const tui = await startCodex('the conversation', {})
    try {
      expect(tui.mouseTracked(), 'Codex tracks the mouse').toBe(true)
      tui.write(WORD)
      await until(async () => ((await draftOf(tui)).includes(WORD) ? true : null), 10_000)
      // An Enter that follows typed text at once is read by Codex as part of a paste, a new line: wait for a still screen first.
      await settled(tui, 500)
      tui.write('\r')
      // Sent to this test's own provider, which answers with an error: the turn fails, and the message stands in the conversation over an empty composer.
      const at = await until(async () => {
        const rows = await tui.screen()
        const read = readCodexScreen(rows, null)
        if (read.screen !== 'ready' || read.text !== '') return null
        const row = rows.findIndex((l) => l.text.includes(WORD))
        return row < 0 ? null : { row, col: rows[row].text.indexOf(WORD) }
      }, 30_000)
      const shown = (await tui.screen()).map((l) => l.text).filter((t) => t.trim() !== '').slice(-14)
      expect(at, `the word did not show in the conversation: ${JSON.stringify(shown)}`).not.toBeNull()
      const { row, col } = at!
      await settled(tui)
      await dragOverWord(tui, col, row)
      const press = await rightPress(tui, col + 2, row)
      note(`the conversation: sign of the copy ${press.signMs === null ? 'NOT SEEN' : `after ${press.signMs} ms`}`)
      expect(press.signMs, `no sign of the copy: ${JSON.stringify(press.after.rows.filter((r) => r.text.trim() !== '').slice(-10))}`).not.toBeNull()
      expect(press.signMs, 'the sign came within the time the app waits for it').toBeLessThanOrEqual(PROGRAM_COPY_WAIT_MS.here)
    } finally {
      await tui.close()
    }
  }, CASE_MS)
})
