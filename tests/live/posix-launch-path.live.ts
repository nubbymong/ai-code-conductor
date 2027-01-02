// What a login shell says, on a real macOS or Linux machine (lane FLT43, PR 3):
// a fish user whose default node comes from nvm.fish, a zsh (macOS) or bash
// (Linux) user whose login profile prints and whose Claude Code and node sit in
// different folders, one whose Claude Code, node and Codex are set up only in
// .zshrc or .bashrc (which may print, wait for input or start another shell),
// and a bash login shell with a logout file. A stand-in plays each program: the "npm-installed Claude
// Code" is a script whose first line asks env for a node, and the stand-in node
// prints the folder it was started from. Run by ci.yml in the macOS and Linux
// Test jobs, after fish is installed and nvm.fish is checked out there
// (CCC_NVM_FISH). It works in a home folder of its own: nothing of the runner's
// user is read or changed, and no terminal is used.
//
//   CCC_NVM_FISH=<nvm.fish checkout> npx vitest run --config vitest.live.config.ts tests/live/posix-launch-path.live.ts --retry=0
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { writtenPid } from '../helpers/started-processes'

// The headless run's neighbours that need the app: the run's environment is this
// process's own, which the cases below build from nothing.
vi.mock('../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
vi.mock('../../src/main/providers/account-start', () => ({ withAccountHome: () => ({ ...process.env }) }))
vi.mock('../../src/main/managed-launch-diagnostics', () => ({ gateManagedLaunch: async () => ({ status: 'clean' }), peekGateVerdict: () => undefined }))
vi.mock('../../src/main/profile-consumers', () => ({ acquireProfileConsumer: () => null, pendingProfileRefresh: () => null }))
vi.mock('../../src/main/profile-id', () => ({ profileIdFromHome: () => null }))
// The Codex lookup's neighbours that need the app; neither is asked here.
vi.mock('../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '', getDataDirectory: () => '' }))
vi.mock('../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, issueMcpSessionToken: () => '' }))

const { LOGIN_SHELL_PATH_COMMAND, extractLoginShellPath, loginShellPathReadAsync, findOnPosixPathAsync, _resetKeptLoginShellPathForTest, loginShellFindCommand, readLoginShellFind, findInLoginShell } = await import('../../src/main/login-shell')
const { resolveCodexBinaryAsync } = await import('../../src/main/providers/codex/spawn')
const { codexOperationBaseEnv } = await import('../../src/main/providers/codex/process-env')
const { probeClaudeCli, _resetClaudeCliProbeForTest, _resetClaudeLoginShellLookupForTest } = await import('../../src/main/claude-cli-probe')
const { spawnClaudeHeadless } = await import('../../src/main/claude-headless')
const { reviewerEnv } = await import('../../src/main/providers/review-support')

/** The PATH a macOS app opened from the Dock is given. */
const BARE = '/usr/bin:/bin:/usr/sbin:/sbin'
const NODE_VERSION = 'v20.11.0'
const STAND_IN_NODE = 'ccc-stand-in-node'
const PREFIX = 'ccc-posix-launch-'

let root = ''
let fish = ''
const savedEnv = { ...process.env }

/** The program's full path as the runner's own shell finds it. */
const which = (name: string): string => execFileSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).trim()

const exec = (file: string, args: string[], env: NodeJS.ProcessEnv): { code: number; out: string } => {
  try {
    return { code: 0, out: execFileSync(file, args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 }) }
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string }
    return { code: e.status ?? -1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

function write(file: string, lines: string[], mode = 0o644): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, lines.join('\n') + '\n', { mode })
}

/** The stand-in node: says which folder it was started from. */
const standInNode = (dir: string): void => write(path.join(dir, STAND_IN_NODE), ['#!/bin/sh', 'echo "ran-by=$(dirname "$0")"'], 0o755)
/** The stand-in "npm-installed Claude Code": a script that asks env for a node. */
const standInClaude = (dir: string): string => {
  const file = path.join(dir, 'claude')
  write(file, [`#!/usr/bin/env ${STAND_IN_NODE}`, "console.log('2.1.999 (Claude Code)')"], 0o755)
  return file
}

/** The variables a shell and its start-up files read: set from nothing for each case, and put back after. */
const SHELL_VARS = ['HOME', 'SHELL', 'PATH', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'ZDOTDIR', 'BASH_ENV', 'ENV', 'NVM_DIR', 'nvm_data', 'nvm_default_version', 'nvm_current_version']

/** process.env as the app has it when opened from the Dock: the shell's variables are `env`'s alone. */
function useEnv(env: Record<string, string | undefined>): void {
  for (const key of SHELL_VARS) delete process.env[key]
  for (const [key, value] of Object.entries(env)) if (value !== undefined) process.env[key] = value
}

/** A home whose .zshrc (macOS) or .bashrc (Linux) holds `lines`. On Linux the
 *  login bash reads .bashrc through .profile, as Ubuntu's own does, and the
 *  .bashrc starts with the usual guard for a shell that is not interactive. */
function rcHome(name: string, lines: string[]): { home: string; shell: string; env: Record<string, string> } {
  const home = path.join(root, name)
  const mac = process.platform === 'darwin'
  const shell = mac ? '/bin/zsh' : '/bin/bash'
  if (mac) write(path.join(home, '.zshrc'), lines)
  else {
    write(path.join(home, '.profile'), ['. "$HOME/.bashrc"'])
    write(path.join(home, '.bashrc'), ['case $- in *i*) ;; *) return;; esac', ...lines])
  }
  return { home, shell, env: { HOME: home, SHELL: shell, PATH: BARE, USER: savedEnv.USER ?? 'runner' } }
}

/** No process of this id (negative: no process left in that group). 0, -1 and
 *  a number that is not whole throw: signal 0 answers for them whatever runs. */
const gone = (pid: number): boolean => {
  if (!Number.isInteger(pid) || (pid <= 0 && pid >= -1)) throw new Error(`no process and no group has the number ${pid}`)
  try {
    process.kill(pid, 0)
    return false
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ESRCH'
  }
}

beforeAll(() => {
  if (process.platform === 'win32') return undefined
  const nvmFish = savedEnv.CCC_NVM_FISH ?? ''
  if (!fs.existsSync(path.join(nvmFish, 'conf.d', 'nvm.fish'))) throw new Error('CCC_NVM_FISH does not name a checkout of nvm.fish')
  fish = which('fish')
  // This suite's one folder, removed at its end.
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX))
  root = fs.realpathSync.native(scratch)
  return () => {
    useEnv(Object.fromEntries(SHELL_VARS.map((key) => [key, savedEnv[key]])))
    // TEST CLEANUP GUARD: only this suite's own folder, by its prefix.
    if (path.basename(scratch).startsWith(PREFIX)) fs.rmSync(scratch, { recursive: true, force: true })
  }
})
beforeEach(() => {
  _resetClaudeCliProbeForTest()
  _resetClaudeLoginShellLookupForTest()
  _resetKeptLoginShellPathForTest()
})

describe.skipIf(process.platform === 'win32')('a login shell on this machine', () => {
  // The line the CLI check gives a shell, as it is written, also in a shell
  // whose profile stops at the first failure (set -e).
  it('a real sh prints the program and the PATH, and exits with the status of command -v', () => {
    for (const prefix of ['', 'set -eu; ']) {
      const run = (program: string): { code: number; out: string } => exec('/bin/sh', ['-c', prefix + loginShellFindCommand(program)], { PATH: '/usr/bin:/bin' })
      expect(run('sh').code).toBe(0)
      expect(readLoginShellFind(run('sh').out)?.found).toMatch(/\/sh$/)
      const missing = run('ccc-no-such-program')
      expect(missing.code).not.toBe(0)
      expect(readLoginShellFind(missing.out)).toEqual({ found: '', path: '/usr/bin:/bin' })
    }
  })

  it('fish with nvm.fish: the default node is in an interactive fish only, and Claude Code installed with npm under it is found', async () => {
    const home = path.join(root, 'fish-home')
    const config = path.join(home, '.config', 'fish')
    const nvmData = path.join(home, '.local', 'share', 'nvm')
    const nvmBin = path.join(nvmData, NODE_VERSION, 'bin')
    // nvm.fish itself, with a default version chosen before its own file runs,
    // and one installed version: the index line is what makes nvm.fish list it.
    for (const sub of ['conf.d', 'functions']) fs.cpSync(path.join(savedEnv.CCC_NVM_FISH as string, sub), path.join(config, sub), { recursive: true })
    write(path.join(config, 'conf.d', '00-default.fish'), [`set -g nvm_default_version ${NODE_VERSION}`])
    write(path.join(config, 'config.fish'), ['echo "welcome to fish"', 'echo /usr/local/bin/claude'])
    write(path.join(nvmData, '.index'), [`${NODE_VERSION} lts/iron`])
    standInNode(nvmBin)
    const claude = standInClaude(nvmBin)
    const env = { HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local', 'share'), SHELL: fish, PATH: BARE, USER: savedEnv.USER ?? 'runner' }
    useEnv(env)

    // READING: what each way of asking this fish gives.
    const plain = extractLoginShellPath(exec(fish, ['-l', '-c', LOGIN_SHELL_PATH_COMMAND], env).out)
    const interactive = extractLoginShellPath(exec(fish, ['-l', '-i', '-c', LOGIN_SHELL_PATH_COMMAND], env).out)
    console.log(`[reading] fish -l -c gives nvm's folder: ${String(plain?.split(':').includes(nvmBin))}`)
    console.log(`[reading] fish -l -i -c gives nvm's folder: ${String(interactive?.split(':').includes(nvmBin))}`)
    expect(plain?.split(':')).not.toContain(nvmBin)
    expect(interactive?.split(':')).toContain(nvmBin)

    const read = await loginShellPathReadAsync(fish, env)
    expect(read.outcome).toBe('path')
    const asked = read.outcome === 'path' ? read.path : ''
    expect(asked.split(':')).toContain(nvmBin)
    expect(await findOnPosixPathAsync('claude', asked)).toBe(claude)
    expect(await probeClaudeCli()).toMatchObject({ installed: true, path: claude })

    const run = await spawnClaudeHeadless(['--version'], 60_000)
    expect(run.code, run.stderr).toBe(0)
    expect(run.stdout).toContain(`ran-by=${nvmBin}`)
  }, 120_000)

  it('a profile that prints, and Claude Code and node in different folders: the probe reads only its own answer, and a headless run and a review find that node', async () => {
    const home = path.join(root, 'sh-home')
    const npmBin = path.join(home, 'npm-global', 'bin')
    const nodeBin = path.join(home, 'nodes', 'bin')
    standInNode(nodeBin)
    const claude = standInClaude(npmBin)
    const shell = process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash'
    const profile = process.platform === 'darwin' ? '.zprofile' : '.profile'
    // Two lines of its own, one of them shaped like the answer.
    write(path.join(home, profile), ['echo "welcome to this machine"', 'echo /usr/local/bin/claude', 'export PATH="$HOME/npm-global/bin:$HOME/nodes/bin:$PATH"'])
    const env = { HOME: home, SHELL: shell, PATH: BARE, USER: savedEnv.USER ?? 'runner' }
    useEnv(env)

    // READING: what the old question printed first, and what Claude Code does with no node on its PATH.
    const oldAnswer = exec(shell, ['-lc', 'command -v claude'], env).out.split('\n').map((l) => l.trim()).find(Boolean)
    console.log(`[reading] the first line of ${shell} -lc "command -v claude": ${oldAnswer === claude ? 'the path' : 'a line the profile printed'}`)
    expect(oldAnswer).not.toBe(claude)
    const without = exec(claude, ['--version'], { ...env, PATH: `${npmBin}:${BARE}` })
    console.log(`[reading] Claude Code with its own folder alone on PATH exits ${without.code}`)
    expect(without.code).toBe(127)

    const found = await probeClaudeCli()
    expect(found).toMatchObject({ installed: true, path: claude })

    // The headless run, by its full path.
    const run = await spawnClaudeHeadless(['--version'], 60_000)
    expect(run.code, run.stderr).toBe(0)
    expect(run.stdout).toContain(`ran-by=${nodeBin}`)
    // A review, an analysis and a version run: the program by its full path.
    const review = exec(claude, ['--version'], reviewerEnv({ ...process.env } as Record<string, string>, process.platform))
    expect(review.code, review.out).toBe(0)
    expect(review.out).toContain(`ran-by=${nodeBin}`)
  }, 120_000)

  it('a claude, node and codex set up only in .zshrc or .bashrc: the CLI check, a headless run and the Codex lookup find them', async () => {
    const { home, shell, env } = rcHome('rc-alone', ['export PATH="$HOME/nodes/bin:$PATH"'])
    const nodeBin = path.join(home, 'nodes', 'bin')
    standInNode(nodeBin)
    const claude = standInClaude(nodeBin)
    const codex = path.join(nodeBin, 'codex')
    write(codex, ['#!/bin/sh', 'echo codex-stand-in'], 0o755)
    useEnv(env)

    // READING: the plain question alone, as it was asked before.
    const plain = readLoginShellFind(exec(shell, ['-l', '-c', loginShellFindCommand('claude')], env).out)
    console.log(`[reading] ${shell} -l -c finds a claude set up only in its rc file: ${plain?.found ? 'yes' : 'no'}`)
    expect(plain?.found).toBe('')

    expect(await probeClaudeCli()).toMatchObject({ installed: true, path: claude })
    const run = await spawnClaudeHeadless(['--version'], 60_000)
    expect(run.code, run.stderr).toBe(0)
    expect(run.stdout).toContain(`ran-by=${nodeBin}`)

    _resetKeptLoginShellPathForTest()
    expect(await resolveCodexBinaryAsync({ env: { ...env } })).toEqual({ cmd: codex, args: [] })
    _resetKeptLoginShellPathForTest()
    expect((await codexOperationBaseEnv({ ...env })).PATH?.split(':')).toContain(nodeBin)
  }, 120_000)

  it('an rc file that prints: only what is between the markers is read', async () => {
    const { home, env } = rcHome('rc-prints', ['echo "welcome to this machine"', 'echo /usr/local/bin/claude', 'export PATH="$HOME/nodes/bin:$PATH"', 'echo ready'])
    const nodeBin = path.join(home, 'nodes', 'bin')
    standInNode(nodeBin)
    const claude = standInClaude(nodeBin)
    useEnv(env)
    expect(await probeClaudeCli()).toMatchObject({ installed: true, path: claude })
  }, 120_000)

  it('an rc file that waits for input is ended at the limit, leaves no process, and the first answer stands', async () => {
    const { home, shell, env } = rcHome('rc-waits', [
      'echo $$ > "$HOME/shell-pid"',
      // Its input is from nowhere, so this read returns at once ...
      'read -r ccc_line',
      // ... and this one waits for a program that never writes.
      `read -r ccc_line < <(sh -c 'echo $$ > "$HOME/input-pid"; exec sleep 60')`,
    ])
    useEnv(env)
    const t0 = Date.now()
    const asked = await findInLoginShell(shell, process.env, ['claude'])
    const took = Date.now() - t0
    console.log(`[reading] an rc file that waits for input: both questions took ${took} ms`)
    expect(asked).toMatchObject({ status: 'miss', interactive: false, askedInteractive: true, said: { found: '' } })
    expect(took).toBeGreaterThanOrEqual(7_500)
    expect(took).toBeLessThan(12_000)
    // `echo $$ >` ends the line, which writtenPid waits for.
    const shellPid = await writtenPid(path.join(home, 'shell-pid'))
    const inputPid = await writtenPid(path.join(home, 'input-pid'))
    expect(shellPid).toBeGreaterThan(1)
    expect(inputPid).toBeGreaterThan(1)
    await vi.waitFor(() => expect([gone(-shellPid), gone(inputPid)]).toEqual([true, true]), { timeout: 5_000 })
  }, 120_000)

  it('an rc file that starts another shell gives no answer, and the first "not found" stands', async () => {
    const { shell, env } = rcHome('rc-execs', ['exec /bin/sh'])
    useEnv(env)
    const t0 = Date.now()
    const asked = await findInLoginShell(shell, process.env, ['claude'])
    console.log(`[reading] an rc file that starts another shell: both questions took ${Date.now() - t0} ms`)
    expect(asked).toMatchObject({ status: 'miss', interactive: false, askedInteractive: true, said: { found: '' } })
  }, 120_000)

  it('a claude that is nowhere stays "not found", after both questions', async () => {
    const { shell, env } = rcHome('rc-none', ['export CCC_STAND_IN=1'])
    useEnv(env)
    const t0 = Date.now()
    expect((await findInLoginShell(shell, process.env, ['claude'], { interactive: false })).status).toBe('miss')
    const plain = Date.now() - t0
    const t1 = Date.now()
    expect(await findInLoginShell(shell, process.env, ['claude'])).toMatchObject({ status: 'miss', askedInteractive: true })
    console.log(`[reading] a miss on this machine: the plain question ${plain} ms, both questions ${Date.now() - t1} ms`)
    expect(await probeClaudeCli()).toMatchObject({ installed: false })
  }, 120_000)

  it('a bash login shell is asked without its logout file running', async () => {
    const home = path.join(root, 'logout-home')
    const ran = path.join(home, 'logout-ran')
    write(path.join(home, '.bash_logout'), ['echo ran > "$HOME/logout-ran"'])
    const env = { HOME: home, SHELL: '/bin/bash', PATH: BARE, USER: savedEnv.USER ?? 'runner' }
    useEnv(env)
    // READING: an exit of a login bash runs that file, so this case can tell.
    exec('/bin/bash', ['-l', '-c', 'exit 0'], env)
    console.log(`[reading] /bin/bash -l -c "exit 0" runs .bash_logout: ${fs.existsSync(ran) ? 'yes' : 'no'}`)
    expect(fs.existsSync(ran)).toBe(true)
    fs.rmSync(ran)
    expect((await findInLoginShell('/bin/bash', process.env, ['sh'])).files[0]).toMatch(/\/sh$/)
    expect((await findInLoginShell('/bin/bash', process.env, ['ccc-no-such-program'])).status).toBe('miss')
    expect(fs.existsSync(ran)).toBe(false)
  }, 120_000)
})
