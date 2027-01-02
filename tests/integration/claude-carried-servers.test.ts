// HOST QUARANTINE: starts the REAL Claude Code CLI (in CI's claude-conformance job, which installs it and sets CCC_CLAUDE_CONFORMANCE_BIN; without it the case is skipped) and git, in temporary folders of its own. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * 2.1.3-beta.44: Switch account keeps the MCP servers, proved by the real CLI
 * with no sign-in. The CLI itself adds one server for every folder and one for
 * this folder alone to one account's home (`mcp add`), the app's own carry
 * takes them to another account's home, and the CLI's own `mcp list` there
 * names both, from a folder inside the repository they were added in. This is
 * also the proof that the app and the CLI file a folder under the same name.
 *
 * CCC_CLAUDE_CONFORMANCE_PROVE_RED=1 leaves the carry out, so the case goes red.
 */
import { describe, it, expect, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))

import { _setRootsForTest, getProfileConfigDir } from '../../src/main/account-profiles'
import { carryServers } from '../../src/main/providers/claude/carried-servers'

const BIN = process.env.CCC_CLAUDE_CONFORMANCE_BIN ?? ''
const LIVE = BIN.length > 0
const PROVE_RED = process.env.CCC_CLAUDE_CONFORMANCE_PROVE_RED === '1'
const FROM = 'profile-carry0001-aaaaaa'
const TO = 'profile-carry0002-bbbbbb'
const PREFIX = 'ccc-claude-carried-'
const RUN_MS = 90_000

/** An environment of the run's own: the account's home as the app sets it, and no variable that names an account, a key or a Claude folder. */
function envFor(home: string): Record<string, string> {
  const keep = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'APPDATA', 'LOCALAPPDATA', 'LANG', 'LC_ALL']
  const env: Record<string, string> = {}
  for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k] as string
  return { ...env, HOME: home, USERPROFILE: home, DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', NO_COLOR: '1', TERM: 'dumb' }
}

/** One run of the real CLI in `cwd` with the account's home, its output to files (as claude-cli-conformance.test.ts's `run`). */
function cli(root: string, home: string, cwd: string, args: readonly string[]): { exit: number | null; out: string } {
  const outFile = path.join(root, 'out.txt')
  const fd = fs.openSync(outFile, 'w')
  try {
    const r = spawnSync(BIN, [...args], { cwd, stdio: ['ignore', fd, fd], timeout: RUN_MS, env: envFor(home), windowsHide: true, shell: false })
    if (r.error) throw new Error(`could not run ${args.join(' ')}: ${r.error.message}`)
    return { exit: r.status, out: fs.readFileSync(outFile, 'utf8') }
  } finally {
    fs.closeSync(fd)
  }
}

const listed = (out: string, name: string): boolean => new RegExp(`^${name}:`, 'm').test(out)

describe.skipIf(!LIVE)('a server that goes with an account change, in the real Claude Code', () => {
  it('is listed by `claude mcp list` on the new account: the one for every folder and the one for this folder', () => {
    const tmp = fs.realpathSync.native(os.tmpdir())
    const root = fs.mkdtempSync(path.join(tmp, PREFIX))
    try {
      _setRootsForTest({ resourcesDir: path.join(root, 'resources'), sharedRoot: path.join(root, 'shared', '.claude') })
      const [from, to] = [getProfileConfigDir(FROM), getProfileConfigDir(TO)]
      const repo = path.join(root, 'repo')
      const inside = path.join(repo, 'sub')
      const outside = path.join(root, 'elsewhere')
      for (const d of [from, to, inside, outside]) fs.mkdirSync(d, { recursive: true })
      const git = spawnSync('git', ['init', '--quiet', repo], { encoding: 'utf8', windowsHide: true, timeout: RUN_MS })
      expect(git.status, git.stderr).toBe(0)
      // A server that answers nothing: `mcp list` names it whatever its connection says. Its command is the plain word
      // `node`: the runner's own node may stand under a home, which the suite's guard refuses in an argument.
      const noop = path.join(root, 'noop.cjs')
      fs.writeFileSync(noop, '\n')

      for (const [scope, name] of [['user', 'every-folder'], ['local', 'this-folder']]) {
        const added = cli(root, from, inside, ['mcp', 'add', '--scope', scope, name, '--', 'node', noop])
        expect(added.exit, added.out).toBe(0)
      }
      const before = cli(root, to, inside, ['mcp', 'list'])
      expect([listed(before.out, 'every-folder'), listed(before.out, 'this-folder')], before.out).toEqual([false, false])

      const said: string[] = []
      if (!PROVE_RED) expect(carryServers(FROM, TO, inside, (l) => said.push(l))).toEqual({ done: 'carried', added: ['every-folder', 'this-folder'], kept: [] })

      const after = cli(root, to, inside, ['mcp', 'list'])
      console.log(`[claude-conformance] carried servers (${process.platform}): the new account's list in the folder: ${JSON.stringify(after.out.slice(0, 600))}`)
      expect([listed(after.out, 'every-folder'), listed(after.out, 'this-folder')], after.out).toEqual([true, true])
      const away = cli(root, to, outside, ['mcp', 'list'])
      expect([listed(away.out, 'every-folder'), listed(away.out, 'this-folder')], away.out).toEqual([true, false])

      // What the real program writes down about models with no sign-in, for the record of what an account is served:
      // key names only, never a value. The app learns that from a session that runs such a model, not from these files.
      for (const file of ['.claude.json', path.join('.claude', 'settings.json')]) {
        const at = path.join(from, file)
        const keys = fs.existsSync(at) ? Object.keys(JSON.parse(fs.readFileSync(at, 'utf8')) as Record<string, unknown>).sort() : []
        console.log(`[claude-conformance] written signed out (${process.platform}) in ${file}: ${keys.join(', ') || 'no file'}; about models: ${keys.filter((k) => /model/i.test(k)).join(', ') || 'none'}`)
      }
    } finally {
      _setRootsForTest(null)
      if (path.dirname(root) === tmp && path.basename(root).startsWith(PREFIX)) { try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } }
    }
  }, 6 * RUN_MS)
})
