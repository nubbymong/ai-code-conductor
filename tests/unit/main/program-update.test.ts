/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4 and D5): the
 * install step on this computer (src/main/program-update.ts).
 *
 * - The provider's argv runs as it is: argv[0] the program, every other
 *   element one whole argument, no shell.
 * - A Windows command file runs through cmd.exe only when every element is
 *   a plain token; anything cmd.exe would read as its own is refused, and
 *   nothing starts.
 * - How it ended is said in the machine's own words: Permission denied,
 *   Timed out, Not found, or its last line; a clean exit is ok.
 *
 * Nothing is started: the run is a fake.
 *
 * Mutants this must catch: a shell; a cmd line built from a token with `&`,
 * `|`, `%`, `^`, a quote or a space; a refused argv that still runs; a
 * non-zero exit read as ok; a time-out read as a plain failure.
 */
import { describe, it, expect, vi } from 'vitest'
import { localUpdateCommand, runLocalUpdate, LOCAL_UPDATE_TIMEOUT_MS, type LocalRun } from '../../../src/main/program-update'

describe('localUpdateCommand', () => {
  it('runs the argv as it is on macOS and Linux (no shell)', () => {
    expect(localUpdateCommand(['/opt/node/bin/npm', 'install', '-g', 'pkg@1.2.3'], 'linux')).toEqual({ file: '/opt/node/bin/npm', args: ['install', '-g', 'pkg@1.2.3'] })
    expect(localUpdateCommand(['/usr/local/bin/brew', 'upgrade', '--cask', 'x'], 'darwin')).toEqual({ file: '/usr/local/bin/brew', args: ['upgrade', '--cask', 'x'] })
  })

  it('an .exe on Windows runs as it is too', () => {
    expect(localUpdateCommand(['C:\\Tools\\up.exe', 'update'], 'win32')).toEqual({ file: 'C:\\Tools\\up.exe', args: ['update'] })
  })

  it('a command file on Windows runs through cmd.exe as one quoted line of plain tokens', () => {
    const cmd = localUpdateCommand(['npm.cmd', 'install', '-g', '@scope/pkg@1.2.3'], 'win32', { SystemRoot: 'C:\\Windows' })
    expect(cmd).toEqual({ file: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/s', '/c', '"npm.cmd install -g @scope/pkg@1.2.3"'], verbatim: true })
  })

  it('a command file whose argv holds anything cmd.exe reads is refused', () => {
    for (const bad of ['1.2.3&calc', 'a|b', '%PATH%', 'a^b', 'a"b', 'a b', '!x!', 'a<b', 'a>b', '(x)']) {
      expect(localUpdateCommand(['npm.cmd', 'install', bad], 'win32'), bad).toEqual({ refused: 'Not allowed' })
    }
  })

  it('a hostile SystemRoot is not used for cmd.exe', () => {
    const cmd = localUpdateCommand(['npm.cmd', 'i'], 'win32', { SystemRoot: 'C:\\evil" & calc' }) as { file: string }
    expect(cmd.file).toBe('C:\\Windows\\System32\\cmd.exe')
  })

  it('an empty argv, or an element with a NUL or a line break, is refused', () => {
    expect(localUpdateCommand([], 'linux')).toEqual({ refused: 'Not allowed' })
    expect(localUpdateCommand(['/bin/x', 'a\nb'], 'linux')).toEqual({ refused: 'Not allowed' })
    expect(localUpdateCommand(['/bin/x', ''], 'linux')).toEqual({ refused: 'Not allowed' })
  })
})

describe('runLocalUpdate', () => {
  const ok: LocalRun = async () => ({ code: 0, stdout: 'added 1 package', stderr: '', timedOut: false })

  it('a clean exit is ok; the argv reaches the run unchanged, bounded', async () => {
    const run = vi.fn(ok)
    expect(await runLocalUpdate(['/opt/bin/npm', 'install', '-g', 'pkg@1.2.3'], 'linux', run)).toEqual({ ok: true })
    expect(run).toHaveBeenCalledWith({ file: '/opt/bin/npm', args: ['install', '-g', 'pkg@1.2.3'] }, LOCAL_UPDATE_TIMEOUT_MS)
  })

  it('a refusal starts nothing', async () => {
    const run = vi.fn(ok)
    const r = await runLocalUpdate(['npm.cmd', 'install', '1.2.3&calc'], 'win32', run)
    expect(r).toEqual({ ok: false, reason: 'Not allowed', line: 'Not allowed' })
    expect(run).not.toHaveBeenCalled()
  })

  it('a failure says the machine\'s reason, and keeps its last line', async () => {
    const r = await runLocalUpdate(['/opt/bin/npm', 'i'], 'linux', async () => ({ code: 243, stdout: '', stderr: 'npm error code EACCES\nnpm error path /usr/lib/node_modules', timedOut: false }))
    expect(r).toEqual({ ok: false, reason: 'Permission denied', line: 'npm error path /usr/lib/node_modules' })
  })

  it('a time-out says Timed out; a program that did not start says Not found', async () => {
    expect(await runLocalUpdate(['/opt/bin/npm', 'i'], 'linux', async () => ({ code: null, stdout: '', stderr: '', timedOut: true }))).toEqual({ ok: false, reason: 'Timed out', line: 'Timed out' })
    const gone = await runLocalUpdate(['/gone/npm', 'i'], 'linux', async () => ({ code: null, stdout: '', stderr: '', timedOut: false, error: 'ENOENT: spawn /gone/npm ENOENT' }))
    expect(gone.ok).toBe(false)
    expect(gone.ok ? '' : gone.reason).toBe('Not found')
  })

  it('a run that throws says No answer', async () => {
    const r = await runLocalUpdate(['/opt/bin/npm', 'i'], 'linux', async () => { throw new Error('boom') })
    expect(r).toEqual({ ok: false, reason: 'No answer', line: 'boom' })
  })
})
