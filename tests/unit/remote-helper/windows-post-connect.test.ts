/**
 * 2.1.3-beta.30 (plan C7, step L6.5): a post-connect command on
 * a Windows machine, run by its ssh shell's own wrapper (session.ts
 * windowsCmdPlainLine, windowsCmdCliLine, POWERSHELL_PLAIN_SCRIPT,
 * powershellCliScript), the command carried in AICC_POST_CONNECT and never on
 * the line; and the three route rules that follow the shell (route.ts
 * postConnectShell, the opens-a-shell rule, `windowsSudo`), with a CLI tab's
 * command cmd.exe would let take the CLI's start (`windowsCmdLine`). The sh
 * wrappers and their rules read as before.
 *
 * PURE: launch specs and routes, no machine. The wrappers were run on a
 * Windows PC's own cmd.exe and Windows PowerShell for the lane's fragment.
 */
import { describe, it, expect } from 'vitest'
import { CMD_FOLDER_ENV, GIT_BASH_PLAIN_WRAPPER, GIT_BASH_TAKE_WRAPPER, GIT_BASH_WRAPPER_ENV, POST_CONNECT_CLI_WRAPPER, POST_CONNECT_ENV, POST_CONNECT_WRAPPER, POWERSHELL_PLAIN_SCRIPT, SUDO_ENV, powershellLiteral, remoteLaunchSpec, remotePlainLaunchSpec, windowsProgramStart } from '../../../src/main/remote-helper/session'
import { HELPER_ONLY_STEP, ROUTE_WHY, postConnectShell, routeSshTab, type RouteInput } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { checkLaunch } from '../../../src/main/session-helper/protocol'

const SHA = 'a'.repeat(64)
const POSIX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const PS = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const CMD = 'C:\\Windows\\System32\\cmd.exe'
/** A Windows record as L5's provision writes one (machines.ts), its ssh shell cmd.exe. */
const WINDOWS: RemoteMachineRecord = {
  ...POSIX, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops',
  shell: PS, shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe', logind: undefined,
  path: '', lang: null, helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left',
}
const WINDOWS_PS: RemoteMachineRecord = { ...WINDOWS, outerShell: 'powershell' }
const EXE = 'C:\\Users\\ops\\.local\\bin\\claude.exe'
const SHIM = 'C:\\Users\\ops\\AppData\\Roaming\\npm\\claude.cmd'
const CLI = { program: EXE, args: ['--settings', 'C:\\Users\\ops\\AppData\\Local\\aicc\\s\\settings.json'], env: { CLAUDE_CODE_DISABLE_MOUSE: '1' } }
const TERMINAL = { COLORFGBG: '15;0' }
const SUDO = { token: 'e'.repeat(64), helperPath: 'C:\\h\\aicc-helper.exe', store: 'C:\\h\\store', sid: 'f'.repeat(32) }
/** A command with each of the characters the launch tables hold. */
const SPECIALS = ['cd /d C:\\work', 'set X=50%', 'echo a^b', 'echo a & echo b', 'echo !x!', 'echo "q"', 'echo (p)', '$env:X = \'a\'; Write-Output "(b) & c"']
const decode = (b64: string): string => Buffer.from(b64, 'base64').toString('utf16le')

describe('route.ts postConnectShell: the shell that runs a post-connect command', () => {
  it('the sh family\'s login shell; a Windows machine\'s ssh shell when it is cmd.exe or Windows PowerShell; none otherwise', () => {
    expect(postConnectShell(POSIX)).toBe('sh')
    expect(postConnectShell({ ...POSIX, shell: '/usr/bin/fish', shellIsSh: false })).toBeUndefined()
    expect(postConnectShell(WINDOWS)).toBe('cmd')
    expect(postConnectShell(WINDOWS_PS)).toBe('powershell')
    for (const outerShell of ['pwsh', 'git-bash', undefined] as const) expect(postConnectShell({ ...WINDOWS, outerShell }), String(outerShell)).toBeUndefined()
    // A Windows record never reads as sh, whatever its shellIsSh says.
    expect(postConnectShell({ ...WINDOWS, shellIsSh: true, outerShell: 'pwsh' })).toBeUndefined()
  })
})

describe('a Terminal only tab\'s post-connect command on a Windows machine', () => {
  it('cmd.exe: its exact line, the same for every command; the command in the variable only', () => {
    for (const postCommand of SPECIALS) {
      const spec = remotePlainLaunchSpec(WINDOWS, { partner: false, postCommand }, TERMINAL, undefined, 80, 24, SUDO)
      expect(spec.argv).toEqual([CMD])
      expect(spec.line).toBe(`"${CMD}" /s /k "set "AICC_POST_CONNECT=" & %AICC_POST_CONNECT%"`)
      expect(spec.env[POST_CONNECT_ENV]).toBe(postCommand)
      expect(spec.line).not.toContain(postCommand)
      expect(spec.cwd).toBe('C:\\Users\\ops')
      expect(spec.envBase).toBe('own')
      expect(spec.conpty).toBe('bundled')
      // No sudo answer on Windows: none of its variables is sent.
      for (const k of Object.values(SUDO_ENV)) expect(spec.env, k).not.toHaveProperty(k)
      expect(checkLaunch(spec, 'windows')).toBeNull()
    }
  })

  it('Windows PowerShell: -NoExit with its fixed script, the same for every command; the command in the variable only', () => {
    for (const postCommand of SPECIALS) {
      const spec = remotePlainLaunchSpec(WINDOWS_PS, { partner: false, postCommand }, TERMINAL, undefined, 80, 24, SUDO)
      expect(spec.argv.slice(0, 3)).toEqual([PS, '-NoExit', '-EncodedCommand'])
      expect(spec.argv).toHaveLength(4)
      expect(decode(spec.argv[3])).toBe(POWERSHELL_PLAIN_SCRIPT)
      expect(spec.line).toBeUndefined()
      expect(spec.env[POST_CONNECT_ENV]).toBe(postCommand)
      for (const k of Object.values(SUDO_ENV)) expect(spec.env, k).not.toHaveProperty(k)
      expect(checkLaunch(spec, 'windows')).toBeNull()
    }
    expect(POWERSHELL_PLAIN_SCRIPT).toBe('$aicc_post_connect = $env:AICC_POST_CONNECT; Remove-Item -LiteralPath Env:AICC_POST_CONNECT; try { Invoke-Expression $aicc_post_connect } finally { Remove-Variable -Name aicc_post_connect -Scope Global -ErrorAction SilentlyContinue }')
  })

  it('PowerShell 7 or Git Bash as the ssh shell, its program not kept, runs none: a sentence that says to press Check (the route keeps such a tab on the usual path)', () => {
    for (const outerShell of ['pwsh', 'git-bash'] as const) {
      expect(() => remotePlainLaunchSpec({ ...WINDOWS, outerShell }, { partner: false, postCommand: 'cd C:\\work' }, TERMINAL, undefined, 80, 24)).toThrow('its Windows machine\'s record does not keep where its ssh shell is, so its post-connect command cannot run through the session helper; press Check on its card')
    }
  })

  it('the sh family\'s wrapper and its sudo variables, as before', () => {
    const spec = remotePlainLaunchSpec(POSIX, { partner: false, postCommand: 'sudo true' }, TERMINAL, undefined, 80, 24, SUDO)
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_WRAPPER, '/bin/bash'])
    expect(spec.env[SUDO_ENV.token]).toBe(SUDO.token)
  })
})

describe('a CLI tab\'s post-connect command on a Windows machine whose ssh shell is cmd.exe', () => {
  const pre = { command: 'conda activate dev', name: 'Claude Code' }

  it('its exact line: the command, then on success the session\'s folder and the CLI, exit after it; a line and a plain shell otherwise', () => {
    const spec = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, "~/my work O'Brien b\u00e9b\u00e9", 100, 30, undefined, pre, SUDO)
    const folder = "C:\\Users\\ops\\my work O'Brien b\u00e9b\u00e9"
    const plain = 'This is a plain shell on the machine: type exit to close the tab, or Restart it to try again.'
    const failed = `echo.& echo [The post-connect command failed, so Claude Code was not started. ${plain} If the command can fail for a harmless reason, end it with ^& ^(call ^) in the config's After connecting, run, and Claude Code starts anyway.]`
    const noFolder = `echo.& echo [The session's folder could not be opened, so Claude Code was not started. ${plain}]`
    expect(spec.argv).toEqual([CMD])
    // Lane L7 part 2f: the folder is in AICC_SESSION_FOLDER (CMD_FOLDER_ENV), never on the line.
    // Its fix round (the independent review): the CLI starts only when `cd /d` went there (`&&`); a
    // folder that is there but cannot be entered (no right to it, a network path cmd.exe will not make
    // current) says why instead (`||`), where before the CLI started in the home folder.
    expect(spec.line).toBe(`"${CMD}" /v:off /s /k "set "AICC_POST_CONNECT=" & set "AICC_SESSION_FOLDER=" & (call ) & %AICC_POST_CONNECT% & if errorlevel 1 (${failed}) else if not errorlevel 0 (${failed}) else if exist "%AICC_SESSION_FOLDER%\\" (cd /d "%AICC_SESSION_FOLDER%\\" && ("${EXE}" "--settings" "C:\\Users\\ops\\AppData\\Local\\aicc\\s\\settings.json" & exit) || (${noFolder})) else (${noFolder})"`)
    expect(CMD_FOLDER_ENV).toBe('AICC_SESSION_FOLDER')
    expect(spec.env[CMD_FOLDER_ENV]).toBe(folder)
    expect(spec.line).not.toContain('my work')
    expect(spec.env[POST_CONNECT_ENV]).toBe(pre.command)
    expect(spec.cwd).toBe('C:\\Users\\ops')
    for (const k of Object.values(SUDO_ENV)) expect(spec.env, k).not.toHaveProperty(k)
    expect(checkLaunch(spec, 'windows')).toBeNull()
  })

  it('every command, with each of % ^ & ! " ( ), gives the same line; only the variable holds it', () => {
    const line = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, undefined, pre).line
    for (const command of SPECIALS) {
      const spec = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, undefined, { ...pre, command })
      expect(spec.line, command).toBe(line)
      expect(spec.env[POST_CONNECT_ENV]).toBe(command)
    }
  })

  it('values with ^ & ! ( ) stay inside their quotes; a backslash run at a value\'s end doubled; a shim starts by its own path', () => {
    const spec = remoteLaunchSpec(WINDOWS, { ...CLI, program: SHIM, args: ['a^b', 'c&d', 'e!f', '(g)', 'C:\\x\\'] }, TERMINAL, '~', 100, 30, undefined, pre)
    expect(spec.line).toContain(`"${SHIM}" "a^b" "c&d" "e!f" "(g)" "C:\\x\\\\" & exit)`)
    expect(checkLaunch(spec, 'windows')).toBeNull()
  })

  it('a program, value or name with % or " (or a control character), and a shim cmd.exe would act on, are refused with a sentence', () => {
    const refused = /holds a character cmd\.exe would act on/
    for (const a of ['50%', 'say "hi"', 'a\tb', 'a\x7fb']) expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, args: [a] }, TERMINAL, '~', 100, 30, undefined, pre), JSON.stringify(a)).toThrow(refused)
    expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, program: 'C:\\t%x%\\claude.exe' }, TERMINAL, '~', 100, 30, undefined, pre)).toThrow(refused)
    expect(() => remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, undefined, { ...pre, name: 'a "b"' })).toThrow(refused)
    expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, program: 'C:\\a&b\\claude.cmd' }, TERMINAL, '~', 100, 30, undefined, pre)).toThrow(/holds a character cmd\.exe would act on \(" % & \^/)
  })
})

// Lane L7 part 2f (the owner's rule of 6 Dec 2026: any legal Windows account
// name and folder works end to end): the session's folder may hold % and every
// other character Windows allows in a path; it goes in AICC_SESSION_FOLDER, so
// the line is the same for every folder. What Windows forbids in a path, and a
// control character, are refused with a sentence, by the record's own flavour.
describe('the session\'s folder on a Windows machine whose ssh shell is cmd.exe (lane L7 part 2f)', () => {
  const pre = { command: 'conda activate dev', name: 'Claude Code' }
  // Lane L7 part 2g: the config's folder takes letters, digits, spaces, an apostrophe, . _ - ~ / and
  // on Windows \ and a drive; the machine's own home may hold what its account's name holds, so the
  // characters cmd.exe acts on are the home's here: [home, the config's folder, the variable's value].
  const HOSTILE: Array<[string, string, string]> = [
    ['C:\\Users\\50%', '~', 'C:\\Users\\50%'],
    ["C:\\Users\\Sean's $HOME `x` & y; (z) %PATH% !e ^f {g} #h ~i Zo\u00eb", '~', "C:\\Users\\Sean's $HOME `x` & y; (z) %PATH% !e ^f {g} #h ~i Zo\u00eb"],
    ['D:\\a %b% !c ^d &e (f) [g] ,h =i +j', '~/My Work', 'D:\\a %b% !c ^d &e (f) [g] ,h =i +j\\My Work'],
    ['C:\\Users\\ops', 'C:\\', 'C:'],
    ['C:\\Users\\ops', 'C:/Users/aicc sp/My Work', 'C:\\Users\\aicc sp\\My Work'],
    ['C:\\Users\\ops', "~/Sean O'Brien \u00e9t\u00e9", "C:\\Users\\ops\\Sean O'Brien \u00e9t\u00e9"],
  ]

  it('every folder Windows allows gives the same line; only the variable holds it, with no backslash at its end', () => {
    const line = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, undefined, pre).line
    for (const [home, remotePath, folder] of HOSTILE) {
      const spec = remoteLaunchSpec({ ...WINDOWS, home }, CLI, TERMINAL, remotePath, 100, 30, undefined, pre)
      expect(spec.line, remotePath).toBe(line)
      expect(spec.env[CMD_FOLDER_ENV], remotePath).toBe(folder)
      expect(checkLaunch(spec, 'windows'), remotePath).toBeNull()
    }
  })

  it('the variable is the launch\'s own: a provider that sets it is refused', () => {
    expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, env: { aicc_session_folder: 'x' } }, TERMINAL, '~', 100, 30, undefined, pre)).toThrow("the provider's launch sets aicc_session_folder, which the session helper's launch sets itself")
  })

  it('with no post-connect command, and on Windows PowerShell, no variable: the folder is the launch\'s folder, or a single-quoted literal', () => {
    const plain = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, "~/Sean's \u00e9t\u00e9", 100, 30)
    expect(plain.cwd).toBe("C:\\Users\\ops\\Sean's \u00e9t\u00e9")
    expect(plain.env).not.toHaveProperty(CMD_FOLDER_ENV)
    const ps = remoteLaunchSpec(WINDOWS_PS, CLI, TERMINAL, "~/Sean's \u00e9t\u00e9", 100, 30, undefined, pre)
    expect(ps.env).not.toHaveProperty(CMD_FOLDER_ENV)
    expect(decode(ps.argv[3])).toContain("Set-Location -LiteralPath 'C:\\Users\\ops\\Sean''s \u00e9t\u00e9'")
  })

  // Lane L7 part 2g (the orchestrator's decision of 6 Dec 2026): the config's folder by the door's
  // rule first (letters, digits, spaces, an apostrophe, . _ - ~ /, on a Windows machine \ and a
  // drive), by the machine RECORD's flavour, whatever the config says the machine is.
  it('a config folder outside the door\'s rule is refused with the door\'s words, whatever the config says the machine is', () => {
    const WINDOWS_TAKES = 'letters, digits, spaces, an apostrophe, . _ - ~ / \\ and a drive such as C:\\ at its start only'
    for (const [remotePath, words] of [
      ['~/a"b', '" (U+0022)'], ['~/a|b', '| (U+007C)'], ['~/a*b', '* (U+002A)'], ['~/a:b', ': (U+003A)'], ['~/50%', '% (U+0025)'], ['~/a&b', '& (U+0026)'],
      ['~/a\tb', 'a tab (U+0009)'], ['~/a\nb', 'a line end (U+000A)'],
    ]) {
      for (const [m, p] of [[WINDOWS, pre], [WINDOWS, undefined], [WINDOWS_PS, pre]] as const) {
        expect(() => remoteLaunchSpec(m, CLI, TERMINAL, remotePath, 100, 30, undefined, p), remotePath).toThrow(`the session's folder on win.lan cannot be started in through the session helper: the remote directory cannot hold ${words}: it takes ${WINDOWS_TAKES}`)
      }
    }
    // A POSIX machine refuses a backslash and a colon, which only a Windows machine takes, and a control character.
    expect(() => remoteLaunchSpec(POSIX, CLI, TERMINAL, 'C:\\x', 100, 30)).toThrow("the session's folder on rocky.lan cannot be started in through the session helper: the remote directory cannot hold : (U+003A)")
    expect(() => remoteLaunchSpec(POSIX, CLI, TERMINAL, '~/a\nb', 100, 30)).toThrow("the session's folder on rocky.lan cannot be started in through the session helper: the remote directory cannot hold a line end (U+000A)")
  })

  // Lane L7 part 2f's rule, kept by part 2g as the second layer: the whole folder, the machine's own
  // home in it, never a control character, and on a Windows machine nothing Windows forbids in a path.
  it('the machine\'s own home may hold what its account\'s name holds; a control character in it is refused', () => {
    expect(remoteLaunchSpec({ ...POSIX, home: '/home/a"b|c*d:e $f' }, CLI, TERMINAL, '~/My Work', 100, 30).cwd).toBe('/home/a"b|c*d:e $f/My Work')
    expect(remoteLaunchSpec({ ...WINDOWS, home: 'C:\\Users\\a $b %c% !d ^e &f (g)' }, CLI, TERMINAL, '~', 100, 30).cwd).toBe('C:\\Users\\a $b %c% !d ^e &f (g)')
    expect(() => remoteLaunchSpec({ ...POSIX, home: '/home/a\nb' }, CLI, TERMINAL, '~', 100, 30)).toThrow("the session's folder on rocky.lan cannot be started in through the session helper: it holds a control character (a line end, a tab, NUL or the like)")
  })
})

describe('a CLI tab\'s post-connect command on a Windows machine whose ssh shell is Windows PowerShell', () => {
  const pre = { command: 'conda activate dev', name: 'Claude Code' }

  it('-NoExit with its script: the command\'s last step read, then the folder, the CLI and exit with its status; a line otherwise', () => {
    // Lane L7 part 2g: a config's folder takes no bracket, so the one in the literal is the machine's own home's.
    const spec = remoteLaunchSpec({ ...WINDOWS_PS, home: 'C:\\Users\\ops\\o\'k (x86)' }, { ...CLI, args: ['it\'s', 'a\u2019b', 'a^b', 'c&d', 'e!f', '(g)', '50%x'.replace('%', '')] }, TERMINAL, '~', 100, 30, undefined, pre, SUDO)
    expect(spec.argv.slice(0, 3)).toEqual([PS, '-NoExit', '-EncodedCommand'])
    const script = decode(spec.argv[3])
    expect(script.split('\n')).toEqual([
      '$aicc_post_connect = $env:AICC_POST_CONNECT; Remove-Item -LiteralPath Env:AICC_POST_CONNECT',
      '$aicc_failed = $true',
      'try { Invoke-Expression ($aicc_post_connect + [char]10 + \'$global:aicc_failed = -not $?\') } catch { Write-Host $_ }',
      'Remove-Variable -Name aicc_post_connect -Scope Global -ErrorAction SilentlyContinue',
      'if ($aicc_failed) { Write-Host \'\'; Write-Host \'[The post-connect command failed, so Claude Code was not started. This is a plain shell on the machine: type exit to close the tab, or Restart it to try again. If the command can fail for a harmless reason, end it with ; $null in the config\'\'s After connecting, run, and Claude Code starts anyway.]\' }',
      // Lane L7 part 2f's fix round: a folder that is there but cannot be entered is refused as one that is not there.
      'elseif (-not (Test-Path -LiteralPath \'C:\\Users\\ops\\o\'\'k (x86)\' -PathType Container) -or -not $(try { [IO.Directory]::SetCurrentDirectory(\'C:\\Users\\ops\\o\'\'k (x86)\'); $true } catch { $false })) { Write-Host \'\'; Write-Host \'[The session\'\'s folder could not be opened, so Claude Code was not started. This is a plain shell on the machine: type exit to close the tab, or Restart it to try again.]\' }',
      `else { Set-Location -LiteralPath 'C:\\Users\\ops\\o''k (x86)'; Remove-Variable -Name aicc_failed -Scope Global -ErrorAction SilentlyContinue; & '${EXE}' 'it''s' 'a\u2019\u2019b' 'a^b' 'c&d' 'e!f' '(g)' '50x'; exit $LASTEXITCODE }`,
      'Remove-Variable -Name aicc_failed -Scope Global -ErrorAction SilentlyContinue',
    ])
    expect(spec.env[POST_CONNECT_ENV]).toBe(pre.command)
    for (const k of Object.values(SUDO_ENV)) expect(spec.env, k).not.toHaveProperty(k)
    expect(checkLaunch(spec, 'windows')).toBeNull()
  })

  it('every command, with each of % ^ & ! " ( ), gives the same script; only the variable holds it', () => {
    const argv = remoteLaunchSpec(WINDOWS_PS, CLI, TERMINAL, '~', 100, 30, undefined, pre).argv
    for (const command of SPECIALS) {
      const spec = remoteLaunchSpec(WINDOWS_PS, CLI, TERMINAL, '~', 100, 30, undefined, { ...pre, command })
      expect(spec.argv, command).toEqual(argv)
      expect(spec.env[POST_CONNECT_ENV]).toBe(command)
    }
  })

  it('a value with % " or a control character, an empty one and one ending in a backslash are refused with a sentence', () => {
    for (const a of ['50%', 'say "hi"', 'a\nb']) expect(() => remoteLaunchSpec(WINDOWS_PS, { ...CLI, args: [a] }, TERMINAL, '~', 100, 30, undefined, pre), JSON.stringify(a)).toThrow(/holds a character cmd\.exe would act on/)
    for (const a of ['', 'C:\\x\\']) expect(() => remoteLaunchSpec(WINDOWS_PS, { ...CLI, args: [a] }, TERMINAL, '~', 100, 30, undefined, pre), JSON.stringify(a)).toThrow(/is empty or ends in a backslash, which Windows PowerShell can pass on wrongly, so it is not started through the session helper/)
    expect(() => remoteLaunchSpec(WINDOWS_PS, { ...CLI, program: 'C:\\a^b\\claude.cmd' }, TERMINAL, '~', 100, 30, undefined, pre)).toThrow(/holds a character cmd\.exe would act on/)
  })

  // Lane L6's fix round (review MAJOR): Windows PowerShell quotes a value
  // only when it holds white space, and Windows runs a shim through cmd.exe
  // with no /d or /v:off, so `& '<shim>'` let cmd.exe act on & | < > ^ !
  // in a value (run on a Windows PowerShell 5.1: C:\Users\Tom&Co\x.json
  // arrived as C:\Users\Tom). A shim starts as cmd.exe with the holder's
  // exact line, through .NET.
  it('a shim starts as cmd.exe with its exact line through .NET, each of ^ & ! ( ) | < > in a value inside double quotes; % and " refused', () => {
    const values = ['C:\\Users\\Tom&Co\\x.json', 'a^b', 'e!f', '(g)', 'p|q', 'r<s', 't>u', 'v w', '', 'C:\\x\\', 'it\'s']
    const spec = remoteLaunchSpec(WINDOWS_PS, { ...CLI, program: SHIM, args: values }, TERMINAL, '~\\work', 100, 30, undefined, pre)
    expect(spec.argv.slice(0, 3)).toEqual([PS, '-NoExit', '-EncodedCommand'])
    const line = `"${CMD}" /d /v:off /s /c ""${SHIM}" "C:\\Users\\Tom&Co\\x.json" "a^b" "e!f" "(g)" "p|q" "r<s" "t>u" "v w" "" "C:\\x\\\\" "it's""`
    expect(windowsProgramStart(WINDOWS_PS, SHIM, values).line).toBe(line)
    const start = [
      '$aicc_start = New-Object System.Diagnostics.ProcessStartInfo',
      `$aicc_start.FileName = '${CMD}'`,
      `$aicc_start.Arguments = ${powershellLiteral(line.slice(`"${CMD}" `.length))}`,
      '$aicc_start.UseShellExecute = $false',
      '$aicc_start.WorkingDirectory = \'C:\\Users\\ops\\work\'',
      '$aicc_start = [System.Diagnostics.Process]::Start($aicc_start)',
      '$aicc_start.WaitForExit()',
      'exit $aicc_start.ExitCode',
    ].join('; ')
    expect(decode(spec.argv[3]).split('\n')[6]).toBe(`else { Set-Location -LiteralPath 'C:\\Users\\ops\\work'; Remove-Variable -Name aicc_failed -Scope Global -ErrorAction SilentlyContinue; ${start} }`)
    expect(decode(spec.argv[3])).not.toContain(`& '${SHIM}'`)
    expect(checkLaunch(spec, 'windows')).toBeNull()
    for (const a of ['50%', 'say "hi"', 'a\nb']) expect(() => remoteLaunchSpec(WINDOWS_PS, { ...CLI, program: SHIM, args: [a] }, TERMINAL, '~', 100, 30, undefined, pre), JSON.stringify(a)).toThrow(/holds a character cmd\.exe would act on/)
  })

  it('powershellLiteral doubles every quote PowerShell reads as a single quote, and nothing else', () => {
    expect(powershellLiteral('a\'b\u2018c\u2019d\u201ae\u201bf"g$h`i')).toBe('\'a\'\'b\u2018\u2018c\u2019\u2019d\u201a\u201ae\u201b\u201bf"g$h`i\'')
  })

  it('PowerShell 7 or Git Bash runs none: a sentence; the sh family\'s wrapper as before', () => {
    expect(() => remoteLaunchSpec({ ...WINDOWS, outerShell: 'pwsh' }, CLI, TERMINAL, '~', 100, 30, undefined, pre)).toThrow(/record does not keep where its ssh shell is, .*press Check on its card/)
    const posix = remoteLaunchSpec(POSIX, { ...CLI, program: '/home/dev/.local/bin/claude' }, {}, '~', 100, 30, undefined, pre, SUDO)
    expect(posix.argv.slice(0, 5)).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_CLI_WRAPPER, '/bin/bash'])
    expect(posix.env[SUDO_ENV.token]).toBe(SUDO.token)
  })
})

describe('the route rules follow the shell that runs the command (plan step L6.5)', () => {
  const PLAIN: SSHOptions = { host: 'win.lan', port: 22, username: 'ops', remotePath: '~', detachable: false }
  const route = (o: Partial<RouteInput>) => routeSshTab({ platform: 'win32', ssh: PLAIN, shellOnly: false, machine: WINDOWS, bundledSha256: () => SHA, ...o })
  const helper = (machine: RemoteMachineRecord) => ({ via: 'helper', machine, kind: 'away' })

  it('a post-connect command goes through the helper where cmd.exe or Windows PowerShell is the ssh shell; any other keeps the usual path', () => {
    for (const shellOnly of [false, true]) {
      expect(route({ shellOnly, ssh: { ...PLAIN, postCommand: 'cd /d C:\\work' } })).toEqual(helper(WINDOWS))
      expect(route({ shellOnly, machine: WINDOWS_PS, ssh: { ...PLAIN, postCommand: 'Set-Location C:\\work' } })).toEqual(helper(WINDOWS_PS))
      for (const outerShell of ['pwsh', 'git-bash', undefined] as const) {
        expect(route({ shellOnly, machine: { ...WINDOWS, outerShell }, ssh: { ...PLAIN, postCommand: 'cd C:\\work' } }), String(outerShell)).toEqual({ via: 'today', reason: 'windowsPostCommandShell', why: ROUTE_WHY.windowsPostCommandShell })
        expect(route({ shellOnly, helperOnly: true, machine: { ...WINDOWS, outerShell }, ssh: { ...PLAIN, postCommand: 'cd C:\\work' } }), String(outerShell)).toEqual({ via: 'nothing', reason: 'windowsPostCommandShell', why: ROUTE_WHY.windowsPostCommandShell, step: HELPER_ONLY_STEP.windowsPostCommandShell })
      }
    }
  })

  // 2.1.3-beta.39: a container on a POSIX machine is the helper's, in the container; on a Windows machine
  // (Docker Desktop, Windows containers) it stays on the usual path until PR 4 of the lane.
  it('a container on a Windows machine keeps the usual path, with words of its own; on a POSIX machine it goes through the helper in the container', () => {
    for (const machine of [WINDOWS, WINDOWS_PS, { ...WINDOWS, outerShell: 'pwsh' as const }]) {
      expect(route({ shellOnly: true, machine, ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } } })).toEqual({ via: 'today', reason: 'windowsContainer', why: ROUTE_WHY.windowsContainer })
    }
    expect(route({ shellOnly: true, machine: POSIX, ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } } })).toEqual({ ...helper(POSIX), container: expect.objectContaining({ entry: expect.objectContaining({ name: 'dev' }) }) })
  })

  // Lane L6's fix round (review MINOR): the POSIX words are as before the
  // lane, and each Windows case says what is true on a Windows machine.
  it('a POSIX machine outside the sh family keeps its words; the two Windows reasons are pinned, plain ASCII, each with its step', () => {
    const FISH = { ...POSIX, shell: '/usr/bin/fish', shellIsSh: false }
    expect(route({ machine: FISH, ssh: { ...PLAIN, postCommand: 'cd /srv' } })).toEqual({ via: 'today', reason: 'postCommandShell', why: ROUTE_WHY.postCommandShell })
    // A container's login shell is the container's: a machine whose own is not of the sh family still takes the tab there.
    expect(route({ shellOnly: true, machine: FISH, ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } } })).toEqual({ ...helper(FISH), container: expect.objectContaining({ entry: expect.objectContaining({ name: 'dev' }) }) })
    expect(ROUTE_WHY.postCommandShell).toBe('its machine\'s login shell is not of the sh family (bash, zsh, sh, dash, ksh, mksh, ash or yash), and the session helper runs a post-connect command only in one of those in this preview')
    expect(ROUTE_WHY.windowsPostCommandShell).toBe('its Windows machine\'s record does not keep where its ssh shell (its OpenSSH DefaultShell) is, and the session helper runs a post-connect command there only in that shell')
    expect(HELPER_ONLY_STEP.windowsPostCommandShell).toBe('press Check on the Machines page, then Restart')
    expect(ROUTE_WHY.windowsContainer).toBe('it enters a container, and the session helper enters none on a Windows machine in this preview')
    expect(HELPER_ONLY_STEP.windowsContainer).toBe('set its config\'s Runtime to On the host, then Restart')
    for (const w of [ROUTE_WHY.windowsPostCommandShell, HELPER_ONLY_STEP.windowsPostCommandShell, ROUTE_WHY.windowsContainer, HELPER_ONLY_STEP.windowsContainer]) {
      expect(w).toMatch(/^[\x20-\x7e]+$/)
      expect(w).not.toMatch(/Claude Code|usual SSH path| - /)
    }
  })

  it('the opens-a-shell rule reads a CLI tab\'s command as cmd.exe or PowerShell reads it', () => {
    for (const machine of [WINDOWS, WINDOWS_PS]) {
      for (const postCommand of ['pwsh', 'cmd /k', 'wsl', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoLogo', 'C:\\Windows\\System32\\bash.exe']) {
        expect(route({ machine, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'today', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens })
        // A Terminal only tab's shell comes after it either way.
        expect(route({ machine, shellOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(machine))
      }
      for (const postCommand of ['C:\\tools\\x.exe --go', 'pwsh -File C:\\s\\x.ps1', 'wsl ls']) expect(route({ machine, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(machine))
    }
    // The sh reader still reads a POSIX machine's.
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'su -' } })).toEqual({ via: 'today', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens })
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'C:\\Windows\\System32\\bash.exe' } })).toEqual(helper(POSIX))
  })

  it('cmd.exe: a CLI tab\'s command that would take the CLI\'s start keeps the usual path; a Terminal only tab\'s and PowerShell\'s do not', () => {
    for (const postCommand of ['rem x', 'if exist venv call venv\\Scripts\\activate.bat', 'echo "open', ':label', 'echo a)', 'cd x &', 'echo hi >', 'cd x & & echo b']) {
      expect(route({ ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'today', reason: 'windowsCmdLine', why: ROUTE_WHY.windowsCmdLine })
      expect(route({ helperOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'nothing', reason: 'windowsCmdLine', why: ROUTE_WHY.windowsCmdLine, step: HELPER_ONLY_STEP.windowsCmdLine })
      expect(route({ shellOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(WINDOWS))
      expect(route({ machine: WINDOWS_PS, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(WINDOWS_PS))
    }
    // Lane L6's fix round (review MINOR): the words name everything the reader reads.
    expect(ROUTE_WHY.windowsCmdLine).toBe('its post-connect command holds rem, if, for, a label or a line end, leaves a quote, a bracket or the line open, closes a bracket it did not open, or has an empty command or a redirection with no file, which on a Windows machine whose ssh shell is cmd.exe keeps the session helper from starting the CLI after it in this preview')
    expect(HELPER_ONLY_STEP.windowsCmdLine).toBe('make its config\'s post-connect command one line without rem, if, for or a label, with its quotes and brackets closed and each command and redirection whole, or remove it, then Restart')
    for (const w of [ROUTE_WHY.windowsCmdLine, HELPER_ONLY_STEP.windowsCmdLine]) expect(w).toMatch(/^[\x20-\x7e]+$/)
  })

  // 2.1.3-beta.38 (the remote cutover): such a tab kept the usual path until
  // then (windowsSudo, sudoNotByName); now every tab goes through the helper
  // all the same, and its sudo asks in the terminal.
  it('a saved sudo password with a post-connect command of its own goes through the helper on a Windows machine, whether or not the command names sudo', () => {
    for (const machine of [WINDOWS, WINDOWS_PS]) {
      for (const shellOnly of [false, true]) {
        for (const postCommand of ['sudo net session', 'cd C:\\work']) {
          expect(route({ machine, shellOnly, ssh: { ...PLAIN, postCommand, sudoPassword: 'pw' } }), postCommand).toEqual(helper(machine))
        }
      }
      // A tab with no usual path goes through the helper too.
      expect(route({ machine, helperOnly: true, ssh: { ...PLAIN, postCommand: 'cd C:\\work', sudoPassword: 'pw' } })).toEqual(helper(machine))
      // No post-connect command of its own: nothing to answer.
      expect(route({ machine, ssh: { ...PLAIN, sudoPassword: 'pw' } })).toEqual(helper(machine))
    }
    // A POSIX machine: through the helper, called by name or not.
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'cd /srv', sudoPassword: 'pw' } })).toEqual(helper(POSIX))
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'sudo true', sudoPassword: 'pw' } })).toEqual(helper(POSIX))
  })

  // Lane L6's fix round (review MAJOR): cmd.exe expands the variable that
  // carries the command once, so a %NAME% inside it is never expanded (run on
  // a Windows PC's cmd.exe), where the usual path's typed line expands it.
  it('cmd.exe: any tab\'s command that holds % keeps the usual path; PowerShell\'s and a POSIX machine\'s do not', () => {
    for (const postCommand of ['set PATH=%PATH%;C:\\tools', 'cd %USERPROFILE%\\src', 'echo 100%']) {
      expect(route({ ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'today', reason: 'windowsCmdPercent', why: ROUTE_WHY.windowsCmdPercent })
      expect(route({ shellOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'today', reason: 'windowsCmdPercent', why: ROUTE_WHY.windowsCmdPercent })
      expect(route({ shellOnly: true, partner: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'today', reason: 'windowsCmdPercent', why: ROUTE_WHY.windowsCmdPercent })
      expect(route({ helperOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'nothing', reason: 'windowsCmdPercent', why: ROUTE_WHY.windowsCmdPercent, step: HELPER_ONLY_STEP.windowsCmdPercent })
      expect(route({ machine: WINDOWS_PS, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(WINDOWS_PS))
    }
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'cd /srv/100%' } })).toEqual(helper(POSIX))
    // A command with no % goes through the helper, as before.
    expect(route({ ssh: { ...PLAIN, postCommand: 'set X=a & cd /d C:\\work' } })).toEqual(helper(WINDOWS))
    expect(ROUTE_WHY.windowsCmdPercent).toBe('its post-connect command holds %, and on a Windows machine whose ssh shell is cmd.exe the session helper runs it without expanding a %NAME% in it in this preview')
    expect(HELPER_ONLY_STEP.windowsCmdPercent).toBe('write its config\'s post-connect command without %, or remove it, then Restart')
    for (const w of [ROUTE_WHY.windowsCmdPercent, HELPER_ONLY_STEP.windowsCmdPercent]) expect(w).toMatch(/^[\x20-\x7e]+$/)
  })
})

// Lane L6's second fix round (review MAJOR F5(b), plan step L6.5): a machine
// whose ssh shell is PowerShell 7 or Git Bash, by the program its record
// keeps (machines.ts outerShellPath): its terminal starts that program, a
// post-connect command runs in it (PowerShell 7 as Windows PowerShell; Git
// Bash a Terminal only tab's by the sh wrapper), and a Git Bash CLI tab's
// command keeps the usual path with words of its own.
describe('PowerShell 7 and Git Bash as the ssh shell, by the program the record keeps', () => {
  const PWSH_PATH = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'
  const BASH_PATH = 'C:\\Program Files\\Git\\bin\\bash.exe'
  const PWSH: RemoteMachineRecord = { ...WINDOWS, outerShell: 'pwsh', outerShellPath: PWSH_PATH }
  const GIT_BASH: RemoteMachineRecord = { ...WINDOWS, outerShell: 'git-bash', outerShellPath: BASH_PATH }
  const PLAIN: SSHOptions = { host: 'win.lan', port: 22, username: 'ops', remotePath: '~', detachable: false }
  const route = (o: Partial<RouteInput>) => routeSshTab({ platform: 'win32', ssh: PLAIN, shellOnly: false, machine: WINDOWS, bundledSha256: () => SHA, ...o })
  const helper = (machine: RemoteMachineRecord) => ({ via: 'helper', machine, kind: 'away' })
  const encoded = (s: string): string => Buffer.from(s, 'utf16le').toString('base64')

  it('postConnectShell: that shell when the record keeps its program; none when it does not; cmd.exe and Windows PowerShell as before', () => {
    expect(postConnectShell(PWSH)).toBe('pwsh')
    expect(postConnectShell(GIT_BASH)).toBe('git-bash')
    expect(postConnectShell({ ...PWSH, outerShellPath: undefined })).toBeUndefined()
    expect(postConnectShell({ ...GIT_BASH, outerShellPath: '' })).toBeUndefined()
    expect(postConnectShell({ ...WINDOWS, outerShellPath: BASH_PATH })).toBe('cmd')
    expect(postConnectShell({ ...WINDOWS_PS, outerShellPath: PWSH_PATH })).toBe('powershell')
  })

  it('a terminal with no post-connect command starts that very program by itself, as ssh starts it; a program not that shell\'s is refused, press Check', () => {
    for (const m of [PWSH, GIT_BASH]) {
      const spec = remotePlainLaunchSpec(m, { partner: false }, TERMINAL, undefined, 80, 24)
      expect(spec.argv, m.outerShell).toEqual([m.outerShellPath])
      expect(spec.line).toBeUndefined()
      expect(checkLaunch(spec, 'windows')).toBeNull()
    }
    for (const m of [{ ...PWSH, outerShellPath: BASH_PATH }, { ...GIT_BASH, outerShellPath: PWSH_PATH }, { ...PWSH, outerShellPath: 'pwsh.exe' }, { ...GIT_BASH, outerShellPath: undefined }]) {
      expect(() => remotePlainLaunchSpec(m, { partner: false }, TERMINAL, undefined, 80, 24), String(m.outerShellPath)).toThrow(/^the record of win\.lan does not keep where its ssh shell \((PowerShell 7|Git Bash)\) is, so a terminal there does not start through the session helper; press Check on its card$/)
    }
  })

  it('PowerShell 7: a Terminal only tab\'s command by Windows PowerShell\'s fixed script, a CLI tab\'s by its CLI script, from the kept program, with its refusals', () => {
    const plain = remotePlainLaunchSpec(PWSH, { partner: false, postCommand: 'Set-Location C:\\work' }, TERMINAL, undefined, 80, 24)
    expect(plain.argv).toEqual([PWSH_PATH, '-NoExit', '-EncodedCommand', encoded(POWERSHELL_PLAIN_SCRIPT)])
    expect(plain.env[POST_CONNECT_ENV]).toBe('Set-Location C:\\work')
    expect(checkLaunch(plain, 'windows')).toBeNull()
    const pre = { command: 'Set-Location C:\\work', name: 'Claude Code' }
    const cli = remoteLaunchSpec(PWSH, CLI, TERMINAL, '~', 100, 30, undefined, pre)
    const ps = remoteLaunchSpec(WINDOWS_PS, CLI, TERMINAL, '~', 100, 30, undefined, pre)
    expect(cli.argv[0]).toBe(PWSH_PATH)
    expect(cli.argv.slice(1)).toEqual(ps.argv.slice(1))
    expect(cli.argv.slice(1, 3)).toEqual(['-NoExit', '-EncodedCommand'])
    expect(cli.env[POST_CONNECT_ENV]).toBe('Set-Location C:\\work')
    expect(checkLaunch(cli, 'windows')).toBeNull()
    expect(() => remoteLaunchSpec(PWSH, { ...CLI, args: [''] }, TERMINAL, '~', 100, 30, undefined, pre)).toThrow(/is empty or ends in a backslash, which PowerShell 7 can pass on wrongly, so it is not started through the session helper/)
  })

  it('Git Bash: a Terminal only tab\'s command by the sh wrapper, carried in a variable, never on the command line; no sudo answer', () => {
    const spec = remotePlainLaunchSpec(GIT_BASH, { partner: false, postCommand: 'cd /c/work && export X=1' }, TERMINAL, undefined, 80, 24, SUDO)
    expect(spec.argv).toEqual([BASH_PATH, '-i', '-c', 'eval "$AICC_POST_CONNECT_WRAPPER"', 'bash'])
    expect(GIT_BASH_TAKE_WRAPPER).toBe('eval "$AICC_POST_CONNECT_WRAPPER"')
    expect(GIT_BASH_WRAPPER_ENV).toBe('AICC_POST_CONNECT_WRAPPER')
    expect(spec.env[GIT_BASH_WRAPPER_ENV]).toBe(GIT_BASH_PLAIN_WRAPPER)
    expect(spec.env[POST_CONNECT_ENV]).toBe('cd /c/work && export X=1')
    expect(spec.env[SUDO_ENV.token]).toBeUndefined()
    expect(spec.line).toBeUndefined()
    expect(checkLaunch(spec, 'windows')).toBeNull()
    // Each argument after the program reads the same by Git Bash's own rules: no backslash, no single quote.
    for (const a of spec.argv.slice(1)) expect(a).not.toMatch(/[\\']/)
    // The sh wrapper: its own variable unset first, the shell after it started as $BASH.
    expect(GIT_BASH_PLAIN_WRAPPER).toBe(`unset AICC_POST_CONNECT_WRAPPER; ${POST_CONNECT_WRAPPER.split('exec "$0" -i').join('exec "$BASH" -i')}`)
    expect(GIT_BASH_PLAIN_WRAPPER.split('exec "$BASH" -i').length - 1).toBe(POST_CONNECT_WRAPPER.split('exec "$0" -i').length - 1)
    expect(POST_CONNECT_WRAPPER.split('exec "$0" -i').length - 1).toBeGreaterThanOrEqual(2)
    expect(GIT_BASH_PLAIN_WRAPPER).not.toContain('$0')
    // Every command gives the same launch; only the variable holds it.
    for (const c of SPECIALS) {
      const s = remotePlainLaunchSpec(GIT_BASH, { partner: false, postCommand: c }, TERMINAL, undefined, 80, 24)
      expect(s.argv, c).toEqual(spec.argv)
      expect(s.env[POST_CONNECT_ENV], c).toBe(c)
    }
  })

  // 2.1.3-beta.30, lane L8 part 1 (item D): the refusal is kept for exactly
  // the case that cannot be made safe (route.ts, windowsGitBashCli): a CLI
  // tab whose command is not blank. With no command, or a blank one, a CLI
  // tab on a Git Bash machine goes through the helper, its CLI started by
  // itself; so does a Terminal only tab with a command.
  it('Git Bash: the CLI tab\'s refusal holds only for a command that is not blank', () => {
    for (const postCommand of [undefined, '', '   ']) {
      expect(route({ machine: GIT_BASH, ssh: { ...PLAIN, ...(postCommand !== undefined ? { postCommand } : {}) } }), JSON.stringify(postCommand)).toEqual(helper(GIT_BASH))
      expect(route({ helperOnly: true, machine: GIT_BASH, ssh: { ...PLAIN, ...(postCommand !== undefined ? { postCommand } : {}) } }), JSON.stringify(postCommand)).toEqual(helper(GIT_BASH))
    }
    expect(route({ shellOnly: true, machine: GIT_BASH, ssh: { ...PLAIN, postCommand: 'export X=1' } })).toEqual(helper(GIT_BASH))
    expect(route({ machine: GIT_BASH, ssh: { ...PLAIN, postCommand: 'export X=1' } })).toEqual({ via: 'today', reason: 'windowsGitBashCli', why: ROUTE_WHY.windowsGitBashCli })
    // The same CLI tab with a command on cmd.exe or PowerShell machines goes through the helper.
    for (const m of [WINDOWS, { ...WINDOWS, outerShell: 'powershell' as const }]) expect(route({ machine: m, ssh: { ...PLAIN, postCommand: 'echo ready' } }), m.outerShell).toEqual(helper(m))
  })

  it('Git Bash: a CLI tab\'s command is refused with a sentence; with none the CLI starts by itself, as on any Windows machine', () => {
    const pre = { command: 'cd /c/work', name: 'Claude Code' }
    expect(() => remoteLaunchSpec(GIT_BASH, CLI, TERMINAL, '~', 100, 30, undefined, pre)).toThrow('its post-connect command would run in Git Bash, the ssh shell of win.lan, which rewrites a value that looks like a folder and starts a command file through cmd.exe by its own rules, so the session helper does not start the CLI after it there')
    expect(remoteLaunchSpec(GIT_BASH, CLI, TERMINAL, '~', 100, 30).argv).toEqual(remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30).argv)
  })

  it('the route: PowerShell 7 runs any tab\'s command; Git Bash a Terminal only tab\'s, a CLI tab\'s keeps the usual path with words of its own; no program kept: press Check', () => {
    for (const shellOnly of [false, true]) expect(route({ shellOnly, machine: PWSH, ssh: { ...PLAIN, postCommand: 'Set-Location C:\\work' } }), String(shellOnly)).toEqual(helper(PWSH))
    expect(route({ shellOnly: true, machine: GIT_BASH, ssh: { ...PLAIN, postCommand: 'cd /c/work' } })).toEqual(helper(GIT_BASH))
    for (const postCommand of ['cd /c/work', 'pwsh']) {
      expect(route({ machine: GIT_BASH, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'today', reason: 'windowsGitBashCli', why: ROUTE_WHY.windowsGitBashCli })
      expect(route({ helperOnly: true, machine: GIT_BASH, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'nothing', reason: 'windowsGitBashCli', why: ROUTE_WHY.windowsGitBashCli, step: HELPER_ONLY_STEP.windowsGitBashCli })
    }
    for (const m of [{ ...PWSH, outerShellPath: undefined }, { ...GIT_BASH, outerShellPath: undefined }]) {
      expect(route({ shellOnly: true, machine: m, ssh: { ...PLAIN, postCommand: 'cd x' } }), m.outerShell).toEqual({ via: 'today', reason: 'windowsPostCommandShell', why: ROUTE_WHY.windowsPostCommandShell })
      expect(route({ helperOnly: true, machine: m, ssh: { ...PLAIN, postCommand: 'cd x' } }), m.outerShell).toEqual({ via: 'nothing', reason: 'windowsPostCommandShell', why: ROUTE_WHY.windowsPostCommandShell, step: 'press Check on the Machines page, then Restart' })
    }
    expect(ROUTE_WHY.windowsGitBashCli).toBe('its post-connect command would run in Git Bash, its Windows machine\'s ssh shell, which rewrites a value that looks like a folder and starts a command file through cmd.exe by its own rules, so the session helper does not start the CLI after it there in this preview')
    expect(HELPER_ONLY_STEP.windowsGitBashCli).toBe('remove its config\'s post-connect command, or set that machine\'s OpenSSH DefaultShell to cmd.exe or PowerShell and press Check on the Machines page, then Restart')
    for (const w of [ROUTE_WHY.windowsGitBashCli, HELPER_ONLY_STEP.windowsGitBashCli]) {
      expect(w).toMatch(/^[\x20-\x7e]+$/)
      expect(w).not.toMatch(/Claude Code|usual SSH path| - /)
    }
  })

  it('the opens-a-shell rule reads a PowerShell 7 CLI tab\'s command as Windows PowerShell reads it', () => {
    for (const postCommand of ['pwsh', 'cmd /k', 'wsl', 'powershell -NoExit -File a.ps1', 'Enter-PSSession srv', "echo 'a b'; pwsh"]) {
      expect(route({ machine: PWSH, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'today', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens })
      expect(route({ machine: PWSH, shellOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(PWSH))
    }
    for (const postCommand of ['C:\\tools\\x.exe --go', 'pwsh -File C:\\s\\x.ps1', 'wsl ls', "echo 'pwsh'"]) expect(route({ machine: PWSH, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(PWSH))
  })
})
