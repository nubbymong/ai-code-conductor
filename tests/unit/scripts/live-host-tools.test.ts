/**
 * The Windows legs' host tools (plan 2.1.3-beta.30, step L7.3;
 * aicc_planning#492, #519, #530): tests/live/host-tools.ts reads a Windows
 * leg from the environment, wraps each tool's PowerShell text in the plan's
 * C1 wrapper and reads its answers back. The live file that sends them over
 * ssh (tests/live/remote-windows-host.live.ts) runs only on the Windows
 * runners of ci.yml; what can be checked without a host is checked here.
 *
 * Red before step L7.3: windowsLegOf, windowsCommand, readWindowsAnswer and
 * windowsTools did not exist. Mutants this must catch: a leg read with the
 * wrong architecture or Rust target; a command that is not the C1 wrapper,
 * or whose text reaches the outer shell with more than the base64 alphabet;
 * a status line counted with another exec's nonce; a reader that does not
 * read a value outside ASCII back as it was; a process id that is not a
 * positive whole number spliced into a script; a tool that calls a cmdlet.
 *
 * Step L7.5.1: the restart check's host actions (make the run's private
 * folder, write a private file, read a file, read the home folder, is a
 * process running with a word on its command line, remove the run's folder
 * and the env file) became named tools, hostActions. The POSIX set must be
 * the check's text before the move, word for word: each text below is the
 * one tests/live/remote-restart.live.ts held at the lane's base (cb47a4ddc,
 * lines 148-166, 190, 284, 299 and 326-327). Red before the step: hostActions
 * did not exist. Mutants this must catch: any change of a moved text; the
 * check keeping a text of its own; a pid, a mode or a name spliced in
 * unchecked.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { WINDOWS_LEGS, hostActions, legOf, readWindowsAnswer, windowsCommand, windowsLegOf, windowsTools } from '../../live/host-tools'
import { hostHelperRowById } from '../../../src/main/remote-helper/manifest'

const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')
const env = (row: string, arch: string, target: string) => ({ REMOTE_HELPER_ROW: row, REMOTE_HELPER_ARCH: arch, REMOTE_HELPER_TARGET: target, GITHUB_ACTIONS: 'true' })
const WRAPPER = 'powershell.exe -NoProfile -NonInteractive -InputFormat None -EncodedCommand '
const decoded = (command: string) => Buffer.from(command.slice(WRAPPER.length), 'base64').toString('utf16le')

describe('windowsLegOf: a Windows leg, from the job\'s entry', () => {
  it('reads each Windows leg with the host\'s PROCESSOR_ARCHITECTURE answer and its Rust target, and its row as the helper table has it', () => {
    expect(Object.keys(WINDOWS_LEGS)).toEqual(['windows-x64', 'windows-arm64'])
    const x64 = windowsLegOf(env('windows-x64', 'AMD64', 'x86_64-pc-windows-msvc'))
    expect(x64).toMatchObject({ id: 'windows-x64', arch: 'AMD64', target: 'x86_64-pc-windows-msvc' })
    expect(x64.row).toBe(hostHelperRowById('windows-x64'))
    const arm = windowsLegOf(env('windows-arm64', 'ARM64', 'aarch64-pc-windows-msvc'))
    expect(arm).toMatchObject({ id: 'windows-arm64', arch: 'ARM64', target: 'aarch64-pc-windows-msvc' })
    expect(arm.row).toBe(hostHelperRowById('windows-arm64'))
    expect(Object.isFrozen(arm)).toBe(true)
  })

  it('refuses a leg that is not a Windows one, or whose answer or target is not its own', () => {
    expect(() => windowsLegOf(env('linux-x64', 'x86_64', 'x86_64-unknown-linux-musl'))).toThrow(/no Windows leg/)
    expect(() => windowsLegOf({})).toThrow(/REMOTE_HELPER_ROW is null/)
    expect(() => windowsLegOf(env('windows-x64', 'ARM64', 'x86_64-pc-windows-msvc'))).toThrow(/REMOTE_HELPER_ARCH/)
    expect(() => windowsLegOf(env('windows-arm64', 'AMD64', 'aarch64-pc-windows-msvc'))).toThrow(/REMOTE_HELPER_ARCH/)
    expect(() => windowsLegOf(env('windows-x64', 'AMD64', 'aarch64-pc-windows-msvc'))).toThrow(/REMOTE_HELPER_TARGET/)
    expect(() => windowsLegOf(env('windows-x64', 'amd64', 'x86_64-pc-windows-msvc'))).toThrow(/REMOTE_HELPER_ARCH/)
    expect(() => windowsLegOf(env('toString', 'AMD64', 'x86_64-pc-windows-msvc'))).toThrow(/no Windows leg/)
  })
})

describe('windowsCommand and readWindowsAnswer: the plan\'s C1 wrapper', () => {
  it('sends one text: the fixed powershell.exe line and base64 only, of a script that starts with the fixed statement and ends through the closing step with its own nonce', () => {
    const c = windowsCommand(["[Console]::Out.WriteLine('AICC-X yes')"])
    expect(c.command.startsWith(WRAPPER)).toBe(true)
    expect(c.command.slice(WRAPPER.length)).toMatch(/^[A-Za-z0-9+/]+={0,2}$/)
    expect(c.nonce).toMatch(/^[0-9a-f]{32}$/)
    const text = decoded(c.command)
    expect(text.split('\n')[0]).toBe("$ErrorActionPreference = 'Stop'")
    expect(text).toContain(`'AICC-EXIT ${c.nonce} '`)
    expect(text).toContain("[Console]::Out.WriteLine('AICC-X yes')")
    expect(text.trimEnd().split('\n').pop()).toBe('Close-Aicc 0')
    expect(windowsCommand([]).nonce).not.toBe(c.nonce)
  })

  it('reads the closing step\'s status only with the exec\'s own nonce, anywhere in a line, with what stands in front of it', () => {
    const n = 'a'.repeat(32)
    expect(readWindowsAnswer(`AICC-EXIT ${n} 3\n`, n)).toEqual({ status: 3, inFront: '' })
    expect(readWindowsAnswer(Buffer.from(`noise\r\n#< CLIXML\r\nAICC-EXIT ${n} 70000\r\n`), n)).toEqual({ status: 70000, inFront: '' })
    expect(readWindowsAnswer(`outer words AICC-EXIT ${n} 0\n`, n)).toEqual({ status: 0, inFront: 'outer words ' })
    expect(readWindowsAnswer(`AICC-EXIT ${'b'.repeat(32)} 0\n`, n)).toEqual({ status: null, inFront: null })
    expect(readWindowsAnswer('', n)).toEqual({ status: null, inFront: null })
  })
})

describe('windowsTools: PowerShell texts that call .NET only, and their readers', () => {
  const t = windowsTools()
  const bodies = [t.hostFacts, t.sha256(['C:\\a.txt']), t.size(['C:\\a.txt']), t.ownerAndAccess(['C:\\a']), t.process(4), t.commandLine(4)]

  it('call no cmdlet: each runs under the Restricted policy and in a logon where no module loads', () => {
    for (const b of bodies) for (const line of b) expect(line, line).not.toMatch(/(?<![\w.$:-])(?:Get|Set|New|Remove|Start|Stop|Invoke|Add|Import|Out|Write|Select|Where|ForEach|Test|Join|Split|Convert(?:To|From))-[A-Z]\w*/)
  })

  it('quote a path as one literal, a quote in it doubled, so a path cannot end the literal', () => {
    const [line] = t.sha256(["C:\\it's here\\a.txt"])
    expect(line.startsWith("$p = 'C:\\it''s here\\a.txt'; ")).toBe(true)
  })

  it('take a process id only as a positive whole number', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, 2 ** 53]) {
      expect(() => t.process(bad), String(bad)).toThrow(/positive whole number/)
      expect(() => t.commandLine(bad), String(bad)).toThrow(/positive whole number/)
    }
    expect(t.process(1234).join('\n')).toContain('$n = 1234;')
  })

  it('read each answer back as it was sent, letters outside ASCII and spaces included', () => {
    const who = 'HOST\\aicc-\u00e9l\u00e9ve'
    const profile = 'C:\\Users\\aicc sp'
    const host = Buffer.from([
      `AICC-HOST arch ${hex('ARM64')}`, `AICC-HOST osarch ${hex('Arm64')}`, `AICC-HOST os ${hex('Microsoft Windows NT 10.0.26100.0')}`,
      `AICC-HOST who ${hex(who)}`, `AICC-HOST profile ${hex(profile)}`, `AICC-HOST admin ${hex('False')}`, '',
    ].join('\r\n'))
    expect(t.readHostFacts(host)).toEqual({ arch: 'ARM64', osArch: 'Arm64', os: 'Microsoft Windows NT 10.0.26100.0', who, profile, admin: false })
    const file = 'C:\\Users\\aicc-pr\u00f8f\\a b.txt'
    const sum = 'ab'.repeat(32)
    expect(t.readSha256(`AICC-SHA256 ${hex(file)} ${hex(sum)}\n`).get(file)).toBe(sum)
    expect(t.readSize(`AICC-SIZE ${hex(file)} ${hex('4194304')}\n`).get(file)).toBe(4194304)
    expect(t.readOwnerAndAccess(`AICC-ACL ${hex(file)} ${hex('BUILTIN\\Administrators')} ${hex('O:BAD:(A;;FA;;;SY)')}\n`).get(file)).toEqual({ owner: 'BUILTIN\\Administrators', sddl: 'O:BAD:(A;;FA;;;SY)' })
    // A Hex of nothing is '-': no such process, no command line.
    const procs = t.readProcess(`AICC-PROC ${hex('42')} ${hex('node')}\nAICC-PROC ${hex('43')} -\n`)
    expect(procs.get(42)).toBe('node')
    expect(procs.get(43)).toBeNull()
    const lines = t.readCommandLine(`AICC-CMDLINE ${hex('42')} ${hex('"C:\\n\u00e9\\node.exe" a.js')}\nAICC-CMDLINE ${hex('43')} -\n`)
    expect(lines.get(42)).toBe('"C:\\n\u00e9\\node.exe" a.js')
    expect(lines.get(43)).toBeNull()
  })
})

describe('hostActions: the restart check\'s host actions (plan 2.1.3-beta.30, step L7.5.1)', () => {
  const linux = legOf({ GITHUB_ACTIONS: 'true', REMOTE_HELPER_ROW: 'linux-x64', REMOTE_HELPER_ARCH: 'x86_64', REMOTE_HELPER_RC_FILE: '~/.bashrc' })
  const mac = legOf({ GITHUB_ACTIONS: 'true', REMOTE_HELPER_ROW: 'darwin-arm64', REMOTE_HELPER_ARCH: 'arm64', REMOTE_HELPER_RC_FILE: '~/.zshenv' })
  const a = hostActions(linux)
  // The check's own values: its line before the output, its folder, a file, a pid and a word.
  const OWN = 'AICC-RESTART-E2E-OUTPUT'
  const quoted = (s: string) => `'${s.split("'").join(`'"'"'`)}'`
  const hostDir = "/home/runner/aicc-restart.Ab12Cd34"
  const file = `${hostDir}/config/it's.json`

  it('is one POSIX set for the Linux and macOS legs, and none for another system', () => {
    expect(hostActions(mac)).toBe(a)
    expect(() => hostActions({ ...linux, os: 'Windows' })).toThrow(/no host actions for the system "Windows"/)
  })

  it('is the check\'s text before the move, word for word', () => {
    expect(a.quoted(file)).toBe(quoted(file))
    expect(a.framed(OWN, 'true')).toBe(`echo ${OWN}; true`)
    expect(a.makeRunFolder('aicc-restart')).toBe('umask 077; d=$(mktemp -d "$HOME/aicc-restart.XXXXXXXX") && mkdir "$d/config" "$d/project" && cd "$d/project" && echo "$d $(pwd -P)"')
    expect(a.writePrivateFile(file, '600')).toBe(`umask 077; cat > ${quoted(file)} && chmod 600 ${quoted(file)} && echo PUT-OK`)
    expect(a.writePrivateFile(file, '700')).toBe(`umask 077; cat > ${quoted(file)} && chmod 700 ${quoted(file)} && echo PUT-OK`)
    expect(a.readFile(`${hostDir}/generations.log`)).toBe(`cat ${quoted(`${hostDir}/generations.log`)} 2>/dev/null`)
    expect(a.homeFolder).toBe('printf %s "$HOME"')
    expect(a.runsWith(4242, '--session tab-1')).toBe(`if ps -o args= -p 4242 2>/dev/null | grep -qF -- ${quoted('--session tab-1')}; then echo PROC-RUNS; else echo PROC-GONE; fi`)
    expect(a.removeRunFolder(hostDir)).toBe(`rm -rf -- ${quoted(hostDir)}`)
    expect(a.removeFromHome('.aicc-e2e-paste-env')).toBe('rm -f -- "$HOME/.aicc-e2e-paste-env"')
  })

  it('reads the answers as the check did: the output after its own line, a file written, a process running or gone, or no answer', () => {
    expect(a.output(OWN, `rc line\r\n${OWN}\r\n/home/runner\r\n`)).toBe('/home/runner\n')
    expect(a.output(OWN, 'rc line\n')).toBe('')
    expect(a.wroteFile('PUT-OK\n')).toBe(true)
    expect(a.wroteFile('')).toBe(false)
    expect(a.readRunsWith('PROC-RUNS\n')).toBe(true)
    expect(a.readRunsWith('PROC-GONE\n')).toBe(false)
    expect(a.readRunsWith('')).toBeNull()
  })

  it('splices no pid, mode or name in unchecked', () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) expect(() => a.runsWith(bad, 'claude'), String(bad)).toThrow(/positive whole number/)
    for (const bad of ['', '6000x', '600; rm -rf ~', '8']) expect(() => a.writePrivateFile(file, bad), bad).toThrow(/octal digits/)
    for (const bad of ['', 'a b', '$(id)', 'x/y', '"']) {
      expect(() => a.removeFromHome(bad), bad).toThrow(/letters, digits/)
      expect(() => a.makeRunFolder(bad), bad).toThrow(/letters, digits/)
    }
  })

  it('is what the restart check sends: it keeps none of the moved texts of its own', () => {
    const check = readFileSync(join(__dirname, '..', '..', 'live', 'remote-restart.live.ts'), 'utf8')
    expect(check).toContain('const ACTIONS = hostActions(LEG)')
    for (const moved of ['mktemp -d', 'ps -o args=', 'echo PUT-OK', 'PROC-RUNS', 'rm -rf --', 'rm -f --', 'printf %s "$HOME"', '2>/dev/null`', 'echo ${OWN};', `split("'").join`]) expect(check, moved).not.toContain(moved)
    for (const used of ['ACTIONS.framed(OWN, command)', 'ACTIONS.output(OWN, ', 'ACTIONS.writePrivateFile(file, mode)', 'ACTIONS.wroteFile(r.out)', 'ACTIONS.runsWith(pid, word)', 'ACTIONS.readRunsWith(r.out)', 'ACTIONS.readFile(`${hostDir}/generations.log`)', "ACTIONS.makeRunFolder('aicc-restart')", 'ACTIONS.homeFolder', 'ACTIONS.removeRunFolder(hostDir)', 'ACTIONS.removeFromHome(ENV_FILE)']) expect(check, used).toContain(used)
  })
})
