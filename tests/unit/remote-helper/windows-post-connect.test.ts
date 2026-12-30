/**
 * 2.1.3-beta.30 (plan C7, step L6.5): a post-connect command on
 * a Windows machine, run by its ssh shell's own wrapper (session.ts
 * windowsCmdPlainLine, windowsCmdCliLine, POWERSHELL_PLAIN_SCRIPT,
 * powershellCliScript), the command carried in AICC_POST_CONNECT and never on
 * the line; and the route rules that follow the shell (route.ts
 * postConnectShell, the opens-a-shell rule, `windowsSudo`). The sh
 * wrappers and their rules read as before.
 *
 * 2.1.3-beta.39 (lane LEG39, PR 3): a Git Bash CLI tab's command, and a cmd.exe
 * command the one-line form cannot carry (one that holds `%`; in a CLI tab, one
 * that takes the rest of the line), is a FILE in the session's own folder, run
 * as a step of its own by that shell, and the CLI starts after it with the
 * environment it left (session.ts postConnectFileOf, windowsCmdCliLine); every
 * other cmd.exe command keeps the one-line form of beta.30. No shape of command
 * keeps the usual path for it, and a record that names no ssh shell is read
 * first (`readShell`).
 *
 * PURE: launch specs and routes, no machine. The wrappers were run on a
 * Windows PC's own cmd.exe and Windows PowerShell for the lane's fragment.
 */
import { describe, it, expect } from 'vitest'
import { CMD_FOLDER_ENV, GIT_BASH_PLAIN_WRAPPER, GIT_BASH_STEP_WRAPPER, GIT_BASH_TAKE_WRAPPER, GIT_BASH_WRAPPER_ENV, MACHINE_STEP_WRAPPER, POST_CONNECT_CLI_WRAPPER, POST_CONNECT_ENV, POST_CONNECT_WRAPPER, POWERSHELL_PLAIN_SCRIPT, POWERSHELL_STEP_SCRIPT, PRE_CD_FILE, PRE_ENV_FILE, STEP_FOLDER_ENV, SUDO_ENV, cmdCommandNeedsFile, machineStepLaunchSpec, postConnectFileOf, postConnectFilesOf, postConnectIsWide, powershellLiteral, remoteHelperCommands, remoteLaunchSpec, remotePlainLaunchSpec, windowsProgramStart } from '../../../src/main/remote-helper/session'
import { HELPER_ONLY_STEP, ROUTE_WHY, postConnectShell, routeSshTab, type RouteInput } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { checkLaunch } from '../../../src/main/session-helper/protocol'
import { windowsStartGap } from '../../../src/main/remote-helper/session'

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
/** The session's own folder on the machine, where a cmd.exe or Git Bash command's file is (remoteHelperCommands). */
const FOLDER = `C:\\Users\\ops\\AppData\\Local\\aicc\\${POSIX.did}\\sessions\\sid`
/** The pieces of the line of cmd.exe that runs a command from its file (session.ts stepLine), as the launch makes them. */
const ENV_FILE = '"%AICC_STEP_FOLDER%\\post-env.txt"'
const PRE_FILE = '"%AICC_STEP_FOLDER%\\pre-env.txt"'
const CMD_FILE = '"%AICC_STEP_FOLDER%\\post-connect.txt"'
/** Both environment files emptied (`(break) >`: no bytes, the status kept). */
const EMPTY_ENV = `(break) > ${ENV_FILE} & (break) > ${PRE_FILE}`
/** The line's own environment as `set` prints it, written after a cmd.exe step (a Git Bash step's file writes it as its first line, while bash is not yet interactive): what the take compares with. */
const BASELINE = `(for /f "eol== delims=" %b in ('set') do @echo(%b) > ${PRE_FILE}`
/** The take: a line of the step's environment is set again only when no line of the baseline is the same (a value the command never touched is not read back through the code page). */
const TAKE = `(for /f "usebackq eol== delims=" %a in (${ENV_FILE}) do @(set "AICC_K=" & (for /f "usebackq eol== delims=" %b in (${PRE_FILE}) do @if "%a"=="%b" set "AICC_K=1") & if not defined AICC_K set "%a")) & set "AICC_K="`
/** The step around `run`: the files emptied, the baseline (cmd.exe's step only), the environment taken back, the files emptied again, the end if the last lines were not reached. */
const stepAround = (run: string, baseline = true): string => `set "AICC_DONE=" & (call ) & ${EMPTY_ENV} & ${run} & ${baseline ? `${BASELINE} & ` : ''}${TAKE} & ${EMPTY_ENV} & (break) > ${CMD_FILE} & if not defined AICC_DONE (exit) else (set "AICC_STEP_FOLDER=" & set "AICC_DONE=" & set "AICC_S=" & `
/** cmd.exe reads the file through a pipe (ASCII only; the left side's child cmd.exe reads the folder as `!NAME!`, so a `%NAME%` in the folder's path is read once), or as its input under code page 65001 (a letter outside ASCII). */
const PIPE_LEFT = `"${CMD}" /d /v:on /c type "!AICC_STEP_FOLDER!\\post-connect.txt"`
const STEP = stepAround(`${PIPE_LEFT} | "${CMD}" /d /q /k "@echo off"`)
const STEP_WIDE = stepAround(`chcp 65001>nul & "${CMD}" /d /q /k "@echo off" < ${CMD_FILE}`)
/** Git Bash's step: its bash runs the file as a script (NOT interactive: no start-up file is read yet); the file's first line writes the baseline and starts bash again with -i. */
const GIT_BASH_STEP = stepAround(`"C:\\Program Files\\Git\\bin\\bash.exe" ${CMD_FILE}`, false)
/** The Git Bash file's first line. The first pass of bash is not interactive (`$-` holds no `i`: ~/.bashrc and /etc/bash.bashrc are not read yet), so it writes the baseline before any start-up file ran, then starts bash again as an interactive one on the same file. That second pass unsets HISTFILE first (after the start-up files have run), so its exit writes no ~/.bash_history: the command may hold a secret, and the step's own lines are no history of the account's. */
const GB_FIRST_LINE = `case $- in *i*) unset HISTFILE;; *) 'C:\\Windows\\System32\\cmd.exe' //c set > "$AICC_STEP_FOLDER/pre-env.txt"; exec "$BASH" -i "$0";; esac`
/** The Git Bash dump: in a subshell, every function and every variable whose value holds a line end is left out (the take reads the dump line by line, and a continuation line is no `NAME=value`), the loop's own variable is unset (a command that left allexport on would otherwise hand it to the CLI), then cmd.exe's `set`. */
const GB_DUMP = `(IFS=$' \\t\\n'; set -f; unset -f $(compgen -A function); for aicc_n in $(compgen -e); do [[ \${!aicc_n} == *$'\\n'* ]] && unset "$aicc_n"; done; unset aicc_n; 'C:\\Windows\\System32\\cmd.exe' //c set) > "$AICC_STEP_FOLDER/post-env.txt"`
/** What a Terminal only tab's line does after the step: the folder it started in is written by a child cmd.exe, and the folder the step left is entered only when it differs (a home with a letter the code page lacks would not be found, and `cd /d` would print an error at every start). */
const CD_BACK = '(for /f "delims=" %e in (\'cd\') do @echo(%e) > "%AICC_STEP_FOLDER%\\pre-cd.txt" & (for /f "usebackq delims=" %c in ("%AICC_STEP_FOLDER%\\post-cd.txt") do @(set "AICC_K=" & (for /f "usebackq delims=" %d in ("%AICC_STEP_FOLDER%\\pre-cd.txt") do @if "%c"=="%d" set "AICC_K=1") & if not defined AICC_K cd /d "%c")) & set "AICC_K="'
/** A command the one-line form carries (no `%`), and one it cannot (a `%`: the file's step). */
const ONE_LINE = SPECIALS.filter((c) => !c.includes('%'))
const FILE_STEP = ['set X=50%', 'set PATH=%PATH%;C:\\tools', 'cd %USERPROFILE%\\src', 'echo 100%', 'echo a^b & echo 50%']
/** The one-line text of a Terminal only tab and of a CLI tab, as beta.30 built them. */
const ONE_LINE_PLAIN = `"${CMD}" /s /k "set "AICC_POST_CONNECT=" & %AICC_POST_CONNECT%"`

describe('route.ts postConnectShell: the shell that runs a post-connect command', () => {
  it('the sh family\'s login shell; a Windows machine\'s ssh shell when it is cmd.exe or Windows PowerShell; none otherwise', () => {
    expect(postConnectShell(POSIX)).toBe('sh')
    // 2.1.3-beta.39 (lane LEG39, PR 2): a login shell outside the sh family has its own kind (route-login-shells.test.ts).
    expect(postConnectShell({ ...POSIX, shell: '/usr/bin/fish', shellIsSh: false })).toBe('fish')
    expect(postConnectShell(WINDOWS)).toBe('cmd')
    expect(postConnectShell(WINDOWS_PS)).toBe('powershell')
    for (const outerShell of ['pwsh', 'git-bash', undefined] as const) expect(postConnectShell({ ...WINDOWS, outerShell }), String(outerShell)).toBeUndefined()
    // A Windows record never reads as sh, whatever its shellIsSh says.
    expect(postConnectShell({ ...WINDOWS, shellIsSh: true, outerShell: 'pwsh' })).toBeUndefined()
  })
})

describe('a Terminal only tab\'s post-connect command on a Windows machine', () => {
  it('cmd.exe: its exact line, the same for every command with no %; the command in the variable only', () => {
    for (const postCommand of ONE_LINE) {
      const spec = remotePlainLaunchSpec(WINDOWS, { partner: false, postCommand }, TERMINAL, undefined, 80, 24, SUDO)
      expect(spec.argv).toEqual([CMD])
      expect(spec.line).toBe(ONE_LINE_PLAIN)
      expect(spec.env[POST_CONNECT_ENV]).toBe(postCommand)
      expect(spec.env).not.toHaveProperty(STEP_FOLDER_ENV)
      expect(spec.line).not.toContain(postCommand)
      expect(spec.cwd).toBe('C:\\Users\\ops')
      expect(spec.envBase).toBe('own')
      expect(spec.conpty).toBe('bundled')
      // No sudo answer on Windows: none of its variables is sent.
      for (const k of Object.values(SUDO_ENV)) expect(spec.env, k).not.toHaveProperty(k)
      expect(checkLaunch(spec, 'windows')).toBeNull()
    }
  })

  // 2.1.3-beta.39 (lane LEG39, PR 3): the shapes the one-line form could not run (a command that holds %, which the usual path's
  // typed line expands as cmd.exe does) are a file the step runs; the one-line form of every other command is kept (the review's
  // finding: the step in a child cmd.exe lost a plain tab's variables and folder on Ctrl-C, and a command's keyboard reads).
  it('cmd.exe: a command that holds % is a file the step runs (an ASCII one through a pipe, one with a letter outside ASCII from the file under 65001); the line has no command', () => {
    for (const postCommand of FILE_STEP) {
      const spec = remotePlainLaunchSpec(WINDOWS, { partner: false, postCommand }, TERMINAL, undefined, 80, 24, SUDO, FOLDER)
      expect(spec.argv).toEqual([CMD])
      // The step, then the folder it left (cmd.exe's `cd`); /k keeps cmd.exe after it as the tab's shell.
      expect(spec.line).toBe(`"${CMD}" /s /k "${STEP}${CD_BACK})"`)
      expect(spec.env).not.toHaveProperty(POST_CONNECT_ENV)
      expect(spec.env[STEP_FOLDER_ENV]).toBe(FOLDER)
      expect(spec.line).not.toContain(postCommand)
      expect(spec.cwd).toBe('C:\\Users\\ops')
      expect(spec.envBase).toBe('own')
      expect(spec.conpty).toBe('bundled')
      // No sudo answer on Windows: none of its variables is sent.
      for (const k of Object.values(SUDO_ENV)) expect(spec.env, k).not.toHaveProperty(k)
      expect(checkLaunch(spec, 'windows')).toBeNull()
    }
    // A command with a letter outside ASCII is read from the file under code page 65001, which the line sets before the step (never in the file).
    const wide = remotePlainLaunchSpec(WINDOWS, { partner: false, postCommand: 'set AICC_U=Zo\u00eb%AICC_V%' }, TERMINAL, undefined, 80, 24, SUDO, FOLDER)
    expect(wide.line).toBe(`"${CMD}" /s /k "${STEP_WIDE}${CD_BACK})"`)
    expect(postConnectIsWide('set AICC_U=Zo\u00eb')).toBe(true)
    expect(postConnectIsWide('set AICC_U=Zoe')).toBe(false)
    expect(postConnectIsWide(undefined)).toBe(false)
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
    // The command goes from the environment variable straight to Invoke-Expression: no variable of the
    // shell holds it, so a Ctrl-C that stops it leaves none behind.
    // The `try` stays: an error that stops a statement stops the rest of the command.
    expect(POWERSHELL_PLAIN_SCRIPT).toBe('try { Invoke-Expression (& { $env:AICC_POST_CONNECT; Remove-Item -LiteralPath Env:AICC_POST_CONNECT }) } finally { }')
  })

  it('no Windows PowerShell script keeps the command in a variable of the shell', () => {
    const cli = decode(remoteLaunchSpec(WINDOWS_PS, CLI, TERMINAL, '~', 100, 30, undefined, { command: 'conda activate dev', name: 'Claude Code' }).argv[3])
    for (const script of [POWERSHELL_PLAIN_SCRIPT, POWERSHELL_STEP_SCRIPT, cli]) expect(script).not.toContain('aicc_post_connect')
  })

  it('PowerShell 7 or Git Bash as the ssh shell, its program not kept, runs none: a sentence that says to press Check (the route reads the shell first, readShell)', () => {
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
    const noFolder = `echo.& echo [The session's folder could not be opened, so Claude Code was not started. ${plain} If the folder is missing, make it here first.]`
    expect(spec.argv).toEqual([CMD])
    // Lane L7 part 2f: the folder is in AICC_SESSION_FOLDER (CMD_FOLDER_ENV), never on the line.
    // Its fix round (the independent review): the CLI starts only when `cd /d` went there (`&&`); a
    // folder that is there but cannot be entered (no right to it, a network path cmd.exe will not make
    // current) says why instead (`||`), where before the CLI started in the home folder.
    expect(spec.line).toBe(`"${CMD}" /v:off /s /k "set "AICC_POST_CONNECT=" & set "AICC_SESSION_FOLDER=" & (call ) & %AICC_POST_CONNECT% & if errorlevel 1 (${failed}) else if not errorlevel 0 (${failed}) else if exist "%AICC_SESSION_FOLDER%\\" (cd /d "%AICC_SESSION_FOLDER%\\" && ("${EXE}" "--settings" "C:\\Users\\ops\\AppData\\Local\\aicc\\s\\settings.json" & exit) || (${noFolder})) else (${noFolder})"`)
    expect(CMD_FOLDER_ENV).toBe('AICC_SESSION_FOLDER')
    expect(spec.env[CMD_FOLDER_ENV]).toBe(folder)
    expect(spec.env).not.toHaveProperty(STEP_FOLDER_ENV)
    expect(spec.line).not.toContain('my work')
    expect(spec.env[POST_CONNECT_ENV]).toBe(pre.command)
    expect(spec.cwd).toBe('C:\\Users\\ops')
    for (const k of Object.values(SUDO_ENV)) expect(spec.env, k).not.toHaveProperty(k)
    expect(checkLaunch(spec, 'windows')).toBeNull()
  })

  it('every command with no %, with each of ^ & ! " ( ), gives the same line; only the variable holds it', () => {
    const line = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, undefined, pre).line
    for (const command of ONE_LINE) {
      const spec = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, undefined, { ...pre, command })
      expect(spec.line, command).toBe(line)
      expect(spec.env[POST_CONNECT_ENV]).toBe(command)
      expect(spec.env, command).not.toHaveProperty(STEP_FOLDER_ENV)
    }
  })

  // 2.1.3-beta.39 (lane LEG39, PR 3): the shapes the one-line form could not carry (route.ts used to refuse each: a command with %, a
  // CLI tab's rem, if, for, a label, a line end, an open quote or bracket) are a file the step runs, the same line for each of them.
  it('a command that holds %, or takes the rest of the line, is a file the step runs: the same line for each; the file is the command as typed, then the step\'s own lines', () => {
    const spec0 = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, FOLDER, pre)
    expect(spec0.line).toContain('/v:off /s /k "set "AICC_POST_CONNECT=" &')
    const plain = 'This is a plain shell on the machine: type exit to close the tab, or Restart it to try again.'
    const failed = `echo.& echo [The post-connect command failed, so Claude Code was not started. ${plain} If the command can fail for a harmless reason, end it with ^& ^(call ^) in the config's After connecting, run, and Claude Code starts anyway.]`
    const noFolder = `echo.& echo [The session's folder could not be opened, so Claude Code was not started. ${plain} If the folder is missing, make it here first.]`
    const tail = `if errorlevel 1 (${failed}) else if not errorlevel 0 (${failed}) else if exist "%AICC_SESSION_FOLDER%\\" (cd /d "%AICC_SESSION_FOLDER%\\" && ("${EXE}" "--settings" "C:\\Users\\ops\\AppData\\Local\\aicc\\s\\settings.json" & exit) || (${noFolder})) else (${noFolder}))`
    const exact = `"${CMD}" /v:off /s /k "set "AICC_SESSION_FOLDER=" & ${STEP}${tail}"`
    for (const command of [...FILE_STEP, 'rem x', 'if exist venv call venv\\Scripts\\activate.bat', ':label', 'echo "open', 'echo hi >', 'cd x &']) {
      const spec = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, FOLDER, { ...pre, command })
      expect(spec.line, command).toBe(exact)
      expect(spec.env, command).not.toHaveProperty(POST_CONNECT_ENV)
      expect(spec.env[STEP_FOLDER_ENV], command).toBe(FOLDER)
      expect(spec.line, command).not.toContain(command)
      // The file is the command as typed, then the step's own lines (cmd.exe's prompt rules read it, never a batch file's); no `chcp` line of the app's.
      expect(postConnectFileOf(WINDOWS, command, 'cmd').content, command).toBe(`${command}\r\nset "AICC_S=%errorlevel%"\r\nset "AICC_DONE=1"\r\n(set) > "%AICC_STEP_FOLDER%\\post-env.txt"\r\ncd > "%AICC_STEP_FOLDER%\\post-cd.txt"\r\nexit %AICC_S%\r\n`)
    }
    expect(checkLaunch(remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, FOLDER, { ...pre, command: 'set X=50%' }), 'windows')).toBeNull()
    // A letter outside ASCII: the file is read as cmd.exe's input under 65001, which the line sets before the step.
    expect(remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, FOLDER, { ...pre, command: 'set U=Zo\u00eb%V%' }).line).toBe(`"${CMD}" /v:off /s /k "set "AICC_SESSION_FOLDER=" & ${STEP_WIDE}${tail}"`)
  })

  it('cmdCommandNeedsFile: a % in any tab; in a CLI tab only, what takes the rest of the line (rem, if, for, a label, an open quote or bracket); a plain command in neither', () => {
    for (const plain of [false, true]) {
      expect(cmdCommandNeedsFile('set X=50%', plain), String(plain)).toBe(true)
      expect(cmdCommandNeedsFile('cd /d C:\\work', plain), String(plain)).toBe(false)
      expect(cmdCommandNeedsFile('conda activate dev', plain), String(plain)).toBe(false)
      expect(cmdCommandNeedsFile('chcp 65001', plain), String(plain)).toBe(false)
    }
    for (const c of ['rem x', 'if exist a call b', ':label', 'echo "open', 'echo hi >']) {
      expect(cmdCommandNeedsFile(c, false), c).toBe(true)
      expect(cmdCommandNeedsFile(c, true), c).toBe(false)
    }
  })

  it('values with ^ & ! ( ) stay inside their quotes; a backslash run at a value\'s end doubled; a shim starts by its own path', () => {
    const spec = remoteLaunchSpec(WINDOWS, { ...CLI, program: SHIM, args: ['a^b', 'c&d', 'e!f', '(g)', 'C:\\x\\'] }, TERMINAL, '~', 100, 30, FOLDER, pre)
    expect(spec.line).toContain(`"${SHIM}" "a^b" "c&d" "e!f" "(g)" "C:\\x\\\\" & exit)`)
    expect(checkLaunch(spec, 'windows')).toBeNull()
  })

  it('a program, value or name with % or " (or a control character), and a shim cmd.exe would act on, are refused with a sentence', () => {
    const refused = /holds a character cmd\.exe would act on/
    for (const a of ['50%', 'say "hi"', 'a\tb', 'a\x7fb']) expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, args: [a] }, TERMINAL, '~', 100, 30, FOLDER, pre), JSON.stringify(a)).toThrow(refused)
    expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, program: 'C:\\t%x%\\claude.exe' }, TERMINAL, '~', 100, 30, FOLDER, pre)).toThrow(refused)
    expect(() => remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, FOLDER, { ...pre, name: 'a "b"' })).toThrow(refused)
    expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, program: 'C:\\a&b\\claude.cmd' }, TERMINAL, '~', 100, 30, FOLDER, pre)).toThrow(/holds a character cmd\.exe would act on \(" % & \^/)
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
    const line = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, FOLDER, pre).line
    for (const [home, remotePath, folder] of HOSTILE) {
      const spec = remoteLaunchSpec({ ...WINDOWS, home }, CLI, TERMINAL, remotePath, 100, 30, FOLDER, pre)
      expect(spec.line, remotePath).toBe(line)
      expect(spec.env[CMD_FOLDER_ENV], remotePath).toBe(folder)
      expect(checkLaunch(spec, 'windows'), remotePath).toBeNull()
    }
  })

  it('the variable is the launch\'s own: a provider that sets it is refused', () => {
    expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, env: { aicc_session_folder: 'x' } }, TERMINAL, '~', 100, 30, FOLDER, pre)).toThrow("the provider's launch sets aicc_session_folder, which the session helper's launch sets itself")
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
      'try { Invoke-Expression ((& { $env:AICC_POST_CONNECT; Remove-Item -LiteralPath Env:AICC_POST_CONNECT }) + [char]10 + \'$global:aicc_failed = -not $?\') } catch { Write-Host $_ }',
      'if (-not (Test-Path -LiteralPath variable:aicc_failed) -or $aicc_failed) { Write-Host \'\'; Write-Host \'[The post-connect command failed, so Claude Code was not started. This is a plain shell on the machine: type exit to close the tab, or Restart it to try again. If the command can fail for a harmless reason, end it with ; $null in the config\'\'s After connecting, run, and Claude Code starts anyway.]\' }',
      // Lane L7 part 2f's fix round: a folder that is there but cannot be entered is refused as one that is not there.
      'elseif (-not (Test-Path -LiteralPath \'C:\\Users\\ops\\o\'\'k (x86)\' -PathType Container) -or -not $(try { [IO.Directory]::SetCurrentDirectory(\'C:\\Users\\ops\\o\'\'k (x86)\'); $true } catch { $false })) { Write-Host \'\'; Write-Host \'[The session\'\'s folder could not be opened, so Claude Code was not started. This is a plain shell on the machine: type exit to close the tab, or Restart it to try again. If the folder is missing, make it here first.]\' }',
      `else { Set-Location -LiteralPath 'C:\\Users\\ops\\o''k (x86)'; Remove-Variable -Name aicc_failed -Scope Global -ErrorAction SilentlyContinue; & '${EXE}' 'it''s' 'a\u2019\u2019b' 'a^b' 'c&d' 'e!f' '(g)' '50x'; exit $LASTEXITCODE }`,
      'Remove-Variable -Name aicc_failed -Scope Global -ErrorAction SilentlyContinue',
    ])
    expect(spec.env[POST_CONNECT_ENV]).toBe(pre.command)
    for (const k of Object.values(SUDO_ENV)) expect(spec.env, k).not.toHaveProperty(k)
    expect(checkLaunch(spec, 'windows')).toBeNull()
  })

  // #865: Ctrl+C stops the whole script, so its last line, which removes the flag, never runs: the script sets none
  // before the command. With no flag (the command stopped with an error) it counts as failed, also under the strict
  // mode of a profile, so the flag is asked for before it is read.
  it('sets no variable of its own before the command has run, and takes a flag that was never set as failed', () => {
    for (const program of [CLI, { ...CLI, program: SHIM }]) {
      const script = decode(remoteLaunchSpec(WINDOWS_PS, program, TERMINAL, '~', 100, 30, undefined, pre).argv[3])
      expect(script.slice(0, script.indexOf('Invoke-Expression'))).not.toContain('aicc_')
      expect(script).toContain('\nif (-not (Test-Path -LiteralPath variable:aicc_failed) -or $aicc_failed) { ')
    }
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
    expect(decode(spec.argv[3]).split('\n')[3]).toBe(`else { Set-Location -LiteralPath 'C:\\Users\\ops\\work'; Remove-Variable -Name aicc_failed -Scope Global -ErrorAction SilentlyContinue; ${start} }`)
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

// 2.1.3-beta.39 (lane LEG39, PR 3): the file a cmd.exe or Git Bash command runs from, and the session's own files that carry it.
describe('the post-connect file: what is written, for which tab, and what the start needs', () => {
  const BASH = 'C:\\Program Files\\Git\\bin\\bash.exe'
  const GB: RemoteMachineRecord = { ...WINDOWS, outerShell: 'git-bash', outerShellPath: BASH }
  const PW: RemoteMachineRecord = { ...WINDOWS, outerShell: 'pwsh', outerShellPath: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' }
  const only = (m: RemoteMachineRecord, command: string | undefined, plain: boolean) => postConnectFilesOf(m, command, plain).map((f) => f.name)

  it('one file, named post-connect.txt, for a cmd.exe tab whose command the one-line form cannot carry and a Git Bash CLI tab; none for any other tab or shell', () => {
    for (const plain of [false, true]) expect(only(WINDOWS, 'set X=50%', plain), String(plain)).toEqual(['post-connect.txt'])
    // A command the one-line form carries is no file; one that takes the rest of a CLI tab's line is a file there only.
    for (const plain of [false, true]) expect(only(WINDOWS, 'cd /d C:\\work', plain), String(plain)).toEqual([])
    expect(only(WINDOWS, 'rem x', false)).toEqual(['post-connect.txt'])
    expect(only(WINDOWS, 'rem x', true)).toEqual([])
    expect(only(GB, 'cd /c/work', false)).toEqual(['post-connect.txt'])
    // A Terminal only tab in Git Bash keeps its own wrapper (the shell after the command is the very bash that ran it); PowerShell runs its script in process.
    expect(only(GB, 'cd /c/work', true)).toEqual([])
    for (const m of [WINDOWS_PS, PW, POSIX]) for (const plain of [false, true]) expect(only(m, 'cd x', plain), `${m.outerShell} ${plain}`).toEqual([])
    for (const c of [undefined, '', '  \n ']) expect(only(WINDOWS, c, false), JSON.stringify(c)).toEqual([])
    expect(postConnectFilesOf(WINDOWS, 'cd /d C:\\work %X%', false)).toEqual([postConnectFileOf(WINDOWS, 'cd /d C:\\work %X%', 'cmd')])
  })

  // The review's BLOCKER (15 Dec 2026, run 49644973592): a `chcp` as the file's first line made cmd.exe, reading the file as its
  // input (`< FILE`), drop every later line, so the step never wrote its environment and the tab ended with the CLI never started.
  // No line the app writes into the file runs chcp now; the code page is set on the outer line, before the step.
  it('the file is UTF-8 text a name the files exec takes; no line the app writes into it runs chcp, whatever the command holds', () => {
    expect(postConnectFileOf(WINDOWS, 'cd /d C:\\work %X%', 'cmd').content.split('\r\n')[0]).toBe('cd /d C:\\work %X%')
    for (const command of ['cd /d C:\\Zo\u00eb %X%', 'cd /d C:\\work %X%']) {
      const lines = postConnectFileOf(WINDOWS, command, 'cmd').content.split('\r\n')
      expect(lines[0], command).toBe(command)
      // The command's own lines, then the six lines of the step (the last of them empty, the file's end).
      expect(lines.slice(1).join('\n'), command).not.toMatch(/chcp/i)
      expect(lines).toHaveLength(7)
    }
    // A `chcp` the command itself holds is the command's, run as typed.
    expect(postConnectFileOf(WINDOWS, 'chcp 65001', 'cmd').content.split('\r\n').slice(0, 2)).toEqual(['chcp 65001', 'set "AICC_S=%errorlevel%"'])
    // Lines of the command, whatever its line ends, one per line of the file.
    expect(postConnectFileOf(WINDOWS, 'a\nb\r\nc', 'cmd').content.split('\r\n').slice(0, 3)).toEqual(['a', 'b', 'c'])
    expect(postConnectFileOf(GB, 'a\r\nb', 'git-bash').content.split('\n').slice(1, 3)).toEqual(['a', 'b'])
    expect('post-connect.txt').toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/)
  })

  // The fix round 2 review (16 Dec 2026): the step dumped every variable and the line set every one again, so values the command never
  // touched went through the console's code page (a profile folder with a letter outside it reached the CLI as another folder). The
  // line takes back only the lines that differ from a baseline written by the same `set`, in the code page the step wrote in.
  it('the environment is taken back against a baseline: cmd.exe\'s is written by the line after the step and before the take; Git Bash\'s is the file\'s first line, written before bash reads any start-up file', () => {
    expect(PRE_ENV_FILE).toBe('pre-env.txt')
    expect(PRE_ENV_FILE).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/)
    // The Terminal only tab's folder is written the same way, and entered only when the step moved it.
    expect(PRE_CD_FILE).toBe('pre-cd.txt')
    expect(remotePlainLaunchSpec(WINDOWS, { partner: false, postCommand: 'set X=50%' }, TERMINAL, undefined, 80, 24, SUDO, FOLDER).line).toContain(CD_BACK)
    expect(CD_BACK).toContain('if "%c"=="%d" set "AICC_K=1"')
    expect(CD_BACK).toContain('if not defined AICC_K cd /d "%c"')
    for (const [shell, plain] of [['cmd', false], ['cmd', true], ['git-bash', false]] as const) {
      const m = shell === 'cmd' ? WINDOWS : GB
      const line = (plain
        ? remotePlainLaunchSpec(m, { partner: false, postCommand: 'set X=50%' }, TERMINAL, undefined, 80, 24, SUDO, FOLDER)
        : remoteLaunchSpec(m, CLI, TERMINAL, '~', 100, 30, FOLDER, { command: shell === 'cmd' ? 'set X=50%' : 'export X=1', name: 'Claude Code' })).line!
      const run = line.indexOf(shell === 'cmd' ? '/c type "!AICC_STEP_FOLDER!' : 'bash.exe" "%AICC_STEP_FOLDER%')
      const base = line.indexOf(BASELINE)
      const take = line.indexOf(TAKE)
      expect(run, `${shell} ${plain}: the step runs`).toBeGreaterThan(0)
      expect(take, `${shell} ${plain}: the take`).toBeGreaterThan(run)
      // Both files are emptied before the step and again after the take.
      expect(line.split(EMPTY_ENV).length - 1, `${shell} ${plain}`).toBe(2)
      if (shell === 'cmd') {
        expect(base, 'the baseline comes after the step (the step may have changed the code page) and before the take').toBeGreaterThan(run)
        expect(base).toBeLessThan(take)
        // The baseline is no part of the file: what the step writes is the post-env dump only.
        expect(postConnectFileOf(m, 'set X=50%', 'cmd').content).not.toContain('pre-env')
      } else {
        expect(base, 'no baseline on the line: the file writes it').toBe(-1)
      }
    }
    // A value the command never touched is not set again: the take sets a line of the step's environment only when no line of the baseline is the same.
    expect(TAKE).toContain('if "%a"=="%b" set "AICC_K=1"')
    expect(TAKE).toContain('if not defined AICC_K set "%a"')
    // Git Bash: the baseline is the file's first line, written by a bash that is NOT interactive (no ~/.bashrc and /etc/bash.bashrc read yet, so what they
    // export is not in the baseline and reaches the CLI), which then starts bash again as an interactive one on the same file (the review of 16 Dec 2026).
    const gb = postConnectFileOf(GB, 'a\r\nb', 'git-bash').content.split('\n')
    expect(gb[0]).toBe(GB_FIRST_LINE)
    expect(gb.indexOf('a')).toBe(1)
  })

  // The review of 16 Dec 2026, round 3 (MAJOR): a Git Bash step ran `bash.exe -i FILE`, and an interactive bash reads ~/.bashrc and /etc/bash.bashrc
  // BEFORE the file's first line, so the baseline already held every variable they export and the CLI never got them (a proxy, a CA bundle, an
  // API endpoint, a cloud profile). The step runs the file as a script first (not interactive: nothing read yet), which writes the baseline and
  // starts bash again with -i. A second MAJOR: the dump was read line by line, so an exported function or a value of more than one line made the
  // take fail and the tab report a failed command with no CLI.
  it('Git Bash: the step runs the file as a script (no -i); the first line writes the baseline before bash reads a start-up file, then starts bash as an interactive one; the dump leaves out functions and values of more than one line', () => {
    const line = remoteLaunchSpec(GB, CLI, TERMINAL, '~', 100, 30, FOLDER, { command: 'export X=1', name: 'Claude Code' }).line!
    expect(line).toContain(`"${BASH}" "%AICC_STEP_FOLDER%\\post-connect.txt"`)
    // The one -i of the step is the file's own, after the baseline.
    expect(line).not.toMatch(/bash\.exe" -i/)
    const content = postConnectFileOf(GB, 'export X=1', 'git-bash').content
    const lines = content.split('\n')
    expect(lines[0]).toBe(GB_FIRST_LINE)
    expect(content.match(/-i/g) ?? []).toHaveLength(1)
    // The first pass is the only one that writes the baseline: the interactive pass skips the line (`*i*`), so the command runs once.
    expect(lines[0].indexOf('pre-env.txt')).toBeLessThan(lines[0].indexOf('exec "$BASH" -i "$0"'))
    expect(lines.indexOf('export X=1')).toBe(1)
    expect(lines).toContain(GB_DUMP)
    // The dump is written by no bare `set` of cmd.exe: a value of more than one line never reaches the take.
    expect(content.match(/\/\/c set/g) ?? []).toHaveLength(2)
    expect(content.split(GB_DUMP).length - 1).toBe(1)
    expect(GB_DUMP).toContain('unset -f $(compgen -A function)')
    expect(GB_DUMP).toContain("[[ ${!aicc_n} == *$'\\n'* ]] && unset \"$aicc_n\"")
    // The loop's variable is gone before cmd.exe's `set` (a command that left `set -a` on exports it, and the CLI would get it), and the interactive pass keeps no history (HISTFILE is unset before the command).
    expect(GB_DUMP).toContain('done; unset aicc_n; ')
    expect(GB_DUMP.indexOf('unset aicc_n;')).toBeLessThan(GB_DUMP.indexOf('//c set'))
    expect(lines[0].startsWith('case $- in *i*) unset HISTFILE;; *) ')).toBe(true)
    expect(content.match(/HISTFILE/g) ?? []).toHaveLength(1)
    // A command line of its own, whatever the command holds, never changes the step's own lines.
    for (const command of ['c_fn() { echo hi; }\nexport -f c_fn', 'export A=$\'x\\ny\'', 'case $- in *i*) echo i;; esac']) {
      const l = postConnectFileOf(GB, command, 'git-bash').content.split('\n')
      expect(l[0], command).toBe(GB_FIRST_LINE)
      expect(l.slice(-5), command).toEqual(['aicc_s=$?', GB_DUMP, 'echo AICC_DONE=1 >> "$AICC_STEP_FOLDER/post-env.txt"', 'exit $aicc_s', ''])
    }
  })

  // The review of 16 Dec 2026 (NIT): the Terminal only tab's line had a bracket too many after the pre-cd group, which closed the step's
  // `else (` block early. cmd.exe's reading is by quotes and brackets, so every line of a cmd.exe launch must be balanced as cmd.exe counts.
  it('every line of cmd.exe that runs a step is balanced: each bracket opened is closed once, none too many (a `echo(` opens none)', () => {
    /** Brackets of a line as cmd.exe counts them: outside double quotes, a caret takes the next character, `echo(` opens none; the deepest and the last depth. */
    const depthOf = (inner: string): { least: number; last: number } => {
      let depth = 0
      let least = 0
      let quoted = false
      for (let i = 0; i < inner.length; i++) {
        const c = inner[i]
        if (c === '"') { quoted = !quoted; continue }
        if (quoted) continue
        if (c === '^') { i++; continue }
        if (c === '(' && /echo$/i.test(inner.slice(0, i))) continue
        if (c === '(') depth++
        if (c === ')') { depth--; least = Math.min(least, depth) }
      }
      return { least, last: depth }
    }
    const lines: string[] = []
    for (const command of FILE_STEP) {
      lines.push(remotePlainLaunchSpec(WINDOWS, { partner: false, postCommand: command }, TERMINAL, undefined, 80, 24, SUDO, FOLDER).line!)
      lines.push(remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, FOLDER, { command, name: 'Claude Code' }).line!)
    }
    lines.push(remotePlainLaunchSpec(WINDOWS, { partner: false, postCommand: 'set AICC_U=Zo\u00eb%AICC_V%' }, TERMINAL, undefined, 80, 24, SUDO, FOLDER).line!)
    lines.push(remoteLaunchSpec(GB, CLI, TERMINAL, '~', 100, 30, FOLDER, { command: 'export X=1', name: 'Claude Code' }).line!)
    for (const line of lines) {
      // The inner text of /k "..." (what /s leaves after it strips the outer quotes).
      const at = line.indexOf('/k "')
      expect(at, line).toBeGreaterThan(0)
      const inner = line.slice(at + 4, -1)
      expect(depthOf(inner), line).toEqual({ least: 0, last: 0 })
    }
    // The checker sees the fault: one bracket too many after a group closes.
    expect(depthOf('if x (a) else (b)) & c').least).toBe(-1)
  })

  // The review's MINOR (cmd.exe runs a pipe's left side in a child cmd.exe that reads its text again): a %NAME% in the session's folder
  // would be read twice there. Class search: every place the line of cmd.exe has a child cmd.exe read text that holds the folder is the
  // pipe's left side; the baseline's `set` and the pipe's right side are given none, the redirect and the `for /f` file names are read by
  // the line's own cmd.exe, once.
  it('the pipe\'s left side reads the session\'s folder as !NAME! (a child cmd.exe reads %NAME% in it twice); no other child cmd.exe is given the folder', () => {
    for (const command of FILE_STEP) {
      for (const line of [
        remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, FOLDER, { command, name: 'Claude Code' }).line!,
        remotePlainLaunchSpec(WINDOWS, { partner: false, postCommand: command }, TERMINAL, undefined, 80, 24, SUDO, FOLDER).line!,
      ]) {
        expect(line, command).toContain(`"${CMD}" /d /v:on /c type "!AICC_STEP_FOLDER!\\post-connect.txt" | "${CMD}" /d /q /k "@echo off"`)
        expect(line, command).not.toMatch(/type "%AICC_STEP_FOLDER%/)
        // The one child cmd.exe that is given the folder is the pipe's left side: its command line holds no %.
        for (const child of line.matchAll(/"[^"]*cmd\.exe" \/d [^&|<>]*/g)) expect(child[0].includes('%'), child[0]).toBe(false)
      }
    }
  })

  it('the Git Bash file names cmd.exe by the record\'s SystemRoot in single quotes, escaped; no SystemRoot, no file', () => {
    expect(postConnectFileOf({ ...GB, systemRoot: "C:\\Win'dows" }, 'x', 'git-bash').content).toContain("'C:\\Win'\\''dows\\System32\\cmd.exe' //c set")
    expect(() => postConnectFileOf({ ...GB, systemRoot: undefined }, 'x', 'git-bash')).toThrow(/keeps no plain Windows folder to start cmd.exe from/)
  })

  it('a launch that runs a command from a file names the session\'s folder, or is refused with a sentence', () => {
    const pre = { command: 'cd /d C:\\work %X%', name: 'Claude Code' }
    expect(() => remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, undefined, pre)).toThrow(/runs from a file in the session's own folder there, which this launch does not name/)
    expect(() => remotePlainLaunchSpec(WINDOWS, { partner: false, postCommand: 'cd /d C:\\work %X%' }, TERMINAL, undefined, 80, 24)).toThrow(/runs from a file in the session's own folder there, which this launch does not name/)
    // A command the one-line form carries names no folder and needs none.
    expect(remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, undefined, { ...pre, command: 'cd /d C:\\work' }).env).not.toHaveProperty(STEP_FOLDER_ENV)
    // The folder is the session's own, as the helper's commands name it.
    expect(remoteHelperCommands(WINDOWS, 'sid').folder).toBe(FOLDER)
    // The variable is the launch's own: a provider that sets it is refused (taken names), as AICC_SESSION_FOLDER is.
    expect(remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30, FOLDER, pre).env[STEP_FOLDER_ENV]).toBe(FOLDER)
  })

  it('a start whose launch carries such a file needs the files script and the record\'s local folder, a plain terminal\'s too', () => {
    const none = (name: string): boolean => name !== 'files'
    expect(windowsStartGap(WINDOWS, undefined)).toBeNull()
    expect(windowsStartGap({ ...WINDOWS, local: 'C:\\Users\\ops\\AppData\\Local' }, undefined, undefined, 1)).toBeNull()
    expect(windowsStartGap({ ...WINDOWS, local: 'C:\\Users\\ops\\AppData\\Local' }, undefined, none as never, 1)).toBe('The terminal\'s launch needs the session helper to write the session\'s own files there, which it does not do on a Windows machine')
    expect(windowsStartGap(WINDOWS, undefined, undefined, 1)).toBe("The terminal's launch names files in the session helper's folder on win.lan, and its record does not keep where that folder is (its local application data folder); press Check on its card")
    // A POSIX machine is never held back by it.
    expect(windowsStartGap(POSIX, undefined, undefined, 1)).toBeNull()
  })
})

describe('the route rules follow the shell that runs the command (plan step L6.5)', () => {
  const PLAIN: SSHOptions = { host: 'win.lan', port: 22, username: 'ops', remotePath: '~', detachable: false }
  const route = (o: Partial<RouteInput>) => routeSshTab({ platform: 'win32', ssh: PLAIN, shellOnly: false, machine: WINDOWS, bundledSha256: () => SHA, ...o })
  const helper = (machine: RemoteMachineRecord) => ({ via: 'helper', machine, kind: 'away' })

  // 2.1.3-beta.39 (lane LEG39, PR 3): a record that names no shell this build runs a command in is read first (an automatic
  // Check, as the helper update is), and the tab starts again with it known; one read already this run that still names none
  // starts nothing and says Shell not supported. Where the record names the shell, nothing is read.
  it('a post-connect command goes through the helper in any ssh shell the record names; one it does not name is read first (readShell), and once read still unnamed is Shell not supported', () => {
    for (const shellOnly of [false, true]) {
      expect(route({ shellOnly, ssh: { ...PLAIN, postCommand: 'cd /d C:\\work' } })).toEqual(helper(WINDOWS))
      expect(route({ shellOnly, machine: WINDOWS_PS, ssh: { ...PLAIN, postCommand: 'Set-Location C:\\work' } })).toEqual(helper(WINDOWS_PS))
      for (const outerShell of ['pwsh', 'git-bash', undefined] as const) {
        const machine = { ...WINDOWS, outerShell }
        expect(route({ shellOnly, machine, ssh: { ...PLAIN, postCommand: 'cd C:\\work' } }), String(outerShell)).toEqual({ ...helper(machine), readShell: true })
        expect(route({ shellOnly, helperOnly: true, machine, ssh: { ...PLAIN, postCommand: 'cd C:\\work' } }), String(outerShell)).toEqual({ ...helper(machine), readShell: true })
        // Read once this run, the record still names no shell this build runs a command in.
        expect(route({ shellOnly, machine, shellRead: true, ssh: { ...PLAIN, postCommand: 'cd C:\\work' } }), String(outerShell)).toEqual({ via: 'nothing', reason: 'windowsShell', why: ROUTE_WHY.windowsShell, step: HELPER_ONLY_STEP.windowsShell })
        expect(route({ shellOnly, helperOnly: true, machine, shellRead: true, ssh: { ...PLAIN, postCommand: 'cd C:\\work' } }), String(outerShell)).toEqual({ via: 'nothing', reason: 'windowsShell', why: ROUTE_WHY.windowsShell, step: HELPER_ONLY_STEP.windowsShell })
        // No command: nothing to run, nothing to read.
        expect(route({ shellOnly, machine, ssh: PLAIN }), String(outerShell)).toEqual(helper(machine))
      }
      // A POSIX machine is never read: its login shell is in its record, and fish runs the command itself (LEG39 PR 2).
      expect(route({ shellOnly, machine: { ...POSIX, shell: '/usr/bin/fish', shellIsSh: false }, ssh: { ...PLAIN, postCommand: 'cd /srv' } })).toEqual(helper({ ...POSIX, shell: '/usr/bin/fish', shellIsSh: false }))
    }
  })

  // 2.1.3-beta.39: a container is the helper's, in the container, on a POSIX machine and (PR 4: Docker Desktop, Linux containers) on a Windows one, whatever its ssh shell.
  it('a container on a Windows machine goes through the helper in the container, as on a POSIX machine', () => {
    for (const machine of [WINDOWS, WINDOWS_PS, { ...WINDOWS, outerShell: 'pwsh' as const }, { ...WINDOWS, outerShell: 'git-bash' as const }, { ...WINDOWS, outerShell: undefined }]) {
      expect(route({ shellOnly: true, machine, ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } } })).toEqual({ ...helper(machine), container: expect.objectContaining({ entry: expect.objectContaining({ name: 'dev' }) }) })
    }
    expect(route({ shellOnly: true, machine: POSIX, ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } } })).toEqual({ ...helper(POSIX), container: expect.objectContaining({ entry: expect.objectContaining({ name: 'dev' }) }) })
  })

  // Lane L6's fix round (review MINOR): the POSIX words are as before the
  // lane, and each Windows case says what is true on a Windows machine.
  it('a POSIX machine outside the sh family has no reason of its own (LEG39 PR 2); the Windows reasons that remain are pinned, plain ASCII, each with its step', () => {
    const FISH = { ...POSIX, shell: '/usr/bin/fish', shellIsSh: false }
    expect(route({ machine: FISH, ssh: { ...PLAIN, postCommand: 'cd /srv' } })).toEqual(helper(FISH))
    // A container's login shell is the container's: a machine whose own is not of the sh family still takes the tab there.
    expect(route({ shellOnly: true, machine: FISH, ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } } })).toEqual({ ...helper(FISH), container: expect.objectContaining({ entry: expect.objectContaining({ name: 'dev' }) }) })
    expect(Object.keys(ROUTE_WHY)).not.toContain('postCommandShell')
    expect(ROUTE_WHY.windowsShell).toBe('its Windows machine\'s ssh shell (its OpenSSH DefaultShell) is one the session helper does not run through')
    expect(HELPER_ONLY_STEP.windowsShell).toBe('set that machine\'s OpenSSH DefaultShell to a shell the session helper runs through, press Check on the Machines page, then Restart')
    // PR 4 lifted the Windows machine's container: it has no words of its own any more.
    expect(Object.keys(ROUTE_WHY)).not.toContain('windowsContainer')
    expect(Object.keys(HELPER_ONLY_STEP)).not.toContain('windowsContainer')
    for (const w of [ROUTE_WHY.windowsShell, HELPER_ONLY_STEP.windowsShell]) {
      expect(w).toMatch(/^[\x20-\x7e]+$/)
      expect(w).not.toMatch(/Claude Code|usual SSH path| - /)
    }
  })

  it('the opens-a-shell rule reads a CLI tab\'s command as cmd.exe or PowerShell reads it', () => {
    for (const machine of [WINDOWS, WINDOWS_PS]) {
      for (const postCommand of ['pwsh', 'cmd /k', 'wsl', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoLogo', 'C:\\Windows\\System32\\bash.exe']) {
        // 2.1.3-beta.39 (lane LEG39, PR 4): refused on a Windows machine, as every command that opens a shell there is (Opens a shell).
        expect(route({ machine, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'nothing', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens, step: HELPER_ONLY_STEP.postCommandOpens })
        // A Terminal only tab's shell comes after it either way.
        expect(route({ machine, shellOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(machine))
      }
      for (const postCommand of ['C:\\tools\\x.exe --go', 'pwsh -File C:\\s\\x.ps1', 'wsl ls']) expect(route({ machine, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(machine))
    }
    // The sh reader still reads a POSIX machine's: one outside the table is refused, one the table takes goes through the helper.
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'su -' } })).toEqual({ via: 'nothing', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens, step: HELPER_ONLY_STEP.postCommandOpens })
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'nix develop' } })).toEqual(helper(POSIX))
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'C:\\Windows\\System32\\bash.exe' } })).toEqual(helper(POSIX))
  })

  // 2.1.3-beta.39 (lane LEG39, PR 3): the command of such a shape is a file run as a step of its own (session.ts
  // cmdCommandNeedsFile), so what cmd.exe would let take the rest of a one-line form (rem, if, a label, an open quote) takes
  // nothing: every tab goes through the helper, as typed.
  it('cmd.exe: a command that takes the rest of a line (rem, if, a label, an open quote or bracket) goes through the helper for every tab', () => {
    for (const postCommand of ['rem x', 'if exist venv call venv\\Scripts\\activate.bat', 'echo "open', ':label', 'echo a)', 'cd x &', 'echo hi >', 'cd x & & echo b']) {
      expect(route({ ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(WINDOWS))
      expect(route({ helperOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(WINDOWS))
      expect(route({ shellOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(WINDOWS))
      expect(route({ machine: WINDOWS_PS, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(WINDOWS_PS))
    }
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

  // 2.1.3-beta.39 (lane LEG39, PR 3): cmd.exe reads the file as a typed line does (its prompt rules), so a %NAME% in it is expanded
  // as the usual path's typed line expands it, and a lone % stays; no command that holds % keeps the usual path (its file is the step).
  it('cmd.exe: a command that holds % goes through the helper for every tab; the four lifted reasons are gone', () => {
    for (const postCommand of ['set PATH=%PATH%;C:\\tools', 'cd %USERPROFILE%\\src', 'echo 100%']) {
      for (const o of [{}, { shellOnly: true }, { shellOnly: true, partner: true }, { helperOnly: true }]) expect(route({ ...o, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(WINDOWS))
      expect(route({ machine: WINDOWS_PS, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(WINDOWS_PS))
    }
    expect(route({ machine: POSIX, ssh: { ...PLAIN, postCommand: 'cd /srv/100%' } })).toEqual(helper(POSIX))
    expect(route({ ssh: { ...PLAIN, postCommand: 'set X=a & cd /d C:\\work' } })).toEqual(helper(WINDOWS))
    // Their words and steps went with them: no rule gives one, so none is kept.
    for (const gone of ['windowsPostCommandShell', 'windowsGitBashCli', 'windowsCmdLine', 'windowsCmdPercent']) {
      expect(ROUTE_WHY, gone).not.toHaveProperty(gone)
      expect(HELPER_ONLY_STEP, gone).not.toHaveProperty(gone)
    }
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

  // 2.1.3-beta.39 (lane LEG39, PR 3): the CLI tab's refusal is lifted. Its command is a file Git Bash's own bash runs as a step of
  // a line of cmd.exe's, and the CLI starts from that line, natively, with the environment the step left, so Git Bash never
  // rewrites a value of the CLI's. A command that opens a shell of its own is the one rule left (`postCommandOpens`).
  it('Git Bash: a CLI tab\'s command, blank or not, goes through the helper', () => {
    for (const postCommand of [undefined, '', '   ']) {
      expect(route({ machine: GIT_BASH, ssh: { ...PLAIN, ...(postCommand !== undefined ? { postCommand } : {}) } }), JSON.stringify(postCommand)).toEqual(helper(GIT_BASH))
      expect(route({ helperOnly: true, machine: GIT_BASH, ssh: { ...PLAIN, ...(postCommand !== undefined ? { postCommand } : {}) } }), JSON.stringify(postCommand)).toEqual(helper(GIT_BASH))
    }
    expect(route({ shellOnly: true, machine: GIT_BASH, ssh: { ...PLAIN, postCommand: 'export X=1' } })).toEqual(helper(GIT_BASH))
    expect(route({ machine: GIT_BASH, ssh: { ...PLAIN, postCommand: 'export X=1' } })).toEqual(helper(GIT_BASH))
    expect(route({ helperOnly: true, machine: GIT_BASH, ssh: { ...PLAIN, postCommand: 'export X=1' } })).toEqual(helper(GIT_BASH))
    // 2.1.3-beta.39 (lane LEG39, PR 4): the table is the POSIX shells' (a login shell of the sh family); Git Bash's bash is refused all the same.
    expect(route({ machine: GIT_BASH, ssh: { ...PLAIN, postCommand: 'bash' } })).toEqual({ via: 'nothing', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens, step: HELPER_ONLY_STEP.postCommandOpens })
    // The same CLI tab with a command on cmd.exe or PowerShell machines goes through the helper.
    for (const m of [WINDOWS, { ...WINDOWS, outerShell: 'powershell' as const }]) expect(route({ machine: m, ssh: { ...PLAIN, postCommand: 'echo ready' } }), m.outerShell).toEqual(helper(m))
  })

  it('Git Bash: a CLI tab\'s command is a file Git Bash\'s bash runs; the CLI starts from a line of cmd.exe\'s with the environment it left; with none the CLI starts by itself', () => {
    const pre = { command: 'cd /c/work; export X=1', name: 'Claude Code' }
    const spec = remoteLaunchSpec(GIT_BASH, CLI, TERMINAL, '~', 100, 30, FOLDER, pre)
    const plain = 'This is a plain shell on the machine: type exit to close the tab, or Restart it to try again.'
    const failed = `echo.& echo [The post-connect command failed, so Claude Code was not started. ${plain} If the command can fail for a harmless reason, end it with ; true in the config's After connecting, run, and Claude Code starts anyway.]`
    const noFolder = `echo.& echo [The session's folder could not be opened, so Claude Code was not started. ${plain} If the folder is missing, make it here first.]`
    // The line is cmd.exe's (the record's SystemRoot), never Git Bash's: no value of the CLI's goes through bash.
    expect(spec.argv).toEqual([CMD])
    expect(spec.line).toBe(`"${CMD}" /v:off /s /k "set "AICC_SESSION_FOLDER=" & ${GIT_BASH_STEP}if errorlevel 1 (${failed}) else if not errorlevel 0 (${failed}) else if exist "%AICC_SESSION_FOLDER%\\" (cd /d "%AICC_SESSION_FOLDER%\\" && ("${EXE}" "--settings" "C:\\Users\\ops\\AppData\\Local\\aicc\\s\\settings.json" & exit) || (${noFolder})) else (${noFolder}))"`)
    expect(spec.env[STEP_FOLDER_ENV]).toBe(FOLDER)
    expect(spec.env).not.toHaveProperty(POST_CONNECT_ENV)
    expect(spec.cwd).toBe('C:\\Users\\ops')
    expect(postConnectFileOf(GIT_BASH, pre.command, 'git-bash')).toEqual({
      name: 'post-connect.txt',
      content: `${GB_FIRST_LINE}\ncd /c/work; export X=1\naicc_s=$?\n${GB_DUMP}\necho AICC_DONE=1 >> "$AICC_STEP_FOLDER/post-env.txt"\nexit $aicc_s\n`,
    })
    expect(checkLaunch(spec, 'windows')).toBeNull()
    expect(remoteLaunchSpec(GIT_BASH, CLI, TERMINAL, '~', 100, 30).argv).toEqual(remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~', 100, 30).argv)
  })

  it('the route: PowerShell 7 and Git Bash run any tab\'s command; no program kept: the shell is read first (readShell)', () => {
    for (const shellOnly of [false, true]) expect(route({ shellOnly, machine: PWSH, ssh: { ...PLAIN, postCommand: 'Set-Location C:\\work' } }), String(shellOnly)).toEqual(helper(PWSH))
    expect(route({ shellOnly: true, machine: GIT_BASH, ssh: { ...PLAIN, postCommand: 'cd /c/work' } })).toEqual(helper(GIT_BASH))
    for (const postCommand of ['cd /c/work', 'export X=1; cd /c/work', 'echo "50%"']) {
      expect(route({ machine: GIT_BASH, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(GIT_BASH))
      expect(route({ helperOnly: true, machine: GIT_BASH, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(GIT_BASH))
    }
    for (const m of [{ ...PWSH, outerShellPath: undefined }, { ...GIT_BASH, outerShellPath: undefined }]) {
      for (const o of [{ shellOnly: true }, { helperOnly: true }, {}]) {
        expect(route({ ...o, machine: m, ssh: { ...PLAIN, postCommand: 'cd x' } }), m.outerShell).toEqual({ ...helper(m), readShell: true })
        expect(route({ ...o, machine: m, shellRead: true, ssh: { ...PLAIN, postCommand: 'cd x' } }), m.outerShell).toEqual({ via: 'nothing', reason: 'windowsShell', why: ROUTE_WHY.windowsShell, step: HELPER_ONLY_STEP.windowsShell })
      }
    }
  })

  it('the opens-a-shell rule reads a PowerShell 7 CLI tab\'s command as Windows PowerShell reads it', () => {
    for (const postCommand of ['pwsh', 'cmd /k', 'wsl', 'powershell -NoExit -File a.ps1', 'Enter-PSSession srv', "echo 'a b'; pwsh"]) {
      expect(route({ machine: PWSH, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual({ via: 'nothing', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens, step: HELPER_ONLY_STEP.postCommandOpens })
      expect(route({ machine: PWSH, shellOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(PWSH))
    }
    for (const postCommand of ['C:\\tools\\x.exe --go', 'pwsh -File C:\\s\\x.ps1', 'wsl ls', "echo 'pwsh'"]) expect(route({ machine: PWSH, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(helper(PWSH))
  })
})

// 2.1.3-beta.39 (lane CPC39): a container config's own post-connect command runs on its MACHINE first, as a one-shot step of its own
// through the helper (session.ts machineStepLaunchSpec), and only its exit status 0 lets the tab enter the container. The step is
// the command and nothing else: no sudo answer, no environment or folder handed on, the command in no argument. These cases are
// the Windows forms (the sh form is machine-step.test.ts's); the real shells' own runs are machine-step-real-shell.test.ts's.
describe('CPC39: a container config\'s command, run on a Windows machine as a step of its own (machineStepLaunchSpec)', () => {
  const PWSH_PATH = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'
  const BASH_PATH = 'C:\\Program Files\\Git\\bin\\bash.exe'
  const PWSH: RemoteMachineRecord = { ...WINDOWS, outerShell: 'pwsh', outerShellPath: PWSH_PATH }
  const GIT_BASH: RemoteMachineRecord = { ...WINDOWS, outerShell: 'git-bash', outerShellPath: BASH_PATH }
  /** The line of a step whose command is in a file: the shell reading the file, then the status read, the file emptied (a lone `(break) >` would leave exit code 0) and a child cmd.exe ended with the status; `/c`, so cmd.exe ends with it. */
  const FILE_LINE = (run: string): string => `"${CMD}" /d /s /c "${run} & call set AICC_S=%^errorlevel%& (break) > ${CMD_FILE} & call "${CMD}" /d /c exit %^AICC_S%"`

  it('cmd.exe, a command with no %: /c with the command taken from the variable, never on the line; no file; the same line for every command', () => {
    const line = `"${CMD}" /d /s /c "set "AICC_POST_CONNECT=" & (call ) & %AICC_POST_CONNECT%"`
    for (const command of ONE_LINE) {
      const { spec, files } = machineStepLaunchSpec(WINDOWS, command, 'cmd', TERMINAL, 100, 30, FOLDER)
      expect(spec.argv, command).toEqual([CMD])
      expect(spec.line, command).toBe(line)
      expect(spec.line).not.toContain(command)
      expect(spec.env[POST_CONNECT_ENV]).toBe(command)
      expect(spec.env).not.toHaveProperty(STEP_FOLDER_ENV)
      expect(files).toEqual([])
      expect(spec.cwd).toBe('C:\\Users\\ops')
      expect(spec.envBase).toBe('own')
      expect(spec.conpty).toBe('bundled')
      expect([spec.cols, spec.rows]).toEqual([100, 30])
      expect(checkLaunch(spec, 'windows')).toBeNull()
    }
    // The shape is the plain tab's one-line text, ended under /c (a /k shell never ends, so its status would never be read).
    expect(line).toBe(ONE_LINE_PLAIN.replace('/s /k "set "AICC_POST_CONNECT=" & ', '/d /s /c "set "AICC_POST_CONNECT=" & (call ) & '))
  })

  it('cmd.exe, a command with %: its own file ends with the command\'s status and nothing else (no environment, no folder dump); the line empties it under /c', () => {
    for (const command of FILE_STEP) {
      const { spec, files } = machineStepLaunchSpec(WINDOWS, command, 'cmd', TERMINAL, 100, 30, FOLDER)
      expect(files).toEqual([{ name: 'post-connect.txt', content: `${command.split(/\r\n|\r|\n/).join('\r\n')}\r\nexit %errorlevel%\r\n` }])
      expect(files[0].content).not.toMatch(/post-env|post-cd|AICC_DONE|AICC_S|\(set\)|cd >/)
      expect(spec.argv).toEqual([CMD])
      expect(spec.line).toBe(FILE_LINE(`${PIPE_LEFT} | "${CMD}" /d /q /k "@echo off"`))
      expect(spec.line).not.toContain(command)
      expect(spec.line).not.toContain('post-env.txt')
      expect(spec.env[STEP_FOLDER_ENV]).toBe(FOLDER)
      expect(spec.env).not.toHaveProperty(POST_CONNECT_ENV)
      expect(checkLaunch(spec, 'windows')).toBeNull()
    }
    // A command with a letter outside ASCII is read from the file under code page 65001, which the line sets first.
    const wide = machineStepLaunchSpec(WINDOWS, 'set AICC_U=Zo\u00eb%AICC_V%', 'cmd', TERMINAL, 100, 30, FOLDER)
    expect(wide.spec.line).toBe(FILE_LINE(`chcp 65001>nul & "${CMD}" /d /q /k "@echo off" < ${CMD_FILE}`))
    // A command in several lines keeps its line ends (CRLF), then the status line.
    expect(machineStepLaunchSpec(WINDOWS, 'echo %A%\nexit /b 3', 'cmd', TERMINAL, 100, 30, FOLDER).files[0].content).toBe('echo %A%\r\nexit /b 3\r\nexit %errorlevel%\r\n')
    // The file's folder is the step session's own: a launch that does not name it is refused, as a plain tab's is.
    expect(() => machineStepLaunchSpec(WINDOWS, 'echo %A%', 'cmd', TERMINAL, 100, 30)).toThrow(/own folder/)
    // The one-line form needs no folder.
    expect(() => machineStepLaunchSpec(WINDOWS, 'cd \\srv', 'cmd', TERMINAL, 100, 30)).not.toThrow()
  })

  it('postConnectFileOf: the status-only ending is a fourth argument; the default ending (environment and folder) is as before', () => {
    expect(postConnectFileOf(WINDOWS, 'echo %A%', 'cmd', true)).toEqual({ name: 'post-connect.txt', content: 'echo %A%\r\nexit %errorlevel%\r\n' })
    expect(postConnectFileOf(WINDOWS, 'echo %A%', 'cmd').content).toContain('post-env.txt')
    expect(postConnectFileOf(WINDOWS, 'echo %A%', 'cmd', false).content).toBe(postConnectFileOf(WINDOWS, 'echo %A%', 'cmd').content)
  })

  it('Windows PowerShell and PowerShell 7 (its program kept): -EncodedCommand with the fixed step script and no -NoExit; the script exits 1 after a failed command, 0 after a clean one', () => {
    for (const [m, program] of [[WINDOWS_PS, PS], [PWSH, PWSH_PATH]] as const) {
      for (const command of SPECIALS) {
        const { spec, files } = machineStepLaunchSpec(m, command, m.outerShell as 'powershell' | 'pwsh', TERMINAL, 100, 30)
        expect(spec.argv.slice(0, 2)).toEqual([program, '-EncodedCommand'])
        expect(spec.argv).toHaveLength(3)
        expect(spec.argv).not.toContain('-NoExit')
        expect(decode(spec.argv[2])).toBe(POWERSHELL_STEP_SCRIPT)
        expect(spec.line).toBeUndefined()
        expect(spec.env[POST_CONNECT_ENV]).toBe(command)
        expect(files).toEqual([])
        for (const k of Object.values(SUDO_ENV)) expect(spec.env, k).not.toHaveProperty(k)
        expect(checkLaunch(spec, 'windows')).toBeNull()
      }
    }
    // The failure flag set (this shell ends with the script, so nothing is left), the command taken and run with its last step's success read after it (as powershellCliScript runs it), then the status.
    expect(POWERSHELL_STEP_SCRIPT.split('\n')).toEqual([
      '$aicc_failed = $true',
      'try { Invoke-Expression ((& { $env:AICC_POST_CONNECT; Remove-Item -LiteralPath Env:AICC_POST_CONNECT }) + [char]10 + \'$global:aicc_failed = -not $?\') } catch { Write-Host $_ }',
      'if ($aicc_failed) { exit 1 } else { exit 0 }',
    ])
    expect(POWERSHELL_STEP_SCRIPT).not.toMatch(/Set-Location|NoExit|Start-Process/)
  })

  it('Git Bash (its program kept): the plain launch form, with the step text in the wrapper variable and the command in its own; no file', () => {
    const { spec, files } = machineStepLaunchSpec(GIT_BASH, 'cd /c/work && export X=1', 'git-bash', TERMINAL, 100, 30)
    expect(spec.argv).toEqual([BASH_PATH, '-i', '-c', GIT_BASH_TAKE_WRAPPER, 'bash'])
    expect(spec.env[GIT_BASH_WRAPPER_ENV]).toBe(GIT_BASH_STEP_WRAPPER)
    expect(spec.env[POST_CONNECT_ENV]).toBe('cd /c/work && export X=1')
    expect(files).toEqual([])
    expect(spec.line).toBeUndefined()
    expect(GIT_BASH_STEP_WRAPPER).toBe(`unset AICC_POST_CONNECT_WRAPPER; ${MACHINE_STEP_WRAPPER}`)
    for (const k of Object.values(SUDO_ENV)) expect(spec.env, k).not.toHaveProperty(k)
    for (const a of spec.argv.slice(1)) expect(a).not.toMatch(/[\\']/)
    expect(checkLaunch(spec, 'windows')).toBeNull()
  })

  it('a record that names no shell the step runs in, a program that is not kept, and a login shell outside the sh family have no form: it throws', () => {
    expect(() => machineStepLaunchSpec({ ...PWSH, outerShellPath: undefined }, 'cd x', 'pwsh', TERMINAL, 100, 30)).toThrow(/does not keep where its ssh shell/)
    expect(() => machineStepLaunchSpec({ ...GIT_BASH, outerShellPath: undefined }, 'cd x', 'git-bash', TERMINAL, 100, 30)).toThrow(/does not keep where its ssh shell/)
    // The sh family's form on a Windows machine is none.
    expect(() => machineStepLaunchSpec(WINDOWS, 'cd x', 'sh', TERMINAL, 100, 30)).toThrow()
  })

  it('no sudo reaches any form: the builder takes no sudo parameter at all, and no form names an AICC_SUDO variable or the sudo function', () => {
    expect(machineStepLaunchSpec.length).toBeLessThanOrEqual(7)
    for (const [m, shell, command] of [[WINDOWS, 'cmd', 'sudo -v'], [WINDOWS, 'cmd', 'sudo %A%'], [WINDOWS_PS, 'powershell', 'sudo -v'], [GIT_BASH, 'git-bash', 'sudo -v']] as const) {
      const { spec, files } = machineStepLaunchSpec(m, command, shell, TERMINAL, 100, 30, FOLDER)
      expect(JSON.stringify({ spec, files }).replace(command, '').toLowerCase().includes('aicc_sudo')).toBe(false)
      expect(Object.keys(spec.env).filter((k) => k.startsWith('AICC_SUDO_') || k === 'SUDO_ASKPASS')).toEqual([])
    }
    expect(MACHINE_STEP_WRAPPER).not.toMatch(/sudo/i)
    expect(POWERSHELL_STEP_SCRIPT).not.toMatch(/sudo/i)
  })
})
