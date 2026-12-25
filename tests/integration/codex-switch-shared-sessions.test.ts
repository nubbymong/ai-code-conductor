// HOST QUARANTINE: starts the REAL Codex CLI (in CI's codex-conformance job, which installs it and sets CCC_CODEX_CONFORMANCE_BIN; without it the case is skipped) against a loopback model stand-in, and makes links to folders, in temporary folders of its own. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * 2.1.3-beta.44: a Switch Account of a Codex tab on a machine carries nothing,
 * because the accounts there share one sessions folder (CODEX_SHARED_FOLDERS,
 * linked into each account's folder) and a resumed conversation keeps its id.
 * Proved with the real CLI and no sign-in: in one account's folder a turn
 * starts an agent, then the conversation is resumed by its id in another
 * account's folder, and the agent's work is still there.
 *
 * The account folders are made here as the app's account step makes them: each
 * a CODEX_HOME whose shared folders are links (junctions on Windows) to the
 * user's own.
 */
import { describe, it, expect, vi } from 'vitest'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))

import { CODEX_SHARED_FOLDERS } from '../../src/main/providers/codex/remote-launch'
import { createToolStandIn, type ToolStandInEvent } from './codex-tool-stand-in'
import { endSpawned } from '../helpers/started-processes'

const BIN = process.env.CCC_CODEX_CONFORMANCE_BIN ?? ''
const LIVE = BIN.length > 0
const PREFIX = 'ccc-codex-switch-'
const RUN_MS = 120_000
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/

/** One `codex` run with the account folder as CODEX_HOME, its output to a file (never a pipe the stand-in's own loop would wait on). */
async function codex(root: string, home: string, work: string, port: number, args: readonly string[]): Promise<{ exit: number | null; out: string }> {
  fs.writeFileSync(path.join(home, 'config.toml'), [
    'model = "gpt-5.5"', 'model_provider = "p11probe"', 'check_for_update_on_startup = false', 'approval_policy = "never"', 'sandbox_mode = "read-only"', '',
    '[features]', 'multi_agent = true', '',
    '[model_providers.p11probe]', 'name = "p11 probe"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "P11_PROBE_KEY"',
    'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0', '',
  ].join('\n'))
  const keep = ['PATH', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'SystemDrive', 'ProgramFiles', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'LANG', 'LC_ALL', 'SHELL', 'USER']
  const env: Record<string, string> = {}
  for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k] as string
  const user = path.join(root, 'home')
  Object.assign(env, { HOME: user, USERPROFILE: user, APPDATA: user, LOCALAPPDATA: user, CODEX_HOME: home, TEMP: path.join(root, 'tmp'), TMP: path.join(root, 'tmp'), TMPDIR: path.join(root, 'tmp'), P11_PROBE_KEY: 'p11-probe-placeholder-not-a-key' })
  // On Windows the install's launcher script, run by this Node; elsewhere the CLI's own entry.
  const file = process.platform === 'win32' ? process.execPath : BIN
  const argv = process.platform === 'win32' ? [path.join(path.dirname(BIN), 'node_modules', '@openai', 'codex', 'bin', 'codex.js'), ...args] : [...args]
  const outFile = path.join(root, 'out.txt')
  const fd = fs.openSync(outFile, 'w')
  const child = spawn(file, argv, { cwd: work, env, stdio: ['ignore', fd, fd], windowsHide: true })
  let done = false
  const ended = new Promise<number | null>((resolve) => { child.on('error', () => resolve(null)); child.on('exit', (code) => { done = true; resolve(code) }) })
  try {
    const exit = await Promise.race([ended, new Promise<number | null>((resolve) => setTimeout(() => resolve(null), RUN_MS).unref())])
    return { exit, out: fs.readFileSync(outFile, 'utf8') }
  } finally {
    if (!done && !(await endSpawned(child, 5_000))) { try { child.kill('SIGKILL') } catch { /* already ended */ } }
    fs.closeSync(fd)
  }
}

/** Every rollout file under `dir`, with its text. */
function rollouts(dir: string): Array<{ file: string; text: string }> {
  const out: Array<{ file: string; text: string }> = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...rollouts(p))
    else if (e.name.startsWith('rollout-')) out.push({ file: p, text: fs.readFileSync(p, 'utf8') })
  }
  return out
}

describe.skipIf(!LIVE)('a switch of account on a machine, the real Codex', () => {
  it('a conversation that started an agent is resumed in another account\'s folder by its id, and the agent\'s work is still there', async () => {
    const tmp = fs.realpathSync.native(os.tmpdir())
    const root = fs.mkdtempSync(path.join(tmp, PREFIX))
    const events: ToolStandInEvent[] = []
    const standIn = createToolStandIn({
      // The turn that starts the agent answers late enough for the agent's own turn to end first.
      'spawn-shared-1': { tool: 'spawn_agent', args: { message: 'p11 probe say-agent-1 go' }, reply: 'p11 spawned', delayMs: 15_000 },
      'say-agent-1': { reply: 'p11 the agent did its work' },
      'say-after-1': { reply: 'p11 carried on' },
    }, (e) => { events.push(e) })
    try {
      const work = path.join(root, 'work')
      const own = path.join(root, 'home', '.codex')
      for (const d of [work, path.join(root, 'tmp'), ...CODEX_SHARED_FOLDERS.map((f) => path.join(own, f))]) fs.mkdirSync(d, { recursive: true })
      const account = (name: string): string => {
        const home = path.join(root, name)
        fs.mkdirSync(home)
        for (const f of CODEX_SHARED_FOLDERS) fs.symlinkSync(path.join(own, f), path.join(home, f), process.platform === 'win32' ? 'junction' : 'dir')
        return home
      }
      const [a, b] = [account('account-a'), account('account-b')]
      const port = await standIn.listen()
      const first = await codex(root, a, work, port, ['exec', '--skip-git-repo-check', 'p11 probe spawn-shared-1'])
      const said = (): string => `${JSON.stringify(events)}\n${first.out.slice(-1500)}`
      expect(first.exit, said()).toBe(0)
      const sessions = path.join(own, 'sessions')
      const before = rollouts(sessions)
      const main = before.find((r) => r.text.includes('"spawn_agent"'))
      const agent = before.find((r) => r !== main && r.text.includes('p11 the agent did its work'))
      console.log(`[codex-conformance] switch (${process.platform}): ${before.length} rollout file(s) in the shared folder; main ${main ? 'found' : 'not found'}; agent ${agent ? 'found' : 'not found'}; events ${events.map((e) => `${e.run}:${e.step}`).join(' ')}`)
      expect(main, said()).toBeDefined()
      expect(agent, said()).toBeDefined()
      const id = UUID.exec(path.basename(main!.file))?.[0]
      expect(id).toBeDefined()

      // The switch: the other account's folder, the same conversation by its id.
      const second = await codex(root, b, work, port, ['exec', 'resume', '--skip-git-repo-check', id!, 'p11 probe say-after-1'])
      expect(second.exit, second.out.slice(-1500)).toBe(0)
      const after = rollouts(sessions)
      const carried = after.find((r) => r.text.includes('p11 carried on'))
      // The same conversation (its id), holding what it held, the agent it started among it; the agent's own file as it was.
      expect(carried && UUID.exec(path.basename(carried.file))?.[0], second.out.slice(-1500)).toBe(id)
      expect(carried!.text).toContain('"spawn_agent"')
      expect(after.find((r) => r.file === agent!.file)?.text).toBe(agent!.text)
    } finally {
      await standIn.close().catch(() => { /* already closed */ })
      if (path.dirname(root) === tmp && path.basename(root).startsWith(PREFIX)) { try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } }
    }
  }, 3 * RUN_MS)
})
