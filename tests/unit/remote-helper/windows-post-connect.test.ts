/**
 * 2.1.3-beta.30 (plan C7, step L6.5; planning #492): a post-connect command on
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
import { POST_CONNECT_CLI_WRAPPER, POST_CONNECT_ENV, POST_CONNECT_WRAPPER, POWERSHELL_PLAIN_SCRIPT, SUDO_ENV, powershellLiteral, remoteLaunchSpec, remotePlainLaunchSpec, windowsProgramStart } from '../../../src/main/remote-helper/session'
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

  it('PowerShell 7 or Git Bash as the ssh shell runs none: a sentence (the route keeps such a tab on the usual path)', () => {
    for (const outerShell of ['pwsh', 'git-bash'] as const) {
      expect(() => remotePlainLaunchSpec({ ...WINDOWS, outerShell }, { partner: false, postCommand: 'cd C:\\work' }, TERMINAL, undefined, 80, 24)).toThrow('its Windows machine\'s ssh shell is not cmd.exe or Windows PowerShell, so its post-connect command cannot run through the session helper')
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
    const spec = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~/my work (x86) & b\u00e9b\u00e9!', 100, 30, undefined, pre, SUDO)
    const folder = 'C:\\Users\\ops\\my work (x86) & b\u00e9b\u00e9!'
    const plain = 'This is a plain shell on the machine: type exit to close the tab, or Restart it to try again.'
    const failed = `echo.& echo [The post-connect command failed, so Claude Code was not started. ${plain} If the command can fail for a harmless reason, end it with ^& ^(call ^) in the config's After connecting, run, and Claude Code starts anyway.]`
    const noFolder = `echo.& echo [The session's folder could not be opened, so Claude Code was not started. ${plain}]`
    expect(spec.argv).toEqual([CMD])
    expect(spec.line).toBe(`"${CMD}" /v:off /s /k "set "AICC_POST_CONNECT=" & (call ) & %AICC_POST_CONNECT% & if errorlevel 1 (${failed}) else if not errorlevel 0 (${failed}) else if exist "${folder}\\" (cd /d "${folder}" & "${EXE}" "--settings" "C:\\Users\\ops\\AppData\\Local\\aicc\\s\\settings.json" & exit) else (${noFolder})"`)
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

  it('a program, value, folder or name with % or " (or a control character), and a shim cmd.exe would act on, are refused with a sentence', () => {
    const refused = /holds a character cmd\.exe would act on/
    for (const a of ['50%', 'say "hi"', 'a\tb', 'a\x7fb']) expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, args: [a] }, TERMINAL, '~', 100, 30, undefined, pre), JSON.stringify(a)).toThrow(refused)
    expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, program: 'C:\\t%x%\\claude.exe' }, TERMINAL, '~', 100, 30, undefined, pre)).toThrow(refused)
    expect(() => remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~/50%', 100, 30, undefined, pre)).toThrow(refused)
    expect(() => remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, undefined, { ...pre, name: 'a "b"' })).toThrow(refused)
    expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, program: 'C:\\a&b\\claude.cmd' }, TERMINAL, '~', 100, 30, undefined, pre)).toThrow(/holds a character cmd\.exe would act on \(" % & \^/)
  })
})

describe('a CLI tab\'s post-connect command on a Windows machine whose ssh shell is Windows PowerShell', () => {
  const pre = { command: 'conda activate dev', name: 'Claude Code' }

  it('-NoExit with its script: the command\'s last step read, then the folder, the CLI and exit with its status; a line otherwise', () => {
    const spec = remoteLaunchSpec(WINDOWS_PS, { ...CLI, args: ['it\'s', 'a\u2019b', 'a^b', 'c&d', 'e!f', '(g)', '50%x'.replace('%', '')] }, TERMINAL, '~/o\'k (x86)', 100, 30, undefined, pre, SUDO)
    expect(spec.argv.slice(0, 3)).toEqual([PS, '-NoExit', '-EncodedCommand'])
    const script = decode(spec.argv[3])
    expect(script.split('\n')).toEqual([
      '$aicc_post_connect = $env:AICC_POST_CONNECT; Remove-Item -LiteralPath Env:AICC_POST_CONNECT',
      '$aicc_failed = $true',
      'try { Invoke-Expression ($aicc_post_connect + [char]10 + \'$global:aicc_failed = -not $?\') } catch { Write-Host $_ }',
      'Remove-Variable -Name aicc_post_connect -Scope Global -ErrorAction SilentlyContinue',
      'if ($aicc_failed) { Write-Host \'\'; Write-Host \'[The post-connect command failed, so Claude Code was not started. This is a plain shell on the machine: type exit to close the tab, or Restart it to try again. If the command can fail for a harmless reason, end it with ; $null in the config\'\'s After connecting, run, and Claude Code starts anyway.]\' }',
      'elseif (-not (Test-Path -LiteralPath \'C:\\Users\\ops\\o\'\'k (x86)\' -PathType Container)) { Write-Host \'\'; Write-Host \'[The session\'\'s folder could not be opened, so Claude Code was not started. This is a plain shell on the machine: type exit to close the tab, or Restart it to try again.]\' }',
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
    for (const a of ['', 'C:\\x\\']) expect(() => remoteLaunchSpec(WINDOWS_PS, { ...CLI, args: [a] }, TERMINAL, '~', 100, 30, undefined, pre), JSON.stringify(a)).toThrow(/is empty or ends in a backslash, which Windows PowerShell passes on wrongly/)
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
    expect(() => remoteLaunchSpec({ ...WINDOWS, outerShell: 'pwsh' }, CLI, TERMINAL, '~', 100, 30, undefined, pre)).toThrow(/ssh shell is not cmd\.exe or Windows PowerShell/)
    const posix = remoteLaunchSpec(POSIX, { ...CLI, program: '/home/dev/.local/bin/claude' }, {}, '~', 100, 30, undefined, pre, SUDO)
    expect(posix.argv.slice(0, 5)).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_CLI_WRAPPER, '/bin/bash'])
    expect(posix.env[SUDO_ENV.token]).toBe(SUDO.token)
  })
})

describe('the route rules follow the shell that runs the command (plan step L6.5)', () => {
  const PLAIN: SSHOptions = { host: 'win.lan', port: 22, username: 'ops', remotePath: '~', detachable: false }
  const route = (o: Partial<RouteInput>) => routeSshTab({ platform: 'win32', switchOn: true, ssh: PLAIN, shellOnly: false, machine: WINDOWS, bundledSha256: () => SHA, ...o })
  const helper = (machine: RemoteMachineRecord) => ({ via: 'helper', machine, kind: 'away' })

  it('a post-connect command goes through the helper where cmd.exe or Windows PowerShell is the ssh shell; any other keeps the usual path', () => {
    for (const shellOnly of [false, true]) {
      expect(route({ shellOnly, ssh: { ...PLAIN, postCommand: 'cd /d C:\\work' } })).toEqual(helper(WINDOWS))
      expect(route({ shellOnly, machine: WINDOWS_PS, ssh: { ...PLAIN, postCommand: 'Set-Location C:\\work' } })).toEqual(helper(WINDOWS_PS))
      for (const outerShell of ['pwsh', 'git-bash', undefined] as const) {
        expect(route({ shellOnly, machine: { ...WINDOWS, outerShell }, ssh: { ...PLAIN, postCommand: 'cd C:\\work' } }), String(outerShell)).toEqual({ via: 'today', why: ROUTE_WHY.windowsPostCommandShell })
        expect(route({ shellOnly, helperOnly: true, machine: { ...WINDOWS, outerShell }, ssh: { ...PLAIN, postCommand: 'cd C:\\work' } }), String(outerShell)).toEqual({ via: 'nothing', why: ROUTE_WHY.windowsPostCommandShell, step: HELPER_ONLY_STEP.windowsPostCommandShell })
      }
    }
  })

  it('a Terminal only tab\'s container entry is sh text: it keeps the usual path on a Windows machine, with words of its own', () => {
    for (const machine of [WINDOWS, WINDOWS_PS, { ...WINDOWS, outerShell: 'pwsh' as const }]) {
      expect(route({ shellOnly: true, machine, ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } } })).toEqual({ via: 'today', why: ROUTE_WHY.windowsContainer })
    }
    expect(route({ shellOnly: true, machine: POSIX, ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } } })).toEqual(helper(POSIX))
  })

  // Lane L6's fix round (review MINOR): the POSIX words are as before the
  // lane, and each Windows case says what is true on a Windows machine.
  it('a POSIX machine outside the sh family keeps its words; the two Windows reasons are pinned, plain ASCII, each with its step', () => {
    const FISH = { ...POSIX, shell: '/usr/bin/fish', shellIsSh: false }
    expect(route({ machine: FISH, ssh: { ...PLAIN, postCommand: 'cd /srv' } })).toEqual({ via: 'today', why: ROUTE_WHY.postCommandShell })
    expect(route({ shellOnly: true, machine: FISH, ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } } })).toEqual({ via: 'today', why: ROUTE_WHY.postCommandShell })
    expect(ROUTE_WHY.postCommandShell).toBe('its machine\'s login shell is not of the sh family (bash, zsh, sh, dash, ksh, mksh, ash or yash), and the session helper runs a post-connect command or a container entry only in one of those in this preview')
    expect(ROUTE_WHY.windowsPostCommandShell).toBe('its Windows machine\'s ssh shell (its OpenSSH DefaultShell) is not cmd.exe or Windows PowerShell, and the session helper runs a post-connect command only in one of those there in this preview')
    expect(HELPER_ONLY_STEP.windowsPostCommandShell).toBe('remove its config\'s post-connect command, or set that machine\'s OpenSSH DefaultShell to cmd.exe or Windows PowerShell and press Check on the Machines page, then Restart')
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
        expect(route({ machine, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'today', why: ROUTE_WHY.postCommandOpens })
        // A Terminal only tab's shell comes after it either way.
        expect(route({ machine, shellOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(machine))
      }
      for (const postCommand of ['C:\\tools\\x.exe --go', 'pwsh -File C:\\s\\x.ps1', 'wsl ls']) expect(route({ machine, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(machine))
    }
    // The sh reader still reads a POSIX machine's.
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'su -' } })).toEqual({ via: 'today', why: ROUTE_WHY.postCommandOpens })
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'C:\\Windows\\System32\\bash.exe' } })).toEqual(helper(POSIX))
  })

  it('cmd.exe: a CLI tab\'s command that would take the CLI\'s start keeps the usual path; a Terminal only tab\'s and PowerShell\'s do not', () => {
    for (const postCommand of ['rem x', 'if exist venv call venv\\Scripts\\activate.bat', 'echo "open', ':label', 'echo a)', 'cd x &', 'echo hi >', 'cd x & & echo b']) {
      expect(route({ ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'today', why: ROUTE_WHY.windowsCmdLine })
      expect(route({ helperOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'nothing', why: ROUTE_WHY.windowsCmdLine, step: HELPER_ONLY_STEP.windowsCmdLine })
      expect(route({ shellOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(WINDOWS))
      expect(route({ machine: WINDOWS_PS, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(WINDOWS_PS))
    }
    // Lane L6's fix round (review MINOR): the words name everything the reader reads.
    expect(ROUTE_WHY.windowsCmdLine).toBe('its post-connect command holds rem, if, for, a label or a line end, leaves a quote, a bracket or the line open, closes a bracket it did not open, or has an empty command or a redirection with no file, which on a Windows machine whose ssh shell is cmd.exe keeps the session helper from starting the CLI after it in this preview')
    expect(HELPER_ONLY_STEP.windowsCmdLine).toBe('make its config\'s post-connect command one line without rem, if, for or a label, with its quotes and brackets closed and each command and redirection whole, or remove it, then Restart')
    for (const w of [ROUTE_WHY.windowsCmdLine, HELPER_ONLY_STEP.windowsCmdLine]) expect(w).toMatch(/^[\x20-\x7e]+$/)
  })

  it('a saved sudo password with a post-connect command of its own keeps the usual path on a Windows machine, whether or not the command names sudo', () => {
    for (const machine of [WINDOWS, WINDOWS_PS]) {
      for (const shellOnly of [false, true]) {
        for (const postCommand of ['sudo net session', 'cd C:\\work']) {
          expect(route({ machine, shellOnly, ssh: { ...PLAIN, postCommand, sudoPassword: 'pw' } }), postCommand).toEqual({ via: 'today', why: ROUTE_WHY.windowsSudo })
        }
      }
      // A tab with no usual path goes through the helper all the same.
      expect(route({ machine, helperOnly: true, ssh: { ...PLAIN, postCommand: 'cd C:\\work', sudoPassword: 'pw' } })).toEqual(helper(machine))
      // No post-connect command of its own: nothing to answer.
      expect(route({ machine, ssh: { ...PLAIN, sudoPassword: 'pw' } })).toEqual(helper(machine))
    }
    // The sh rule as before on a POSIX machine.
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'cd /srv', sudoPassword: 'pw' } })).toEqual({ via: 'today', why: ROUTE_WHY.sudoNotByName })
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'sudo true', sudoPassword: 'pw' } })).toEqual(helper(POSIX))
  })

  // Lane L6's fix round (review MAJOR): cmd.exe expands the variable that
  // carries the command once, so a %NAME% inside it is never expanded (run on
  // a Windows PC's cmd.exe), where the usual path's typed line expands it.
  it('cmd.exe: any tab\'s command that holds % keeps the usual path; PowerShell\'s and a POSIX machine\'s do not', () => {
    for (const postCommand of ['set PATH=%PATH%;C:\\tools', 'cd %USERPROFILE%\\src', 'echo 100%']) {
      expect(route({ ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'today', why: ROUTE_WHY.windowsCmdPercent })
      expect(route({ shellOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'today', why: ROUTE_WHY.windowsCmdPercent })
      expect(route({ shellOnly: true, partner: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'today', why: ROUTE_WHY.windowsCmdPercent })
      expect(route({ helperOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'nothing', why: ROUTE_WHY.windowsCmdPercent, step: HELPER_ONLY_STEP.windowsCmdPercent })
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
