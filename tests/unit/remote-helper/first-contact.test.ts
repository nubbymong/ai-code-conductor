/**
 * The first contact with a machine: the `probe` script, the one exec an Add or
 * a Check sends before it knows what the machine's ssh shell is.
 *
 * - Its text closes its own input before it does anything else. The text is
 *   itself read from that input (`sh -s`), so no program it starts can take
 *   what follows, nor wait on an input that ssh holds open.
 * - Its command is `/bin/sh -s` and the three values, which holds no character
 *   a Windows machine's cmd.exe reads as its own; the script is the first line
 *   of the exec's input. Every other script's command is as it was.
 * - In a container reached with the saved sudo password, the password's line
 *   comes first (the machine's own shell takes it) and the script's line after
 *   it: the other order would hand the password to the container's shell.
 */
import { describe, it, expect } from 'vitest'
import type { ChildProcess } from 'child_process'
import { FakeChild } from './fake-ssh'
import { openScriptStream, runScript, type SshRunner, type SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import { SUDO_STDIN_HEAD, type ScriptContainer } from '../../../src/main/remote-helper/host-scripts'
import { scriptText } from '../../../src/main/remote-helper/scripts'

const N = '00112233445566778899aabbccddeeff'
const D = '0123456789abcdef0123456789abcdef'
const I = 'fedcba9876543210fedcba9876543210'
const ID = 'ab'.repeat(32)
const PASSWORD = 'correct horse battery'
const TARGET: SshTarget = { host: 'render.lan', port: 22, user: 'dev' }
const BOX: ScriptContainer = { engine: 'docker', id: ID, sudo: 'stdin', sudoLine: () => Buffer.from(`${PASSWORD}\n`) }
const LINE = `${scriptText('probe')}\n`

interface Exec { args: string[]; env: Record<string, string> | undefined; input: Buffer[]; ended: boolean }
/** An ssh that starts nothing: it keeps each exec's arguments, environment and
 *  the bytes written on its input, and ends with `code` and `stderr` once the
 *  input is closed; `onWrite`, at its first bytes (a long exec keeps the input open). */
function capture(code = 0, stderr = '', onWrite = false) {
  const execs: Exec[] = []
  const runner = {
    sshPath: () => 'ssh',
    env: () => ({ PATH: 'C:\\Windows' }),
    version: async () => [9, 5] as [number, number],
    spawn: (_file: string, args: readonly string[], opts?: { env?: Record<string, string> }) => {
      const child = new FakeChild(50000 + execs.length)
      const exec: Exec = { args: [...args], env: opts?.env, input: [], ended: false }
      execs.push(exec)
      child.stdin.on('data', (b: Buffer) => { exec.input.push(b); if (onWrite) setImmediate(() => child.finish(code)) })
      child.stdin.on('finish', () => { exec.ended = true; if (stderr) child.stderr.write(stderr); child.finish(code) })
      return child as unknown as ChildProcess
    },
  } as unknown as SshRunner
  return { runner, execs }
}
const commandOf = (e: Exec): string => e.args[e.args.length - 1]
const inputOf = (e: Exec): string => Buffer.concat(e.input).toString('utf8')

describe('the first-contact script', () => {
  it('closes its own input before anything else, so no program it starts reads or waits on the input its text came on', () => {
    expect(scriptText('probe').startsWith('exec </dev/null; ')).toBe(true)
  })

  it('is asked with a command that holds no character cmd.exe reads as its own, its text the one line on the input', async () => {
    const ssh = capture()
    await runScript(ssh.runner, TARGET, 'probe', [N, D, I], {})
    expect(commandOf(ssh.execs[0])).toBe(`/bin/sh -s ${N} ${D} ${I}`)
    expect(commandOf(ssh.execs[0])).not.toMatch(/[&|<>()^%"']/)
    expect(inputOf(ssh.execs[0])).toBe(LINE)
    expect(LINE).toMatch(/^[\x20-\x7e]+\n$/)
    expect(ssh.execs[0].ended).toBe(true)
  })
})

describe('the first contact with a container reached with the saved sudo password', () => {
  const host = { flavour: 'posix' as const, container: BOX }

  it('the password\'s line first, then the script\'s line, and nothing else', async () => {
    const ssh = capture()
    await runScript(ssh.runner, TARGET, 'probe', [N, D, I], { host })
    expect(inputOf(ssh.execs[0])).toBe(`${PASSWORD}\n${LINE}`)
    expect(commandOf(ssh.execs[0])).toBe(`${SUDO_STDIN_HEAD}docker exec -i ${ID} /bin/sh -s ${N} ${D} ${I}`)
  })

  it('the same order on a long exec', async () => {
    // The exec ends once its input is written, with no hash line, so the open fails: nothing waits on a clock.
    const ssh = capture(255, '', true)
    await expect(openScriptStream(ssh.runner, TARGET, 'probe', [N, D, I], N, 60_000, host)).rejects.toThrow('ssh could not connect to it')
    expect(inputOf(ssh.execs[0])).toBe(`${PASSWORD}\n${LINE}`)
  })

  it('the password is on no command line and in no environment', async () => {
    const ssh = capture()
    await runScript(ssh.runner, TARGET, 'probe', [N, D, I], { host })
    expect(ssh.execs[0].args.join(' ')).not.toContain(PASSWORD)
    expect(JSON.stringify(ssh.execs[0].env ?? {})).not.toContain(PASSWORD)
  })

  it('the password is in no answer of an exec that failed, and in no error of one that did not start', async () => {
    const failed = capture(255, 'ssh: connect to host render.lan port 22: Connection refused\r\n')
    const r = await runScript(failed.runner, TARGET, 'probe', [N, D, I], { host })
    expect(r.code).toBe(255)
    expect(JSON.stringify(r)).not.toContain(PASSWORD)
    const unstarted = { ...capture().runner, spawn: () => { throw new Error('spawn ssh ENOENT') } } as unknown as SshRunner
    const none = await runScript(unstarted, TARGET, 'probe', [N, D, I], { host })
    expect(none.notStarted).toBe(true)
    expect(JSON.stringify(none)).not.toContain(PASSWORD)
  })
})
