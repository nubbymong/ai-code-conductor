// HOST QUARANTINE: starts real processes (/bin/sh, bash, zsh, dash and ksh where present, running launch lines that start a stub program). [CI] [VM] only -- never run on the owner's machine.
// A Claude Code channel option and its channels reach the
// program's argv as typed, one argument each, when a POSIX shell reads the
// line: the macOS/Linux launch line the app builds (buildClaudeLaunchCommand,
// straight to Claude Code and through the resume list), and a remote
// line: the user's words bare after the app's own options, read by the login
// shell, and inside the tmux wrapper, whose
// single-quoted command tmux hands to `sh -c`. The attempts the rule refuses
// that its characters allow (an option smuggled after a channel, an empty or
// malformed channel, a channel with no option) are run too: each word still
// reaches the program as typed, so the words the rule read are the words the
// program gets. A backslash is the one character a POSIX shell changes, and
// the rule refuses it in a channel. Stub programs only, in a temporary folder;
// never Claude Code or the app. Off Windows (CI): Windows PowerShell's reading
// is spawn-claude-user-args-powershell.test.ts.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { claudeExtraArgsProblem } from '../../../src/shared/extra-args'
import { buildClaudeLaunchCommand } from '../../../src/main/providers/claude/launch-command'

const SHELLS = ['/bin/sh', '/bin/bash', '/bin/zsh', '/bin/dash', '/bin/ksh'].filter((s) => process.platform !== 'win32' && fs.existsSync(s))

/** Values the rule takes. */
const TAKEN = [
  '--dangerously-load-development-channels server:agent-orchestration',
  '--channels plugin:telegram@claude-plugins-official plugin:discord@claude-plugins-official',
  '--channels=plugin:telegram@claude-plugins-official',
  '--dangerously-load-development-channels=server:Agent_2.v1 --verbose',
  '--verbose --channels server:webhook plugin:fakechat@claude-plugins-official -d',
  // 2.1.3-beta.31, lane L16.2: each option the
  // table allows (src/shared/extra-args.ts), in the form a macOS or Linux
  // machine takes it.
  '--verbose --mcp-config=/home/me/mcp/extra.json',
  '--strict-mcp-config',
  '--plugin-dir=/home/me/plugins/mine',
  '--plugin-dir-no-mcp=/opt/plugins/mine -d',
  '--agent=reviewer',
  '--teammate-mode=in-process',
  '--allow-dangerously-skip-permissions',
]
/** Values the rule refuses that its characters allow. */
const REFUSED = [
  '--dangerously-load-development-channels server:a --resume x',
  '--channels server:',
  '--channels plugin:x@',
  '--channels plugin:a@b@c',
  '--channels server:-x',
  `--channels server:${'a'.repeat(65)}`,
  'server:agent-orchestration',
  '--channels',
  '--dangerously-skip-permissions',
]
/** The app's own options on every line here, as the launch places them first. */
const APP = " --settings '/r/s.json' --mcp-config '/r/m.json'"
const APP_ARGS = ['--settings', '/r/s.json', '--mcp-config', '/r/m.json']
const brackets = (words: string[]): string => `${words.map((w) => `[${w}]`).join('')}\n`
/** POSIX single quotes around `s`, as a tmux wrapper quotes its command (the old ssh-tmux.ts singleQuote). */
const singleQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`

describe.skipIf(SHELLS.length === 0)('a channel option and its channels in a real POSIX shell, stub programs only', () => {
  let tmp = ''
  // Prints each argument it got in brackets, then a newline.
  const STUB = "#!/bin/sh\nfor a in \"$@\"; do printf '[%s]' \"$a\"; done\nprintf '\\n'\n"
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-channels-sh-'))
    for (const d of ['bin', 'with-node']) fs.mkdirSync(path.join(tmp, d))
    fs.writeFileSync(path.join(tmp, 'bin', 'claude'), STUB, { mode: 0o755 })
    fs.writeFileSync(path.join(tmp, 'with-node', 'node'), STUB, { mode: 0o755 })
  })
  afterAll(() => {
    if (tmp && path.dirname(tmp) === os.tmpdir() && /^ccc-channels-sh-/.test(path.basename(tmp))) fs.rmSync(tmp, { recursive: true, force: true })
  })

  /** What the stub printed when `shell` ran `line`, PATH naming `dir` only and HOME the temporary folder. */
  const run = (shell: string, line: string, dir = 'bin'): string =>
    spawnSync(shell, ['-c', line], { env: { PATH: path.join(tmp, dir), HOME: tmp }, encoding: 'utf8', timeout: 10_000 }).stdout
  const local = (userArgs: string, picker: boolean): string => buildClaudeLaunchCommand({
    platform: 'posix', cwd: tmp, claudeBin: path.join(tmp, 'bin', 'claude'), extraFlags: APP, agentsFlag: '', userArgs,
    useResumePicker: picker, pickerScript: picker ? '/r/resume-picker.js' : null,
  })
  /** The usual SSH path's remote line for `words`: the environment prefix, claude, the app's options, the user's words. */
  const ssh = (words: string): string =>
    `CLAUDE_CODE_DISABLE_MOUSE=1 COLORFGBG='15;0' claude --settings ~/.claude/settings-x.json --mcp-config ~/.claude/mcp-x.json ${words}`
  const sshArgs = (): string[] => ['--settings', `${tmp}/.claude/settings-x.json`, '--mcp-config', `${tmp}/.claude/mcp-x.json`]

  it('the rule takes the first values and refuses the second', () => {
    for (const v of TAKEN) expect(claudeExtraArgsProblem(v), v).toBeNull()
    for (const v of REFUSED) expect(claudeExtraArgsProblem(v), v).not.toBeNull()
  })

  for (const shell of SHELLS) {
    // Mutation to prove this can fail: place the user's words in double quotes, joined, on the line.
    it(`${shell}: the local line hands the program each word as typed, straight and through the resume list`, () => {
      for (const v of [...TAKEN, ...REFUSED]) {
        const words = v.split(' ')
        expect(run(shell, local(v, false)), v).toBe(brackets([...APP_ARGS, ...words]))
        expect(run(shell, local(v, true), 'with-node'), v).toBe(brackets(['/r/resume-picker.js', ...APP_ARGS, ...words]))
      }
    })

    it(`${shell}: the SSH line hands claude each word as typed, bare and inside the tmux wrapper's sh -c`, () => {
      for (const v of [...TAKEN, ...REFUSED]) {
        const want = brackets([...sshArgs(), ...v.split(' ')])
        expect(run(shell, ssh(v)), v).toBe(want)
        expect(run(shell, `/bin/sh -c ${singleQuote(ssh(v))}`), v).toBe(want)
      }
    })

    it(`${shell}: a backslash in a channel is the one character a POSIX shell changes, and the rule refuses it`, () => {
      const v = '--channels server:a\\b'
      expect(claudeExtraArgsProblem(v)).toMatch(/"server:a\\b" after --channels is not a channel/)
      expect(run(shell, ssh(v))).toBe(brackets([...sshArgs(), '--channels', 'server:ab']))
    })
  }

  // Review fix round (MINOR): zsh, a Mac's login
  // shell and many hosts', reads a word that starts with = as the full path
  // of the program it names (its EQUALS option, on by default), and stops
  // the whole line when there is no such program, so the session would not
  // start. The rule refuses such a word, saying so.
  it.skipIf(!SHELLS.includes('/bin/zsh'))('/bin/zsh: a word that starts with = becomes a program\'s path, or stops the line; the rule refuses it', () => {
    for (const v of ['--verbose =claude', '--verbose =nosuchprogram']) expect(claudeExtraArgsProblem(v), v).toMatch(/a word may not start with an = sign, as zsh/)
    expect(run('/bin/zsh', ssh('--verbose =claude'))).toBe(brackets([...sshArgs(), '--verbose', path.join(tmp, 'bin', 'claude')]))
    expect(run('/bin/zsh', ssh('--verbose =nosuchprogram'))).toBe('')
    // Inside the tmux wrapper's sh -c it is a POSIX shell's word again.
    expect(run('/bin/zsh', `/bin/sh -c ${singleQuote(ssh('--verbose =claude'))}`)).toBe(brackets([...sshArgs(), '--verbose', '=claude']))
  })
})
