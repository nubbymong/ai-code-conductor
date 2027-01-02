/**
 * The remote launch comes from the provider package, not from core (plan
 * 2.1.3-beta.18 section 2).
 *
 * - Characterisation: for a table of saved options, settings, machines and
 *   folders, the launch core builds from the Claude package's remote launch
 *   is the launch d0be048e built in core, byte for byte (argv, folder,
 *   environment and its order), but for the two arguments section 3.2 adds
 *   first: --settings and, while the app serves its tools, --mcp-config, each
 *   naming the session's own file on the host; and (2.1.3-beta.21, ADR-032)
 *   the clipboard stand-in's bin/ folder first on PATH: the stand-in's -c
 *   wrapper with the folder as its first argument after the program, or, for
 *   a login shell outside the sh family, the folder in front of PATH. The
 *   "before" is d0be048e's own code, copied below unchanged but for the one
 *   host-account line it called.
 * - src/main/remote-helper names no flag or variable of a CLI and no path to
 *   a provider's CLI (red on d0be048e: index.ts's four flags and five
 *   CLAUDE_CODE_ variables, session.ts's fallback path).
 * - Core asks the registry by the tab's provider id, and gives the package
 *   the options, the machine, the helper's commands and every host read not
 *   made yet (section 3.2: the driver reads them and asks again); a provider
 *   with no remote launch, or a launch that names a host read or a session
 *   file core cannot give to the host, sends the tab the usual way.
 * - The real Claude package carries the group.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { parse } from '@babel/parser'
import type { ProviderRemoteLaunch, RemoteHelperCommands, RemoteHostFile, RemoteLaunchMachine, RemoteLaunchOptions, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider, tryGetProvider } from '../../../src/main/providers'
import { createClaudePackage } from '../../../src/main/providers/claude'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { PLUGIN_FLAT_NAMES } from '../../../src/main/canvas/canvas-plugin-text'
import { colorFgBgValue, resolveHostColorScheme } from '../../../src/main/providers/host-color-scheme'
import { DEFAULT_PROVIDER_ID, PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { forgetRemoteHelperTab, remoteHelperFlowState, remoteHelperPty, remoteLaunchOf, setRemoteHelperDeps, type RemoteSpawnOptions } from '../../../src/main/remote-helper'
import { remoteCwd, remoteHelperCommands, remoteLaunchSpec, remoteSessionId, windowsProgramStart } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { LaunchSpec } from '../../../src/main/session-helper/protocol'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh } from './fake-ssh'
import { CLAUDE_ARG_TABLE, claudeExtraArgsProblem } from '../../../src/shared/extra-args'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }

// ── d0be048e's launch, copied unchanged (remote-helper/index.ts:109-136,
// session.ts:82-96); hostAccountEnv's one line written in place. ─────────────
function beforeCliArgs(o: RemoteSpawnOptions): string[] {
  const args: string[] = []
  if (o.effortLevel) args.push('--effort', o.effortLevel)
  if (o.model) args.push('--model', o.model)
  if (o.permissionMode && o.permissionMode !== 'default') args.push('--permission-mode', o.permissionMode)
  // 2.1.3-beta.42 (PARI42 PR 4, D4): d0be048e pushed `--continue` here for a reconnect, the newest
  // conversation in the folder. A launch now carries on by an id the tab named, or the user's pick, never by
  // being the newest: no row below has an id, so a reconnect adds nothing (conversation-never-newest.test.ts).
  const extra = o.extraArgs?.trim()
  if (extra) args.push(...extra.split(/\s+/))
  return args
}
function beforeCliEnv(settings: Record<string, unknown> | null, o: RemoteSpawnOptions, systemPrefersDark: () => boolean, sid: string): Record<string, string> {
  const env: Record<string, string> = {}
  if (o.disableAutoMemory) env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1'
  if (settings?.classicTerminalCopyPaste !== false) {
    env.CLAUDE_CODE_DISABLE_MOUSE = '1'
    env.CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN = '1'
  }
  if (settings?.clickableQuestions !== true) env.CLAUDE_CODE_DISABLE_MOUSE_CLICKS = '1'
  if (settings?.disableBackgroundTasks !== false) env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS = '1'
  // Added since d0be048e: no machine of this table is Windows, so Claude Code's redraws are drawn whole on each.
  env.CLAUDE_CODE_FORCE_SYNC_OUTPUT = '1'
  // 2.1.3-beta.42 (PARI42 PR 6, D46): the session's id, as a local launch sets it.
  env.CLAUDE_MULTI_SESSION_ID = sid
  const theme = typeof settings?.theme === 'string' ? settings.theme : undefined
  env.COLORFGBG = colorFgBgValue(resolveHostColorScheme(theme, theme === 'system' ? systemPrefersDark() : true))
  return env
}
function beforeLaunchSpec(m: RemoteMachineRecord, cliArgs: readonly string[], cliEnv: Record<string, string>, remotePath: string | undefined, cols: number, rows: number): LaunchSpec {
  const claude = m.claudePath ?? '/usr/local/bin/claude'
  const argv = m.shellIsSh ? [m.shell, '-il', '-c', 'exec "$0" "$@"', claude, ...cliArgs] : [claude, ...cliArgs]
  const env: Record<string, string> = {
    HOME: m.home, USER: m.user, LOGNAME: m.user, SHELL: m.shell, PATH: m.path,
    LANG: m.lang ?? 'C.UTF-8', TERM: 'xterm-256color', COLORTERM: 'truecolor',
    ...cliEnv,
  }
  return { argv, cwd: remoteCwd(remotePath, m.home), env, cols, rows }
}

/** 2.1.3-beta.21 (ADR-032), as 2.1.3-beta.42 (lane MACP41, stage 6) has it: the one change the clipboard programs make to a
 *  launch, written out here rather than taken from the code: in the sh family the wrapper becomes the stand-in's, which puts
 *  its folder (the first argument after the program) first on PATH where that folder is there; outside it no shell text
 *  runs, so the launch says `programs-path` and the holder puts the folder first itself. Both say `pictures`. */
function withStandIn(spec: LaunchSpec, m: RemoteMachineRecord, bin: string): LaunchSpec {
  if (m.shellIsSh) {
    const [shell, il, c, , program, ...args] = spec.argv
    return { ...spec, argv: [shell, il, c, 'if [ -d "$1" ] && [ ! -L "$1" ]; then PATH="$1${PATH:+:$PATH}"; export PATH; fi; shift; exec "$0" "$@"', program, bin, ...args], pictures: 'programs' }
  }
  return { ...spec, pictures: 'programs-path' }
}

describe('the launch is the same, byte for byte (characterisation against d0be048e)', () => {
  const PERMISSION_MODES = ['default', 'acceptEdits', 'auto', 'plan', 'dontAsk', 'bypassPermissions', 'manual']
  const tab = (over: Partial<SSHOptions> = {}): SSHOptions => ({ ...SSH_TAB, ...over })
  const OPTIONS: RemoteSpawnOptions[] = [
    { ssh: tab() },
    { ssh: tab(), effortLevel: 'high' },
    { ssh: tab(), model: 'opus[1m]' },
    { ssh: tab(), effortLevel: 'max', model: 'claude-sonnet-4-5' },
    ...PERMISSION_MODES.map((permissionMode) => ({ ssh: tab(), permissionMode })),
    { ssh: tab({ reconnect: true }) },
    { ssh: tab({ reconnect: false }) },
    { ssh: tab(), extraArgs: '  --verbose   --add-dir /srv/x  ' },
    { ssh: tab(), extraArgs: '   ' },
    { ssh: tab(), extraArgs: '' },
    { ssh: tab(), disableAutoMemory: true },
    { ssh: tab(), disableAutoMemory: false },
    { ssh: tab({ reconnect: true }), effortLevel: 'low', model: 'haiku', permissionMode: 'plan', extraArgs: '--debug', disableAutoMemory: true },
    {},
  ]
  const SETTINGS: Array<Record<string, unknown> | null> = [
    null, {},
    { classicTerminalCopyPaste: false }, { classicTerminalCopyPaste: true },
    { clickableQuestions: true }, { clickableQuestions: false },
    { disableBackgroundTasks: false }, { disableBackgroundTasks: true },
    { theme: 'light' }, { theme: 'dark' }, { theme: 'system' }, { theme: 42 },
    { classicTerminalCopyPaste: false, clickableQuestions: true, disableBackgroundTasks: false, theme: 'system' },
  ]
  // 2.1.3-beta.25 phase 2, fix round 1: a machine whose Check found no Claude
  // Code (claudePath null) is no longer started at a guessed path; its launch
  // is refused (the test below), so it is not a row here.
  const MACHINES: RemoteMachineRecord[] = [
    MACHINE,
    { ...MACHINE, shellIsSh: false, shell: '/usr/bin/fish' },
    { ...MACHINE, lang: 'en_GB.UTF-8' },
    { ...MACHINE, home: '/home/dev/' },
  ]
  const PATHS: Array<string | undefined> = [undefined, '~', '~/work', '/srv/app', 'rel/dir']

  it('every row: argv, folder and environment equal, in the same order, but for the session files\' arguments first, the session\'s id, the stand-in\'s bin/ first on PATH where it is there (the holder puts it first itself outside the sh family) and the launch\'s way to read a picture', () => {
    let rows = 0
    const differ: string[] = []
    const sid = remoteSessionId('tab-1')
    for (const m of MACHINES) for (const remotePath of PATHS) for (const o of OPTIONS) for (const settings of SETTINGS) for (const dark of [true, false]) for (const tools of [false, true]) {
      const options: RemoteSpawnOptions = o.ssh ? { ...o, ssh: { ...o.ssh, remotePath } } : o
      const systemPrefersDark = () => dark
      // Section 3.2: the session's own files, in its folder on the host, first on the line.
      const folder = `${m.home.replace(/\/+$/, '')}/.aicc/${m.did}/sessions/${sid}`
      // 2.1.3-beta.42 (PARI42 PR 6, D45): and, while the app serves its tools, the plugin's tree in the same folder.
      const files = ['--settings', `${folder}/settings.json`, ...(tools ? ['--mcp-config', `${folder}/mcp.json`, '--plugin-dir', `${folder}/plugin`] : [])]
      const before = withStandIn(beforeLaunchSpec(m, [...files, ...beforeCliArgs(options)], beforeCliEnv(settings, options, systemPrefersDark, sid), options.ssh?.remotePath, 100, 30), m, `${folder}/bin`)
      // 2.1.3-beta.43 (PARI42 PR 9): beside the launch, the line the holder may later run for its saved limits
      // (limits-reading-declare.test.ts holds what is in it); the launch itself is as it was.
      // 2.1.3-beta.44 (UNI44 PR 4): and the names of the tab's conversation files (conversation-files-word.test.ts holds them).
      const { reading, conversation, ...after } = remoteLaunchOf(claudeRemoteLaunch, m, options, settings, systemPrefersDark, sid, 100, 30, tools).spec
      if (!reading) differ.push(`no reading: ${JSON.stringify({ m: m.claudePath, remotePath, options })}`)
      if (!conversation) differ.push(`no conversation files: ${JSON.stringify({ m: m.claudePath, remotePath, options })}`)
      rows++
      if (JSON.stringify(after) !== JSON.stringify(before)) differ.push(`${JSON.stringify({ m: m.claudePath, remotePath, options, settings, dark, tools })}\n  before ${JSON.stringify(before)}\n  after  ${JSON.stringify(after)}`)
    }
    expect(differ.slice(0, 3)).toEqual([])
    expect(rows).toBe(MACHINES.length * PATHS.length * OPTIONS.length * SETTINGS.length * 2 * 2)
  })
})

// 2.1.3-beta.25 phase 2, fix round 1 (finding 5): a machine's Check passes
// with Codex alone, so Claude Code's launch there refuses, saying what mends
// it, a machine whose Check found no Claude Code: a session and a sign-in
// alike. The tab then starts nothing, or takes the usual path, as for any
// launch that cannot be made (remote-helper/index.ts cannotTake).
describe('a machine whose Check found no Claude Code', () => {
  const noClaude: RemoteMachineRecord = { ...MACHINE, claudePath: null }
  const REFUSED = 'Claude Code was not found on its machine at its last Check (not on the PATH of its login shell there); install Claude Code there'

  it('refuses a Claude Code session and a sign-in there, and starts the CLI the Check found otherwise', () => {
    const sid = remoteSessionId('tab-1')
    expect(() => remoteLaunchOf(claudeRemoteLaunch, noClaude, { ssh: SSH_TAB }, null, () => true, sid, 100, 30)).toThrow(REFUSED)
    expect(() => remoteLaunchOf(claudeRemoteLaunch, noClaude, { ssh: SSH_TAB }, null, () => true, sid, 100, 30, false, false, { configDir: `${MACHINE.home}/.aicc/accounts/p1`, signIn: {} })).toThrow(REFUSED)
    expect(remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh: SSH_TAB }, null, () => true, sid, 100, 30).first.program).toBe(MACHINE.claudePath)
  })
})

describe('src/main/remote-helper names no flag or variable of a CLI, and no path to one', () => {
  const DIR = resolve(__dirname, '../../../src/main/remote-helper')
  const FLAG = /^--[a-z][a-z0-9-]*$/
  const VARIABLE = new RegExp(`\\b(?:${PROVIDER_IDS.map((id) => id.toUpperCase()).join('|')})_[A-Z0-9_]+`)
  const CLI_PATH = new RegExp(`/(?:${PROVIDER_IDS.join('|')})$`)

  const named = (file: string): string[] => namedIn(file, readFileSync(join(DIR, file), 'utf8'))

  /** What a file names: a string or template text that is exactly one flag,
   *  or ends in a path to a provider's CLI; a CLI variable in a string, a
   *  template's text or a name. Code only: comments are not read. */
  function namedIn(file: string, text: string): string[] {
    const parsed = parse(text, { sourceType: 'module', plugins: ['typescript'], attachComment: false, errorRecovery: true })
    expect(parsed.errors ?? [], `${file} parses`).toEqual([])
    const ast = parsed as unknown as Record<string, unknown>
    const out: string[] = []
    const at = (n: Record<string, unknown>) => `${file}:${(n.loc as { start: { line: number } }).start.line}`
    const walk = (n: unknown): void => {
      if (!n || typeof n !== 'object') return
      if (Array.isArray(n)) { n.forEach(walk); return }
      const node = n as Record<string, unknown>
      if (typeof node.type === 'string') {
        const value = node.type === 'StringLiteral' ? (node.value as string)
          : node.type === 'TemplateElement' ? (node.value as { cooked: string }).cooked
            : null
        if (value !== null) {
          if (FLAG.test(value)) out.push(`${at(node)} flag ${value}`)
          if (CLI_PATH.test(value)) out.push(`${at(node)} path ${value}`)
          if (VARIABLE.test(value)) out.push(`${at(node)} variable ${value}`)
        }
        if (node.type === 'Identifier' && VARIABLE.test(node.name as string)) out.push(`${at(node)} variable ${node.name as string}`)
      }
      for (const [k, v] of Object.entries(node)) if (k !== 'loc' && k !== 'leadingComments' && k !== 'trailingComments' && k !== 'innerComments') walk(v)
    }
    walk(ast.program)
    return out
  }

  it('none in any file of the folder (index.ts and session.ts named them at d0be048e)', () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith('.ts'))
    expect(files).toEqual(expect.arrayContaining(['index.ts', 'session.ts', 'scripts.ts', 'machines.ts']))
    expect(files.flatMap(named)).toEqual([])
  })

  it('the scan sees each shape, and reads no comment (it is not blind)', () => {
    // Every provider's CLI name and variable prefix, from the app's own list.
    const [first, second] = PROVIDER_IDS
    const secondVariable = `${second.toUpperCase()}_HOME`
    const text = [
      "const a = ['--effort', `--model`, '-il', '--', 'hold --detach']",
      "env.CLAUDE_CODE_DISABLE_MOUSE = '1'",
      `const p = '/usr/local/bin/${first}'`,
      'const q = `${h}/' + second + '`',
      `const v = '${secondVariable}'`,
      `const w = probe.get('${first}') + claudePath`,
      "// '--continue' and CLAUDE_CODE_X in a comment are not read",
      `/* '/usr/local/bin/${first}' */`,
    ].join('\n')
    expect(namedIn('probe.ts', text)).toEqual([
      'probe.ts:1 flag --effort',
      'probe.ts:1 flag --model',
      'probe.ts:2 variable CLAUDE_CODE_DISABLE_MOUSE',
      `probe.ts:3 path /usr/local/bin/${first}`,
      `probe.ts:4 path /${second}`,
      `probe.ts:5 variable ${secondVariable}`,
    ])
  })
})

async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

describe('core asks the tab\'s provider, by its id, through the registry', () => {
  /** This test's log lines: each test has its own, so a late line of a tab an
   *  earlier test closed never lands in a later test's. */
  let logs: string[] = []
  let ssh: FakeSsh
  let store = ''
  const win = { webContents: { send() {} }, isDestroyed: () => false }
  /** The default provider, and another one. */
  const DEFAULT = DEFAULT_PROVIDER_ID
  const OTHER = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
  function plugIn(settings: Record<string, unknown> = {}): void {
    const mine: string[] = []
    logs = mine
    ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
    setRemoteHelperDeps({
      platform: 'win32',
      settings: () => settings,
      machines: { findByTarget: () => MACHINE, installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
      runner: ssh,
      bundledSha256: () => SHA,
      systemPrefersDark: () => true,
      log: (m) => mine.push(m),
    })
  }
  function provider(id: string, remoteLaunch?: ProviderRemoteLaunch): SessionProvider {
    return { id, displayName: `Fake ${id}`, resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }), detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [], resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, ...(remoteLaunch ? { remoteLaunch } : {}) } as unknown as SessionProvider
  }
  /** A remote launch that records what it was given. */
  function recording(program: string) {
    const calls: Array<{ step: string; options: RemoteLaunchOptions; machine: RemoteLaunchMachine; helper?: RemoteHelperCommands; reads?: readonly RemoteHostFile[] }> = []
    const launch: ProviderRemoteLaunch = {
      hostReads: (options, machine) => { calls.push({ step: 'hostReads', options, machine }); return [] },
      launch: (options, machine, helper, reads) => { calls.push({ step: 'launch', options, machine, helper, reads }); return { program, args: ['--x', 'y'], env: { FAKE_CLI_VAR: '1' }, files: [], statusKeep: [], hookKeep: [] } },
    }
    return { launch, calls }
  }

  afterEach(() => {
    setRemoteHelperDeps(null)
    if (store) rmSync(store, { recursive: true, force: true })
    store = ''
  })

  it('the tab\'s own provider id picks the package; its launch reaches the holder through core; the other package is not asked', async () => {
    const byDefault = recording('/opt/default-cli')
    const other = recording('/opt/other-cli')
    registerProvider(provider(DEFAULT, byDefault.launch))
    registerProvider(provider(OTHER, other.launch))
    plugIn({ theme: 'light', classicTerminalCopyPaste: false })
    const id = 'rl-by-id'
    store = mkdtempSync(join(tmpdir(), 'rh-launch-'))
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    ssh.host = {
      answer: (c) => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` } : { code: 1 }),
      bridge: () => holder.connect(),
    }
    const pty = remoteHelperPty(win, id, { provider: OTHER, ssh: { ...SSH_TAB, reconnect: true }, model: 'm1', effortLevel: 'high', permissionMode: 'plan', extraArgs: '-a b', disableAutoMemory: true }, 100, 30)
    expect(pty).not.toBeNull()
    expect(byDefault.calls).toEqual([])
    const sid = remoteSessionId(id)
    // No app side plugged in here: the app's tools are not served to it.
    const options: RemoteLaunchOptions = { model: 'm1', effortLevel: 'high', permissionMode: 'plan', extraArgs: '-a b', disableAutoMemory: true, reconnect: true, cwd: '/home/dev/work', settings: { theme: 'light', classicTerminalCopyPaste: false }, tools: false }
    const helper = { helperPath: `/home/dev/.aicc/${MACHINE.did}/helper/${MACHINE.helper.folder}/aicc-helper`, store: `/home/dev/.aicc/${MACHINE.did}/store`, sid, folder: `/home/dev/.aicc/${MACHINE.did}/sessions/${sid}` }
    expect(other.calls).toEqual([
      { step: 'hostReads', options, machine: MACHINE },
      { step: 'launch', options, machine: MACHINE, helper, reads: [] },
    ])
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const launch = holder.launch as { argv: string[]; cwd: string; env: Record<string, string> }
    expect(launch.argv).toEqual(['/bin/bash', '-il', '-c', 'exec "$0" "$@"', '/opt/other-cli', '--x', 'y'])
    expect(launch.cwd).toBe('/home/dev/work')
    expect(launch.env).toEqual({ HOME: '/home/dev', USER: 'dev', LOGNAME: 'dev', SHELL: '/bin/bash', PATH: MACHINE.path, LANG: 'C.UTF-8', TERM: 'xterm-256color', COLORTERM: 'truecolor', FAKE_CLI_VAR: '1', COLORFGBG: '0;15' })
    pty!.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('a tab that names no provider is the default provider\'s', () => {
    const byDefault = recording('/opt/default-cli')
    const other = recording('/opt/other-cli')
    registerProvider(provider(DEFAULT, byDefault.launch))
    registerProvider(provider(OTHER, other.launch))
    plugIn()
    const pty = remoteHelperPty(win, 'rl-default', { ssh: SSH_TAB }, 100, 30)
    expect(pty).not.toBeNull()
    expect(byDefault.calls.map((c) => c.step)).toEqual(['hostReads', 'launch'])
    expect(other.calls).toEqual([])
    pty!.kill()
  })

  const usualCases: Array<[string, () => SessionProvider, string]> = [
    ['a provider with no remote launch', () => provider(DEFAULT), `its provider (Fake ${DEFAULT}) has no launch through the session helper`],
    // Section 3.2: host reads and session files are carried, each checked before ssh starts.
    ['a host read out of its folder', () => provider(DEFAULT, { hostReads: () => [{ from: 'home', path: '.cli/../../etc/shadow' }], launch: () => { throw new Error('not reached') } }), 'its provider asks for a host file that cannot be read (its path is not plain names joined by /)'],
    ['a host read from no folder core knows', () => provider(DEFAULT, { hostReads: () => [{ from: 'root' as 'home', path: 'etc/shadow' }], launch: () => { throw new Error('not reached') } }), 'its provider asks for a host file that cannot be read (its folder is not home, cwd or checkout)'],
    ['a session file whose name is a path', () => provider(DEFAULT, { hostReads: () => [], launch: () => ({ program: '/opt/cli', args: [], env: {}, files: [{ name: '../settings.json', content: '{}' }], statusKeep: [], hookKeep: [] }) }), 'its provider gives a session file whose name is not a plain one, or is given twice'],
    ['a session file given twice', () => provider(DEFAULT, { hostReads: () => [], launch: () => ({ program: '/opt/cli', args: [], env: {}, files: [{ name: 'a.json', content: '{}' }, { name: 'a.json', content: '[]' }], statusKeep: [], hookKeep: [] }) }), 'its provider gives a session file whose name is not a plain one, or is given twice'],
    ['a launch that sets a variable core sets', () => provider(DEFAULT, { hostReads: () => [], launch: () => ({ program: '/opt/cli', args: [], env: { Path: '/elsewhere' }, files: [], statusKeep: [], hookKeep: [] }) }), 'the provider\'s launch sets Path, which the session helper\'s launch sets itself'],
    ['a launch that sets the terminal\'s scheme', () => provider(DEFAULT, { hostReads: () => [], launch: () => ({ program: '/opt/cli', args: [], env: { COLORFGBG: '1;2' }, files: [], statusKeep: [], hookKeep: [] }) }), 'the provider\'s launch sets COLORFGBG, which the session helper\'s launch sets itself'],
    ['a launch that throws', () => provider(DEFAULT, { hostReads: () => [], launch: () => { throw new Error('the package could not build it') } }), 'the package could not build it'],
  ]
  // 2.1.3-beta.38 (the remote cutover): each took the usual path until then
  // (a null answer, node-pty's); now nothing starts and the tab says why.
  for (const [name, make, why] of usualCases) {
    it(`${name}: nothing starts, nothing asked of the machine, and the log says why`, () => {
      registerProvider(make())
      plugIn()
      forgetRemoteHelperTab('rl-usual')
      expect(remoteHelperPty(win, 'rl-usual', { ssh: SSH_TAB }, 100, 30)).not.toBeNull()
      expect(remoteHelperFlowState('rl-usual')).toMatchObject({ nothing: true })
      expect(ssh.calls).toHaveLength(0)
      expect(logs).toEqual([`[remote-helper] rl-usual: nothing started, because ${why}`])
      forgetRemoteHelperTab('rl-usual')
    })
  }
})

describe('the session helper\'s commands and the spec core builds', () => {
  it('name the helper and the store by the layout scripts.ts keeps, under the home the check read', () => {
    expect(remoteHelperCommands(MACHINE, 'rmabc')).toEqual({ helperPath: `/home/dev/.aicc/${MACHINE.did}/helper/${MACHINE.helper.folder}/aicc-helper`, store: `/home/dev/.aicc/${MACHINE.did}/store`, sid: 'rmabc', folder: `/home/dev/.aicc/${MACHINE.did}/sessions/rmabc` })
    expect(remoteHelperCommands({ ...MACHINE, home: '/home/dev//' }, 'rmabc').store).toBe(`/home/dev/.aicc/${MACHINE.did}/store`)
  })

  it('core\'s own variables first, the package\'s next, the terminal\'s last; a package variable that is core\'s, in any case, is refused', () => {
    const spec = remoteLaunchSpec(MACHINE, { program: '/opt/cli', args: ['a'], env: { ONE: '1' } }, { COLORFGBG: '15;0' }, '~', 80, 24)
    expect(Object.keys(spec.env)).toEqual(['HOME', 'USER', 'LOGNAME', 'SHELL', 'PATH', 'LANG', 'TERM', 'COLORTERM', 'ONE', 'COLORFGBG'])
    for (const k of Object.keys(spec.env).filter((k) => k !== 'ONE')) {
      expect(() => remoteLaunchSpec(MACHINE, { program: '/opt/cli', args: [], env: { [k.toLowerCase()]: 'x' } }, { COLORFGBG: '15;0' }, '~', 80, 24)).toThrow(/sets itself/)
    }
  })
})

describe('the real Claude package carries the group', () => {
  it('its session surface is the one the registry hands core', () => {
    const pkg = createClaudePackage()
    expect(pkg.session.remoteLaunch).toBe(claudeRemoteLaunch)
    registerProvider(pkg.session)
    expect(tryGetProvider(pkg.id)?.remoteLaunch).toBe(claudeRemoteLaunch)
    // Section 3.2: the settings files whose hooks the session keeps, its own files, and its keep-lists.
    const o: RemoteLaunchOptions = { reconnect: false, cwd: '/home/dev', settings: null, tools: true }
    expect(claudeRemoteLaunch.hostReads(o, MACHINE)).toEqual([
      { from: 'home', path: '.claude/settings.json' },
      { from: 'cwd', path: '.claude/settings.json' },
      { from: 'cwd', path: '.claude/settings.local.json' },
      { from: 'checkout', path: '.claude/settings.local.json' },
      // 2.1.3-beta.21: the keybindings file of the folder the CLI uses, for its paste key.
      { from: 'home', path: '.claude/keybindings.json' },
    ])
    const l = claudeRemoteLaunch.launch(o, MACHINE, remoteHelperCommands(MACHINE, 'rmx0123456789'), [])
    expect(l.files.map((f) => f.name)).toEqual(['settings.json', 'mcp.json', ...PLUGIN_FLAT_NAMES])
    expect(claudeRemoteLaunch.launch({ ...o, tools: false }, MACHINE, remoteHelperCommands(MACHINE, 'rmx0123456789'), []).files.map((f) => f.name)).toEqual(['settings.json'])
    expect(l.statusKeep.length).toBeGreaterThan(0)
    expect(l.hookKeep).toContain('hook_event_name')
    expect(typeof claudeRemoteLaunch.statusLine).toBe('function')
  })
})

// A channel option and its channels on the session
// helper's launch: no shell reads them on the way (argv), so each word the user
// typed is one argument of Claude Code's, byte for byte, after the app's own.
// On a POSIX host whose login shell is of the sh family they ride the
// stand-in's `exec "$0" "$@"` as positional arguments, never re-read; on a
// Windows host an .exe takes them as its argument list, and an npm shim's
// cmd.exe line carries each in double quotes, holding no " or % to act on.
describe('a channel on the session helper\'s launch', () => {
  const CHANNELS = [
    '--dangerously-load-development-channels server:agent-orchestration',
    '--channels plugin:telegram@claude-plugins-official plugin:discord@claude-plugins-official',
    '--channels=plugin:telegram@claude-plugins-official --verbose',
  ]
  const sid = remoteSessionId('tab-1')
  for (const words of CHANNELS) {
    const typed = words.split(' ')
    it(`the CLI's arguments end with ${JSON.stringify(words)}, one argument each`, () => {
      const args = claudeRemoteLaunch.launch({ reconnect: false, cwd: '/home/dev', settings: null, tools: true, extraArgs: words }, MACHINE, remoteHelperCommands(MACHINE, 'rmx0123456789'), []).args
      expect(args.slice(-typed.length)).toEqual(typed)
      expect(args.indexOf('--mcp-config')).toBeLessThan(args.length - typed.length)
    })
    for (const m of [MACHINE, { ...MACHINE, shellIsSh: false, shell: '/usr/bin/fish' }]) {
      it(`${m.shell} host: the launch's argv ends with ${JSON.stringify(words)}, one argument each, on a reconnect too`, () => {
        for (const reconnect of [false, true]) {
          const spec = remoteLaunchOf(claudeRemoteLaunch, m, { ssh: { ...SSH_TAB, reconnect }, extraArgs: words }, null, () => true, sid, 100, 30, true).spec
          expect(spec.argv.slice(-typed.length)).toEqual(typed)
          expect(spec.line).toBeUndefined()
        }
      })
    }
  }
})

describe('a channel on a Windows host\'s session helper launch', () => {
  const WINDOWS: RemoteMachineRecord = {
    ...MACHINE, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops',
    shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe',
    path: '', lang: null, flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left',
  } as RemoteMachineRecord
  const typed = '--dangerously-load-development-channels server:agent-orchestration --channels=plugin:telegram@claude-plugins-official'.split(' ')
  it('an .exe takes them as its argument list, as typed', () => {
    expect(windowsProgramStart(WINDOWS, 'C:\\Users\\ops\\.local\\bin\\claude.exe', typed)).toEqual({ argv: ['C:\\Users\\ops\\.local\\bin\\claude.exe', ...typed] })
  })
  it('an npm shim\'s cmd.exe line carries each in double quotes, unchanged', () => {
    const start = windowsProgramStart(WINDOWS, 'C:\\Users\\ops\\AppData\\Roaming\\npm\\claude.cmd', typed)
    expect(start.line!.endsWith(`${typed.map((w) => ` "${w}"`).join('')}"`), start.line).toBe(true)
  })
})

// 2.1.3-beta.31, lane L16.2: each option the
// extra CLI arguments table allows (src/shared/extra-args.ts), taken by the
// rule, as the session helper's launch carries it: one argument of Claude
// Code's, byte for byte, after the app's own, on a POSIX host (argv, on a
// reconnect too) and on a Windows host (an .exe's argument list; an npm
// shim's cmd.exe line in double quotes, holding no " or %).
describe('each allowed option on the session helper\'s launch', () => {
  const ALLOWED: Array<[string, string]> = [
    // [macOS and Linux host form, Windows host form]
    ['--mcp-config=/home/dev/mcp/extra.json', '--mcp-config=C:\\mcp\\extra.json'],
    ['--strict-mcp-config', '--strict-mcp-config'],
    ['--plugin-dir=/home/dev/plugins/mine', '--plugin-dir=C:\\plugins\\mine'],
    ['--plugin-dir-no-mcp=/opt/plugins/mine', '--plugin-dir-no-mcp=D:/plugins/mine'],
    ['--agent=reviewer', '--agent=reviewer'],
    ['--teammate-mode=in-process', '--teammate-mode=in-process'],
    ['--allow-dangerously-skip-permissions', '--allow-dangerously-skip-permissions'],
  ]
  const WINDOWS: RemoteMachineRecord = {
    ...MACHINE, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops',
    shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe',
    path: '', lang: null, flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left',
  } as RemoteMachineRecord
  const sid = remoteSessionId('tab-allowed')
  it('the list is every allowed row of the table', () => {
    const names = ALLOWED.map(([w]) => w.replace(/=.*$/, '').slice(2)).sort()
    expect(names).toEqual(CLAUDE_ARG_TABLE.filter((r) => r.decision === 'allow').flatMap((r) => r.names).sort())
  })
  for (const [posix, win] of ALLOWED) {
    const posixTyped = ['--verbose', posix]
    const winTyped = ['--verbose', win]
    it(`${posix}: taken by the rule, in either form`, () => {
      expect(claudeExtraArgsProblem(posixTyped.join(' '))).toBeNull()
      expect(claudeExtraArgsProblem(winTyped.join(' '))).toBeNull()
    })
    it(`POSIX host: the CLI's arguments and the launch's argv end with ${posix}, on a reconnect too`, () => {
      const args = claudeRemoteLaunch.launch({ reconnect: false, cwd: '/home/dev', settings: null, tools: true, extraArgs: posixTyped.join(' ') }, MACHINE, remoteHelperCommands(MACHINE, 'rmx0123456789'), []).args
      expect(args.slice(-2)).toEqual(posixTyped)
      expect(args.indexOf('--mcp-config')).toBeLessThan(args.length - 2)
      for (const reconnect of [false, true]) {
        const spec = remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh: { ...SSH_TAB, reconnect }, extraArgs: posixTyped.join(' ') }, null, () => true, sid, 100, 30, true).spec
        expect(spec.argv.slice(-2)).toEqual(posixTyped)
      }
    })
    it(`Windows host: ${win} as an .exe's argument, and in double quotes on an npm shim's line`, () => {
      expect(windowsProgramStart(WINDOWS, 'C:\\Users\\ops\\.local\\bin\\claude.exe', winTyped)).toEqual({ argv: ['C:\\Users\\ops\\.local\\bin\\claude.exe', ...winTyped] })
      const start = windowsProgramStart(WINDOWS, 'C:\\Users\\ops\\AppData\\Roaming\\npm\\claude.cmd', winTyped)
      expect(start.line!.endsWith(`${winTyped.map((w) => ` "${w}"`).join('')}"`), start.line).toBe(true)
      expect(win).not.toMatch(/["%]/)
    })
  }
})

describe('a start on an added account reads the user\'s own settings file for the program\'s settings part (ADR-068)', () => {
  /** A made-up program whose accounts take the user's settings, and whose launch asks for no file of its own. */
  const part = { file: 'prefs.toml', accountFolder: '', whole: false, compose: () => ({ text: null, leftOut: [], own: [] }) }
  const third = {
    ...claudeRemoteLaunch,
    hostReads: () => [],
    accounts: () => ({ ...claudeRemoteLaunch.accounts!(), settings: part, links: { home: '.third', folders: [], files: [] } }),
  } as unknown as ProviderRemoteLaunch
  const without = { ...third, accounts: () => ({ ...claudeRemoteLaunch.accounts!(), settings: undefined }) } as unknown as ProviderRemoteLaunch
  const folder = { configDir: `${MACHINE.home}/.aicc/accounts/p1` }
  const reads = (via: ProviderRemoteLaunch, launchAs: { configDir?: string; signIn?: Record<string, never> }) =>
    remoteLaunchOf(via, MACHINE, { ssh: SSH_TAB }, null, () => true, remoteSessionId('set-tab'), 100, 30, false, false, launchAs).reads

  it('asks the file under the program\'s home, only for a session in an account\'s own folder', () => {
    // A file of the program's own (not `whole`): the account's is read too, to be composed with the user's.
    expect(reads(third, folder)).toEqual([{ from: 'home', path: '.third/prefs.toml' }, { from: 'home', path: '.aicc/accounts/p1/prefs.toml' }])
    // A copy of the app's: only the user's.
    const copy = { ...third, accounts: () => ({ ...third.accounts!(), settings: { ...part, whole: true } }) } as unknown as ProviderRemoteLaunch
    expect(reads(copy, folder)).toEqual([{ from: 'home', path: '.third/prefs.toml' }])
    expect(reads(third, {})).toEqual([])
    expect(reads(third, { ...folder, signIn: {} })).toEqual([])
    expect(reads(without, folder)).toEqual([])
  })

  it('does not ask a file the program\'s launch reads already', () => {
    const settings = reads(claudeRemoteLaunch, folder).filter((r) => r.from === 'home' && r.path === '.claude/settings.json')
    expect(settings.length).toBe(1)
  })
})
