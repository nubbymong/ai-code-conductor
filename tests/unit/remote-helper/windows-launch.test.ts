/**
 * 2.1.3-beta.30, plan lane L6 (ADR-030 D10): what a tab starts
 * on a Windows machine through the session helper. Pure: the launch specs
 * session.ts builds from a Windows record, read as the holder takes them
 * (session-helper/protocol.ts checkLaunch, on the Windows rules).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { BUNDLED_CONSOLE_UNUSABLE, HOLDER_LAUNCH_FAILED, RemoteHelperPty, remoteCwd, remoteHelperCommands, remoteLaunchSpec, remotePlainLaunchSpec, remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { checkLaunch, type HolderRecord, type LaunchSpec } from '../../../src/main/session-helper/protocol'
import { FakeHolder } from '../main/session-helper-fake-holder'
import type { ExecCall, FakeAnswer } from './fake-ssh'
import { testReach } from './reach-fixtures'
import { FakeWindowsSsh } from './fake-ssh-windows'

const SHA = 'a'.repeat(64)
const POSIX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
/** A Windows record as L5's provision writes one (machines.ts). */
const WINDOWS: RemoteMachineRecord = {
  ...POSIX, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops',
  shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe',
  path: '', lang: null, helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left',
}
const CLI = { program: 'C:\\Users\\ops\\.local\\bin\\claude.exe', args: ['--model', 'opus'], env: { CLAUDE_CODE_DISABLE_MOUSE: '1' } }
const TERMINAL = { COLORFGBG: '15;0' }
/** The POSIX account's names, and any Path, in any case. */
const NEVER_ON_WINDOWS = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'PATH']

describe('L6.1: a Windows machine\'s folders, by its own rules', () => {
  it('the session\'s folder: the remote path under the home, `/` read as `\\`, a drive path or a share kept, a root path on the home\'s drive', () => {
    const home = 'C:\\Users\\ops'
    const table: Array<[string | undefined, string]> = [
      [undefined, home], ['', home], ['  ', home], ['~', home],
      ['~\\work', 'C:\\Users\\ops\\work'], ['~/work/app', 'C:\\Users\\ops\\work\\app'],
      ['work', 'C:\\Users\\ops\\work'], ['my work\\b\u00e9b\u00e9', 'C:\\Users\\ops\\my work\\b\u00e9b\u00e9'],
      ['D:\\src\\app', 'D:\\src\\app'], ['d:/src/app', 'd:\\src\\app'], ['\\\\server\\share\\x', '\\\\server\\share\\x'],
      ['\\src', 'C:\\src'], ['/src', 'C:\\src'],
    ]
    for (const [path, want] of table) expect(remoteCwd(path, home), String(path)).toBe(want)
    expect(remoteCwd('~\\work', 'C:\\Users\\ops\\')).toBe('C:\\Users\\ops\\work')
    expect(remoteCwd('work', 'D:\\')).toBe('D:\\work')
    // A POSIX home reads as before.
    expect(remoteCwd('~/work', '/home/dev')).toBe('/home/dev/work')
    expect(remoteCwd('work', '/home/dev/')).toBe('/home/dev/work')
  })

  it('the helper\'s commands: the Windows table\'s layout in the profile\'s local application data folder, the helper an .exe', () => {
    const sid = `rm${'1'.repeat(30)}`
    const device = `C:\\Users\\ops\\AppData\\Local\\aicc\\${WINDOWS.did}`
    expect(remoteHelperCommands(WINDOWS, sid)).toEqual({
      helperPath: `${device}\\helper\\${WINDOWS.helper.folder}\\aicc-helper.exe`, store: `${device}\\store`, sid, folder: `${device}\\sessions\\${sid}`,
    })
    expect(remoteHelperCommands({ ...WINDOWS, home: 'C:\\Users\\b\u00e9b\u00e9 o\'k\\' }, sid).store).toBe(`C:\\Users\\b\u00e9b\u00e9 o'k\\AppData\\Local\\aicc\\${WINDOWS.did}\\store`)
    // A POSIX machine's as before.
    expect(remoteHelperCommands(POSIX, sid).helperPath).toBe(`/home/dev/.aicc/${POSIX.did}/helper/${POSIX.helper.folder}/aicc-helper`)
  })
})

describe('L6.1: a launch on a Windows machine is on its holder\'s own environment (plan C11)', () => {
  it('a CLI\'s launch asks for `envBase: own`, carries TERM and its own variables, and no POSIX name or Path', () => {
    const spec = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~\\work', 80, 24)
    expect(spec.envBase).toBe('own')
    expect(spec.pathFirst).toBeUndefined()
    expect(spec.env).toMatchObject({ TERM: 'xterm-256color', COLORTERM: 'truecolor', COLORFGBG: '15;0', CLAUDE_CODE_DISABLE_MOUSE: '1' })
    for (const name of Object.keys(spec.env)) expect(NEVER_ON_WINDOWS, name).not.toContain(name.toUpperCase())
    expect(checkLaunch(spec, 'windows')).toBeNull()
    // A POSIX machine's launch is as before: no envBase, its account's names.
    const posix = remoteLaunchSpec(POSIX, { ...CLI, program: '/home/dev/.local/bin/claude' }, TERMINAL, '~/work', 80, 24)
    expect(posix.envBase).toBeUndefined()
    expect(posix.env).toMatchObject({ HOME: '/home/dev', USER: 'dev', LOGNAME: 'dev', SHELL: '/bin/bash', PATH: POSIX.path, LANG: 'C.UTF-8' })
  })

  it('a provider\'s or a terminal\'s variable that names a POSIX account\'s name or Path, in any case, is refused there (it would replace the host\'s own)', () => {
    for (const name of ['Path', 'PATH', 'path', 'HOME', 'Home', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'TERM', 'colorterm', 'COLORFGBG']) {
      expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, env: { [name]: 'x' } }, TERMINAL, undefined, 80, 24), name).toThrow(/sets itself/)
    }
    // On a POSIX machine HOME and PATH are the launch's own too; LANG is.
    expect(() => remoteLaunchSpec(POSIX, { ...CLI, env: { Path: 'x' } }, TERMINAL, undefined, 80, 24)).toThrow(/sets itself/)
  })

  it('a plain terminal\'s launch is on the holder\'s own environment too, with no POSIX name', () => {
    const spec = remotePlainLaunchSpec(WINDOWS, { partner: false }, TERMINAL, undefined, 80, 24)
    expect(spec.envBase).toBe('own')
    for (const name of Object.keys(spec.env)) expect(NEVER_ON_WINDOWS, name).not.toContain(name.toUpperCase())
    expect(remotePlainLaunchSpec(POSIX, { partner: false }, TERMINAL, undefined, 80, 24).envBase).toBeUndefined()
  })
})

describe('L6.2: how a program starts on a Windows machine (plan C6, C11)', () => {
  const CMD = 'C:\\Windows\\System32\\cmd.exe'
  const SHIM = 'C:\\Users\\ops\\AppData\\Roaming\\npm\\claude.cmd'
  const launch = (program: string, args: string[], m: RemoteMachineRecord = WINDOWS) => remoteLaunchSpec(m, { program, args, env: {} }, {}, undefined, 80, 24)
  /** Each character the plan names, alone and together. */
  const SPECIAL = ['%', '^', '&', '!', '"', '(', ')']

  it('an .exe starts by itself from its argument list, on the bundled ConPTY, and every special character stays whole (no shell reads it)', () => {
    const spec = launch(CLI.program, ['--model', 'opus'])
    expect(spec.argv).toEqual([CLI.program, '--model', 'opus'])
    expect(spec.line).toBeUndefined()
    expect(spec.conpty).toBe('bundled')
    expect(checkLaunch(spec, 'windows')).toBeNull()
    // A path with spaces, letters outside ASCII and each special character a
    // name may hold; an argument with each one, alone and together.
    const program = 'C:\\Program Files (x86)\\b\u00e9b\u00e9 & co\\50% ^up!\\claude.EXE'
    const args = [...SPECIAL, SPECIAL.join(''), 'two words', 'C:\\dir\\', '\u00e9\u4e2d']
    const odd = launch(program, args)
    expect(odd.argv).toEqual([program, ...args])
    expect(odd.line).toBeUndefined()
    expect(checkLaunch(odd, 'windows')).toBeNull()
  })

  it('a command file (an npm shim) starts as cmd.exe from the record\'s SystemRoot with its exact line: no AutoRun, no `!` expansion, each argument quoted', () => {
    const spec = launch(SHIM, ['--model', 'opus'])
    expect(spec.argv).toEqual([CMD])
    expect(spec.line).toBe(`"${CMD}" /d /v:off /s /c ""${SHIM}" "--model" "opus""`)
    expect(spec.conpty).toBe('bundled')
    expect(spec.envBase).toBe('own')
    expect(checkLaunch(spec, 'windows')).toBeNull()
    // Any case; no argument; .bat.
    expect(launch('C:\\x\\tool.CMD', []).line).toBe(`"${CMD}" /d /v:off /s /c ""C:\\x\\tool.CMD""`)
    expect(launch('C:\\x\\tool.bat', ['a']).argv).toEqual([CMD])
    // cmd.exe is never ComSpec's: always System32 under the record's SystemRoot.
    expect(launch(SHIM, [], { ...WINDOWS, systemRoot: 'D:\\WinNT\\' }).argv).toEqual(['D:\\WinNT\\System32\\cmd.exe'])
  })

  it('a command file\'s path with a space, letters outside ASCII, `!`, `(` or `)` starts; one with `" % & ^` or a control character is refused with a sentence', () => {
    for (const path of ['C:\\Program Files (x86)\\npm\\claude.cmd', 'C:\\Users\\b\u00e9b\u00e9\\npm!\\claude.cmd']) {
      const spec = launch(path, ['x'])
      expect(spec.line, path).toBe(`"${CMD}" /d /v:off /s /c ""${path}" "x""`)
      expect(checkLaunch(spec, 'windows'), path).toBeNull()
    }
    for (const c of ['%', '&', '^', '\u0007', '\u007f']) {
      expect(() => launch(`C:\\Users\\ops\\a${c}b\\claude.cmd`, []), JSON.stringify(c)).toThrow(/holds a character cmd\.exe would act on \(" % & \^ or a control character\)/)
    }
    // A `"` is no part of any Windows path at all.
    expect(() => launch('C:\\Users\\ops\\a"b\\claude.cmd', [])).toThrow(/would act on/)
  })

  it('a value on a command file\'s line keeps `^ & ! ( )` and spaces inside its quotes; one with `%`, `"` or a control character is refused with a sentence', () => {
    const kept = ['^', '&', '!', '(', ')', '^&!()', 'two words', 'b\u00e9b\u00e9']
    const spec = launch(SHIM, kept)
    expect(spec.line).toBe(`"${CMD}" /d /v:off /s /c ""${SHIM}"${kept.map((a) => ` "${a}"`).join('')}"`)
    expect(checkLaunch(spec, 'windows')).toBeNull()
    for (const bad of ['%', '"', '50%', 'a"b', '%PATH%', 'a\nb', 'a\u0000b', 'a\tb']) {
      expect(() => launch(SHIM, ['--x', bad]), JSON.stringify(bad)).toThrow(/a value for .* holds a character cmd\.exe would act on \(% " or a control character\)/)
    }
  })

  it('backslashes at a value\'s end are doubled, so the closing quote stays a quote for the program the file starts; inside a value they stay as they are', () => {
    expect(launch(SHIM, ['C:\\dir\\']).line).toBe(`"${CMD}" /d /v:off /s /c ""${SHIM}" "C:\\dir\\\\""`)
    expect(launch(SHIM, ['a\\\\']).line).toBe(`"${CMD}" /d /v:off /s /c ""${SHIM}" "a\\\\\\\\""`)
    expect(launch(SHIM, ['C:\\a\\b']).line).toBe(`"${CMD}" /d /v:off /s /c ""${SHIM}" "C:\\a\\b""`)
  })

  it('anything else, a path that is not a full Windows path, or a record with no plain SystemRoot is refused with a sentence', () => {
    expect(() => launch('C:\\x\\claude.ps1', [])).toThrow(/neither a program \(\.exe\) nor a command file/)
    expect(() => launch('C:\\x\\claude', [])).toThrow(/neither a program/)
    expect(() => launch('npm\\claude.cmd', [])).toThrow(/not a full Windows path/)
    expect(() => launch('claude.exe', [])).toThrow(/not a full Windows path/)
    expect(() => launch('/usr/bin/claude.exe', [])).toThrow(/not a full Windows path/)
    // A name with a dot or a space at its end is not the name Windows opens.
    expect(() => launch('C:\\x\\claude.cmd.', [])).toThrow(/neither a program/)
    expect(() => launch('C:\\x\\claude.cmd \\y.exe', [])).toThrow(/not a full Windows path/)
    for (const systemRoot of [undefined, '', 'Windows', 'C:\\Win&dows', 'C:\\Win%dows', 'C:\\Win^dows']) {
      expect(() => launch(SHIM, [], { ...WINDOWS, systemRoot }), String(systemRoot)).toThrow(/keeps no plain Windows folder to start cmd\.exe from \(SystemRoot\); press Check/)
    }
    // An .exe needs no cmd.exe, so no SystemRoot either.
    expect(launch(CLI.program, [], { ...WINDOWS, systemRoot: undefined }).argv).toEqual([CLI.program])
  })

  it('a POSIX machine\'s launch is as before: through its login shell, no line, no ConPTY field', () => {
    const spec = remoteLaunchSpec(POSIX, { program: '/home/dev/.local/bin/claude', args: ['%', '^&!"()'], env: {} }, {}, undefined, 80, 24)
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', 'exec "$0" "$@"', '/home/dev/.local/bin/claude', '%', '^&!"()'])
    expect(spec.line).toBeUndefined()
    expect(spec.conpty).toBeUndefined()
  })
})

// The bundled ConPTY's one fallback (plan C6): a session-helper flow on a
// Windows record, with a fake ssh that answers either table and a fake holder.
describe('L6.2: a launch the holder cannot start on the bundled ConPTY starts once more on the system one', () => {
  let store: string
  beforeAll(() => { store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-win-launch-')) })
  afterAll(() => { fs.rmSync(store, { recursive: true, force: true }) })
  const until = async (what: string, ok: () => boolean, ms = 4000): Promise<void> => {
    const start = Date.now()
    while (!ok()) {
      if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
      await new Promise((r) => setTimeout(r, 10))
    }
  }
  const holdAnswer = (c: ExecCall, h: FakeHolder): FakeAnswer => {
    const record: HolderRecord = { ...h.record(), endpoint: `\\\\.\\pipe\\aicc-helper-${h.sid}-${'0123456789abcdef'.repeat(2)}` }
    return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify(record)}\n` }
  }
  async function start(id: string, refusals: Array<{ code: string; text: string }>, bundled = true, path?: string) {
    const sid = remoteSessionId(id)
    const holder = new FakeHolder(sid, id, store)
    holder.launchRefusals.push(...refusals)
    const ssh = new FakeWindowsSsh({ answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }), bridge: () => holder.connect() })
    const base = remoteLaunchSpec(WINDOWS, CLI, {}, path, 80, 24)
    expect(base.conpty).toBe('bundled')
    const { conpty: _bundled, ...system } = base
    const spec: LaunchSpec = bundled ? base : system
    const logs: string[] = []
    const pty = new RemoteHelperPty({ appPtyId: id, machine: WINDOWS, installId: 'f'.repeat(32), runner: ssh, spec, log: (m) => logs.push(m), reach: testReach({ runner: ssh, machine: WINDOWS, installId: 'f'.repeat(32), quickMs: [10] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })
    let out = ''
    pty.onData((d) => { out += d })
    let exit: number | null = null
    pty.onExit((e) => { exit = e.exitCode })
    const launches = () => holder.requests.filter((r) => r.t === 'term.launch')
    return { holder, pty, logs, out: () => out, exit: () => exit, launches }
  }
  const unusable = `${HOLDER_LAUNCH_FAILED}: ${BUNDLED_CONSOLE_UNUSABLE}: conpty.dll is not signed`

  it('its launch goes once more without `conpty`, the log and the tab say why, and the tab says that console keeps less scrollback', async () => {
    expect(BUNDLED_CONSOLE_UNUSABLE).toBe('the bundled ConPTY cannot be used')
    const t = await start('win-bundled-fallback', [{ code: 'io', text: unusable }])
    await until('the second launch', () => t.holder.launch !== null)
    expect(t.launches().map((r) => r.conpty ?? null)).toEqual(['bundled', null])
    await until('the note', () => t.out().includes('system console'))
    expect(t.out()).toContain(`[The bundled console could not be used on ${WINDOWS.host} (conpty.dll is not signed), so this terminal runs on the system console there, which keeps less scrollback.]`)
    expect(t.logs.join('\n')).toContain('the bundled ConPTY there cannot be used (conpty.dll is not signed); it is launched again on the system ConPTY')
    t.pty.kill()
    await t.pty.ended
  })

  // #925: an older holder's words are in the machine's language; only the number at their end is read. 267 is always the
  // folder's on Windows, 2 is the program's.
  it('a refusal over the folder, from an older holder by its number alone and from a newer one by its words', async () => {
    const old = await start('win-folder-old', [{ code: 'io', text: `${HOLDER_LAUNCH_FAILED}: CreateProcessW: Le nom de r\u00e9pertoire n'est pas valide. (os error 267)` }], true, '~\\work')
    await until('the end', () => old.exit() !== null)
    expect(old.out()).toContain(`[The folder C:\\Users\\ops\\work on ${WINDOWS.label} is not there or cannot be opened, so Claude Code was not started. If it is missing, make it there, then press Restart. Or close this tab, choose another folder under Folder in the config, and start it again.]`)
    const program = await start('win-folder-program', [{ code: 'io', text: `${HOLDER_LAUNCH_FAILED}: CreateProcessW: Le fichier sp\u00e9cifi\u00e9 est introuvable. (os error 2)` }], true, '~\\work')
    await until('the end', () => program.exit() !== null)
    expect(program.out()).toContain('could not start through the session helper')
    expect(program.out()).not.toContain('was not started')
    const newer = await start('win-folder-new', [{ code: 'io', text: `${HOLDER_LAUNCH_FAILED}: the folder cannot be opened: CreateProcessW: The directory name is invalid. (os error 267)` }], true, '~\\work')
    await until('the end', () => newer.exit() !== null)
    expect(newer.out()).toContain(`on ${WINDOWS.label} cannot be opened (no permission), so Claude Code was not started. Give ${WINDOWS.user} access to it there`)
  })

  it('only once: a second refusal is the start\'s end, with the holder\'s words', async () => {
    const t = await start('win-bundled-twice', [{ code: 'io', text: unusable }, { code: 'io', text: `${HOLDER_LAUNCH_FAILED}: Access is denied. (os error 5)` }])
    await until('the end', () => t.exit() !== null)
    expect(t.launches().map((r) => r.conpty ?? null)).toEqual(['bundled', null])
    expect(t.holder.launch).toBeNull()
  })

  it('any other refusal, or one for a launch that did not ask for the bundled ConPTY, is not retried here', async () => {
    const other = await start('win-bundled-other', [{ code: 'io', text: `${HOLDER_LAUNCH_FAILED}: Access is denied. (os error 5)` }])
    await until('the end', () => other.exit() !== null)
    expect(other.launches().map((r) => r.conpty ?? null)).toEqual(['bundled'])
    const notAsked = await start('win-bundled-not-asked', [{ code: 'io', text: unusable }], false)
    await until('the end', () => notAsked.exit() !== null)
    expect(notAsked.launches().map((r) => r.conpty ?? null)).toEqual([null])
    // The holder's own launch answer only: a bad-field naming those words is not it.
    const field = await start('win-bundled-field', [{ code: 'bad-field', text: unusable }])
    await until('the end', () => field.exit() !== null)
    expect(field.launches()).toHaveLength(1)
  })
})

describe('L6.4: a plain or partner terminal on a Windows machine starts its own ssh shell (plan C7)', () => {
  const CMD = 'C:\\Windows\\System32\\cmd.exe'

  it('cmd.exe (its DefaultShell, or none set) from System32 under the record\'s SystemRoot, by itself, on the holder\'s own environment and the bundled ConPTY', () => {
    const spec = remotePlainLaunchSpec(WINDOWS, { partner: false }, TERMINAL, '~\\work', 80, 24)
    expect(spec.argv).toEqual([CMD])
    expect(spec.line).toBeUndefined()
    // 2.1.3-beta.37 (the remote Terminal-only folder report): in its config's folder there, by Windows' rules.
    expect(spec.cwd).toBe('C:\\Users\\ops\\work')
    expect(spec.envBase).toBe('own')
    expect(spec.conpty).toBe('bundled')
    expect(checkLaunch(spec, 'windows')).toBeNull()
    // A SystemRoot with a space: still one program, no line.
    expect(remotePlainLaunchSpec({ ...WINDOWS, systemRoot: 'D:\\Win Dows' }, { partner: false }, {}, undefined, 80, 24).argv).toEqual(['D:\\Win Dows\\System32\\cmd.exe'])
  })

  it('a partner opens in the session\'s folder there, by Windows\' rules', () => {
    const spec = remotePlainLaunchSpec(WINDOWS, { partner: true }, TERMINAL, '~/my work/b\u00e9b\u00e9', 80, 24)
    expect(spec.argv).toEqual([CMD])
    expect(spec.cwd).toBe('C:\\Users\\ops\\my work\\b\u00e9b\u00e9')
    expect(checkLaunch(spec, 'windows')).toBeNull()
  })

  it('a Terminal only tab opens in its config\'s folder there too, by Windows\' rules; with none, in the home folder', () => {
    const spec = remotePlainLaunchSpec(WINDOWS, { partner: false }, TERMINAL, '~/my work/b\u00e9b\u00e9', 80, 24)
    expect(spec.cwd).toBe('C:\\Users\\ops\\my work\\b\u00e9b\u00e9')
    expect(checkLaunch(spec, 'windows')).toBeNull()
    expect(remotePlainLaunchSpec(WINDOWS, { partner: false }, TERMINAL, 'D:\\src', 80, 24).cwd).toBe('D:\\src')
    expect(remotePlainLaunchSpec(WINDOWS, { partner: false }, TERMINAL, undefined, 80, 24).cwd).toBe('C:\\Users\\ops')
    expect(remotePlainLaunchSpec({ ...WINDOWS, outerShell: 'powershell' }, { partner: false, postCommand: 'Set-Location C:\\work' }, TERMINAL, '~\\work', 80, 24).cwd).toBe('C:\\Users\\ops\\work')
  })

  it('Windows PowerShell as the ssh shell: the record\'s own powershell.exe', () => {
    const spec = remotePlainLaunchSpec({ ...WINDOWS, outerShell: 'powershell' }, { partner: false }, TERMINAL, undefined, 80, 24)
    expect(spec.argv).toEqual([WINDOWS.shell])
    expect(checkLaunch(spec, 'windows')).toBeNull()
  })

  it('PowerShell 7 or Git Bash, whose path the record does not keep, or no ssh shell read, is refused with a sentence that names it', () => {
    for (const [outerShell, name] of [['pwsh', 'PowerShell 7'], ['git-bash', 'Git Bash'], [undefined, 'not read']] as const) {
      expect(() => remotePlainLaunchSpec({ ...WINDOWS, outerShell }, { partner: false }, TERMINAL, undefined, 80, 24), String(outerShell)).toThrow(`the record of win.lan does not keep where its ssh shell (${name}) is, so a terminal there does not start through the session helper; press Check on its card`)
    }
    // A record whose shell is not Windows PowerShell's full path is not trusted as it.
    expect(() => remotePlainLaunchSpec({ ...WINDOWS, outerShell: 'powershell', shell: 'powershell.exe' }, { partner: false }, TERMINAL, undefined, 80, 24)).toThrow(/does not keep where its ssh shell \(Windows PowerShell\) is/)
    expect(() => remotePlainLaunchSpec({ ...WINDOWS, outerShell: 'cmd', systemRoot: undefined }, { partner: false }, TERMINAL, undefined, 80, 24)).toThrow(/SystemRoot/)
  })

  it('a POSIX machine\'s plain terminal is its login shell as before', () => {
    expect(remotePlainLaunchSpec(POSIX, { partner: false }, TERMINAL, undefined, 80, 24).argv).toEqual(['/bin/bash', '-il'])
    expect(remotePlainLaunchSpec({ ...POSIX, shell: '/usr/bin/fish', shellIsSh: false }, { partner: false }, TERMINAL, undefined, 80, 24).argv).toEqual(['/usr/bin/fish', '-l'])
  })
})
