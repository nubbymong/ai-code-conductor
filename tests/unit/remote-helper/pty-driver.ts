// HOST QUARANTINE: starts python3 on a pseudo-terminal, which starts the real login shells a launch names (helper of the real-shell rows). [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * 2.1.3-beta.39 (lane LEG39, PR 2, review fix): a launch run on a PSEUDO-TERMINAL, for the rows that press Ctrl-C. The helper's holder
 * starts every tab on a pty, so a row that runs the launch on one runs it as a tab does, and what a Ctrl-C does there is what a tab
 * shows: a row that signals a process group over pipes shows another thing. Python's `pty` module is the driver (the runners have python3;
 * node-pty is the app's own build and is not loaded in a unit test): it forks the launch onto a pty, sends the bytes of each step
 * once its needle has shown in the output, and prints one JSON object with the exit code or signal and everything the terminal showed.
 *
 * Imported by the host-quarantine real-shell files only (CI), never run on an owner's machine.
 */
import { spawn, spawnSync } from 'child_process'
import * as fs from 'fs'

/** The absolute path of a program by name, or '' where this system has none. */
export function programPath(name: string): string {
  if (process.platform === 'win32' || !fs.existsSync('/bin/sh')) return ''
  const r = spawnSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8', timeout: 10_000 })
  const p = r.status === 0 ? r.stdout.trim() : ''
  return p.startsWith('/') ? p : ''
}

/** python3's path, or '' where there is none (the rows that need a terminal are then not registered). */
export const PYTHON = programPath('python3')

/** One thing typed at the terminal: `send`, `after` seconds once `needle` has shown in the output. */
export interface PtyStep { readonly needle: string; readonly send: string; readonly after: number }

export interface PtyEnded { readonly code: number | null; readonly signal: number | null; readonly out: string; readonly timedOut: boolean }

const DRIVER = String.raw`
import fcntl, json, os, pty, select, struct, sys, termios, time

spec = json.load(sys.stdin)
pid, fd = pty.fork()
if pid == 0:
    try:
        os.chdir(spec['cwd'])
        os.execve(spec['argv'][0], spec['argv'], spec['env'])
    except BaseException as e:
        os.write(2, ('exec failed: %s\n' % e).encode())
    os._exit(127)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', spec['rows'], spec['cols'], 0, 0))
out = b''
seen = {}
sent = {}
deadline = time.time() + spec['timeout']
status = None
timed_out = False
while True:
    now = time.time()
    if now > deadline:
        timed_out = True
        try:
            os.killpg(pid, 9)
        except Exception:
            pass
        break
    ready, _, _ = select.select([fd], [], [], 0.2)
    if ready:
        try:
            data = os.read(fd, 65536)
        except OSError:
            data = b''
        out += data
        if data == b'':
            break
    text = out.decode('utf-8', 'replace')
    for i, step in enumerate(spec['steps']):
        if i in sent:
            continue
        if step['needle'] in text:
            seen.setdefault(i, now)
            if now - seen[i] >= step['after']:
                os.write(fd, step['send'].encode('utf-8'))
                sent[i] = True
    done, st = os.waitpid(pid, os.WNOHANG)
    if done:
        status = st
        end = time.time() + 0.5
        while time.time() < end:
            ready, _, _ = select.select([fd], [], [], 0.1)
            if not ready:
                break
            try:
                data = os.read(fd, 65536)
            except OSError:
                break
            if data == b'':
                break
            out += data
        break
end = time.time() + 10
while status is None and time.time() < end:
    done, st = os.waitpid(pid, os.WNOHANG)
    if done:
        status = st
    else:
        time.sleep(0.1)
if status is None:
    timed_out = True
    try:
        os.killpg(pid, 9)
    except Exception:
        pass
    _, status = os.waitpid(pid, 0)
res = {
    'code': os.WEXITSTATUS(status) if os.WIFEXITED(status) else None,
    'signal': os.WTERMSIG(status) if os.WIFSIGNALED(status) else None,
    'out': out.decode('utf-8', 'replace').replace('\r\n', '\n'),
    'timedOut': timed_out,
}
sys.stdout.write(json.dumps(res))
`

/** Runs `argv` in `cwd` with exactly `env` on a pty of 100 by 30, for at most `seconds`, typing each step as its needle shows. */
export function runOnPty(launch: { argv: readonly string[]; cwd: string; env: Readonly<Record<string, string>> }, steps: readonly PtyStep[], seconds = 55): Promise<PtyEnded> {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON, ['-I', '-c', DRIVER], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (b: Buffer) => { out += b.toString('utf8') })
    child.stderr.on('data', (b: Buffer) => { err += b.toString('utf8') })
    child.on('error', reject)
    child.on('close', (code) => {
      try {
        resolve(JSON.parse(out) as PtyEnded)
      } catch {
        reject(new Error(`the pty driver ended with ${code} and no result: ${out.slice(0, 300)} ${err.slice(0, 600)}`))
      }
    })
    child.stdin.end(JSON.stringify({ argv: launch.argv, cwd: launch.cwd, env: launch.env, cols: 100, rows: 30, timeout: seconds, steps }))
  })
}
