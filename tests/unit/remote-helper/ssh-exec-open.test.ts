/**
 * An exec that answers and stays open (planning #489; ssh-exec.ts runScript
 * `openWhen`, the anchored hold's exec, scripts.ts `anchor`):
 *
 * - its result comes once what it printed reads as its answer, with the exec
 *   still running (`open`, `code` null), and its standard input stays open;
 * - what it prints after is not kept, its time limit no longer applies, and
 *   `open.ended` settles with how it ended;
 * - `open.close()` ends its standard input, and ends ssh on this computer
 *   only when it has not exited OPEN_EXEC_CLOSE_MS later;
 * - an exec that ends before it answers is answered as any other;
 * - a password sign-in's lease ends once, when it answers (it signed in), not
 *   a tab's life later when the exec ends;
 * - with no `openWhen`, standard input closes at once, as before.
 *
 * Mutants this must catch: the result held until the exec ends; standard
 * input ended at once with `openWhen`; the time limit left armed; a close that
 * never ends ssh; the lease ended at the exec's end (or twice).
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import type { ChildProcess } from 'child_process'
import { OPEN_EXEC_CLOSE_MS, markedLines, runScript, type SshRunner, type SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import { ANCHOR_HELD } from '../../../src/main/remote-helper/scripts'
import type { SignInAnswer, SshSignIn } from '../../../src/main/remote-helper/askpass'
import { FakeChild, FakeSsh } from './fake-ssh'

const T: SshTarget = { host: 'rocky.lan', port: 2222, user: 'dev' }
const N = '0'.repeat(32)
const D = '1'.repeat(32)
const I = '2'.repeat(32)
const SHA = 'a'.repeat(64)
const FOLDER = `0.1.0-${SHA.slice(0, 12)}`
const SID = `rm${'3'.repeat(30)}`
const VALUES = [N, D, I, FOLDER, SHA, SID, 'tab-1']
const ANSWERED = `AICC-HASH ${N} ok ${SHA}\n{"v":1}\nAICC-RESULT ${N} ${ANCHOR_HELD}\n`
const openWhen = (out: string) => markedLines(out, 'AICC-RESULT', N).includes(ANCHOR_HELD)

/** A runner whose one child the test drives by hand. */
function handRunner(child: FakeChild, signIn?: SshSignIn): SshRunner & { signIn?: SshSignIn } {
  return {
    sshPath: () => 'ssh',
    version: async () => [9, 5],
    env: () => ({}),
    spawn: (() => child as unknown as ChildProcess) as SshRunner['spawn'],
    ...(signIn ? { signIn } : {}),
  }
}

/** A password sign-in whose every lease end is counted. */
function counted(): SshSignIn & { ends: Array<{ code: number | null; stderr: string }> } {
  const ends: Array<{ code: number | null; stderr: string }> = []
  return {
    ends,
    problem: () => null,
    lease: async (): Promise<SignInAnswer> => ({ env: { AICC_ASKPASS_TOKEN: 'f'.repeat(64) }, end: (r) => { ends.push(r); return null } }),
    retry: () => {},
    close: async () => {},
  }
}

afterEach(() => { vi.useRealTimers() })

describe('an exec that answers and stays open (openWhen)', () => {
  it('answers once it printed its answer, still running, with its standard input open; what it prints after is not kept; its end is told on `ended`', async () => {
    const ssh = new FakeSsh({ answer: () => ({ stdout: ANSWERED }) })
    const r = await runScript(ssh, T, 'anchor', VALUES, { openWhen })
    const child = ssh.children[0]
    expect(r.code).toBeNull()
    expect(r.open).toBeDefined()
    expect(r.stdout).toBe(ANSWERED)
    expect(r.open!.pid).toBe(child.pid)
    expect(child.stdin.writableEnded).toBe(false)
    expect(child.exitCode).toBeNull()
    child.stdout.write('printed after its answer\n')
    let ended = false
    void r.open!.ended.then(() => { ended = true })
    await new Promise((res) => setTimeout(res, 20))
    expect(ended).toBe(false)
    r.open!.close()
    const end = await r.open!.ended
    expect(end).toMatchObject({ code: 0, stdout: '', timedOut: false })
    expect(child.killed).toBe(false)
  })

  it('its time limit ends at its answer', async () => {
    const ssh = new FakeSsh({ answer: () => ({ stdout: ANSWERED }) })
    const r = await runScript(ssh, T, 'anchor', VALUES, { openWhen, timeoutMs: 30 })
    await new Promise((res) => setTimeout(res, 120))
    expect(ssh.children[0].killed).toBe(false)
    expect(ssh.children[0].exitCode).toBeNull()
    r.open!.close()
    await r.open!.ended
  })

  it('a close ends ssh on this computer only once OPEN_EXEC_CLOSE_MS passed with it still running', async () => {
    const child = new FakeChild(4242)
    const p = runScript(handRunner(child), T, 'anchor', VALUES, { openWhen })
    await vi.waitFor(() => expect(child.listenerCount('close')).toBeGreaterThan(0))
    child.stdout.write(ANSWERED)
    const r = await p
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    r.open!.close()
    expect(child.stdin.writableEnded).toBe(true)
    vi.advanceTimersByTime(OPEN_EXEC_CLOSE_MS - 1)
    expect(child.killed).toBe(false)
    vi.advanceTimersByTime(1)
    expect(child.killed).toBe(true)
    vi.useRealTimers()
    expect(await r.open!.ended).toMatchObject({ code: null, signal: 'SIGTERM' })
  })

  it('a close of one that exits by itself in time never ends it', async () => {
    const child = new FakeChild(4243)
    const p = runScript(handRunner(child), T, 'anchor', VALUES, { openWhen })
    await vi.waitFor(() => expect(child.listenerCount('close')).toBeGreaterThan(0))
    child.stdout.write(ANSWERED)
    const r = await p
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    r.open!.close()
    child.finish(0)
    vi.advanceTimersByTime(OPEN_EXEC_CLOSE_MS * 2)
    expect(child.killed).toBe(false)
    vi.useRealTimers()
    expect(await r.open!.ended).toMatchObject({ code: 0 })
  })

  it('one that ends before it answers is answered as any other, with no `open`', async () => {
    const ssh = new FakeSsh({ answer: () => ({ stdout: `AICC-HASH ${N} ok ${SHA}\n`, code: 1, stderr: 'no room' }) })
    const r = await runScript(ssh, T, 'anchor', VALUES, { openWhen })
    expect(r).toMatchObject({ code: 1, stderr: 'no room', stdout: `AICC-HASH ${N} ok ${SHA}\n` })
    expect(r.open).toBeUndefined()
  })

  it('a password sign-in\'s lease ends when it answers, once, not at the exec\'s end', async () => {
    const signIn = counted()
    const child = new FakeChild(4244)
    const p = runScript(handRunner(child, signIn), T, 'anchor', VALUES, { openWhen })
    await vi.waitFor(() => expect(child.listenerCount('close')).toBeGreaterThan(0))
    expect(signIn.ends).toEqual([])
    child.stdout.write(ANSWERED)
    const r = await p
    expect(signIn.ends).toEqual([{ code: 0, stderr: '' }])
    r.open!.close()
    child.finish(0)
    await r.open!.ended
    expect(signIn.ends).toHaveLength(1)
  })

  it('with no openWhen, standard input closes at once and the result waits for the end, as before', async () => {
    const child = new FakeChild(4245)
    const p = runScript(handRunner(child), T, 'anchor', VALUES)
    await vi.waitFor(() => expect(child.stdin.writableEnded).toBe(true))
    child.stdout.write(ANSWERED)
    let settled = false
    void p.then(() => { settled = true })
    await new Promise((res) => setTimeout(res, 20))
    expect(settled).toBe(false)
    child.finish(0)
    const r = await p
    expect(r).toMatchObject({ code: 0, stdout: ANSWERED })
    expect(r.open).toBeUndefined()
  })
})
