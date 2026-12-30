/**
 * [host] The held sign-in of the end to end specs' Codex stand-in (`held` in tests/e2e/helpers/fake-codex.ts):
 * it waits for the words of an answer, and takes an API key sign-in only with the key the spec types.
 *
 * The written script runs as a child process of node, from a folder and with a Codex home of the test's own.
 * Nothing leaves the machine: it opens no connection.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { spawn, type ChildProcess } from 'child_process'
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { installFakeCodex, FAKE_CODEX_VERSION, HELD_SIGN_IN_KEY } from '../../e2e/helpers/fake-codex'

interface Stand { bin: string; home: string; child: ChildProcess; out: () => string; code: Promise<number | null> }
const stands: Stand[] = []

function start(args: string[]): Stand {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'fake-codex-sign-in-')))
  const bin = installFakeCodex(join(root, 'bin'), FAKE_CODEX_VERSION, { held: true })
  const home = join(root, 'codex-home')
  // Every folder a program could write to is this test's own; the two keys and NODE_OPTIONS the stand-in refuses are not handed on.
  const env = {
    ...process.env, CODEX_HOME: home, HOME: join(root, 'home'), USERPROFILE: join(root, 'home'), APPDATA: join(root, 'appdata'), LOCALAPPDATA: join(root, 'localappdata'),
    CCC_E2E_DATA_DIR: join(root, 'e2e-data'), OPENAI_API_KEY: undefined, CODEX_API_KEY: undefined, NODE_OPTIONS: undefined,
  }
  const child = spawn(process.execPath, [join(bin, 'fake-codex.js'), ...args], { cwd: root, env })
  let out = ''
  child.stdout?.on('data', (d) => { out += String(d) })
  child.stderr?.on('data', (d) => { out += String(d) })
  const stand: Stand = { bin, home, child, out: () => out, code: new Promise((done) => child.once('close', done)) }
  stands.push(stand)
  return stand
}

afterEach(async () => {
  // Each stand-in's folder is its current folder: wait for its end before removing it.
  for (const s of stands.splice(0)) {
    if (s.child.exitCode === null && s.child.signalCode === null) s.child.kill()
    await s.code
    rmSync(join(s.bin, '..'), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

const nap = (ms: number) => new Promise((done) => setTimeout(done, ms))
const answer = (s: Stand, word: string) => writeFileSync(join(s.bin, 'signin-answer'), word)

describe('the stand-in\'s held sign-in', () => {
  it('waits for the words: an answer file that is still empty is not a refusal', async () => {
    const s = start(['login'])
    // It reads the answer from the look that prints the address on.
    await expect.poll(s.out, { timeout: 15_000 }).toContain('sign-in?state=stand-in')
    answer(s, '')
    // Several of its looks, 200 ms apart.
    await nap(800)
    expect(s.child.exitCode, s.out()).toBeNull()
    answer(s, 'ok:sam')
    expect(await s.code, s.out()).toBe(0)
    expect(existsSync(join(s.home, 'auth.json'))).toBe(true)
  })

  it.each<[string, string[]]>([
    ['in a browser', ['login']],
    ['with a device code', ['login', '--device-auth']],
  ])('a sign-in %s is refused where the answer names no person', async (_what, argv) => {
    const s = start(argv)
    answer(s, 'ok')
    expect(await s.code, s.out()).toBe(1)
    expect(existsSync(join(s.home, 'auth.json'))).toBe(false)
  })

  it.each([
    ['another key', 'not the key at all\n', 1],
    ['no key', '', 1],
    ['the key the spec types', `${HELD_SIGN_IN_KEY}\n`, 0],
  ])('an API key sign-in given %s', async (_what, given, code) => {
    const s = start(['login', '--with-api-key'])
    s.child.stdin?.end(given)
    answer(s, 'ok')
    expect(await s.code, s.out()).toBe(code)
    expect(existsSync(join(s.home, 'auth.fake'))).toBe(code === 0)
  })
})
