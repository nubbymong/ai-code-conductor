/**
 * The Windows probe and its reader, and how the add flow tells a Windows
 * machine from a POSIX one (2.1.3-beta.30, plan lane L5, step L5.2; plan
 * sections 4.3 C2, C4, C8 and C11; planning #492 and #530).
 *
 * PURE: texts and readers only; no process starts. The probe on a real
 * Windows machine is the windows-x64 and windows-arm64 legs' (lane L7).
 */
import { createHash } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { SYSTEM_READS, WSL_READS, scriptText } from '../../../src/main/remote-helper/scripts'
import {
  WINDOWS_PROBE_CLIS_RE, WINDOWS_REQUIRED_NAMES, WINDOWS_VERSION_VALUES, windowsScriptText,
} from '../../../src/main/remote-helper/scripts-windows'
import {
  firstProbe, readPosixProbe, readWindowsAnswer, readWindowsProbe, windowsShellOf, windowsLanguageOf, POSIX_HOME_SHAPE_REFUSALS, POSIX_OWNER_REFUSALS,
} from '../../../src/main/remote-helper/windows-probe'
import { readProbeRelease, readRecordRelease, windowsRelease } from '../../../src/main/remote-helper/os-release'
import type { ScriptResult } from '../../../src/main/remote-helper/ssh-exec'

const N = '0123456789abcdef0123456789abcdef'
const D = 'a'.repeat(32)
const I = 'b'.repeat(32)
const CLIS = 'claude,tool'
const hex = (s: string): string => Buffer.from(s, 'utf8').toString('hex')
const bare = (text: string): string => text.replace(/'(?:[^']|'')*'/g, "''")
const probeText = (): string => windowsScriptText('probe', [N, D, I, CLIS])

/** A Windows probe's answer, as readScriptLines gives it, with these changes. */
function answer(over: Record<string, string | undefined> = {}): Map<string, string> {
  const base: Record<string, string> = {
    os: 'Windows',
    arch: hex('AMD64'),
    'arch-machine': hex('AMD64'),
    ProductName: hex('Windows 10 Pro'),
    CurrentBuildNumber: hex('26100'),
    DisplayVersion: hex('24H2'),
    InstallationType: hex('Client'),
    account: hex('BUILD-PC\\dev'),
    home: hex('C:\\Users\\dev'),
    local: hex('C:\\Users\\dev\\AppData\\Local'),
    systemroot: hex('C:\\Windows'),
    missing: '',
    shell: '',
    powershell: hex('5.1.26100.2161'),
    'cli-claude': hex('C:\\Users\\dev\\.local\\bin\\claude.exe'),
    'cli-tool': '',
  }
  const all: Record<string, string | undefined> = { ...base, ...over }
  return new Map(Object.entries(all).filter((e): e is [string, string] => e[1] !== undefined))
}

const result = (values: Record<string, string>, end: 'ok' | { refused: string } = 'ok'): ScriptResult =>
  ({ values: new Map(Object.entries(values)), ok: end === 'ok', refused: end === 'ok' ? null : end.refused })

describe('the Windows probe (C1, C2, C3, C11)', () => {
  it('takes the CLI names to look for as its one value: at most four, each a short command name', () => {
    expect(probeText()).toContain(`$N = '${N}'; $D = '${D}'; $I = '${I}'; $L = '${CLIS}'`)
    for (const ok of ['claude', 'claude,tool', 'a,b,c,d', `a${'x'.repeat(15)}`]) expect(WINDOWS_PROBE_CLIS_RE.test(ok), ok).toBe(true)
    for (const bad of ['', 'Claude', 'a;b', 'a b', 'a,b,c,d,e', `a${'x'.repeat(16)}`, '-a', 'a,', '..']) {
      expect(WINDOWS_PROBE_CLIS_RE.test(bad), bad).toBe(false)
      expect(() => windowsScriptText('probe', [N, D, I, bad]), bad).toThrow(/the CLI names is not one the session helper takes/)
    }
  })

  it('reads the system, both architecture answers, Windows\' name and build, the account and its folders, SystemRoot, the required names, the ssh shell, PowerShell\'s version and each CLI\'s file', () => {
    const t = probeText()
    for (const line of [
      'AiccOut os Windows',
      'AiccOut arch (AiccHex $env:PROCESSOR_ARCHITECTURE)',
      "AiccOut 'arch-machine' (AiccHex ([Environment]::GetEnvironmentVariable('PROCESSOR_ARCHITECTURE', 'Machine')))",
      "foreach ($p in 'ProductName,CurrentBuildNumber,DisplayVersion,InstallationType'.Split(',')) { AiccOut $p (AiccHex ([Microsoft.Win32.Registry]::GetValue('HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', $p, ''))) }",
      'AiccOut account (AiccHex ([Security.Principal.WindowsIdentity]::GetCurrent().Name))',
      "AiccOut home (AiccHex ([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)))",
      "AiccOut local (AiccHex ([Environment]::GetFolderPath('LocalApplicationData')))",
      'AiccOut systemroot (AiccHex $env:SystemRoot)',
      `$m = @(); foreach ($x in '${WINDOWS_REQUIRED_NAMES.join(',')}'.Split(',')) { if (![Environment]::GetEnvironmentVariable($x)) { $m += $x } }; AiccOut missing ($m -join ',')`,
      "AiccOut shell (AiccHex ([Microsoft.Win32.Registry]::GetValue('HKEY_LOCAL_MACHINE\\SOFTWARE\\OpenSSH', 'DefaultShell', '')))",
      'AiccOut powershell (AiccHex $PSVersionTable.PSVersion)',
      "foreach ($a in $L.Split(',')) { $f = ''; foreach ($o in ([string] $env:Path).Split(';') + ($env:USERPROFILE + '\\.local\\bin'), ($env:APPDATA + '\\npm')) { foreach ($e in '.exe', '.cmd') { $q = $o.TrimEnd('\\') + '\\' + $a + $e; if (!$f -and $o -like '?:\\*' -and [IO.File]::Exists($q)) { $f = $q } } }; AiccOut ('cli-' + $a) (AiccHex $f) }",
      'AiccOut end ok',
    ]) expect(t.split('\n'), line.slice(0, 60)).toContain(line)
    expect(WINDOWS_VERSION_VALUES).toEqual(['ProductName', 'CurrentBuildNumber', 'DisplayVersion', 'InstallationType'])
  })

  it('the required names are the plan\'s 21, and the probe prints which are missing, never a value of them but SystemRoot\'s; Path\'s value is used to look for a CLI only', () => {
    expect(WINDOWS_REQUIRED_NAMES).toEqual(['SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'PATHEXT', 'Path', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'ProgramData', 'ALLUSERSPROFILE', 'ProgramFiles', 'CommonProgramFiles', 'USERNAME', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'OS'])
    const lines = probeText().split('\n')
    const outs = lines.filter((l) => l.startsWith('AiccOut ') || l.includes('{ AiccOut ') || l.includes('; AiccOut '))
    // What each printed line carries: the env reads are SystemRoot, the architecture and
    // (2.1.3-beta.32, planning #551) the machine's own name alone.
    expect(outs.join('\n').match(/\$env:\w+/g)?.sort()).toEqual(['$env:APPDATA', '$env:COMPUTERNAME', '$env:PROCESSOR_ARCHITECTURE', '$env:Path', '$env:SystemRoot', '$env:USERPROFILE'])
    const lookup = lines.find((l) => l.includes('$env:Path'))!
    expect(lookup.match(/AiccOut [^;}]+/g)).toEqual(["AiccOut ('cli-' + $a) (AiccHex $f) "])
  })

  it('writes nothing and starts nothing: its .NET calls are reads, and the two writes are its own result lines and status line', () => {
    const calls = [...bare(probeText()).matchAll(/(?:::|\.)([A-Za-z]+)\(/g)].map((m) => m[1])
    expect([...new Set(calls)].sort()).toEqual(['Exists', 'Flush', 'GetBytes', 'GetCurrent', 'GetEnvironmentVariable', 'GetFolderPath', 'GetValue', 'OpenStandardError', 'Replace', 'Split', 'ToLower', 'ToString', 'TrimEnd', 'Write', 'WriteLine', 'new'])
    const b = bare(probeText())
    expect(b.match(/\$w\.Write\(/g)).toHaveLength(1)
    expect(b.match(/\[Console\]::Out\.WriteLine\(/g)).toHaveLength(1)
    expect(b).not.toMatch(/\[(IO\.)?(File|Directory|Process|Diagnostics\.Process)\]::(?!Exists\()/)
    expect(b).not.toMatch(/SetValue|SetEnvironmentVariable|CreateSubKey|DeleteValue|Start\(|Invoke/)
  })

  it('its text is pinned (a change to what the probe sends is a reviewed change)', () => {
    expect(createHash('sha256').update(probeText(), 'utf8').digest('hex')).toBe('f94deee3a923ec2aa8879ffb2501c984af94427d146d7b4f8247b4eba839283e')
  })

  // Lane L6's second fix round: the profile folder is read by the
  // SpecialFolder enum, so no line of the probe names a home variable as a
  // quoted string, the shape the WP1 profile-home guard flags
  // (tests/wp1/managed-launch.test.ts, which runs on CI only).
  it('names no home variable as a quoted string: the profile folder by its SpecialFolder value', () => {
    for (const form of [1, 2] as const) expect(windowsScriptText('probe', [N, D, I, CLIS], form)).not.toMatch(/['"`](USERPROFILE|HOME)['"`]/i)
    expect(probeText().split('\n')).toContain('AiccOut home (AiccHex ([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)))')
  })
})

describe('the Windows probe\'s reader (C2, C8, C11)', () => {
  it('a Windows x64 machine: its architecture answer as given, its account, folders, SystemRoot and ssh shell', () => {
    const r = readWindowsProbe(answer(), CLIS)
    expect(r).toEqual({
      ok: true,
      probe: {
        arch: 'AMD64', archMachine: 'AMD64', account: 'BUILD-PC\\dev', home: 'C:\\Users\\dev', local: 'C:\\Users\\dev\\AppData\\Local',
        systemRoot: 'C:\\Windows', missing: [], shell: { kind: 'shell', shell: 'cmd' }, shellPath: '', powershell: '5.1.26100.2161',
        clis: new Map([['claude', 'C:\\Users\\dev\\.local\\bin\\claude.exe']]),
      },
    })
  })

  it('Windows on ARM: ARM64; and an x64 answer on an arm64 PC stays AMD64 (it selects the x64 row by equality; those files run there)', () => {
    const arm = readWindowsProbe(answer({ arch: hex('ARM64'), 'arch-machine': hex('ARM64') }), CLIS)
    expect(arm.ok && arm.probe.arch).toBe('ARM64')
    const emulated = readWindowsProbe(answer({ arch: hex('AMD64'), 'arch-machine': hex('ARM64') }), CLIS)
    expect(emulated.ok && [emulated.probe.arch, emulated.probe.archMachine]).toEqual(['AMD64', 'ARM64'])
    const unread = readWindowsProbe(answer({ 'arch-machine': '' }), CLIS)
    expect(unread.ok && unread.probe.archMachine).toBe('')
  })

  it('an account name outside ASCII, one with a space and a domain account, with their profile folders', () => {
    for (const [account, home] of [['BUILD-PC\\aicc-\u00e9l\u00e9ve', 'C:\\Users\\aicc-\u00e9l\u00e9ve'], ['BUILD-PC\\aicc sp', 'C:\\Users\\aicc sp'], ['CORP\\dev.ops', 'C:\\Users\\dev.ops.CORP'], ['BUILD-PC\\aicc-pr\u00f8f', 'C:\\Users\\aicc-pr\u00f8f']]) {
      const r = readWindowsProbe(answer({ account: hex(account), home: hex(home), local: hex(`${home}\\AppData\\Local`) }), CLIS)
      expect(r.ok && [r.probe.account, r.probe.home, r.probe.local], account).toEqual([account, home, `${home}\\AppData\\Local`])
    }
  })

  it('strict: a value that is not lower-case hex refuses the whole answer, naming its line; so does one missing', () => {
    expect(readWindowsProbe(answer({ arch: 'AMD64' }), CLIS)).toEqual({ ok: false, key: 'arch', why: 'not-hex' })
    expect(readWindowsProbe(answer({ home: hex('C:\\Users\\dev').toUpperCase() }), CLIS)).toEqual({ ok: false, key: 'home', why: 'not-hex' })
    expect(readWindowsProbe(answer({ account: hex('x').slice(1) }), CLIS)).toEqual({ ok: false, key: 'account', why: 'not-hex' })
    expect(readWindowsProbe(answer({ 'cli-tool': 'zz' }), CLIS)).toEqual({ ok: false, key: 'cli-tool', why: 'not-hex' })
    expect(readWindowsProbe(answer({ shell: undefined }), CLIS)).toEqual({ ok: false, key: 'shell', why: 'missing' })
    expect(readWindowsProbe(answer({ 'cli-tool': undefined }), CLIS)).toEqual({ ok: false, key: 'cli-tool', why: 'missing' })
    expect(readWindowsProbe(answer({ missing: undefined }), CLIS)).toEqual({ ok: false, key: 'missing', why: 'missing' })
  })

  it('no `os Windows` line is not a Windows answer; CLI names that are off are not read', () => {
    expect(readWindowsProbe(answer({ os: undefined }), CLIS)).toEqual({ ok: false, key: 'os', why: 'missing' })
    expect(readWindowsProbe(answer({ os: 'Linux' }), CLIS)).toEqual({ ok: false, key: 'os', why: 'off' })
    expect(readWindowsProbe(answer(), 'claude;x')).toEqual({ ok: false, key: 'clis', why: 'off' })
  })

  it('each value only in its own form: an architecture word, an account with no control character, drive paths in the strict form', () => {
    for (const [key, v] of [
      ['arch', 'AMD 64'], ['arch', ''], ['arch', 'x'.repeat(17)], ['arch-machine', 'ARM64\n'],
      ['account', ''], ['account', 'PC\\a\u0007b'], ['account', 'PC\\a\u202eb'], ['account', 'x'.repeat(257)],
      ['home', 'C:/Users/dev'], ['home', '\\\\server\\share\\dev'], ['home', 'C:\\Users\\dev\\'], ['home', 'Users\\dev'], ['home', ''],
      ['local', 'C:\\Users\\dev\\AppData\\Local.'], ['systemroot', 'C:Windows'], ['systemroot', ''],
    ] as const) {
      expect(readWindowsProbe(answer({ [key]: hex(v) }), CLIS), `${key} ${JSON.stringify(v)}`).toEqual({ ok: false, key, why: 'off' })
    }
  })

  it('the missing required names, by name from the list alone, in its order', () => {
    const r = readWindowsProbe(answer({ missing: 'TMP,Path' }), CLIS)
    expect(r.ok && r.probe.missing).toEqual(['Path', 'TMP'])
    for (const bad of ['FOO', 'path', 'Path,Path', 'Path,', ',Path', 'Path TMP']) expect(readWindowsProbe(answer({ missing: bad }), CLIS), bad).toEqual({ ok: false, key: 'missing', why: 'off' })
  })

  it('a CLI is found only at an absolute path whose file is its own name with .exe or .cmd; anything else reads as not found', () => {
    const found = (p: string): string | undefined => { const r = readWindowsProbe(answer({ 'cli-claude': hex(p) }), CLIS); return r.ok ? r.probe.clis.get('claude') : 'refused' }
    expect(found('C:\\Users\\dev\\.local\\bin\\claude.exe')).toBe('C:\\Users\\dev\\.local\\bin\\claude.exe')
    expect(found('C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd')).toBe('C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd')
    expect(found('C:\\Program Files\\Claude\\CLAUDE.EXE')).toBe('C:\\Program Files\\Claude\\CLAUDE.EXE')
    for (const off of ['', 'C:\\tools\\other.exe', 'C:\\tools\\claude.bat', 'claude.exe', 'C:\\tools.\\claude.exe', 'C:\\tools\\claude.exe\\', '\\\\server\\bin\\claude.exe']) expect(found(off), off).toBeUndefined()
    const r = readWindowsProbe(answer(), CLIS)
    expect(r.ok && [...r.probe.clis.keys()]).toEqual(['claude'])
  })

  it('the ssh shell: none set is cmd.exe; each program the form table knows by its file; WSL; anything else unknown, by its path', () => {
    const cases: Array<[string, ReturnType<typeof windowsShellOf>]> = [
      ['', { kind: 'shell', shell: 'cmd' }],
      ['C:\\Windows\\System32\\cmd.exe', { kind: 'shell', shell: 'cmd' }],
      ['C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', { kind: 'shell', shell: 'powershell' }],
      ['C:\\Program Files\\PowerShell\\7\\pwsh.exe', { kind: 'shell', shell: 'pwsh' }],
      ['C:\\Program Files\\Git\\bin\\bash.exe', { kind: 'shell', shell: 'git-bash' }],
      ['C:\\Program Files\\Git\\usr\\bin\\bash.exe', { kind: 'shell', shell: 'git-bash' }],
      ['C:\\Users\\dev\\scoop\\apps\\git\\current\\bin\\bash.exe', { kind: 'shell', shell: 'git-bash' }],
      ['C:\\Windows\\System32\\bash.exe', { kind: 'wsl', path: 'C:\\Windows\\System32\\bash.exe' }],
      ['C:\\WINDOWS\\system32\\BASH.EXE', { kind: 'wsl', path: 'C:\\WINDOWS\\system32\\BASH.EXE' }],
      ['C:\\Windows\\System32\\wsl.exe', { kind: 'wsl', path: 'C:\\Windows\\System32\\wsl.exe' }],
      ['C:\\msys64\\usr\\bin\\bash.exe', { kind: 'unknown', path: 'C:\\msys64\\usr\\bin\\bash.exe' }],
      ['C:\\tools\\nu.exe', { kind: 'unknown', path: 'C:\\tools\\nu.exe' }],
      ['powershell.exe', { kind: 'unknown', path: 'powershell.exe' }],
      ['"C:\\Program Files\\PowerShell\\7\\pwsh.exe"', { kind: 'unknown', path: '"C:\\Program Files\\PowerShell\\7\\pwsh.exe"' }],
    ]
    for (const [path, want] of cases) {
      expect(windowsShellOf(path, 'C:\\Windows'), path).toEqual(want)
      const r = readWindowsProbe(answer({ shell: hex(path) }), CLIS)
      expect(r.ok && r.probe.shell, path).toEqual(want)
      expect(r.ok && r.probe.shellPath, path).toBe(path)
    }
    expect(readWindowsProbe(answer({ shell: hex('C:\\a\u0000b') }), CLIS)).toEqual({ ok: false, key: 'shell', why: 'off' })
  })

  it('PowerShell\'s version is kept only as a version', () => {
    for (const [v, want] of [['5.1.26100.2161', '5.1.26100.2161'], ['7.4.6', '7.4.6'], ['', ''], ['5.1 beta', ''], ['5', '']]) {
      const r = readWindowsProbe(answer({ powershell: hex(v) }), CLIS)
      expect(r.ok && r.probe.powershell, v).toBe(want)
    }
  })

  it('the language refusal\'s mode, one of the four the runtime names', () => {
    expect(windowsLanguageOf(new Map([['language', 'ConstrainedLanguage']]))).toBe('ConstrainedLanguage')
    expect(windowsLanguageOf(new Map([['language', 'Other']]))).toBeNull()
    expect(windowsLanguageOf(new Map())).toBeNull()
  })
})

describe('Windows\' name and version for the card (os-release.ts)', () => {
  const release = (over: Record<string, string>) => readProbeRelease(answer(Object.fromEntries(Object.entries(over).map(([k, v]) => [k, hex(v)]))))

  it('a client from build 22000 on is Windows 11, though its product name says Windows 10; its version is the feature update\'s name', () => {
    expect(release({})).toEqual({ id: 'windows', version: '24H2', name: 'Windows 11', pretty: 'Windows 11 24H2', rpi: false, board: '' })
    expect(release({ CurrentBuildNumber: '19045', DisplayVersion: '22H2' })).toMatchObject({ name: 'Windows 10', version: '22H2', pretty: 'Windows 10 22H2' })
  })

  it('a server by its product name; no feature update name: the build', () => {
    expect(release({ ProductName: 'Windows Server 2022 Datacenter', InstallationType: 'Server', CurrentBuildNumber: '20348', DisplayVersion: '21H2' })).toMatchObject({ name: 'Windows Server 2022', version: '21H2' })
    expect(release({ ProductName: 'Windows Server 2019 Standard', InstallationType: 'Server Core', CurrentBuildNumber: '17763', DisplayVersion: '' })).toMatchObject({ name: 'Windows Server 2019', version: '17763' })
    expect(release({ CurrentBuildNumber: '17763', DisplayVersion: '' })).toMatchObject({ name: 'Windows 10', version: '17763' })
  })

  it('a read that is off reads as not read; the card then says Windows', () => {
    expect(release({ CurrentBuildNumber: '26100x', DisplayVersion: '24H3' })).toEqual({ id: 'windows', version: '', name: '', pretty: '', rpi: false, board: '' })
    expect(windowsRelease(new Map([['os', 'Windows'], ['CurrentBuildNumber', '3236313030']]))).toMatchObject({ name: 'Windows 11', version: '26100' })
    expect(windowsRelease(new Map([['os', 'Windows'], ['CurrentBuildNumber', '26100']]))).toMatchObject({ name: '', version: '' })
  })

  it('a Windows release is kept by a record as any other', () => {
    expect(readRecordRelease(JSON.parse(JSON.stringify(release({}))))).toEqual(release({}))
  })
})

describe('which probe, and what its answer means (C4)', () => {
  it('the sh probe first, unless the saved config says the remote OS is Windows', () => {
    expect(firstProbe('windows')).toBe('windows')
    for (const v of [undefined, 'auto', 'unix', 'Windows', null]) expect(firstProbe(v), String(v)).toBe('posix')
  })

  it('the sh probe gives no marked answer (cmd.exe or a PowerShell as the ssh shell): the Windows probe next', () => {
    expect(readPosixProbe(null)).toEqual({ next: 'windows', why: 'no-answer' })
  })

  it('a POSIX layer on Windows (MINGW, MSYS, CYGWIN): the Windows probe next', () => {
    for (const os of ['MINGW64_NT-10.0-26100', 'MSYS_NT-10.0-19045', 'CYGWIN_NT-10.0-19045', 'mingw32_nt-6.1']) expect(readPosixProbe(result({ os })), os).toEqual({ next: 'windows', why: 'posix-layer' })
  })

  // The review's MINOR (fix round): only the home checks that read a
  // folder's owner or access, which Git Bash's mapping of a Windows folder
  // can fail before the os line (fact F9: an administrator's profile is
  // owned by BUILTINAdministrators), send the next step to the Windows
  // probe; the home checks of the folder's shape refuse at once, as before.
  it('a refusal at a home folder check that reads an owner or access: the Windows probe next; any other refusal stands', () => {
    expect(POSIX_OWNER_REFUSALS).toEqual(['home-not-yours', 'home-open-to-others', 'home-folder-owner'])
    for (const word of POSIX_OWNER_REFUSALS) expect(readPosixProbe(result({}, { refused: word })), word).toEqual({ next: 'windows', why: 'home-refused' })
    for (const word of [...POSIX_HOME_SHAPE_REFUSALS, 'bad-device-id', 'aicc-folder-not-private', 'unknown']) expect(readPosixProbe(result({}, { refused: word })), word).toEqual({ next: 'posix', wsl: 'no' })
  })

  it('every home check of the sh probe is in one of the two lists, and the owner checks come before its os line', () => {
    const t = scriptText('probe')
    const words = [...t.matchAll(/no (home-[a-z-]+)/g)].map((m) => m[1])
    expect(new Set(words)).toEqual(new Set([...POSIX_OWNER_REFUSALS, ...POSIX_HOME_SHAPE_REFUSALS]))
    for (const word of POSIX_OWNER_REFUSALS) expect(t.indexOf(`no ${word}`), word).toBeLessThan(t.indexOf('r os "$(uname -s)"'))
  })

  it('WSL behind a Windows ssh server (a Microsoft kernel, no ssh connection variable): refused', () => {
    expect(readPosixProbe(result({ os: 'Linux', kernel: hex('5.15.167.4-microsoft-standard-WSL2\n'), 'ssh-connection': '' }))).toEqual({ next: 'refuse', why: 'wsl-fronted' })
    expect(readPosixProbe(result({ os: 'Linux', kernel: hex('4.4.0-19041-Microsoft\n') }))).toEqual({ next: 'refuse', why: 'wsl-fronted' })
  })

  it('a distribution\'s own ssh server (a Microsoft kernel with the variable): Linux, with the note', () => {
    expect(readPosixProbe(result({ os: 'Linux', kernel: hex('5.15.167.4-microsoft-standard-WSL2\n'), 'ssh-connection': 'yes' }))).toEqual({ next: 'posix', wsl: 'own-server' })
  })

  it('any other answer: a POSIX machine, as before (a kernel that is not hex reads as not WSL)', () => {
    for (const v of [
      { os: 'Linux', kernel: hex('6.8.0-49-generic\n'), 'ssh-connection': 'yes' },
      { os: 'Linux', kernel: hex('6.8.0-49-generic\n'), 'ssh-connection': '' },
      { os: 'Linux' },
      { os: 'Linux', kernel: 'microsoft', 'ssh-connection': '' },
      { os: 'Darwin', kernel: hex('24.1.0\n'), 'ssh-connection': 'yes' },
      { os: 'FreeBSD' },
    ]) expect(readPosixProbe(result(v)), JSON.stringify(v)).toEqual({ next: 'posix', wsl: 'no' })
  })

  it('the Windows probe\'s answer: Windows by its os line or its language refusal; anything else, the sh probe next', () => {
    expect(readWindowsAnswer(result({ os: 'Windows' }))).toEqual({ next: 'windows' })
    expect(readWindowsAnswer(result({ language: 'ConstrainedLanguage' }, { refused: 'language-mode' }))).toEqual({ next: 'windows' })
    expect(readWindowsAnswer(null)).toEqual({ next: 'posix' })
    expect(readWindowsAnswer(result({ os: 'Linux' }))).toEqual({ next: 'posix' })
    expect(readWindowsAnswer(result({}, { refused: 'home-not-yours' }))).toEqual({ next: 'posix' })
  })

  it('the sh probe\'s two new reads: the kernel release as hex, bounded, and the connection variable as a word; after the system reads, and they only read', () => {
    expect(WSL_READS).toEqual(['r kernel "$(uname -r 2>/dev/null | head -c 256 | hx)"', 'r ssh-connection "${SSH_CONNECTION:+yes}"'])
    const t = scriptText('probe')
    const at = t.indexOf(WSL_READS.join('; '))
    expect(at).toBeGreaterThan(t.indexOf(SYSTEM_READS.join('; ')))
    expect(WSL_READS.join('; ').replace(/2>\/dev\/null/g, '')).not.toMatch(/[<>]/)
  })
})

describe('both probes write nothing', () => {
  it('the sh probe: no write, move, mode change or delete, and no redirection but to /dev/null', () => {
    const t = scriptText('probe')
    expect(t).not.toMatch(/\b(mkdir|rm|rmdir|mv|chmod|cp|ln|touch|tee|dd)\b/)
    expect(t.replace(/2>\/dev\/null|>\/dev\/null|2>&1|<\/dev\/null/g, '')).not.toMatch(/[<>]/)
  })

  it('the Windows probe: no file, registry or variable write, no process (above), and no redirection', () => {
    const b = bare(probeText())
    expect(b).not.toMatch(/[<>]/)
    expect(b).not.toMatch(/\b(Out-File|Set-Content|New-Item|Remove-Item|Start-Process)\b/)
  })
})
