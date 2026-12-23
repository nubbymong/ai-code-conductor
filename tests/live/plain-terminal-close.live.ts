/**
 * Closing a plain terminal in which the user typed ssh, at its password prompt
 * (FLT43).
 *
 * node-pty's close runs on the main thread. This starts a terminal as the app
 * starts a Terminal only tab on Windows (Windows PowerShell on node-pty's
 * ConPTY, through spawnEndingConsoleHost), runs the system's ssh.exe in it
 * against the job's password-only sshd until it asks for the password, and
 * times kill() and the event loop's longest stop; then the same at a plain
 * prompt. Five tries each. 500 ms or more either way is red.
 *
 * It runs on the windows-x64 leg of remote-helper-e2e-windows. No password is
 * ever typed.
 *
 * From the environment: REMOTE_HELPER_HOSTS (the set-up's hosts file: host,
 * passwordPort, the standard account), REMOTE_HELPER_OUT (a folder for the
 * readings, optional).
 */
import { describe, it, expect, vi } from 'vitest'
import { execFileSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import * as pty from 'node-pty'

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '', getAppPath: () => '' } }))
vi.mock('../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

import { spawnEndingConsoleHost, _setConsoleHostEndPortsForTest } from '../../src/main/console-host-end'
import { localSessionShell } from '../../src/main/login-shell'
import { systemTool } from '../../src/main/windows-programs'

const TRIES = 5
const LIMIT_MS = 500

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const plain = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g, '')

interface Closed { kind: string; try: number; killMs: number; longestStopMs: number; exitMs: number | null; sshBefore: number; sshAfter: number }

/** How many ssh.exe processes run now. */
function sshRunning(): number {
  const listed = execFileSync(systemTool('tasklist.exe'), ['/FI', 'IMAGENAME eq ssh.exe', '/NH', '/FO', 'CSV'], { encoding: 'utf-8', windowsHide: true })
  return listed.split(/\r?\n/).filter((l) => l.toLowerCase().startsWith('"ssh.exe"')).length
}

/** kill() as a tab's close calls it, with the longest time the event loop did not turn around it. */
async function closeTimed(proc: pty.IPty): Promise<{ killMs: number; longestStopMs: number; exitMs: number | null }> {
  let exitedAt: number | null = null
  const exited = new Promise<void>((resolve) => proc.onExit(() => { exitedAt = performance.now(); resolve() }))
  let last = performance.now()
  let longest = 0
  const beat = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now }, 5)
  await sleep(250)
  longest = 0
  last = performance.now()
  const started = performance.now()
  proc.kill()
  const killMs = performance.now() - started
  await Promise.race([exited, sleep(15_000)])
  const exitMs = exitedAt === null ? null : exitedAt - started
  await sleep(1_000)
  clearInterval(beat)
  return { killMs: Math.round(killMs), longestStopMs: Math.round(longest), exitMs: exitMs === null ? null : Math.round(exitMs) }
}

describe('a plain terminal closed at ssh\'s password prompt', () => {
  it('kill() and the event loop\'s longest stop stay under 500 ms, at the password prompt and at a plain one', async () => {
    const hostsFile = process.env.REMOTE_HELPER_HOSTS
    if (!hostsFile) throw new Error('REMOTE_HELPER_HOSTS is not set: this check needs the Windows leg\'s hosts file')
    const hosts = JSON.parse(fs.readFileSync(hostsFile, 'utf8')) as { host: string; passwordPort: number; accounts: Array<{ role: string; user: string }> }
    const user = hosts.accounts.find((a) => a.role === 'standard')?.user
    if (!user || !hosts.passwordPort) throw new Error('the hosts file names no standard account or password port')
    _setConsoleHostEndPortsForTest({ helperPath: () => null, log: () => {} })

    const shell = localSessionShell(process.env, 'win32')
    const ssh = systemTool('OpenSSH\\ssh.exe')
    const line = `& '${ssh}' -p ${hosts.passwordPort} -o PreferredAuthentications=password -o PubkeyAuthentication=no -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL ${user}@${hosts.host}\r`

    const rows: Closed[] = []
    for (const kind of ['password prompt', 'plain prompt']) {
      for (let i = 1; i <= TRIES; i++) {
        // As the app spawns a Terminal only tab's shell (pty-manager.ts spawnPlainPty, session-helper/manager.ts spawnWithNodePty).
        const opts = { name: 'xterm-256color', cols: 120, rows: 30, cwd: os.homedir(), env: { ...process.env } as Record<string, string>, useConpty: true }
        const proc = spawnEndingConsoleHost(opts, () => pty.spawn(shell, [], opts))
        let screen = ''
        proc.onData((d) => { screen += d })
        const until = async (what: string, seen: () => boolean) => {
          const end = Date.now() + 60_000
          while (!seen()) {
            if (Date.now() > end) { proc.kill(); throw new Error(`no ${what} within 60 s; the screen ends ${JSON.stringify(plain(screen).slice(-300))}`) }
            await sleep(50)
          }
        }
        await until('PowerShell prompt', () => /PS [^\r\n]*>/.test(plain(screen)))
        if (kind === 'password prompt') {
          proc.write(line)
          await until('password prompt', () => /password:/i.test(plain(screen)))
        }
        await sleep(500)
        const sshBefore = sshRunning()
        const closed = await closeTimed(proc)
        const sshAfter = sshRunning()
        const row = { kind, try: i, ...closed, sshBefore, sshAfter }
        rows.push(row)
        console.log('READING', JSON.stringify(row))
      }
    }

    console.log('READING', `${os.release()} ${process.arch}; ${path.basename(shell)}`)
    const out = process.env.REMOTE_HELPER_OUT
    if (out) fs.writeFileSync(path.join(out, 'plain-terminal-close.json'), JSON.stringify({ system: os.release(), rows }, null, 2))
    expect(rows).toHaveLength(2 * TRIES)
    expect(rows.filter((r) => r.killMs >= LIMIT_MS || r.longestStopMs >= LIMIT_MS)).toEqual([])
  }, 600_000)
})
