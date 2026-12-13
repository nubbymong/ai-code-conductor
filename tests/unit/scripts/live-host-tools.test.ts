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
 *
 * Lane L15's fix round (run 48189873279, windows-arm64: the restart check
 * read the CLI a Restart started as the earlier one, both pid 11208, the
 * earlier one already gone): the check names a process by its pid AND its
 * start time (startedAt, HostProcess, sameProcess), everywhere it compares
 * a CLI or a holder with an earlier one. Red before the round: startedAt and
 * sameProcess did not exist. Mutants this must catch: a start time read
 * with another text or field; a reader that takes no answer, or PROC-NONE,
 * for a time; a comparison by pid alone, or one that takes a process with
 * no start time; the check comparing a pid alone again.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { WINDOWS_LEGS, hostActions, legOf, readWindowsAnswer, sameProcess, windowsArgLine, windowsCommand, windowsLegOf, windowsTools } from '../../live/host-tools'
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
  const bodies = [
    t.hostFacts, t.sha256(['C:\\a.txt']), t.size(['C:\\a.txt']), t.ownerAndAccess(['C:\\a']), t.process(4), t.commandLine(4),
    // Lane L7 part 2b's tools, and its fix round's.
    t.exists(['C:\\a']), t.text(['C:\\a.txt']), t.processesWith('aicc-e2e'), t.processesNamed('PING'), t.killTree([{ pid: 4, parent: 1, created: '20261212100000.000000+000', name: 'a.exe' }]),
    t.tree(4), t.controlWith('aicc-e2e'), t.runWith('C:\\a.exe', ['-c', 'x'], '{}', 1000), t.exchange('C:\\a.exe', ['relay'], '{}', '"id":1', 1000),
    // Step L7.5.2's Windows host actions (each one body text).
    ...(() => {
      const w = hostActions(legOf({ GITHUB_ACTIONS: 'true', REMOTE_HELPER_ROW: 'windows-x64', REMOTE_HELPER_ARCH: 'AMD64', REMOTE_HELPER_RC_FILE: 'none' }))
      return [w.makeRunFolder('aicc-restart'), w.readFile('C:\\a.txt'), w.homeFolder, w.runsWith(4, 'claude'), w.startedAt(4), w.removeRunFolder('C:\\d'), w.removeFromHome('a.txt'), w.putFile('C:\\a.txt', '600', 'x').command, w.programVersion('C:\\a.exe')].map((b) => b.split('\n'))
    })(),
  ]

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

  // Lane L7 part 2b's fix round (review MINOR 8): the readers of the part's
  // five tools, and of the fix round's, each read back as sent.
  it('read the answers of exists, text, processesWith, processesNamed and killTree back as they were sent', () => {
    const dir = 'C:\\Users\\aicc sp\\.aicc'
    const file = 'C:\\Users\\aicc-\u00e9l\u00e9ve\\a.json'
    const seen = t.readExists(`AICC-EXISTS ${hex(dir)} ${hex('dir')}\nAICC-EXISTS ${hex(file)} ${hex('file')}\nAICC-EXISTS ${hex('C:\\x')} ${hex('none')}\nAICC-EXISTS ${hex('C:\\y')} ${hex('other')}\n`)
    expect([...seen.entries()]).toEqual([[dir, 'dir'], [file, 'file'], ['C:\\x', 'none'], ['C:\\y', 'none']])
    const text = t.readText(`AICC-TEXT ${hex(file)} ${hex('{"pid": 42, "n": "\u00e9"}\r\n')}\nAICC-TEXT ${hex('C:\\gone')} -\n`)
    expect(text.get(file)).toBe('{"pid": 42, "n": "\u00e9"}\r\n')
    expect(text.get('C:\\gone')).toBeNull()
    expect(t.readProcessesWith(`AICC-PWITH ${hex('4242')} ${hex('aicc-helper.exe')}\nAICC-PWITH ${hex('7')} ${hex('cmd.exe')}\n`)).toEqual([{ pid: 4242, name: 'aicc-helper.exe' }, { pid: 7, name: 'cmd.exe' }])
    expect(t.readProcessesWith('')).toEqual([])
    expect(t.readProcessesNamed(`AICC-PNAMED ${hex('11')}\r\nAICC-PNAMED ${hex('12')}\r\n`)).toEqual([11, 12])
    expect(t.readKillTree(`AICC-KILLED ${hex('5')}\nAICC-KILLED ${hex('6')}\nAICC-LEFT ${hex('6')}\n`)).toEqual({ killed: [5, 6], left: [6], skipped: [] })
    expect(t.readKillTree('')).toEqual({ killed: [], left: [], skipped: [] })
    expect(t.readKillTree(`AICC-KILLED ${hex('5')}\nAICC-SKIPPED ${hex('6')} ${hex('id reused: made 20261212100009.000000+000')}\n`).skipped).toEqual([{ pid: 6, why: 'id reused: made 20261212100009.000000+000' }])
    expect(t.readTree(`AICC-PROW ${hex('5')} ${hex('1')} ${hex('20261212100000.000000+000')} ${hex('aicc-helper.exe')}\nAICC-PROW ${hex('9')} ${hex('5')} ${hex('20261212100001.000000+000')} ${hex('claude.exe')}\nAICC-PROW ${hex('1')} ${hex('0')} - ${hex('sshd-session.exe')}\n`, 5)).toEqual([{ pid: 5, parent: 1, created: '20261212100000.000000+000', name: 'aicc-helper.exe' }, { pid: 9, parent: 5, created: '20261212100001.000000+000', name: 'claude.exe' }])
    expect(t.readControl(`AICC-CONTROL ${hex('77')}\nAICC-PWITH ${hex('77')} ${hex('cmd.exe')}\n`)).toBe(77)
    expect(t.readControl('')).toBeNull()
    expect(t.readRunWith(`AICC-RUN code ${hex('0')}\nAICC-RUN out -\nAICC-RUN err ${hex('w\u00e9')}\n`)).toEqual({ code: 0, out: '', err: 'w\u00e9' })
    expect(t.readRunWith('AICC-RUN code -\nAICC-RUN out -\nAICC-RUN err -\n')).toEqual({ code: null, out: '', err: '' })
    expect(t.readExchange(`AICC-XLINE ${hex('noise')}\nAICC-XLINE ${hex('{"id":1}')}\nAICC-XEND ${hex('0')}\nAICC-XERR -\n`)).toEqual({ lines: ['noise', '{"id":1}'], code: 0, err: '' })
    expect(t.readExchange(`AICC-XEND -\n`)).toEqual({ lines: [], code: null, err: '' })
  })

  it('look for a word only of letters, digits, ".", "_" and "-": no quote, bracket, wildcard or space of WQL, and "_" only as itself', () => {
    for (const bad of ["a'b", 'a"b', 'a[b', 'a]b', 'a%b', 'a b', '', 'x'.repeat(65), 'a;b', 'a\\b']) {
      expect(() => t.processesWith(bad), bad).toThrow(/1 to 64 letters, digits/)
      expect(() => t.processesNamed(bad), bad).toThrow(/1 to 64 letters, digits/)
      expect(() => t.controlWith(bad), bad).toThrow(/1 to 64 letters, digits/)
    }
    // LIKE reads `_` as any one character: it goes as the class `[_]`.
    expect(t.processesWith('e2e_tab-1.x')[0]).toContain("$w = 'e2e[_]tab-1.x';")
    expect(t.processesNamed('e2e_tab')[0]).toContain("GetProcessesByName('e2e_tab')")
    // The control reads with processesWith's own text.
    const control = t.controlWith('aicc-e2e-x')
    for (const line of t.processesWith('aicc-e2e-x')) expect(control).toContain(line)
    // Its cmd.exe waits first and holds the word in a `rem` after: a `rem`
    // first comments out the `&` and the wait, and cmd.exe ends at once
    // (run 47617824338).
    expect(control[0]).toContain(`'/d /c "ping -n 30 127.0.0.1 > nul & rem ' + $cw + '"'`)
    expect(control[0]).not.toMatch(/\/c "rem /)
  })

  it('give a tool relay its line as UTF-8 bytes and a line feed on the pipe itself, never through the text writer, which puts a byte order mark first under a UTF-8 console', () => {
    const call = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"e2e_echo","arguments":{"word":"Zoë"}}}'
    const body = t.exchange('C:\\h.exe', ['mcp'], call, '"id":1', 30_000)
    expect(body.join('\n')).not.toMatch(/StandardInput\.Write(?:Line)?\(/)
    const sent = /\$b = \[Convert\]::FromBase64String\('([A-Za-z0-9+/=]+)'\); \$q\.StandardInput\.BaseStream\.Write\(\$b, 0, \$b\.Length\); \$q\.StandardInput\.BaseStream\.Flush\(\)/.exec(body.join('\n'))
    expect(sent).not.toBeNull()
    const bytes = Buffer.from(sent![1], 'base64')
    expect(bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false)
    expect(bytes.toString('utf8')).toBe(`${call}\n`)
  })

  it('give a program its arguments as Windows reads a command line back, and refuse a time out of range', () => {
    expect(windowsArgLine(['-c', 'a b', 'plain', ''])).toBe('-c "a b" plain ""')
    expect(windowsArgLine(['say "hi"', 'C:\\dir\\', 'C:\\a b\\', 'a\\"b'])).toBe('"say \\"hi\\"" C:\\dir\\ "C:\\a b\\\\" "a\\\\\\"b"')
    expect(t.runWith('C:\\Program Files\\Git\\bin\\bash.exe', ['-c', "'C:\\h.exe' status"], '{}', 20_000)[0]).toBe(`$s = [Diagnostics.ProcessStartInfo]::new('C:\\Program Files\\Git\\bin\\bash.exe', '-c "''C:\\h.exe'' status"')`)
    for (const bad of [0, 99, 600_001, 1.5, Number.NaN]) {
      expect(() => t.runWith('C:\\a.exe', [], '', bad), String(bad)).toThrow(/100 to 600000 ms/)
      expect(() => t.exchange('C:\\a.exe', [], '{}', 'x', bad), String(bad)).toThrow(/100 to 600000 ms/)
    }
    for (const bad of [0, -1, 1.5]) expect(() => t.tree(bad), String(bad)).toThrow(/positive whole number/)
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

  it('is one POSIX set for the Linux and macOS legs, a Windows set for the Windows legs (step L7.5.2), and none for another system', () => {
    expect(hostActions(mac)).toBe(a)
    const w = hostActions({ ...linux, os: 'Windows' })
    expect(w).not.toBe(a)
    expect(hostActions(legOf({ GITHUB_ACTIONS: 'true', REMOTE_HELPER_ROW: 'windows-arm64', REMOTE_HELPER_ARCH: 'ARM64', REMOTE_HELPER_RC_FILE: 'none' }))).toBe(w)
    expect(() => hostActions({ ...linux, os: 'Plan9' })).toThrow(/no host actions for the system "Plan9"/)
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
    // Step L7.5.2's three, on POSIX the check's own text and parse before them.
    expect(a.putFile(file, '700', 'gen\n')).toEqual({ command: `umask 077; cat > ${quoted(file)} && chmod 700 ${quoted(file)} && echo PUT-OK`, input: Buffer.from('gen\n') })
    expect(a.programVersion('/opt/c/claude')).toBe(`${quoted('/opt/c/claude')} --version`)
    expect(a.readRunFolder(`rc line\n${hostDir} /private${hostDir}/project\n`)).toEqual({ dir: hostDir, real: `/private${hostDir}/project` })
    expect(a.readRunFolder('')).toBeNull()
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

  it('reads a process\'s start time, and names a process by its pid and that time (lane L15\'s fix round, run 48189873279)', () => {
    expect(a.startedAt(4242)).toBe('s=$(LC_ALL=C ps -o lstart= -p 4242 2>/dev/null); if [ -n "$s" ]; then echo "PROC-START $s"; else echo PROC-NONE; fi')
    expect(a.readStartedAt('rc line\nPROC-START Wed Dec  9 10:11:12 2026\n')).toBe('Wed Dec  9 10:11:12 2026')
    expect(a.readStartedAt('PROC-NONE\n')).toBe('')
    expect(a.readStartedAt('')).toBeNull()
    expect(a.readStartedAt('PROC-START \n')).toBeNull()
    // The run's case: the earlier CLI gone, the new one given its pid.
    const earlier = { pid: 11208, start: '20261208231502.104512+000' }
    const given = { pid: 11208, start: '20261208231544.871203+000' }
    expect(sameProcess(given, earlier)).toBe(false)
    expect(sameProcess({ pid: 11209, start: earlier.start }, earlier)).toBe(false)
    expect(sameProcess({ ...earlier }, earlier)).toBe(true)
    // The check's own assertion is red for one process compared with itself.
    expect(() => expect(sameProcess({ ...earlier }, earlier)).toBe(false)).toThrow()
    expect(() => sameProcess({ pid: 11208, start: '' }, earlier)).toThrow(/no start time/)
    expect(() => sameProcess(earlier, { pid: 11208, start: '' })).toThrow(/no start time/)
  })

  it('splices no pid, mode or name in unchecked', () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) expect(() => a.startedAt(bad), String(bad)).toThrow(/positive whole number/)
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
    for (const moved of ['mktemp -d', 'ps -o args=', 'echo PUT-OK', 'PROC-RUNS', 'rm -rf --', 'rm -f --', 'printf %s "$HOME"', '2>/dev/null`', 'echo ${OWN};', `split("'").join`, 'ps -o lstart=', 'SELECT CreationDate', 'PROC-START']) expect(check, moved).not.toContain(moved)
    // Step L7.5.2 (lane L7 part 2b's fix round): a file's bytes by putFile,
    // the run's folder and the CLI's version read by the leg's own actions.
    for (const used of ['ACTIONS.framed(OWN, command)', 'ACTIONS.output(OWN, ', 'ACTIONS.putFile(file, mode, text)', 'ACTIONS.wroteFile(r.out)', 'ACTIONS.runsWith(pid, word)', 'ACTIONS.readRunsWith(out)', "ACTIONS.readFile(inDir('generations.log'))", "ACTIONS.makeRunFolder('aicc-restart')", 'ACTIONS.readRunFolder(up.out)', 'ACTIONS.programVersion(claude)', 'ACTIONS.homeFolder', 'ACTIONS.removeRunFolder(hostDir)', 'ACTIONS.removeFromHome(ENV_FILE)']) expect(check, used).toContain(used)
    expect(check, 'the POSIX write is reached through putFile only').not.toContain('ACTIONS.writePrivateFile(')
  })

  it('compares a CLI or a holder with an earlier one by its pid and its start time, never by a pid alone (lane L15\'s fix round, run 48189873279)', () => {
    const check = readFileSync(join(__dirname, '..', '..', 'live', 'remote-restart.live.ts'), 'utf8').split('\r\n').join('\n')
    for (const used of ['ACTIONS.startedAt(pid)', 'ACTIONS.readStartedAt(out)']) expect(check, used).toContain(used)
    // Test 3: the CLI and the holder a Restart started are other processes, by both halves.
    expect(check).toContain('const holder = await holderOf(first!.holder)')
    expect(check).toContain('expect(sameProcess(cli, first!.cli), JSON.stringify({ cli, earlier: first!.cli })).toBe(false)')
    expect(check).toContain('expect(sameProcess(holder, first!.holder), JSON.stringify({ holder, earlier: first!.holder })).toBe(false)')
    expect(check).toContain('if (start && !(not && sameProcess(not, { pid: s.pid, start }))) { found = { pid: s.pid, start }; return true }')
    // Gone or still running: by stillRuns, which a process given the pid since does not pass.
    expect(check).toContain("return start !== '' && sameProcess(p, { pid: p.pid, start })")
    for (const by of ["!stillRuns(first!.holder, HOLDER_WORD())", "!stillRuns(first!.cli, 'claude')", 'expect(stillRuns(holder, HOLDER_WORD())).toBe(true)', '!stillRuns(holder, HOLDER_WORD())', "expect(stillRuns(cliBefore, 'claude')).toBe(false)"]) expect(check, by).toContain(by)
    // runsThere's one call is stillRuns' own: no pid alone is asked about.
    expect(check.split('runsThere(').length - 1, 'runsThere: its definition and the call in stillRuns').toBe(2)
    for (const old of ['.not.toBe(first!.cli)', '.not.toBe(first!.holder.pid)', 's.pid !== not', 'holderOf(first!.holder.pid)']) expect(check, old).not.toContain(old)
  })

  it('has a Windows shape (step L7.5.2): a .cmd wrapper that logs the generation, the CLI found under its holder, the address from the account', () => {
    const check = readFileSync(join(__dirname, '..', '..', 'live', 'remote-restart.live.ts'), 'utf8').split('\r\n').join('\n')
    expect(check).toContain("wrapper = inDir('claude-wrapper.cmd')")
    expect(check).toContain('`>>"${inDir(\'generations.log\')}" echo gen %aicc_gen%`')
    expect(check).toContain('return WINDOWS ? cliUnder(holder) : gens[gens.length - 1].pid')
    expect(check).toContain('...(WINDOWS ? {} : { ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}` })')
    expect(check).toContain('if (WINDOWS) forward = await forwardTo(port)')
  })
})

describe('hostActions on a Windows leg (plan 2.1.3-beta.30, step L7.5.2; lane L7 part 2b\'s fix round)', () => {
  const w = hostActions(legOf({ GITHUB_ACTIONS: 'true', REMOTE_HELPER_ROW: 'windows-x64', REMOTE_HELPER_ARCH: 'AMD64', REMOTE_HELPER_RC_FILE: 'none' }))
  const OWN = 'AICC-RESTART-E2E-OUTPUT'
  const dir = 'C:\\Users\\aicc-std\\aicc-restart.Ab12Cd34'

  it('sends each body in the C1 wrapper, the check\'s own line first, and reads the output after it as POSIX does', () => {
    const c = w.framed(OWN, w.homeFolder)
    expect(c.startsWith(WRAPPER)).toBe(true)
    const text = decoded(c)
    expect(text).toContain(`[Console]::Out.WriteLine('${OWN}')\n[Console]::Out.Write([Environment]::GetFolderPath('UserProfile'))`)
    expect(text.trimEnd().split('\n').pop()).toBe('Close-Aicc 0')
    expect(w.output(OWN, `logon words\r\n${OWN}\r\nC:\\Users\\aicc-std`)).toBe('C:\\Users\\aicc-std')
    expect(w.quoted("C:\\it's")).toBe("'C:\\it''s'")
  })

  it('puts a file\'s bytes inside the script, never on standard input (fact F4), and refuses the POSIX write', () => {
    const put = w.putFile(`${dir}\\config\\settings.json`, '600', '{"e": "\u00e9"}\n')
    expect(put.input.length).toBe(0)
    expect(put.command).toContain(`[Convert]::FromBase64String('${Buffer.from('{"e": "\u00e9"}\n', 'utf8').toString('base64')}')`)
    expect(put.command).toContain(`[IO.File]::WriteAllBytes('${dir}\\config\\settings.json', $b)`)
    expect(w.wroteFile('PUT-OK\r\n')).toBe(true)
    expect(() => w.writePrivateFile('C:\\a', '600')).toThrow(/putFile/)
  })

  it('reads the run\'s folder, a process with its word, and splices no pid or name in unchecked', () => {
    expect(w.readRunFolder(`AICC-RUNDIR ${hex(dir)} ${hex(`${dir}\\project`)}\r\n`)).toEqual({ dir, real: `${dir}\\project` })
    expect(w.readRunFolder('nothing\n')).toBeNull()
    expect(w.makeRunFolder('aicc-restart')).toContain("'aicc-restart.' + $r")
    expect(w.runsWith(4242, '--session tab-1')).toContain("WHERE ProcessId = 4242')")
    expect(w.runsWith(4242, '--session tab-1')).toContain(".Contains('--session tab-1')")
    expect(w.readRunsWith('PROC-RUNS\r\n')).toBe(true)
    expect(w.readRunsWith('PROC-GONE\r\n')).toBe(false)
    for (const bad of [0, -1, 1.5]) expect(() => w.runsWith(bad, 'claude'), String(bad)).toThrow(/positive whole number/)
    for (const bad of ['', 'a b', '..\\x', '"']) {
      expect(() => w.removeFromHome(bad), bad).toThrow(/letters, digits/)
      expect(() => w.makeRunFolder(bad), bad).toThrow(/letters, digits/)
    }
    expect(w.removeRunFolder(dir)).toBe(`$d = '${dir}'; if ([IO.Directory]::Exists($d)) { [IO.Directory]::Delete($d, $true) }`)
    expect(w.programVersion('C:\\aicc-e2e\\claude\\claude.exe')).toContain("[Diagnostics.ProcessStartInfo]::new('C:\\aicc-e2e\\claude\\claude.exe', '--version')")
  })

  it('reads a process\'s start time from WMI\'s CreationDate (lane L15\'s fix round, run 48189873279), and splices no pid in unchecked', () => {
    expect(w.startedAt(4242)).toBe([
      "$st = ''; $r = @([Management.ManagementObjectSearcher]::new('SELECT CreationDate FROM Win32_Process WHERE ProcessId = 4242').Get()); if ($r.Count -gt 0) { $st = [string]$r[0]['CreationDate'] }",
      "if ($st -ne '') { [Console]::Out.WriteLine('PROC-START ' + $st) } else { [Console]::Out.WriteLine('PROC-NONE') }",
    ].join('\n'))
    expect(w.readStartedAt('PROC-START 20261208231502.104512+000\r\n')).toBe('20261208231502.104512+000')
    expect(w.readStartedAt('PROC-NONE\r\n')).toBe('')
    expect(w.readStartedAt('')).toBeNull()
    for (const bad of [0, -1, 1.5]) expect(() => w.startedAt(bad), String(bad)).toThrow(/positive whole number/)
  })
})
