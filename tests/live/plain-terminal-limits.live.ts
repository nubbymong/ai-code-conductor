/**
 * A plain terminal through the session helper against the usual way, on one
 * runner (2.1.3-beta.44: every terminal is to go through the helper, so what
 * the helper might do worse than node-pty alone is read first).
 *
 * The same program runs both ways: node-pty as the app starts a Terminal only
 * tab, and the manager's spawn with a built helper. Read: typing (a key to its
 * echo), a paste of 1 MiB as the app sends one (runChunkedWrite), 20,000 lines
 * at once, a full-screen editor, Ctrl+C in a build, a program that ends at
 * once, and what the programs the terminal started meet when it is closed or
 * its shell ends. It is red when output is lost, an exit code differs or a
 * program or shell is not left as the usual way leaves it; never for a time.
 * One difference is asserted as it stands: on Windows, a program still on the
 * console when the shell ends is ended with the console.
 *
 * Runs in CI only (job plain-terminal-limits), where the helper is built.
 * From the environment: AICC_HELPER_BIN (the built helper), LIMITS_OUT (a
 * folder for the readings).
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import * as pty from 'node-pty'

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '', getAppPath: () => '' } }))
vi.mock('../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

import { SessionHelperManager } from '../../src/main/session-helper/manager'
import type { HelperPty } from '../../src/main/session-helper/helper-pty'
import { runChunkedWrite, WRITE_CHUNK_DELAY, WRITE_CHUNK_SIZE } from '../../src/main/pty-chunked-write'

const IS_WIN = process.platform === 'win32'
const WAYS = ['usual', 'helper'] as const
type Way = (typeof WAYS)[number]
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const plain = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g, '')

let work = ''
let made: (() => void) | undefined
let manager: SessionHelperManager
const said: string[] = []
const readings: Array<{ item: string; way: Way; ms: number[]; note?: string }> = []

interface Term {
  proc: pty.IPty
  text: () => string
  /** When the terminal last wrote, on performance.now()'s clock. */
  lastAt: () => number
  heard: (f: (() => void) | null) => void
  exit: Promise<{ exitCode: number; signal?: number }>
  end: () => Promise<void>
}

function script(name: string, body: string): string {
  const file = path.join(work, name)
  fs.writeFileSync(file, body, 'utf8')
  return file
}

const opts = (): pty.IWindowsPtyForkOptions => {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (typeof v === 'string') env[k] = v
  env.TERM = 'xterm-256color'
  if (!IS_WIN) env.PS1 = '$ '
  return { name: 'xterm-256color', cols: 120, rows: 30, cwd: work, env, useConpty: true }
}

function open(way: Way, program: string, args: string[]): Term {
  const id = `lim${crypto.randomBytes(12).toString('hex')}`
  const proc = way === 'usual' ? pty.spawn(program, args, opts()) : manager.spawn({ sessionId: id, plain: true }, program, args, opts())
  let text = ''
  let lastAt = performance.now()
  let tell: (() => void) | null = null
  proc.onData((d) => { text += d; lastAt = performance.now(); tell?.() })
  const exit = new Promise<{ exitCode: number; signal?: number }>((r) => proc.onExit((e) => r(e)))
  let exited = false
  void exit.then(() => { exited = true })
  return {
    proc,
    text: () => text,
    lastAt: () => lastAt,
    heard: (f) => { tell = f },
    exit,
    end: async () => {
      if (!exited) proc.kill()
      await Promise.race([exit, sleep(10_000)])
      if (way === 'helper') await Promise.race([(proc as HelperPty).ended, sleep(10_000)])
    },
  }
}

/** Waits for `ok`, looked at each time the terminal writes (a short timer is 15 ms on Windows), and says what was read when it never comes. */
function until(t: Term, ok: () => boolean, what: string, ms = 60_000): Promise<void> {
  return new Promise((resolve, reject) => {
    if (ok()) return resolve()
    const timer = setTimeout(() => {
      t.heard(null)
      reject(new Error(`waited ${ms} ms for ${what}; the terminal had ${t.text().length} characters, ending ${JSON.stringify(t.text().slice(-300))}`))
    }, ms)
    t.heard(() => { if (ok()) { clearTimeout(timer); t.heard(null); resolve() } })
  })
}

/** Waits until the terminal has written nothing for `still` ms. */
async function settled(t: Term, still: number, what: string, ms = 30_000): Promise<void> {
  const end = performance.now() + ms
  while (performance.now() - t.lastAt() < still) {
    if (performance.now() > end) throw new Error(`the terminal never went still: ${what}`)
    await sleep(50)
  }
}

const has = (t: Term, marker: string, from = 0) => () => plain(t.text().slice(from)).includes(marker)

/** A terminal that really went through the helper is what is read as such. */
function assertWay(t: Term, way: Way): void {
  if (way === 'helper') expect((t.proc as HelperPty).throughHelper, `${way}: the terminal fell back to the usual way: ${said.slice(-5).join(' | ')}`).toBe(true)
}

beforeAll(async () => {
  const bin = process.env.AICC_HELPER_BIN
  if (!bin || !fs.existsSync(bin)) throw new Error('AICC_HELPER_BIN does not name the built helper')
  // Under /tmp on macOS and Linux: the helper's sockets are unix sockets, whose path is short.
  const scratch = fs.mkdtempSync(path.join(IS_WIN ? os.tmpdir() : '/tmp', 'lim-'))
  made = () => fs.rmSync(scratch, { recursive: true, force: true })
  work = fs.realpathSync(scratch)
  manager = new SessionHelperManager({ root: path.join(work, 'h'), bundled: path.resolve(bin), log: (m) => { said.push(m) }, conptySource: () => null })
  await manager.start({ atStartup: false })
  expect(manager.serviceState().state, said.join('\n')).toBe('ready')
}, 120_000)

afterAll(async () => {
  try { await manager?.shutdown() } catch { /* the runner goes */ }
  const rows = readings.map((r) => {
    const s = [...r.ms].sort((a, b) => a - b)
    const at = (q: number) => Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 10) / 10
    return { item: r.item, way: r.way, n: s.length, min: at(0), median: at(0.5), p90: at(0.9), max: Math.round(s[s.length - 1] * 10) / 10, note: r.note ?? '' }
  })
  const table = [
    `### A plain terminal, ${process.platform} ${process.arch} (${os.release()}), milliseconds`,
    '',
    '| item | way | n | min | median | p90 | max | note |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.item} | ${r.way} | ${r.n} | ${r.min} | ${r.median} | ${r.p90} | ${r.max} | ${r.note} |`),
    '',
  ].join('\n')
  console.log(table)
  const out = process.env.LIMITS_OUT
  if (out) {
    fs.mkdirSync(out, { recursive: true })
    fs.writeFileSync(path.join(out, 'plain-terminal-limits.json'), JSON.stringify({ platform: process.platform, arch: process.arch, release: os.release(), rows, readings }, null, 2))
    fs.writeFileSync(path.join(out, 'plain-terminal-limits.md'), table)
  }
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`)
  try { made?.() } catch { /* the runner goes */ }
}, 60_000)

describe('a plain terminal, the usual way and through the session helper', () => {
  it('typing: a key and its echo', async () => {
    const echo = script('echo.js', `process.stdin.setRawMode(true); let k = 0; process.stdout.write('READY\\r\\n');
process.stdin.on('data', (d) => { for (const c of d.toString()) { k++; process.stdout.write('@' + k + '@\\r\\n') } })`)
    for (const way of WAYS) {
      const t = open(way, process.execPath, [echo])
      await until(t, has(t, 'READY'), 'the program')
      assertWay(t, way)
      const ms: number[] = []
      for (let k = 1; k <= 100; k++) {
        const from = t.text().length
        const at = performance.now()
        t.proc.write('a')
        await until(t, has(t, `@${k}@`, from), `echo ${k}`)
        ms.push(performance.now() - at)
        await sleep(5)
      }
      readings.push({ item: 'typing', way, ms })
      await t.end()
    }
  }, 300_000)

  it('a paste of 1 MiB, sent in the app\'s own slices', async () => {
    const SIZE = 1024 * 1024
    const body = 'the quick brown fox jumps over the lazy dog 0123456789 '.repeat(Math.ceil(SIZE / 55)).slice(0, SIZE)
    const want = crypto.createHash('sha256').update(body).digest('hex').slice(0, 16)
    const count = script('paste.js', `const h = require('crypto').createHash('sha256'); let n = 0, over = false; process.stdin.setRawMode(true); process.stdout.write('READY\\r\\n');
process.stdin.on('data', (d) => { if (over) return; n += d.length; h.update(d); if (n >= ${SIZE}) { over = true; process.stdout.write('DONE ' + n + ' ' + h.digest('hex').slice(0, 16) + '\\r\\n'); setTimeout(() => process.exit(0), 200) } })`)
    for (const way of WAYS) {
      const ms: number[] = []
      for (let run = 0; run < 2; run++) {
        const t = open(way, process.execPath, [count])
        await until(t, has(t, 'READY'), 'the program')
        assertWay(t, way)
        const at = performance.now()
        await new Promise<void>((done) => runChunkedWrite(body, { write: (s) => t.proc.write(s), isAlive: () => true, chunkSize: WRITE_CHUNK_SIZE, delayMs: WRITE_CHUNK_DELAY, onDone: () => done() }))
        const sent = performance.now() - at
        await until(t, has(t, 'DONE '), 'the whole paste', 120_000)
        ms.push(performance.now() - at)
        expect(plain(t.text()), `${way}: the program read something else than was pasted`).toContain(`DONE ${SIZE} ${want}`)
        readings.push({ item: 'paste sent (the app\'s slices)', way, ms: [sent] })
        await t.end()
      }
      readings.push({ item: 'paste of 1 MiB until read', way, ms })
    }
  }, 600_000)

  it('20,000 lines at once', async () => {
    const lines = script('lines.js', `process.stdin.setRawMode(true); process.stdout.write('READY\\r\\n');
process.stdin.once('data', () => { let out = ''; for (let i = 1; i <= 20000; i++) out += 'L' + i + ' ' + 'x'.repeat(50) + '\\r\\n'; process.stdout.write(out + 'ENDOFLINES\\r\\n', () => setTimeout(() => process.exit(0), 500)) })`)
    for (const way of WAYS) {
      const ms: number[] = []
      const got: number[] = []
      for (let run = 0; run < 3; run++) {
        const t = open(way, process.execPath, [lines])
        await until(t, has(t, 'READY'), 'the program')
        assertWay(t, way)
        const at = performance.now()
        t.proc.write('g')
        await until(t, () => plain(t.text().slice(-4000)).includes('ENDOFLINES'), 'the last line', 120_000)
        ms.push(performance.now() - at)
        const seen = new Set<string>()
        for (const m of plain(t.text()).matchAll(/L(\d+) x/g)) seen.add(m[1])
        got.push(seen.size)
        // The console built into Windows redraws rather than passing bytes on, so a line can scroll by unsent there.
        // What the usual way loses is recorded: the question here is what the helper does worse.
        if (!IS_WIN && way === 'helper') expect(seen.size, `${way}: lines were lost`).toBe(20000)
        await t.end()
      }
      readings.push({ item: '20,000 lines', way, ms, note: `distinct lines seen ${got.join('/')}` })
    }
  }, 600_000)

  it('a full-screen editor: first screen, a resize, leaving it', async () => {
    const git = 'C:\\Program Files\\Git\\usr\\bin\\vim.exe'
    const vim = IS_WIN ? git : ['/usr/bin/vim', '/usr/local/bin/vim', '/bin/vim'].find((p) => fs.existsSync(p)) ?? '/usr/bin/vim'
    expect(fs.existsSync(vim), `no vim at ${vim}`).toBe(true)
    const file = script('edit.txt', ['EDITMARKER', ...Array.from({ length: 200 }, (_, i) => `line ${i}`)].join('\n'))
    for (const way of WAYS) {
      const first: number[] = []
      const redraw: number[] = []
      const leave: number[] = []
      for (let run = 0; run < 5; run++) {
        const at = performance.now()
        const t = open(way, vim, ['-u', 'NONE', '-i', 'NONE', '-n', file])
        await until(t, has(t, 'EDITMARKER'), 'the first screen')
        first.push(performance.now() - at)
        assertWay(t, way)
        await settled(t, 300, 'the editor after its first screen')
        const from = t.text().length
        const resized = performance.now()
        t.proc.resize(100, 28)
        await until(t, () => t.text().length > from, 'anything written after a resize')
        redraw.push(performance.now() - resized)
        await settled(t, 300, 'the editor after a resize')
        const left = performance.now()
        t.proc.write(':q!\r')
        const e = await Promise.race([t.exit, sleep(30_000).then(() => null)])
        expect(e, `${way}: the editor did not leave`).not.toBeNull()
        leave.push(performance.now() - left)
        expect(e!.exitCode, `${way}: the editor's exit code`).toBe(0)
        await t.end()
      }
      readings.push({ item: 'editor: first screen', way, ms: first })
      readings.push({ item: 'editor: redraw after a resize', way, ms: redraw })
      readings.push({ item: 'editor: leaving', way, ms: leave })
    }
  }, 600_000)

  it('Ctrl+C in a build: the build stops, the shell stays', async () => {
    const shell = IS_WIN ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : '/bin/bash'
    const shellArgs = IS_WIN ? ['-NoLogo', '-NoProfile'] : ['--norc', '--noprofile', '-i']
    const build = script('build.js', `if (process.argv[2] === 'worker') { let n = 0; setInterval(() => process.stdout.write('tick ' + (++n) + '\\r\\n'), 20) }
else require('child_process').spawn(process.execPath, [__filename, 'worker'], { stdio: 'inherit' })`)
    const run = IS_WIN ? `& '${process.execPath}' '${build}'` : `'${process.execPath}' '${build}'`
    const marker = IS_WIN ? `Write-Output ('AFT' + 'ERINT')` : `printf 'AFT%s\\n' ERINT`
    for (const way of WAYS) {
      const stopped: number[] = []
      const back: number[] = []
      for (let i = 0; i < 5; i++) {
        const t = open(way, shell, shellArgs)
        await until(t, has(t, IS_WIN ? '>' : '$'), 'the prompt')
        assertWay(t, way)
        await settled(t, 700, 'the shell at its prompt')
        t.proc.write(`${run}\r`)
        await until(t, has(t, 'tick 10'), 'the build')
        const at = performance.now()
        t.proc.write('\x03')
        await settled(t, 500, `${way}: the build did not stop`, 15_000)
        stopped.push(t.lastAt() - at)
        const from = t.text().length
        const asked = performance.now()
        t.proc.write(`${marker}\r`)
        await until(t, has(t, 'AFTERINT', from), 'the shell after Ctrl+C', 30_000)
        back.push(performance.now() - asked)
        await sleep(300)
        expect(plain(t.text().slice(from)), `${way}: the build still writes`).not.toContain('tick ')
        await t.end()
      }
      readings.push({ item: 'Ctrl+C: until the build is silent', way, ms: stopped })
      readings.push({ item: 'Ctrl+C: the next command answers', way, ms: back })
    }
  }, 600_000)

  it('programs a terminal started: what closing it, and its shell ending, do to them, as the usual way', async () => {
    const shell = IS_WIN ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : '/bin/bash'
    const shellArgs = IS_WIN ? ['-NoLogo', '-NoProfile'] : ['--norc', '--noprofile', '-i']
    // Windows: one with no console of this terminal's, as one with a window of its own. Elsewhere: one kept from a hangup (nohup).
    const leave = script('leave.js', `const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { detached: true, stdio: 'ignore' });
require('fs').writeFileSync(process.argv[2], String(c.pid)); c.unref()`)
    const wait = script('wait.js', 'setTimeout(() => {}, 60000)')
    const starts = {
      // One that left the terminal.
      'left running': (pidFile: string) => (IS_WIN ? `& '${process.execPath}' '${leave}' '${pidFile}'` : `nohup sleep 60 >/dev/null 2>&1 & echo $! > '${pidFile}'`),
      // One on the terminal: the same console, or a plain background job of the shell.
      'on the terminal': (pidFile: string) => (IS_WIN
        ? `(Start-Process -NoNewWindow -PassThru -FilePath '${process.execPath}' -ArgumentList '"${wait}"').Id | Set-Content -LiteralPath '${pidFile}'`
        : `sleep 60 >/dev/null 2>&1 & echo $! > '${pidFile}'`),
    }
    const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
    for (const kind of ['left running', 'on the terminal'] as const) {
      for (const how of ['closed', 'shell ended'] as const) {
        const after: Partial<Record<Way, boolean>> = {}
        for (const way of WAYS) {
          const pidFile = path.join(work, `${kind}-${how}-${way}.pid`.replace(/ /g, '-'))
          const t = open(way, shell, shellArgs)
          await until(t, has(t, IS_WIN ? '>' : '$'), 'the prompt')
          assertWay(t, way)
          await settled(t, 700, 'the shell at its prompt')
          t.proc.write(`${starts[kind](pidFile)}\r`)
          const end = performance.now() + 30_000
          while (!(fs.existsSync(pidFile) && /^\d+\s*$/.test(fs.readFileSync(pidFile, 'utf8'))) && performance.now() < end) await sleep(100)
          const pid = Number(fs.readFileSync(pidFile, 'utf8').trim())
          expect(alive(pid), `${way}: the program ${kind} never started`).toBe(true)
          await settled(t, 700, 'the shell after it')
          const at = performance.now()
          if (how === 'closed') await t.end()
          else {
            t.proc.write('exit\r')
            await Promise.race([t.exit, sleep(30_000)])
            await t.end()
          }
          // Longer than the helper's own grace after a hangup.
          await sleep(8_000)
          const lives = alive(pid)
          if (lives) { try { process.kill(pid, 'SIGKILL') } catch { /* gone */ } }
          after[way] = lives
          readings.push({ item: `${kind}, the terminal ${how}`, way, ms: [performance.now() - at], note: `still running afterwards: ${lives ? 'yes' : 'no'}` })
        }
        // On Windows a console lives only while something holds it open: once its shell has ended, the holder closes it and
        // exits, so what was still on it ends then, where the usual way leaves it until the app itself closes.
        // The main session accepted this difference on 25 Dec 2026.
        if (IS_WIN && kind === 'on the terminal' && how === 'shell ended') expect(after.helper, `${kind}, ${how}`).toBe(false)
        else expect(after.helper, `${kind}, ${how}: the usual way left it ${after.usual ? 'running' : 'ended'}`).toBe(after.usual)
      }
    }
  }, 600_000)

  it('a program beside one that is no shell, on the same terminal: as the usual way', async () => {
    const beside = script('beside.js', `const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' }); c.unref();
require('fs').writeFileSync(process.argv[2], String(c.pid)); process.stdin.setRawMode(true); process.stdout.write('READY\\r\\n');
process.stdin.on('data', () => process.exit(0))`)
    const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
    for (const how of ['closed', 'program ended'] as const) {
      const after: Partial<Record<Way, boolean>> = {}
      for (const way of WAYS) {
        const pidFile = path.join(work, `beside-${how}-${way}.pid`.replace(/ /g, '-'))
        const t = open(way, process.execPath, [beside, pidFile])
        await until(t, has(t, 'READY'), 'the program')
        assertWay(t, way)
        const pid = Number(fs.readFileSync(pidFile, 'utf8').trim())
        expect(alive(pid), `${way}: the program beside never started`).toBe(true)
        const at = performance.now()
        if (how === 'closed') await t.end()
        else {
          t.proc.write('x')
          await Promise.race([t.exit, sleep(30_000)])
          await t.end()
        }
        await sleep(8_000)
        const lives = alive(pid)
        if (lives) { try { process.kill(pid, 'SIGKILL') } catch { /* gone */ } }
        after[way] = lives
        readings.push({ item: `beside a program, the terminal ${how}`, way, ms: [performance.now() - at], note: `still running afterwards: ${lives ? 'yes' : 'no'}` })
      }
      expect(after.helper, `beside a program, ${how}: the usual way left it ${after.usual ? 'running' : 'ended'}`).toBe(after.usual)
    }
  }, 300_000)

  it('a program that ends at once: its output and its exit code', async () => {
    for (const way of WAYS) {
      const ms: number[] = []
      // The same time in parts, so a change in it says where: to the first bytes of any kind, to the program's own
      // output, and from that output to the exit (below zero where the output came after the exit).
      const firstBytes: number[] = []
      const toOutput: number[] = []
      const toExit: number[] = []
      let lost = 0
      for (let i = 0; i < 20; i++) {
        const at = performance.now()
        const t = open(way, process.execPath, ['-e', "process.stdout.write('BYE' + 'NOW'); process.exit(3)"])
        let firstAt = 0
        let outputAt = 0
        t.heard(() => {
          firstAt ||= performance.now()
          if (!outputAt && plain(t.text()).includes('BYENOW')) outputAt = performance.now()
        })
        const e = await Promise.race([t.exit, sleep(30_000).then(() => null)])
        expect(e, `${way}: run ${i}: no exit`).not.toBeNull()
        const endedAt = performance.now()
        ms.push(endedAt - at)
        // Output can follow the exit by a moment; what never comes is lost. The usual way's losses are recorded only.
        if (!plain(t.text()).includes('BYENOW')) await sleep(500)
        if (!plain(t.text()).includes('BYENOW')) lost++
        if (outputAt) {
          firstBytes.push(firstAt - at)
          toOutput.push(outputAt - at)
          toExit.push(endedAt - outputAt)
        }
        if (way === 'helper') expect(plain(t.text()), `${way}: run ${i}: the output was lost`).toContain('BYENOW')
        expect(e!.exitCode, `${way}: run ${i}: the exit code`).toBe(3)
        await t.end()
      }
      readings.push({ item: 'ends at once: start to exit', way, ms, note: `output lost in ${lost} of 20` })
      for (const [part, of] of [['start to first bytes', firstBytes], ['start to its output', toOutput], ['its output to exit', toExit]] as const) {
        if (of.length) readings.push({ item: `ends at once: ${part}`, way, ms: of })
      }
    }
  }, 600_000)
})
