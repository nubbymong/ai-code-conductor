// HOST QUARANTINE: starts real processes (a stand-in program of its own, and one that program starts). [CI] [VM] only -- never run on the owner's machine.
//
// A question answered in place, with a real program at the end of it: Claude
// Code's review operations and the app's own runner, on a stand-in of the
// test's own that writes down what it was given. It holds that the text goes on
// standard input, that the run stands in an empty folder of its own, and that
// Cancel and the time limit end everything the program started.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))

import { createAskAnswers } from '../../../src/main/ask-conductor/answer'
import { createClaudeReviewOperations } from '../../../src/main/providers/claude'
import { cliCommandLine, codexShellEnv, runCodexCli, defaultCodexRunDeps, flushPendingCodexKills } from '../../../src/main/providers/codex'
import { askMaterial } from '../../../src/shared/ask-material'
import { askToStop, stopWhen } from '../../helpers/started-processes'

const QUESTION = 'How do I start another session?'
const WIN = process.platform === 'win32'

const STAND_IN = `
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => { input += d })
process.stdin.on('end', () => {
  const at = (name) => path.join(__dirname, name)
  fs.writeFileSync(at('seen.json'), JSON.stringify({ argv: process.argv.slice(2), stdin: input, cwd: process.cwd(), files: fs.readdirSync(process.cwd()), pid: process.pid }))
  if (fs.readFileSync(at('mode.txt'), 'utf8').trim() === 'answer') {
    process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'STAND-IN ANSWER' }) + '\\n')
    return
  }
  // Both wait on until the run is ended. Each also ends by itself: when the test
  // makes the stop file, and after two minutes whatever happens.
  const stop = at('stop')
  const child = spawn(process.execPath, ['-e', ${JSON.stringify(`${stopWhen(1)}; setTimeout(() => process.exit(0), 120000)`)}, stop], { stdio: 'ignore' })
  fs.writeFileSync(at('child.pid'), String(child.pid))
  setInterval(() => { if (fs.existsSync(stop)) process.exit(0) }, 100)
  setTimeout(() => process.exit(0), 120000)
})
`

let dir: string
let tmp: string
let executable: string
const started: number[] = []

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-stand-in-'))
  tmp = path.join(dir, 'runs')
  fs.mkdirSync(tmp)
  const script = path.join(dir, 'stand-in.cjs')
  fs.writeFileSync(script, STAND_IN)
  executable = path.join(dir, WIN ? 'stand-in.cmd' : 'stand-in')
  fs.writeFileSync(executable, WIN ? `@"${process.execPath}" "${script}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o755 })
})
beforeEach(() => { for (const name of ['seen.json', 'child.pid', 'stop']) fs.rmSync(path.join(dir, name), { force: true }) })
afterAll(async () => {
  // Nothing is ended by number (a freed pid may be another program's by now): each is asked through its stop file.
  const stopFile = path.join(dir, 'stop')
  for (const pid of started.filter(alive)) await askToStop({ pid, stopFile, image: path.basename(process.execPath) })
  await flushPendingCodexKills()
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}, 30_000)

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
const seen = () => JSON.parse(fs.readFileSync(path.join(dir, 'seen.json'), 'utf8')) as { argv: string[]; stdin: string; cwd: string; files: string[]; pid: number }
const env = () => Object.fromEntries((['PATH', 'Path', 'SystemRoot', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP'] as const).flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : [])))

function setup(mode: 'answer' | 'hold', timeoutMs?: number) {
  fs.writeFileSync(path.join(dir, 'mode.txt'), mode)
  const release = vi.fn()
  const review = createClaudeReviewOperations({
    platform: process.platform,
    profileOf: async () => 'profile-abc123-0a1b2c',
    holdProfile: async () => () => {},
    recordPreflight: () => {},
    transportEnv: async () => ({}),
    commandLine: (e, a, p, s) => cliCommandLine(e, a, p, s, 'Claude Code'),
    shellEnv: codexShellEnv,
    run: (cmd, opts) => runCodexCli(cmd, opts, defaultCodexRunDeps()),
  })
  const ask = createAskAnswers({
    assistant: () => 'claude',
    assistantsOn: () => ['Claude Code'],
    review: () => review,
    accounts: () => ({ prepareLaunch: async () => ({ ok: true, lease: { release }, binding: { authRealmId: 'realm-1' }, executable, env: env() }) as never }),
    version: '9.8.7',
    system: 'Test',
    tmp,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  })
  return { ask, release }
}

/** The program and the one it started, once both have said so. */
async function running(): Promise<number[]> {
  await vi.waitFor(() => expect(fs.existsSync(path.join(dir, 'child.pid'))).toBe(true), { timeout: 30_000, interval: 100 })
  const pids = [seen().pid, Number(fs.readFileSync(path.join(dir, 'child.pid'), 'utf8'))]
  started.push(...pids)
  return pids
}

describe('a question answered in place, through a real program', () => {
  it('gives the text on standard input, in an empty folder of its own, and takes the answer back', async () => {
    const h = setup('answer')
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: true, answer: 'STAND-IN ANSWER' })
    const got = seen()
    expect(got.stdin).toContain(askMaterial(QUESTION)!.slice(0, 500))
    expect(got.stdin).toContain(QUESTION)
    expect(got.argv.join(' ')).not.toContain('another session')
    expect(got.argv).toContain('--no-session-persistence')
    expect(got.files).toEqual([])
    expect(path.basename(got.cwd).startsWith('ccc-ask-')).toBe(true)
    await vi.waitFor(() => expect(fs.readdirSync(tmp)).toEqual([]), { timeout: 10_000 })
    expect(h.release).toHaveBeenCalledTimes(1)
  }, 60_000)

  it('Cancel ends the program and what it started, and then gives the launch back', async () => {
    const h = setup('hold')
    const out = h.ask.answer(QUESTION)
    const pids = await running()
    h.ask.cancel()
    expect(await out).toEqual({ ok: false, reason: 'cancelled' })
    await vi.waitFor(() => expect(pids.filter(alive)).toEqual([]), { timeout: 30_000, interval: 200 })
    await vi.waitFor(() => expect(h.release).toHaveBeenCalledTimes(1), { timeout: 30_000 })
    await vi.waitFor(() => expect(fs.readdirSync(tmp)).toEqual([]), { timeout: 30_000 })
  }, 90_000)

  it('a run past its time ends the same way and says no answer came', async () => {
    const h = setup('hold', 8_000)
    const out = h.ask.answer(QUESTION)
    const pids = await running()
    expect(await out).toEqual({ ok: false, reason: 'no-answer' })
    await vi.waitFor(() => expect(pids.filter(alive)).toEqual([]), { timeout: 30_000, interval: 200 })
    await vi.waitFor(() => expect(h.release).toHaveBeenCalledTimes(1), { timeout: 30_000 })
  }, 90_000)
})
