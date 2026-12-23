// [host] P4.8 (rows 59, 60; WP1.71): the real-CLI conformance run's pure
// comparisons, proven to fail on a deliberately wrong fixture before the CI
// job relies on them (verify the verifier). PURE: reads the committed P3.1
// fixtures only; no process, no temp folder, no real Codex.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  HELP_CAPTURES, normaliseCapture, formatCapture, parseCapture, compareCapture, parseFeaturesList,
  argvShape, flagsMissingFromHelp, helpNamesSubcommand, disabledFeatures, expectedVersion,
  REVIEWED_HELP_DIFFERENCES, RUN_PATH_NAMES, withRunPaths, expectedOnPlatform, withoutLastStdoutLine,
  OFF_LIST_KEY, LEGACY_LIST_FROM_VERSION, offListKeyProblem, stderrSaid,
  passedNames, warningLines, appWarnings, ALLOWED_APP_WARNINGS, warningProblems, panelWarnings, NO_GIT_ASK, enterIfStillAsked,
  type Capture, type AllowedAppWarning,
} from './codex-conformance-lib'
import { codexCommandLine, CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION } from '../../src/main/providers/codex'

const FIXTURES = join(__dirname, '../fixtures/codex/cli')
const fixture = (version: string, name: string) => readFileSync(join(FIXTURES, version, 'help', `${name}.txt`), 'utf8')
const argvOf = (op: Parameters<typeof codexCommandLine>[1]) => {
  const cmd = codexCommandLine('/opt/codex/codex', op, 'linux', {})
  if ('refused' in cmd) throw new Error(cmd.refused)
  return cmd.args
}

describe('the help captures P3.1 recorded', () => {
  for (const version of [CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION]) {
    it(`Codex ${version}: every capture the run makes has its fixture, and each reads back to itself`, () => {
      for (const c of HELP_CAPTURES) {
        const file = join(FIXTURES, version, 'help', `${c.name}.txt`)
        expect(existsSync(file), file).toBe(true)
        const parsed = parseCapture(fixture(version, c.name))
        expect(parsed, c.name).not.toBeNull()
        // Formatting what was read gives the fixture back, byte for byte.
        expect(formatCapture(parsed!), c.name).toBe(normaliseCapture(fixture(version, c.name)))
        expect(compareCapture(parsed!, fixture(version, c.name))).toEqual({ same: true, why: null, onlyInRun: [], onlyInFixture: [] })
      }
    })
  }

  it('reads the version capture as the version line and an empty stderr', () => {
    expect(parseCapture(fixture(CODEX_PINNED_CLI_VERSION, 'version'))).toEqual({ exit: 0, stdout: `codex-cli ${CODEX_PINNED_CLI_VERSION}\n`, stderr: '' })
  })

  it("a run is normalised as P3.1's capture was: no byte-order mark, LF, the non-breaking hyphen as -", () => {
    const run = { exit: 0, stdout: `\uFEFFcodex-cli ${CODEX_PINNED_CLI_VERSION}\r\n`, stderr: '' }
    expect(compareCapture(run, fixture(CODEX_PINNED_CLI_VERSION, 'version')).same).toBe(true)
    expect(normaliseCapture('read\u2011only')).toBe('read-only')
  })
})

describe('each comparison fails on a deliberately wrong fixture (verify the verifier)', () => {
  const v = CODEX_PINNED_CLI_VERSION
  const good = parseCapture(fixture(v, 'exec-help'))!

  it('help: a line dropped, a line changed, another exit code, another stream, a fixture not in the form', () => {
    const lines = good.stdout.split('\n')
    const dropped = { ...good, stdout: lines.slice(0, -2).join('\n') + '\n' }
    const r1 = compareCapture(dropped, fixture(v, 'exec-help'))
    expect(r1.same).toBe(false)
    expect(r1.onlyInFixture.length).toBeGreaterThan(0)
    const changed = { ...good, stdout: good.stdout.replace('--sandbox', '--sandbax') }
    const r2 = compareCapture(changed, fixture(v, 'exec-help'))
    expect(r2).toMatchObject({ same: false })
    expect(r2.why).toMatch(/^line \d+: .*--sandbax/)
    expect(compareCapture({ ...good, exit: 2 }, fixture(v, 'exec-help')).why).toBe('exit 2 where the fixture has exit 0')
    expect(compareCapture({ ...good, stderr: 'a warning\n' }, fixture(v, 'exec-help')).same).toBe(false)
    expect(compareCapture(good, 'not a capture').why).toBe('the fixture is not in the capture form')
    // The other version's text is not this version's.
    expect(compareCapture(parseCapture(fixture(CODEX_MIN_SUPPORTED_VERSION, 'help'))!, fixture(v, 'help')).same).toBe(false)
  })

  it("flags: every flag the reviewer and the analysis pass is in that version's exec help; one that is not is named", () => {
    for (const op of ['review', 'analysis'] as const) {
      const { path, flags } = argvShape(argvOf(op))
      expect(path).toEqual(['exec'])
      expect(flags.length).toBeGreaterThan(3)
      for (const version of [CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION]) {
        expect(flagsMissingFromHelp(flags, parseCapture(fixture(version, 'exec-help'))!.stdout), `${op} on ${version}`).toEqual([])
      }
    }
    const help = parseCapture(fixture(v, 'exec-help'))!.stdout
    expect(flagsMissingFromHelp(['--json', '--no-such-flag-ccc'], help)).toEqual(['--no-such-flag-ccc'])
    // A flag inside a longer one is not listed by it.
    expect(flagsMissingFromHelp(['--sand'], help)).toEqual(['--sand'])
    expect(flagsMissingFromHelp(['--json'], 'Options:\n      --json-schema <FILE>\n')).toEqual(['--json'])
    // A flag only mentioned in prose is not defined there: exec help names
    // `--last` in its resume line; exec resume's help defines it.
    expect(help).toMatch(/most recent with --last/)
    expect(flagsMissingFromHelp(['--last'], help)).toEqual(['--last'])
    expect(flagsMissingFromHelp(['--last'], parseCapture(fixture(v, 'exec-resume-help'))!.stdout)).toEqual([])
    expect(flagsMissingFromHelp(['--model'], 'Options:\n      --other  pass --model to change it\n')).toEqual(['--model'])
    // Short and long forms on one option line are both defined.
    expect(flagsMissingFromHelp(['-m', '--model', '-c'], help)).toEqual([])
    expect(flagsMissingFromHelp(['-x'], 'Options:\n      --max  see -x\n')).toEqual(['-x'])
  })

  it('flags: every operation the app runs, on each version that has its help captured', () => {
    // The P3.1 captures hold the top-level, exec and login help; the rest
    // (app-server, debug models, login status, logout) are read in CI only.
    const captured: Record<string, string> = { '': 'help', exec: 'exec-help', login: 'login-help' }
    for (const op of ['version', 'login-browser', 'login-device', 'login-api-key', 'review', 'analysis'] as const) {
      const { path, flags } = argvShape(argvOf(op))
      for (const version of [CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION]) {
        const text = parseCapture(fixture(version, captured[path.join(' ')]))!.stdout
        expect(flagsMissingFromHelp(flags, text), `${op} on ${version}`).toEqual([])
        expect(helpNamesSubcommand(path, text), `${op} on ${version}`).toBe(true)
      }
    }
  })

  it("subcommands: the help's Usage line names the subcommand; a dropped one that falls back to the top-level help is caught", () => {
    expect(helpNamesSubcommand(['exec'], parseCapture(fixture(v, 'exec-help'))!.stdout)).toBe(true)
    expect(helpNamesSubcommand(['exec', 'resume'], parseCapture(fixture(v, 'exec-resume-help'))!.stdout)).toBe(true)
    expect(helpNamesSubcommand(['login'], parseCapture(fixture(v, 'login-help'))!.stdout)).toBe(true)
    // 0.155.1 dropped `mcp-server`: its `--help` exits 0 with the top-level
    // help, which a flags-only check would pass (the app's logout and
    // app-server pass no flags).
    expect(parseCapture(fixture(CODEX_PINNED_CLI_VERSION, 'mcp-server-help'))!.exit).toBe(0)
    expect(helpNamesSubcommand(['mcp-server'], parseCapture(fixture(CODEX_PINNED_CLI_VERSION, 'mcp-server-help'))!.stdout)).toBe(false)
    expect(helpNamesSubcommand(['mcp-server'], parseCapture(fixture(CODEX_MIN_SUPPORTED_VERSION, 'mcp-server-help'))!.stdout)).toBe(true)
    // A nested subcommand missing from its parent's help: login's help is
    // not `login status`'s.
    expect(helpNamesSubcommand(['login', 'status'], parseCapture(fixture(v, 'login-help'))!.stdout)).toBe(false)
    // A name that only starts the path's word is not it; the top level
    // names no subcommand and matches only an empty path.
    expect(helpNamesSubcommand(['exe'], parseCapture(fixture(v, 'exec-help'))!.stdout)).toBe(false)
    expect(helpNamesSubcommand([], parseCapture(fixture(v, 'help'))!.stdout)).toBe(true)
    expect(helpNamesSubcommand(['app-server'], 'no usage line at all\n')).toBe(false)
    expect(helpNamesSubcommand(['app-server'], '\uFEFFUsage: codex.exe app-server [OPTIONS] [COMMAND]\r\n')).toBe(true)
  })

  it('argv shapes: the subcommand path and the flags, never the stdin marker or a value', () => {
    expect(argvShape(argvOf('models'))).toEqual({ path: ['debug', 'models'], flags: ['--bundled'] })
    // CXF38 (ADR-052): the account's own list: the same subcommand, no flag at all.
    expect(argvShape(argvOf('account-models'))).toEqual({ path: ['debug', 'models'], flags: [] })
    expect(argvShape(argvOf('status'))).toEqual({ path: ['login', 'status'], flags: [] })
    expect(argvShape(argvOf('login-device'))).toEqual({ path: ['login'], flags: ['--device-auth'] })
    expect(argvShape(argvOf('version'))).toEqual({ path: [], flags: ['--version'] })
    expect(argvShape(argvOf('review')).flags).not.toContain('-')
    expect(argvShape(argvOf('review')).flags).not.toContain('read-only')
  })

  it("features: every feature the analysis disables is in that version's list; one that is not is caught", () => {
    const disabled = disabledFeatures(argvOf('analysis'))
    expect(disabled).toEqual(expect.arrayContaining(['code_mode', 'code_mode_host', 'hooks']))
    for (const version of [CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION]) {
      const list = parseFeaturesList(parseCapture(fixture(version, 'features-list'))!.stdout)
      expect(list.size).toBeGreaterThan(20)
      expect(disabled.filter((f) => !list.has(f)), version).toEqual([])
      expect([...disabled, 'no_such_feature_ccc'].filter((f) => !list.has(f))).toEqual(['no_such_feature_ccc'])
    }
  })

  it("features: the reviewer turns off hooks (D3) and every tool the analysis turns off, each in both supported versions' lists", () => {
    // The reviewer is sent the change in its request and runs no tool.
    const disabled = disabledFeatures(argvOf('review'))
    expect(disabled[0]).toBe('hooks')
    expect([...disabled].sort()).toEqual([...disabledFeatures(argvOf('analysis'))].sort())
    expect(disabled).toEqual(expect.arrayContaining(['shell_tool', 'unified_exec']))
    for (const version of [CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION]) {
      const list = parseFeaturesList(parseCapture(fixture(version, 'features-list'))!.stdout)
      expect(disabled.filter((f) => !list.has(f)), version).toEqual([])
    }
  })

  it('prove-red: the help fixture with its last non-empty stdout line dropped, everything else kept', () => {
    const text = fixture(v, 'version')
    expect(parseCapture(withoutLastStdoutLine(text))).toEqual({ exit: 0, stdout: '', stderr: '' })
    expect(compareCapture(parseCapture(text)!, withoutLastStdoutLine(text)).same).toBe(false)
    const lines = good.stdout.split('\n')
    const last = lines.map((l) => l.trim() !== '').lastIndexOf(true)
    expect(last).toBeGreaterThan(10)
    expect(parseCapture(withoutLastStdoutLine(fixture(v, 'exec-help')))).toEqual({ ...good, stdout: [...lines.slice(0, last), ...lines.slice(last + 1)].join('\n') })
  })

  it('versions: the minimum and pinned come from the contract; a mismatch, a bad class or an rc without its version is refused', () => {
    const contract = { minimum: CODEX_MIN_SUPPORTED_VERSION, pinned: CODEX_PINNED_CLI_VERSION }
    expect(expectedVersion('minimum', undefined, contract)).toEqual({ kind: 'minimum', version: CODEX_MIN_SUPPORTED_VERSION })
    expect(expectedVersion('pinned', CODEX_PINNED_CLI_VERSION, contract)).toEqual({ kind: 'pinned', version: CODEX_PINNED_CLI_VERSION })
    expect(expectedVersion('pinned', '0.1.0', contract)).toHaveProperty('error')
    expect(expectedVersion('rc', '0.160.0', contract)).toEqual({ kind: 'rc', version: '0.160.0' })
    expect(expectedVersion('rc', '', contract)).toHaveProperty('error')
    expect(expectedVersion('rc', 'latest', contract)).toHaveProperty('error')
    expect(expectedVersion('newest', '0.160.0', contract)).toHaveProperty('error')
    expect(expectedVersion(undefined, undefined, contract)).toHaveProperty('error')
  })
})

// [host] P4.10: the help captures of CI run 37134624406 (f4d98918) were
// reviewed per OS (docs/wp1/evidence/ci-matrix.md, "Help captures
// reviewed"). The fixtures were captured on Windows; macOS and Linux differ
// in reviewed ways only, which the comparison accepts by name before the help
// is asserted. The runs below are made from the fixtures by hand, as that run
// captured them on each OS, independently of the lib's list.
describe('the help differences reviewed per OS (P4.10)', () => {
  const VERSIONS = [CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION]
  const TMP = '/tmp/ccc-vitest-yZDdXV'
  const HOME = `${TMP}/ccc-conformance-home-cftQeL`
  const linuxWarning = (tmp: string, home: string) =>
    `WARNING: proceeding, even though we could not create PATH aliases: Refusing to create helper binaries under temporary dir "${tmp}" (codex_home: AbsolutePathBuf("${home}"))\n`
  const APP = '  app               Launch the Desktop app (opens the app installer if missing)\n'
  const MAC_SANDBOX_OPTIONS = [
    '', '      --allow-unix-socket <ALLOW_UNIX_SOCKETS>',
    '          Allow the sandboxed command to bind/connect AF_UNIX sockets rooted at this path. Relative',
    '          paths are resolved against the current directory. Repeat to allow multiple paths',
    '', '      --log-denials',
    '          While the command runs, capture macOS sandbox denials via `log stream` and print them',
    '          after exit', '',
  ].join('\n')
  /** A capture as the reviewed run made it on that OS (real temp paths in it). */
  function observed(platform: 'darwin' | 'linux', version: string, name: string): Capture {
    const f = parseCapture(fixture(version, name))!
    let stdout = f.stdout
    if (name === 'features-list') stdout = stdout.replace(/^(secret_auth_storage +stable +)true$/m, '$1false')
    if (name === 'sandbox-help') {
      stdout = stdout.replace('under Windows restricted token sandbox', platform === 'darwin' ? 'under seatbelt' : 'under the Linux sandbox')
      if (platform === 'darwin') stdout = stdout.replace('explicit permissions profile\n', `explicit permissions profile\n${MAC_SANDBOX_OPTIONS}`)
    }
    if (platform === 'linux') stdout = stdout.replace(APP, '')
    return { exit: f.exit, stdout, stderr: platform === 'linux' ? linuxWarning(TMP, HOME) : f.stderr }
  }
  const named = (c: Capture) => withRunPaths(c, { home: HOME, tmp: TMP })
  const expected = (platform: string, version: string, name: string, text = fixture(version, name)) => {
    const e = expectedOnPlatform(text, platform, version, name)
    if ('error' in e) throw new Error(e.error)
    return e
  }

  it('every reviewed difference applies to its fixture exactly once, each is used, and Windows has none', () => {
    for (const version of VERSIONS) {
      for (const c of HELP_CAPTURES) {
        const win = expected('win32', version, c.name)
        expect(win.applied, c.name).toBe(0)
        expect(win.text).toBe(normaliseCapture(fixture(version, c.name)))
      }
    }
    for (const d of REVIEWED_HELP_DIFFERENCES) {
      for (const version of d.versions) {
        expect(VERSIONS, d.why).toContain(version)
        for (const name of d.captures) {
          const e = expectedOnPlatform(fixture(version, name), d.platform, version, name, [d])
          expect(e, `${d.platform} ${version} ${name}: ${d.why}`).toMatchObject({ applied: 1 })
        }
      }
    }
  })

  it('the run as captured on each OS compares the same once its reviewed differences are applied, and differs from the bare fixture', () => {
    for (const platform of ['darwin', 'linux'] as const) {
      for (const version of VERSIONS) {
        const differ: string[] = []
        for (const c of HELP_CAPTURES) {
          const run = named(observed(platform, version, c.name))
          expect(compareCapture(run, expected(platform, version, c.name).text), `${platform} ${version} ${c.name}`).toMatchObject({ same: true })
          if (!compareCapture(run, fixture(version, c.name)).same) differ.push(c.name)
        }
        expect(differ, `${platform} ${version}`).toEqual(platform === 'darwin' ? ['features-list', 'sandbox-help'] : HELP_CAPTURES.map((c) => c.name))
      }
    }
  })

  it('anything else still fails: a difference not reviewed, one on another OS, a reviewed one missing, another home in the warning', () => {
    const v = CODEX_PINNED_CLI_VERSION
    // Another OS's difference.
    expect(compareCapture(named(observed('linux', v, 'sandbox-help')), expected('darwin', v, 'sandbox-help').text).same).toBe(false)
    expect(compareCapture(named(observed('linux', v, 'help')), expected('win32', v, 'help').text).same).toBe(false)
    expect(compareCapture(named(observed('darwin', v, 'features-list')), expected('linux', v, 'features-list').text).same).toBe(false)
    // A reviewed difference that does not show: the Windows text on macOS, Linux without the stderr line.
    expect(compareCapture(parseCapture(fixture(v, 'features-list'))!, expected('darwin', v, 'features-list').text).same).toBe(false)
    expect(compareCapture({ ...named(observed('linux', v, 'help')), stderr: '' }, expected('linux', v, 'help').text).same).toBe(false)
    // The warning names a home that is not this run's own.
    expect(compareCapture(named({ ...observed('linux', v, 'version'), stderr: linuxWarning(TMP, '/home/runner/another-home') }), expected('linux', v, 'version').text).same).toBe(false)
    // A difference no one reviewed, on top of the reviewed ones.
    const extra = observed('darwin', v, 'exec-help')
    expect(compareCapture(named({ ...extra, stdout: extra.stdout.replace('--sandbox', '--sandbax') }), expected('darwin', v, 'exec-help').text).same).toBe(false)
    const more = observed('linux', v, 'help')
    expect(compareCapture(named({ ...more, stdout: `${more.stdout}  a new line\n` }), expected('linux', v, 'help').text).same).toBe(false)
    expect(compareCapture(named({ ...more, stderr: `${more.stderr}another warning\n` }), expected('linux', v, 'help').text).same).toBe(false)
  })

  it('a reviewed difference whose line the fixture does not hold exactly once is an error, never a silent pass', () => {
    const v = CODEX_PINNED_CLI_VERSION
    const help = normaliseCapture(fixture(v, 'help'))
    expect(expectedOnPlatform(help.replace(APP, ''), 'linux', v, 'help')).toEqual({ error: expect.stringMatching(/Desktop app on Linux.*exactly once in the fixture's stdout; it is there 0 times/) })
    expect(expectedOnPlatform(help.replace(APP, APP + APP), 'linux', v, 'help')).toEqual({ error: expect.stringMatching(/it is there 2 times/) })
    expect(expectedOnPlatform(help, 'linux', v, 'help', [{ ...REVIEWED_HELP_DIFFERENCES[0], platform: 'linux', captures: ['help'] }])).toHaveProperty('error')
    expect(expectedOnPlatform('not a capture', 'linux', v, 'help')).toEqual({ error: 'the fixture is not in the capture form' })
  })

  it('prove-red: with the last stdout line dropped, every capture on every OS is still red', () => {
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      for (const version of VERSIONS) {
        for (const c of HELP_CAPTURES) {
          const run = platform === 'win32' ? parseCapture(fixture(version, c.name))! : named(observed(platform, version, c.name))
          const red = expectedOnPlatform(withoutLastStdoutLine(fixture(version, c.name)), platform, version, c.name)
          if ('error' in red) continue
          expect(compareCapture(run, red.text).same, `${platform} ${version} ${c.name}`).toBe(false)
        }
      }
    }
  })

  it("the run's own folders become names, the home first since it lies inside the temporary folder", () => {
    const c = { exit: 0, stdout: `x ${TMP}\n`, stderr: `${HOME} and ${TMP}/other\n` }
    expect(withRunPaths(c, { home: HOME, tmp: TMP })).toEqual({
      exit: 0, stdout: `x ${RUN_PATH_NAMES.tmp}\n`, stderr: `${RUN_PATH_NAMES.home} and ${RUN_PATH_NAMES.tmp}/other\n`,
    })
    expect(withRunPaths(c, { home: '', tmp: '' })).toEqual(c)
  })
})

// 2.1.3-beta.38 (the -c lane): the control key the conformance run puts beside
// the app's own, and the stderr line it reports. Both proven here on made-up
// runs before the CI job relies on them (verify the verifier).
describe('the -c control key: on no legacy list, refused from 0.175.0 and taken before it', () => {
  const REFUSAL = 'Error: unknown configuration field `ccc_not_a_legacy_field` for -c/--config. Use a dedicated flag or set the key in config.toml.'
  it('the key is on no list the app knows of, and the list begins at 0.175.0', () => {
    expect(OFF_LIST_KEY).toBe('ccc_not_a_legacy_field')
    expect(LEGACY_LIST_FROM_VERSION).toBe('0.175.0')
  })

  it('from 0.175.0: exit non-zero with the CLI\'s words is as expected; taken, or failed without the words, is a problem', () => {
    for (const version of ['0.175.0', '0.176.1', '0.177.0', '0.177.1', '0.177.4', '0.178.0']) {
      expect(offListKeyProblem(version, { exitCode: 1, stderr: REFUSAL }), version).toBeNull()
      expect(offListKeyProblem(version, { exitCode: 1, stderr: `WARNING: proceeding, even though we could not create PATH aliases: x\n${REFUSAL}` }), version).toBeNull()
      expect(offListKeyProblem(version, { exitCode: 0, stderr: '' }), version).toMatch(/was taken \(exit 0\)/)
      expect(offListKeyProblem(version, { exitCode: 1, stderr: 'Error: the config is broken' }), version).toMatch(/without the CLI's words/)
      expect(offListKeyProblem(version, { exitCode: null, stderr: '' }), version).toMatch(/without the CLI's words/)
    }
  })

  it('before 0.175.0 (no list): exit 0 is as expected; a refusal is a problem', () => {
    for (const version of ['0.153.4', '0.155.1', '0.174.0', '0.174.9']) {
      expect(offListKeyProblem(version, { exitCode: 0, stderr: '' }), version).toBeNull()
      expect(offListKeyProblem(version, { exitCode: 1, stderr: REFUSAL }), version).toMatch(/was refused \(exit 1\) before 0\.175\.0/)
    }
  })

  it('prove-red: the other class\'s expectation is a problem on each version the run covers', () => {
    expect(offListKeyProblem('0.153.4', { exitCode: 1, stderr: REFUSAL })).not.toBeNull()
    expect(offListKeyProblem('0.177.4', { exitCode: 0, stderr: '' })).not.toBeNull()
  })
})

// CXF38 (2.1.3-beta.38), the -c audit: the CLI's frozen list of legacy fields
// and its refusal of any other -c key begin at rust-v0.175.0, not 0.177.0
// (utils/cli/src/legacy_fields.rs is absent at rust-v0.174.0 and present at
// rust-v0.175.0; config_override.rs at rust-v0.175.0 is byte for byte the
// 0.177.x file, unknown-field error and all). The control's verdict on the
// versions between: refused on 0.175.0 and 0.176.1, taken on 0.174.0.
describe('the -c control key on the versions around the list\'s first release', () => {
  const REFUSAL = 'Error: unknown configuration field `ccc_not_a_legacy_field` for -c/--config. Use a dedicated flag or set the key in config.toml.'
  it('0.175.0 and 0.176.1 refuse it: a refusal in the CLI\'s words is as expected, a take is a problem', () => {
    for (const version of ['0.175.0', '0.176.1']) {
      expect(offListKeyProblem(version, { exitCode: 1, stderr: REFUSAL }), version).toBeNull()
      expect(offListKeyProblem(version, { exitCode: 0, stderr: '' }), version).toMatch(/was taken \(exit 0\)/)
    }
  })
  it('0.174.0 takes it: exit 0 is as expected, a refusal is a problem', () => {
    expect(offListKeyProblem('0.174.0', { exitCode: 0, stderr: '' })).toBeNull()
    expect(offListKeyProblem('0.174.0', { exitCode: 1, stderr: REFUSAL })).toMatch(/was refused \(exit 1\)/)
  })
})

describe('stderrSaid: the CLI\'s stderr for the log, its known PATH-alias line left out', () => {
  const A = 'WARNING: proceeding, even though we could not create PATH aliases: Cannot create helper binaries because the home folder resolves to "/tmp/ccc-vitest-27e3424a-vQokSs/ccc-conformance-home-jjKMpJ" under the system temporary directory "/tmp/ccc-vitest-27e3424a-vQokSs". Set the home folder to an existing writable directory outside the system temporary directory, so the CLI can make its helper binaries there and put them on the path.'
  const B = 'WARNING: proceeding, even though we could not create PATH aliases: Refusing to create helper binaries under temporary dir "/tmp/ccc-vitest-249a1cbc-bTpv1K" (codex_home: AbsolutePathBuf("/tmp/ccc-vitest-249a1cbc-bTpv1K/ccc-conformance-home-nU9s0R"))'
  it('that line, in either form it takes, is not said, and the line after it is', () => {
    expect(A.length).toBeGreaterThan(300)
    expect(stderrSaid(A + '\n')).toBe('')
    expect(stderrSaid(B + '\r\n')).toBe('')
    expect(stderrSaid(`${A}\nError: unknown configuration field \`x\` for -c/--config.\n`)).toBe('Error: unknown configuration field `x` for -c/--config.')
    expect(stderrSaid(`Error: first\n${B}\nsecond`)).toBe('Error: first second')
  })

  it('anything else is said on one line, cut at 300 characters; an empty stderr says nothing', () => {
    expect(stderrSaid('')).toBe('')
    expect(stderrSaid('  \n  ')).toBe('')
    expect(stderrSaid('line one\n   line   two\n')).toBe('line one line two')
    expect(stderrSaid('x'.repeat(500))).toHaveLength(300)
    expect(stderrSaid('x'.repeat(500), 40)).toHaveLength(40)
    // A line that only mentions the warning is not the warning.
    expect(stderrSaid('note: WARNING: proceeding, even though we could not create PATH aliases: y')).toContain('note:')
  })
})

// 2.1.3-beta.42 (#845): what a launch line of the app draws from Codex as a
// warning. The sentences are Codex 0.179.0's own (the interactive launch's
// migration notice and `codex exec`'s line for agents.enabled), and the
// 0.180.0 alpha's for the two keys it adds. Proven here on made-up runs
// before the CI job relies on them (verify the verifier).
describe('the warnings a launch line draws (#845)', () => {
  const notice = (keys: string) => `Warning: -c/--config is deprecated for ${keys}. Save defaults in config.toml.`
  const AGENTS = 'Warning: -c/--config for agents.enabled is deprecated. Use --subagents or --no-subagents.'
  const LAUNCH_END = 'Error: stdin is not a terminal'
  const HEAD = ['-m', 'gpt-5.5', '-c', 'model_reasoning_effort=high', '--sandbox', 'workspace-write', '--ask-for-approval', 'on-request']
  const DAEMON = ['-c', 'features.daemon_auto_start=false']
  const TAB = [...HEAD, '-c', 'approvals_reviewer=user', ...DAEMON]
  const TAB_EFFORT = [...HEAD, ...DAEMON]
  const TAB_PLAIN = ['-m', 'gpt-5.5', ...DAEMON]
  const REVIEW = ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'read-only', '-c', 'web_search=disabled', '-c', 'model_reasoning_effort=medium', '-c', 'agents.enabled=false', '-']
  const AGENT = ['exec', '--json', '-m', 'gpt-5.5', '-c', 'model_reasoning_effort=high', '-s', 'workspace-write', '--skip-git-repo-check', '-']
  const tab = (version: string, argv: string[]) => ({ version, run: 'tab' as const, passed: passedNames(argv) })
  const back = (version: string, argv: string[]) => ({ version, run: 'background' as const, passed: passedNames(argv) })
  const judge = (who: ReturnType<typeof tab> | ReturnType<typeof back>, stderr: string, allowed?: readonly AllowedAppWarning[]) =>
    warningProblems(who, appWarnings(stderr, who.passed), allowed)
  const namesOf = (problems: string[]) => problems.map((p) => p.split(':')[0])

  it('the names one run passes: its -c keys and its flags, stdin and values left out', () => {
    expect(passedNames(AGENT)).toEqual({ keys: ['model_reasoning_effort'], flags: ['--json', '-m', '-c', '-s', '--skip-git-repo-check'] })
    expect(passedNames(['--config', 'web_search=disabled', '-c', 'a.b={ c = "-d" }', '--']))
      .toEqual({ keys: ['web_search', 'a.b'], flags: ['--config', '-c'] })
  })

  it('a warning is a line that says Warning:, deprecated, will be removed or no longer; the known PATH line is none', () => {
    const said = ['Warning: a', 'x is deprecated', 'this will be removed', 'no longer read', 'the deprecation of y']
    const text = [...said, LAUNCH_END, 'a plain line', 'WARNING: proceeding, even though we could not create PATH aliases: no longer'].join('\r\n')
    expect(warningLines(text)).toEqual(said)
  })

  it('the effort alone gives the effort and nothing else: -c is not counted beside a key it names', () => {
    const found = appWarnings(`${notice('model_reasoning_effort')}\n${LAUNCH_END}`, passedNames(TAB_EFFORT))
    expect(found).toEqual([{ line: notice('model_reasoning_effort'), names: ['model_reasoning_effort'] }])
    expect(judge(tab('0.179.0', TAB_EFFORT), notice('model_reasoning_effort'))).toEqual([])
  })

  it('one notice names several keys, each read: the tab list allows the effort, the reviewer and both', () => {
    const both = notice('approvals_reviewer, model_reasoning_effort')
    expect(appWarnings(both, passedNames(TAB))[0].names).toEqual(['model_reasoning_effort', 'approvals_reviewer'])
    expect(judge(tab('0.179.0', TAB), `${both}\n${LAUNCH_END}`)).toEqual([])
    expect(judge(tab('0.180.0-alpha.21', TAB), both)).toEqual([])
    // The effort and web_search in one notice: only the second is a problem.
    const searching = [...TAB_EFFORT, '-c', 'web_search=live']
    const line = notice('model_reasoning_effort, web_search')
    expect(appWarnings(line, passedNames(searching))[0].names).toEqual(['model_reasoning_effort', 'web_search'])
    expect(namesOf(judge(tab('0.179.0', searching), line))).toEqual(['web_search'])
  })

  it('a sentence that deprecates -c and names no key of the run gives -c; a flag it names is given, -m also as --model', () => {
    expect(appWarnings('Warning: -c/--config is deprecated.', passedNames(TAB))[0].names).toEqual(['-c'])
    expect(appWarnings('Warning: --config will be removed.', passedNames(TAB))[0].names).toEqual(['-c'])
    expect(appWarnings('Warning: --ask-for-approval is deprecated.', passedNames(TAB))[0].names).toEqual(['--ask-for-approval'])
    expect(appWarnings('Warning: --model will be removed.', passedNames(TAB))[0].names).toEqual(['-m'])
    expect(appWarnings('Warning: -c/--config is deprecated.', passedNames(['-m', 'x']))).toEqual([])
    expect(namesOf(judge(tab('0.179.0', TAB_PLAIN), 'Warning: -c/--config is deprecated.'))).toEqual(['-c'])
  })

  it('-s is also --sandbox: a warning that names the long form counts for a run that passed the short one', () => {
    expect(appWarnings('Warning: --sandbox is deprecated.', passedNames(AGENT))[0]?.names).toEqual(['-s'])
    expect(namesOf(judge(back('0.180.0-alpha.21', AGENT), 'Warning: --sandbox will be removed.', []))).toEqual(['-s'])
  })

  // Every page of Codex's F2 panel is a warning, and the panel leaves out the "Warning:" stderr has.
  it('a page of the warnings panel is judged as a warning whatever its words, and a page with none is a problem', () => {
    const notices = '-c/--config is deprecated for model_reasoning_effort. Save defaults in config.toml.'
    const quiet = 'model_reasoning_effort is being looked at.'
    const passed = passedNames(TAB_EFFORT)
    const shown = panelWarnings([notices, quiet], passed)
    expect(shown.problems).toEqual([])
    expect(shown.found.map((w) => w.names)).toEqual([['model_reasoning_effort'], ['model_reasoning_effort']])
    expect(panelWarnings(['web_search is on.'], passedNames(['-c', 'web_search=live'])).found[0]?.names).toEqual(['web_search'])
    expect(panelWarnings([notices, '  '], passed).problems).toEqual(['page 2 of the warnings panel shows no words'])
    expect(panelWarnings(['Running as administrator: shared background server disabled.'], passed)).toEqual({ found: [], problems: [] })
  })

  it('a name is read whole: not inside a longer key, a flag or a word', () => {
    const passed = passedNames(['-m', 'x', '-c', 'model=y', '-c', 'web_search=z'])
    expect(appWarnings('Warning: model_reasoning_effort, web_search_extra and models are deprecated.', passed)).toEqual([])
    expect(appWarnings('Warning: tools.web_search is no longer read.', passed)).toEqual([])
    expect(appWarnings('Warning: web_search.context_size is deprecated, and so is --models.', passed)).toEqual([])
    expect(appWarnings('Warning: `model` is deprecated.', passed)[0].names).toEqual(['model'])
  })

  it('a warning that names nothing of the app is no problem, and is still there to report', () => {
    const other = 'Warning: the hooks feature is no longer under development.'
    expect(appWarnings(other, passedNames(TAB))).toEqual([])
    expect(warningLines(other)).toEqual([other])
    expect(judge(tab('0.155.1', TAB_PLAIN), other)).toEqual([])
  })

  it('below 0.179.0 an empty stderr is fine, and a key warned about is a problem: the entry is not yet allowed', () => {
    for (const who of [tab('0.155.1', TAB), tab('0.153.4', TAB), back('0.155.1', REVIEW), back('0.153.4', AGENT)]) {
      expect(judge(who, LAUNCH_END), who.version).toEqual([])
    }
    const early = judge(tab('0.155.1', TAB_EFFORT), notice('model_reasoning_effort'))
    expect(early).toHaveLength(1)
    expect(early[0]).toMatch(/allowed only from 0\.179\.0/)
  })

  it('from 0.179.0 an allowed warning must be seen where the run passes its key, or the reader read nothing', () => {
    for (const version of ['0.179.0', '0.180.0']) {
      // No background run's key is allowed: from these versions the app gives Codex's own flags (#879).
      expect(judge(back(version, REVIEW), LAUNCH_END), version).toEqual([])
      expect(namesOf(judge(tab(version, TAB), LAUNCH_END)), version).toEqual(['model_reasoning_effort', 'approvals_reviewer'])
      expect(namesOf(judge(tab(version, TAB_EFFORT), '')), version).toEqual(['model_reasoning_effort'])
      // An agent run passes no key the list names for a background run, and a
      // tab without an effort or a named permissions choice none either.
      expect(judge(back(version, AGENT), ''), version).toEqual([])
      expect(judge(tab(version, TAB_PLAIN), LAUNCH_END), version).toEqual([])
    }
    expect(namesOf(judge(back('0.179.0', REVIEW), AGENTS))).toEqual(['agents.enabled'])
  })

  it('the list is per run: a tab entry allows nothing in a background run, and the reverse', () => {
    expect(namesOf(judge(back('0.179.0', REVIEW), `${AGENTS}\n${notice('model_reasoning_effort')}`))).toEqual(['agents.enabled', 'model_reasoning_effort'])
    const tabWithAgents = [...TAB, '-c', 'agents.enabled=false']
    expect(namesOf(judge(tab('0.179.0', tabWithAgents), `${notice('model_reasoning_effort, approvals_reviewer')}\n${AGENTS}`))).toEqual(['agents.enabled'])
  })

  it('prove-red: with the list empty the 0.179.0 warning is a problem, and an entry nothing says is one too', () => {
    expect(namesOf(judge(tab('0.179.0', TAB_EFFORT), notice('model_reasoning_effort'), []))).toEqual(['model_reasoning_effort'])
    const never: AllowedAppWarning[] = [{ name: 'model_reasoning_effort', run: 'tab', from: '0.153.4', reason: 'made up for the control', issue: 845 }]
    expect(namesOf(judge(tab('0.155.1', TAB_EFFORT), LAUNCH_END, never))).toEqual(['model_reasoning_effort'])
  })

  it('every entry of the list names its run, its first version, its reason and its issue', () => {
    expect(ALLOWED_APP_WARNINGS.map((a) => `${a.run} ${a.name} ${a.from}`)).toEqual([
      'tab model_reasoning_effort 0.179.0', 'tab approvals_reviewer 0.179.0',
    ])
    for (const a of ALLOWED_APP_WARNINGS) {
      expect(a.reason.length).toBeGreaterThan(20)
      expect(a.issue).toBe(845)
    }
  })
})

// Codex runs git of its own on the terminal it draws on: a git that asks for a
// sign-in writes its question over the composer. So every environment the
// suites hand a Codex tells git not to ask. Read from the suites' text, as
// they start the real CLI and run on CI alone.
describe('every Codex the four suites of the Codex CLI jobs start on a terminal or through the app\'s runner is told git may not ask', () => {
  const suite = (name: string): string => readFileSync(join(__dirname, name), 'utf8').split('\r\n').join('\n')
  const real = suite('codex-real-cli-conformance.test.ts')
  const rights = suite('codex-rights-conformance.ts')
  const press = suite('codex-right-press.test.ts')
  const kept = suite('codex-npm-kept.test.ts')

  it('the value is the one the app\'s own background runs give git', () => {
    expect(NO_GIT_ASK).toEqual({ GIT_TERMINAL_PROMPT: '0' })
  })

  it('every environment built for a start on a terminal carries it', () => {
    // A start's environment is the one that names the home folders first.
    for (const [name, text, starts] of [['real', real, 4], ['rights', rights, 1], ['right press', press, 1], ['npm kept', kept, 1]] as const) {
      const built = [...text.matchAll(/Object\.assign\(env, \{\s*HOME:[^}]*\}\)/g)].map((m) => m[0])
      expect(built.length, name).toBe(starts)
      for (const block of built) expect(block, `${name}: ${block.slice(0, 100)}`).toContain('...NO_GIT_ASK')
    }
  })

  it('every run through the app\'s runner carries it', () => {
    // One place builds the app's environment for a run: the suite's own helper.
    expect(real).toContain('const cliEnv = (home: string): Record<string, string> => ({ ...codexCliEnv(process.env, home, process.platform), ...NO_GIT_ASK })')
    expect(real.split('codexCliEnv(process.env').length - 1).toBe(1)
    expect(rights).not.toContain('codexCliEnv(')
    // The discovery builds its own environment; the suite adds to it.
    expect(real).toContain('run: (cmd, env) => runCodexCli(cmd, { env: { ...env, ...NO_GIT_ASK }, timeoutMs: RUN_MS }),')
  })
})

// The rights cases answer a folder question with its digit, then an Enter where it still stands. Nothing may be written to a Codex that is
// ending: the question can still be drawn while it goes.
describe('the Enter after the No to a folder question', () => {
  const writesFor = async (screen: string, endsWhileRead: boolean): Promise<number> => {
    let exit: number | null = null
    let writes = 0
    await enterIfStillAsked(async () => { if (endsWhileRead) exit = 0; return screen }, () => exit, /Do you trust/, () => { writes++ })
    return writes
  }

  it('is written where the Codex runs and the question still stands', async () => {
    expect(await writesFor('Do you trust this folder?', false)).toBe(1)
  })

  it('is not written to a Codex that ended while its screen was read, the question still drawn', async () => {
    expect(await writesFor('Do you trust this folder?', true)).toBe(0)
  })

  it('is not written where the question is gone, and the rights suite uses it', async () => {
    expect(await writesFor('> ', false)).toBe(0)
    expect(readFileSync(join(__dirname, 'codex-rights-conformance.ts'), 'utf8')).toContain('await enterIfStillAsked(')
  })
})
