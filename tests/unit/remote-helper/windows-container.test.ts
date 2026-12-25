/**
 * A container on a Windows machine with Docker Desktop (2.1.3-beta.39, containers under machines, PR 4): the forms
 * the machine's ssh shell takes, and a container tab's start and end as src/main/remote-helper/container.ts does them
 * from a Windows machine, against a fake ssh that answers each exec as the machine and a Linux container would.
 *
 * What the app's tests show here, and what they do not: the command forms and what the app asks and keeps are
 * shown below, and the container's own half (the script run in the container's shell, after one input line) is run
 * on a real sh in windows-container-frame-sh.test.ts and on a real engine in the Linux leg of the remote helper e2e
 * job. No Windows runner has Docker Desktop with Linux containers, so a Windows machine's real engine is NOT shown
 * in CI: windows-container-real-ps.test.ts runs these exact commands in a real powershell.exe against a stand-in engine.
 *
 * What each case proves:
 * - every host-side command is one of the Windows table's encoded commands (the same text under every ssh shell
 *   there), built from a checked name (letters, digits, `_ . -`, a letter or digit first) and a closed engine pair, and
 *   refused before ssh starts for anything else;
 * - a container exec carries no script text in the command (the budget of a Windows command is 2900 characters): the
 *   script's text is one line on the exec's input, which the container's shell reads and runs, and the rest of the
 *   input is the script's own;
 * - nothing of a sudo password is asked for or sent: a Windows machine has no sudo, whatever the entry says.
 */
import { createHash } from 'crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { containerDidOf, openContainer, provisionalRecord, resetContainers, sweepContainers, type ContainerDeps } from '../../../src/main/remote-helper/container'
import { hostScriptCommand, type ScriptContainer } from '../../../src/main/remote-helper/host-scripts'
import type { BundledHelpers, RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { hostHelperRow, type BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import { SCRIPT_NAMES, scriptCommand, scriptOnInput, scriptText } from '../../../src/main/remote-helper/scripts'
import {
  WINDOWS_COMMAND_PREFIX, WINDOWS_CONTAINER_FRAME, WINDOWS_LATER, WINDOWS_SCRIPT_MAX, WINDOWS_SCRIPT_NAMES, hasWindowsScript,
  windowsContainerExecCommand, windowsContainerExecText, windowsContainerExecValues, windowsScriptText,
} from '../../../src/main/remote-helper/scripts-windows'
import { WINDOWS_OUTER_SHELLS, type WindowsOuterShell } from '../../../src/main/remote-helper/host-flavour'
import type { ContainerEntry } from '../../../src/shared/container-entries'
import { result } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'
import type { ExecCall } from './fake-ssh'

const N = '0123456789abcdef0123456789abcdef'
const D = 'a'.repeat(32)
const I = 'b'.repeat(32)
const ID = 'ab'.repeat(32)
const SHA = 'c'.repeat(64)
const HOST_DID = '0123456789abcdef0123456789abcdef'
const SECRET = 'correct horse battery'
const HELPER_BYTES = Buffer.from('not a real helper, only bytes')
const FOLDER = `0.1.0-${SHA.slice(0, 12)}`

const decode = (command: string): string => Buffer.from(command.slice(WINDOWS_COMMAND_PREFIX.length), 'base64').toString('utf16le')
/** A text with its single-quoted strings emptied (`''` inside one is a quote). */
const bare = (text: string): string => text.replace(/'(?:[^']|'')*'/g, "''")
const KEYWORDS = new Set(['if', 'elseif', 'else', 'foreach', 'while', 'function', 'trap', 'try', 'catch', 'finally', 'exit', 'return', 'continue', 'break'])

/** What the Windows table forbids in a script (scripts-windows.ts C3), as scripts-windows.test.ts reads it: a pipeline, a call operator
 *  of the shell's own, a backtick, a double-quoted string; a Verb-Noun name; a command that is not a keyword or the script's own function. */
function callProblems(text: string): string[] {
  const b = bare(text)
  const problems: string[] = []
  if (/[|&`"]/.test(b)) problems.push('a pipeline, a call operator, a backtick or a double-quoted string')
  for (const m of b.matchAll(/(?<![\w$.:-])([A-Za-z]+-[A-Za-z]+)/g)) problems.push(`a Verb-Noun name: ${m[1]}`)
  for (const piece of b.split(/[\n;{}(]/)) {
    const first = /^\s*([A-Za-z][\w-]*)/.exec(piece)?.[1]
    if (first && !KEYWORDS.has(first.toLowerCase()) && !/^Aicc[A-Z][a-z]+$/.test(first)) problems.push(`a command: ${first}`)
  }
  return problems
}

const factsCommand = (shell: WindowsOuterShell | undefined, name = 'maps-dev', op = 'inspect', engine = 'docker', policy = 'plain') =>
  hostScriptCommand('container', [N, D, I, op, engine, policy, name], { flavour: 'windows', ...(shell ? { outerShell: shell } : {}) })

describe('the container script on a Windows machine', () => {
  it('is in the Windows table: the later list no longer holds it, and every other script it held it for is still named', () => {
    expect(hasWindowsScript('container')).toBe(true)
    expect(WINDOWS_SCRIPT_NAMES).toContain('container')
    expect(Object.keys(WINDOWS_LATER)).toEqual([])
    expect([...WINDOWS_SCRIPT_NAMES, ...Object.keys(WINDOWS_LATER)].sort()).toEqual([...SCRIPT_NAMES].sort())
  })

  for (const shell of WINDOWS_OUTER_SHELLS) {
    it(`under ${shell}: one encoded powershell command, only the characters no outer shell reads, the row's status carrier`, () => {
      const { command, status } = factsCommand(shell)
      expect(command.startsWith(WINDOWS_COMMAND_PREFIX)).toBe(true)
      expect(command).toMatch(/^[A-Za-z0-9+/=. -]+$/)
      expect(command.slice(WINDOWS_COMMAND_PREFIX.length).startsWith('JABFAHIAcgBvAHIA')).toBe(true)
      expect(status).toEqual({ kind: 'windows', nonce: N, carrier: 'line' })
      const text = decode(command)
      expect(text).toBe(windowsScriptText('container', [N, D, I, 'inspect', 'docker', 'plain', 'maps-dev']))
      expect(text).toContain("$C = 'maps-dev'")
      expect(text).toContain("$E = 'docker'")
      expect(text).toContain("$M = 'inspect'")
    })
  }

  it('an outer shell not read yet gets the same command (the form table\'s unread row)', () => {
    expect(factsCommand(undefined).command).toBe(factsCommand('cmd').command)
  })

  it('takes a name made of each allowed character, a letter or digit first, up to 255', () => {
    const allowed = ['a', 'Z', '0', '9x', 'maps-dev', 'maps.dev', 'maps_dev', 'A1_b2.c3-d4', 'a'.repeat(255)]
    for (const name of allowed) expect(() => factsCommand('cmd', name), name).not.toThrow()
    // Every allowed character, one at a time, after a first letter.
    for (const ch of [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.-']) expect(() => factsCommand('powershell', `x${ch}y`), ch).not.toThrow()
  })

  it('refuses any other name before ssh starts: a space, a quote, a shell character, a path, a non-ASCII letter, a bad first character, too long', () => {
    const refused = ['', ' ', 'a b', 'a"b', "a'b", 'a$b', 'a`b', 'a;b', 'a&b', 'a|b', 'a%b', 'a^b', 'a!b', 'a<b', 'a>b', 'a(b', 'a)b', 'a{b', 'a}b', 'a/b', 'a\\b', 'a:b', 'a,b', 'a=b', 'a\nb', 'a\rb', 'a\tb', 'a\u0000b', 'é', 'caf\u00e9', '-x', '.x', '_x', '..', 'a'.repeat(256)]
    for (const name of refused) expect(() => factsCommand('cmd', name), JSON.stringify(name)).toThrow(/container name/)
  })

  it('refuses an operation, an engine or a sudo policy outside the closed words, and takes no sudo at all', () => {
    expect(() => factsCommand('cmd', 'maps-dev', 'stop')).toThrow(/operation/)
    expect(() => factsCommand('cmd', 'maps-dev', 'inspect', 'rkt')).toThrow(/engine/)
    expect(() => factsCommand('cmd', 'maps-dev', 'inspect', 'docker', 'n')).toThrow(/sudo policy/)
    expect(() => factsCommand('cmd', 'maps-dev', 'inspect', 'docker', 'stdin')).toThrow(/sudo policy/)
    for (const op of ['inspect', 'start']) for (const engine of ['docker', 'podman']) expect(() => factsCommand('cmd', 'maps-dev', op, engine), `${op} ${engine}`).not.toThrow()
  })

  it('fits the command budget with the longest name, and holds no cmdlet, pipeline, call operator or double-quoted string of the shell\'s own', () => {
    for (const name of ['maps-dev', 'a'.repeat(255)]) {
      for (const op of ['inspect', 'start']) {
        const text = windowsScriptText('container', [N, D, I, op, 'podman', 'plain', name])
        expect(text.length, `${op} ${name.length}`).toBeLessThanOrEqual(WINDOWS_SCRIPT_MAX)
        expect(callProblems(text)).toEqual([])
      }
    }
  })

  it('looks for the engine only by its own two names, in the absolute folders of Path and in Docker Desktop\'s own, never the current folder', () => {
    const text = windowsScriptText('container', [N, D, I, 'inspect', 'docker', 'plain', 'maps-dev'])
    expect(text).toContain('[string]$env:Path')
    expect(text).toContain("[Environment]::GetFolderPath(38)+'\\Docker\\Docker\\resources\\bin'")
    // A folder counts only as a drive path; the program is named in full (never `docker` alone, which a process start would also look for in the current folder).
    expect(text).toContain("-like '?:\\*'")
    expect(text).toContain("+$E+'.exe'")
    // The answer: the engine's id, state and system; sudo is always plain.
    for (const word of ['AiccOut id ', 'AiccOut state ', 'AiccOut platform ', 'AiccOut sudo plain', 'AiccOut mac 0', 'no-engine', 'no-container', 'cannot-start']) expect(text).toContain(word)
  })

  it('a state the engine cannot read is no-container, as the sh script says (`st=$(...) || no no-container`), never a state of "unknown"', () => {
    const text = windowsScriptText('container', [N, D, I, 'inspect', 'docker', 'plain', 'maps-dev'])
    // The state's read is checked by its exit before its output is taken: a container removed between the id's read and this one is gone, not stopped.
    expect(text).toContain("{{.State.Status}} '+$f);if($q[0]){AiccNo 'no-container'};$s=$q[1];")
    // An answer that is not a state word (empty, or longer than any) is still read as unknown, as the sh script reads it.
    expect(text).toContain("if($s -cnotmatch '^[a-z]{1,32}$'){$s='unknown'}")
  })
})

/** Sample values of the scripts a container tab runs, each as scriptCommand takes them. */
const SAMPLES: Record<string, string[]> = {
  probe: [N, D, I],
  install: [N, D, I, '1733344'],
  commit: [N, D, I, FOLDER, 'f'.repeat(32)],
  discard: [N, D, I, 'f'.repeat(32)],
  remove: [N, D, I],
  version: [N, D, I, FOLDER, SHA],
  selftest: [N, D, I, FOLDER, SHA],
  list: [N, D, I, FOLDER, SHA],
  sweep: [N, D, I, FOLDER, SHA],
  hold: [N, D, I, FOLDER, SHA, 'session-0001', 'tab-1', 'away'],
  anchor: [N, D, I, FOLDER, SHA, 'session-0001', 'tab-1'],
  bridge: [N, D, I, FOLDER, SHA, 'session-0001'],
  // The tab's own reads and puts, run in the container through the same exec (session.ts files, unsession; host-reads.ts
  // reads and field; machines.ts tools, memory and cliread).
  files: [N, D, I, 'session-0001', 'shot.png:1234,note.txt:0'],
  // 2.1.3-beta.42 (PARI42 PR 6, D45): the plugin's tree, moved in the container after its files are written.
  plugin: [N, D, I, 'session-0001', 'plugin.json,sk-canvas.md,sk-plan.md,sk-vision.md'],
  // LEFT44 (c): a Codex tab's skills, placed in the container's own Codex folder after its files are written.
  homeskills: [N, D, I, 'session-0001', '.codex', 'sk-canvas.md,sk-plan.md,sk-vision.md'],
  unsession: [N, D, I, 'session-0001'],
  reads: [N, D, I],
  field: [N, D, I, FOLDER, SHA, '.claude.json', 'oauthAccount.emailAddress'],
  tools: [N, D, I, FOLDER, SHA],
  memory: [N, D, I, FOLDER, SHA],
  cliread: [N, D, I, 'claude', '--version', 'CLAUDE_CONFIG_DIR'],
}
/** The scripts that are the machine's own, never run through a container's exec: the container's facts (run on the machine), and the
 *  account, sign-out, journal, review and run scripts, which read or change the machine's own folders, and (MACP41 stage 7) the setup script, which asks
 *  the machine's own system what it needs. A new script is named in SAMPLES or here. */
const MACHINE_ONLY = ['container', 'accounts', 'account', 'signout', 'journals', 'carryservers', 'reviewread', 'run', 'setup']
const container = (outerShell?: WindowsOuterShell): ScriptContainer => ({ engine: 'docker', id: ID, sudo: 'plain', via: { ...(outerShell ? { outerShell } : {}) } })

describe('a container exec run from a Windows machine', () => {
  it('every sample is a command the sh table takes (so the container side is unchanged)', () => {
    for (const [name, values] of Object.entries(SAMPLES)) expect(() => scriptCommand(name as never, values), name).not.toThrow()
  })

  for (const shell of WINDOWS_OUTER_SHELLS) {
    it(`under ${shell}: the same encoded command, no script text in it, the text as the first input line`, () => {
      for (const [name, values] of Object.entries(SAMPLES)) {
        const { command, status, stdinHead } = hostScriptCommand(name as never, values, { flavour: 'posix', container: container(shell) })
        expect(command.startsWith(WINDOWS_COMMAND_PREFIX), name).toBe(true)
        expect(command, name).toMatch(/^[A-Za-z0-9+/=. -]+$/)
        expect(status).toEqual({ kind: 'windows', nonce: N, carrier: 'line' })
        // The script's own text is never in the command, only on the input: one printable ASCII line, no quote, no backslash.
        const text = decode(command)
        expect(text, name).not.toContain(scriptText(name as never).slice(0, 40))
        expect(stdinHead?.toString('ascii'), name).toBe(`${scriptText(name as never)}\n`)
        expect(stdinHead?.toString('ascii').slice(0, -1), name).toMatch(/^[\x20-\x7e]+$/)
        expect(stdinHead?.toString('ascii').slice(0, -1), name).not.toMatch(/['\\]/)
      }
    })
  }

  it('the encoded text carries the engine, the id, the script\'s name and its values, and starts the engine by .NET\'s process start, which quotes each word', () => {
    const values = SAMPLES.hold
    const { command } = hostScriptCommand('hold', values, { flavour: 'posix', container: container('cmd') })
    const text = decode(command)
    expect(text).toBe(windowsContainerExecText(windowsContainerExecValues('docker', ID, 'hold', values)))
    expect(text).toContain("$E = 'docker'")
    expect(text).toContain(`$K = '${ID}'`)
    expect(text).toContain("$S = 'hold'")
    // The values travel as one base64url value, one value to a line, decoded on the machine.
    const q = /\$Q = '([^']*)'/.exec(text)![1]
    expect(Buffer.from(q, 'base64url').toString('utf8').split('\n')).toEqual(values)
    // Form 2 always (the words hold double quotes, which a PowerShell call of a program would not pass whole).
    expect(text).toContain('function AiccGo')
    expect(text).toContain('$c=AiccGo')
    expect(text).not.toContain('& $P')
    // The frame is the container shell's own words, as one literal.
    expect(text).toContain(`'${WINDOWS_CONTAINER_FRAME}'`)
    expect(WINDOWS_CONTAINER_FRAME).toBe('IFS= read -r t; eval "$t"')
    expect(WINDOWS_CONTAINER_FRAME).not.toMatch(/['\\]/)
  })

  it('the exec\'s text is the one reviewed: its hash is pinned (any change to it is read again)', () => {
    const text = windowsContainerExecText(windowsContainerExecValues('docker', ID, 'hold', SAMPLES.hold))
    expect(createHash('sha256').update(text, 'utf8').digest('hex')).toBe('d26f7fe0b0d6307c4eabe3f30ae56772382170f9d964a852af92ac85e5efa145')
    expect(text.split('\n').slice(7, 8)[0]).toMatch(/^\$N = '[0-9a-f]{32}'; \$D = /)
  })

  it('every script a container tab runs fits the budget, with its longest values, and holds nothing the table forbids', () => {
    const longest: Record<string, string[]> = {
      ...SAMPLES,
      hold: [N, D, I, `1.2.3-${'r'.repeat(21)}-abcdefabcdef`, SHA, `s${'x'.repeat(31)}`, `L${'y'.repeat(127)}`, 'until-ended'],
      anchor: [N, D, I, `1.2.3-${'r'.repeat(21)}-abcdefabcdef`, SHA, `s${'x'.repeat(31)}`, `L${'y'.repeat(127)}`],
      // files carries the longest values of any: a session id, eight layout entries (a 64 character name and a nine digit size each); since stage 6 of lane MACP41 no folder and no stand-in word.
      files: [N, D, I, `s${'x'.repeat(31)}`, Array.from({ length: 8 }, (_, k) => `${String(k).repeat(64)}:999999999`).join(',')],
      unsession: [N, D, I, `s${'x'.repeat(31)}`],
      tools: [N, D, I, `1.2.3-${'r'.repeat(21)}-abcdefabcdef`, SHA],
      memory: [N, D, I, `1.2.3-${'r'.repeat(21)}-abcdefabcdef`, SHA],
      // The field is the provider's one fixed field (a file and a key of a few words); this one is far longer than any of them. The
      // patterns allow a field of two kilobytes, which no exec through a Windows machine can carry (it is refused, never cut).
      field: [N, D, I, `1.2.3-${'r'.repeat(21)}-abcdefabcdef`, SHA, `${'f'.repeat(120)}.json`, `${'k'.repeat(60)}.${'k'.repeat(60)}`],
      cliread: [N, D, I, 'a'.repeat(64), Array.from({ length: 8 }, () => `--${'w'.repeat(64)}`).join(','), 'V'.repeat(64)],
    }
    for (const [name, values] of Object.entries(longest)) {
      scriptCommand(name as never, values)
      const text = windowsContainerExecText(windowsContainerExecValues('podman', ID, name, values))
      expect(text.length, name).toBeLessThanOrEqual(WINDOWS_SCRIPT_MAX)
      expect(callProblems(text), name).toEqual([])
      expect(windowsContainerExecCommand(windowsContainerExecValues('podman', ID, name, values)).length, name).toBeLessThanOrEqual(8152)
    }
  })

  it('every script is a container tab\'s (in SAMPLES, so every case above and below holds for it) or the machine\'s own (named in MACHINE_ONLY)', () => {
    expect([...Object.keys(SAMPLES), ...MACHINE_ONLY].sort()).toEqual([...SCRIPT_NAMES].sort())
    // Every longest value is one the sh table takes, and each script has its longest.
    // (A script added later fails here until its values are named: the budget is checked for it too.)
  })

  it('refuses before ssh starts: a bad value, an id that is not 64 hex, an engine outside the pair, and the machine-side script run in a container', () => {
    expect(() => hostScriptCommand('commit', [N, D, I, 'bad;folder', 'f'.repeat(32)], { flavour: 'posix', container: container('cmd') })).toThrow(/helper folder/)
    expect(() => hostScriptCommand('probe', [N, D, I], { flavour: 'posix', container: { ...container('cmd'), id: 'not-hex' } })).toThrow(/not one the session helper takes/)
    expect(() => hostScriptCommand('probe', [N, D, I], { flavour: 'posix', container: { ...container('cmd'), engine: 'rkt' as never } })).toThrow(/not one the session helper takes/)
    expect(() => hostScriptCommand('container', [N, D, I, 'inspect', 'docker', 'plain', 'maps-dev'], { flavour: 'posix', container: container('cmd') })).toThrow(/machine-side/)
    // A Windows machine has no sudo: the engine's rights are the account's.
    expect(() => hostScriptCommand('probe', [N, D, I], { flavour: 'posix', container: { ...container('cmd'), sudo: 'n' } })).toThrow(/no sudo/)
    expect(() => hostScriptCommand('probe', [N, D, I], { flavour: 'posix', container: { ...container('cmd'), sudo: 'stdin', sudoLine: () => Buffer.from('x\n') } })).toThrow(/no sudo/)
  })

  it('a container asked of the Windows table itself says what is wrong: the container\'s own record is a POSIX one, which carries the Windows machine in `via`', () => {
    expect(() => hostScriptCommand('probe', [N, D, I], { flavour: 'windows', outerShell: 'cmd', container: container('cmd') })).toThrow(/container's own record is a POSIX one/)
    expect(() => hostScriptCommand('probe', [N, D, I], { flavour: 'windows', outerShell: 'cmd', container: container('cmd') })).not.toThrow(/only from a POSIX machine/)
  })

  it('a machine that is not Windows gets no head and no powershell: the sh exec is as it was', () => {
    const { command, stdinHead } = hostScriptCommand('remove', SAMPLES.remove, { flavour: 'posix', container: { engine: 'docker', id: ID, sudo: 'plain' } })
    expect(command).toBe(`docker exec -i ${ID} ${scriptCommand('remove', SAMPLES.remove)}`)
    expect(stdinHead).toBeUndefined()
  })

  it('but for the first contact, whose script is the first line of the exec\'s input, from a machine that is not Windows too', () => {
    const { command, stdinHead } = hostScriptCommand('probe', SAMPLES.probe, { flavour: 'posix', container: { engine: 'docker', id: ID, sudo: 'plain' } })
    expect(command).toBe(`docker exec -i ${ID} /bin/sh -s ${SAMPLES.probe.join(' ')}`)
    expect(stdinHead?.toString('ascii')).toBe(`${scriptText('probe')}\n`)
  })

  it('every other script\'s command is as it was: its text in the command, nothing on the input; the first contact alone goes on the input', () => {
    // The machine's own scripts, which no container runs, with values each takes (SAMPLES has the rest).
    const own: Record<string, string[]> = {
      container: [N, D, I, 'inspect', 'docker', 'plain', 'maps-dev'],
      accounts: [N, D, I, FOLDER, SHA, '.claude.json', '.claude/.credentials.json', '.claude.json', '.credentials.json', 'oauthAccount.emailAddress', 'a.b,c.d'],
      account: [N, D, I, 'work-1', 'make', '.claude', 'projects,todos', 'history.jsonl', 'settings.json', 'keep', 'any', '-', '-'],
      signout: [N, D, I, 'folder', 'work-1', 'CLAUDE_CONFIG_DIR', 'claude', 'auth,logout'],
      journals: [N, D, I, '.claude', '-home-dev-work', '7399b534-0d3c-4b55-9f2a-0123456789ab', '8043ebbf-1e2d-4c3b-8a79-ba9876543210'],
      carryservers: [N, D, I, '-', 'work-1', '.claude.json'],
      reviewread: [N, D, I],
      run: [N, D, I, FOLDER, SHA, '60'],
      setup: [N, D, I],
    }
    expect(Object.keys(own).sort()).toEqual([...MACHINE_ONLY].sort())
    const all: Record<string, string[]> = { ...SAMPLES, ...own }
    for (const name of SCRIPT_NAMES) {
      expect(scriptOnInput(name), name).toBe(name === 'probe')
      if (name === 'probe') continue
      const command = scriptCommand(name, all[name])
      expect(command, name).toBe(`/bin/sh -c '${scriptText(name)}' aicc ${all[name].join(' ')}`)
      expect(hostScriptCommand(name, all[name], { flavour: 'posix' }), name).toEqual({ command, status: { kind: 'posix' } })
    }
  })
})

// ── a tab's start and end from a Windows machine ────────────────────────────

const ROW = hostHelperRow('Linux', 'x86_64')!
const helper: BundledHostHelper = { id: ROW.id, path: ROW.path, file: `/x/${ROW.path}`, version: '0.1.0', sha256: SHA, size: HELPER_BYTES.length, folder: FOLDER }
const BUNDLED: BundledHelpers = { ok: true, helpers: [helper] }
const ENTRY: ContainerEntry = { name: 'maps-dev', engine: 'docker', sudo: true, mode: 'join', shell: 'bash', image: 'registry.example/maps-img:3', addedAt: 5 }
const WIN: RemoteMachineRecord = {
  did: HOST_DID, host: 'win-box.lan', port: 22, user: 'dev', label: 'Win box', addedAt: 1,
  os: 'Windows', arch: 'x86_64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false, claudePath: null,
  path: '', lang: null, helper: { path: ROW.path, version: '0.1.0', sha256: SHA, folder: FOLDER }, check: { at: 1, ok: true },
  flavour: 'windows', outerShell: 'powershell', systemRoot: 'C:\\Windows', containers: [ENTRY],
}

interface Scene { state: string; platform: 'linux' | 'windows'; noEngine: boolean; noContainer: boolean; placed: boolean; sessions: number; hostCalls: ExecCall[]; boxCalls: ExecCall[] }
let scene: Scene
let ssh: FakeWindowsSsh
let logs: string[]

function inBox(c: ExecCall): { stdout?: string; code?: number } {
  const n = c.values[0]
  switch (c.script) {
    case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'x86_64', home: '/root', shell: '/bin/bash', path: '/usr/bin:/bin', 'il-path': '/usr/local/bin:/usr/bin:/bin', lang: 'C.UTF-8', 'il-claude': '/usr/local/bin/claude' }) }
    case 'version': return scene.placed ? { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` } : { stdout: `AICC-HASH ${n} missing\n` }
    case 'install': return { stdout: result(n, { hash: SHA }) }
    case 'commit': scene.placed = true; return { stdout: result(n, {}) }
    case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} ${JSON.stringify({ ok: true, checks: [{ name: 'a', ok: true }] })}\n` }
    case 'sweep': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${result(n, {})}` }
    case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: Array.from({ length: scene.sessions }, (_, i) => ({ sid: `s${i}` })), removed: 0, skipped: 0 })}\n` }
    case 'remove': scene.placed = false; return { stdout: result(n, {}) }
    default: return { code: 1 }
  }
}
function onHost(c: ExecCall): { stdout?: string; code?: number } {
  const n = c.values[0]
  if (scene.noEngine) return { stdout: `AICC-RESULT ${n} end refused no-engine\n` }
  if (scene.noContainer || c.values[6] !== ENTRY.name) return { stdout: `AICC-RESULT ${n} end refused no-container\n` }
  if (scene.state !== 'running' && c.values[3] === 'start') scene.state = 'running'
  return { stdout: result(n, { id: ID, state: scene.state, platform: scene.platform, sudo: 'plain', mac: '0' }) }
}
const deps = (): ContainerDeps => ({ runner: ssh, installId: () => 'f'.repeat(32), bundled: async () => BUNDLED, log: (l) => logs.push(l), readFile: async () => HELPER_BYTES, now: () => 1_700_000_000_000, sleep: async () => {} })

beforeEach(() => {
  resetContainers()
  logs = []
  scene = { state: 'running', platform: 'linux', noEngine: false, noContainer: false, placed: false, sessions: 0, hostCalls: [], boxCalls: [] }
  ssh = new FakeWindowsSsh({
    answer: (c) => {
      if (c.script === 'container' && !c.container) { scene.hostCalls.push(c); return onHost(c) }
      if (c.container) { scene.boxCalls.push(c); return inBox(c) }
      return { code: 1 }
    },
  })
})
afterEach(() => resetContainers())

const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)) }

describe('opening a container from a Windows machine', () => {
  it('the record a tab launches from before its container is read is a Linux one: none of the Windows machine\'s own fields reach it', () => {
    const p = provisionalRecord({ ...WIN, jobReading: 'left', outerShellPath: 'C:\\Windows\\System32\\cmd.exe', local: 'C:\\Users\\dev\\AppData\\Local' })
    expect(p).toMatchObject({ os: 'Linux', home: '/', shell: '/bin/sh', shellIsSh: true })
    for (const k of ['flavour', 'outerShell', 'outerShellPath', 'jobReading', 'systemRoot', 'local', 'containers', 'container']) expect(p, k).not.toHaveProperty(k)
    expect(p.did).toBe(HOST_DID)
  })

  it('reads its facts with the Windows table\'s script, then places the helper through the engine\'s exec, each exec the encoded form with the script on its input', async () => {
    const r = await openContainer(deps(), WIN, ENTRY, SECRET)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    // The machine-side facts: the Windows table's script, and no sudo asked whatever the entry says.
    expect(scene.hostCalls).toHaveLength(1)
    expect(ssh.windows[0]).toBe(true)
    expect(scene.hostCalls[0].values.slice(3)).toEqual(['inspect', 'docker', 'plain', 'maps-dev'])
    expect(scene.hostCalls[0].stdin.length).toBe(0)
    // The container's execs: the same posix scripts, as the Linux container tab runs them.
    expect(scene.boxCalls.map((c) => c.script)).toEqual(['probe', 'version', 'install', 'commit', 'version', 'selftest'])
    const boxIndexes = ssh.calls.map((c, i) => (c.container ? i : -1)).filter((i) => i >= 0)
    expect(boxIndexes).toHaveLength(6)
    for (const i of boxIndexes) {
      expect(ssh.windows[i]).toBe(true)
      expect(ssh.forms[i]).toBe(2)
      expect(ssh.calls[i].container).toMatchObject({ engine: 'docker', id: ID, sudo: 'plain', frame: true })
      expect(ssh.heads[i]?.toString('ascii')).toBe(`${scriptText(ssh.calls[i].script)}\n`)
      expect(ssh.calls[i].command?.startsWith(WINDOWS_COMMAND_PREFIX)).toBe(true)
    }
    // The helper's bytes follow the text on the install's input.
    expect(scene.boxCalls[2].stdin.equals(HELPER_BYTES)).toBe(true)
    // The record the tab runs from is the container's, and says how its execs are made.
    expect(r.machine).toMatchObject({ os: 'Linux', home: '/root', shellIsSh: true })
    expect(r.machine.flavour).toBeUndefined()
    expect(r.machine.did).toBe(containerDidOf(HOST_DID, 'maps-dev'))
    expect(r.machine.container).toMatchObject({ engine: 'docker', id: ID, sudo: 'plain', via: { outerShell: 'powershell' } })
    expect(r.machine.container?.sudoLine).toBeUndefined()
  })

  it('a saved sudo password is not read, not sent and not logged: a Windows machine has no sudo', async () => {
    await openContainer(deps(), WIN, ENTRY, SECRET)
    for (const c of ssh.calls) {
      expect(c.stdin.toString('latin1')).not.toContain(SECRET)
      expect(c.args.join(' ')).not.toContain(SECRET)
      expect(c.command ?? '').not.toContain(SECRET)
    }
    for (const h of ssh.heads) expect(h?.toString('latin1') ?? '').not.toContain(SECRET)
    expect(logs.join('\n')).not.toContain(SECRET)
    expect(logs.join('\n')).toMatch(/the engine run by its user/)
  })

  it('a container with no engine on the machine is No engine; a name the engine has not is Not found; a Windows container is Not supported', async () => {
    scene.noEngine = true
    expect(await openContainer(deps(), WIN, ENTRY)).toMatchObject({ ok: false, reason: 'containerNoEngine' })
    scene.noEngine = false
    scene.noContainer = true
    expect(await openContainer(deps(), WIN, ENTRY)).toMatchObject({ ok: false, reason: 'containerNotFound' })
    scene.noContainer = false
    scene.platform = 'windows'
    expect(await openContainer(deps(), WIN, ENTRY)).toMatchObject({ ok: false, reason: 'containerNotSupported' })
    expect(scene.boxCalls).toHaveLength(0)
    // Each answer was read through the Windows table's script (the machine's own shell), never the sh table's.
    expect(scene.hostCalls).toHaveLength(3)
    expect(ssh.windows).toEqual([true, true, true])
    expect(ssh.forms).toEqual([1, 1, 1])
  })

  it('No engine on a Windows machine does not blame its sudo: a Windows machine has none, whatever its entry says', async () => {
    scene.noEngine = true
    expect(ENTRY.sudo).toBe(true)
    const r = await openContainer(deps(), WIN, ENTRY)
    expect(r).toMatchObject({ ok: false, reason: 'containerNoEngine' })
    if (!r.ok) {
      expect(r.why).not.toMatch(/sudo/)
      expect(r.why).toMatch(/container engine could not be run for it/)
    }
  })

  it('a stopped container its entry joins is Stopped; one it starts is started by the Windows script, then joined', async () => {
    scene.state = 'exited'
    expect(await openContainer(deps(), WIN, ENTRY)).toMatchObject({ ok: false, reason: 'containerStopped' })
    expect(scene.hostCalls.map((c) => c.values[3])).toEqual(['inspect'])
    scene.hostCalls.length = 0
    const entry: ContainerEntry = { ...ENTRY, mode: 'start' }
    const r = await openContainer(deps(), { ...WIN, containers: [entry] }, entry)
    expect(r.ok).toBe(true)
    expect(scene.hostCalls.map((c) => c.values[3])).toEqual(['inspect', 'start'])
    expect(ssh.windows.slice(0, 2)).toEqual([true, true])
  })

  it('the last session\'s end takes the helper\'s folder out through the same exec, after list says none is left', async () => {
    const r = await openContainer(deps(), WIN, ENTRY)
    if (!r.ok) throw new Error('not opened')
    scene.boxCalls.length = 0
    r.release()
    await settle()
    expect(scene.boxCalls.map((c) => c.script)).toEqual(['list', 'remove'])
    expect(scene.placed).toBe(false)
    expect(ssh.calls.filter((c) => c.container).every((c) => c.container?.frame === true)).toBe(true)
  })

  it('a Check\'s sweep reads each running container of the machine through the Windows script and the exec, with no sudo', async () => {
    scene.placed = true
    const s = await sweepContainers(deps(), WIN)
    expect(s).toMatchObject({ checked: 1, removed: 1, unread: 0 })
    expect(scene.hostCalls[0].values.slice(3)).toEqual(['inspect', 'docker', 'plain', 'maps-dev'])
    expect(scene.boxCalls.map((c) => c.script)).toEqual(['probe', 'sweep', 'list', 'remove'])
  })
})
