/**
 * The readings and judges of the macOS and Linux update check, on the shapes a
 * run can give them: each judge must fault a reading that was not taken, and
 * each parser must give what the check then compares. Then the workflow's
 * input check, release picker and the checks of a release.yml run and its
 * package. The spec itself runs on a GitHub runner only.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import yaml from 'js-yaml'
import { describe, it, expect } from 'vitest'
import * as P from '../../e2e/helpers/running-app-posix'
import * as J from '../../e2e/helpers/update-unix-judges'

const { asked, choose, ranToTheEnd, buildProblem, buildPackage } = require('../../../scripts/ci/update-target-unix.cjs') as {
  asked: (from?: string, channel?: string, buildRun?: string) => { from: string[]; channel: string; buildRun?: string }
  choose: (releases: unknown[], from: string, platform: string, channel: string) => { expect: string; asset: string; old: string }
  ranToTheEnd: (readings: string) => void
  buildProblem: (number: string, run: unknown, listed: unknown, repo: string) => string | null
  buildPackage: (dir: string, platform: string) => { expect: string; asset: string }
}

const proc = (pid: number, ppid: number, name: string, cmd = name, cwd = '') => ({ pid, ppid, name, exe: name, cmd, cwd, started: String(pid).padStart(20, '0') })

describe('the process readings', () => {
  it('reads a /proc stat line whose name holds spaces and brackets', () => {
    const rest = ['S', '7', ...Array(17).fill('0'), '12345', '0'].join(' ')
    expect(P.parseProcStat(`42 (a (b) c) ${rest}`)).toEqual({ pid: 42, ppid: 7, comm: 'a (b) c', started: '00000000000000012345' })
    expect(P.parseProcStat('nothing')).toBeNull()
  })

  it('says whether SIGUSR1 is handled, from the status mask', () => {
    expect(P.catchesSigUsr1('Name:\tx\nSigCgt:\t0000000000000200\n')).toBe(true)
    expect(P.catchesSigUsr1('SigCgt:\t0000000180004002\n')).toBe(false)
    expect(P.catchesSigUsr1('')).toBe(false)
  })

  it('reads the ps and lsof lines of a Mac, paths with spaces kept', () => {
    const line = P.parsePsLine('  501   1 Thu Jan  1 10:00:00 2026 /Applications/AI Dev Conductor.app/Contents/MacOS/AI Code Conductor')
    expect(line).toMatchObject({ pid: 501, ppid: 1, cmd: '/Applications/AI Dev Conductor.app/Contents/MacOS/AI Code Conductor' })
    expect(line!.started).toMatch(/^2026-01-01T/)
    expect(P.parsePsLine('PID PPID')).toBeNull()
    expect(P.parsePsComm('  501 /a b/c\n').get(501)).toBe('/a b/c')
    expect(P.parseLsofCwd('p501\nfcwd\nn/tmp/a b\np502\nfcwd\nn/x\n')).toEqual(new Map([[501, '/tmp/a b'], [502, '/x']]))
  })

  it('counts one program for a session, whatever runs above and under it', () => {
    const all = [proc(1, 0, 'bash', 'bash -l', '/w/a'), proc(2, 1, 'node', 'node /p/bin/codex', '/w/a'), proc(3, 2, 'codex', '/p/vendor/codex', '/w/a'), proc(4, 3, 'codex', 'codex --helper', '/w')]
    const tab = P.tabProcesses(all, '/w/a', [])
    expect(tab.map((p) => p.pid).sort()).toEqual([1, 2, 3, 4])
    expect(P.topPrograms(all, tab, 'codex').map((p) => p.pid)).toEqual([3])
    expect(P.tabProcesses(all, '/w/b', [])).toEqual([])
    expect(P.tabProcesses(all, '/w/b', [2]).map((p) => p.pid).sort()).toEqual([2, 3, 4])
  })

  it('takes the app process that is no Electron child, script run or crash handler', () => {
    const all = [proc(10, 1, 'app', '/m/app'), proc(11, 10, 'app', '/m/app --type=zygote'), proc(12, 10, 'app', '/m/app /m/x.js'), proc(13, 1, 'chrome_crashpad_handler', '/m/chrome_crashpad_handler'), proc(14, 10, 'app', '/m/app')]
    expect(P.appMains(all, () => true).map((p) => p.pid)).toEqual([10])
  })
})

describe('the judges', () => {
  const seen = { pid: 5, started: 's5', name: 'codex' }

  it('faults a process left over, and a tab nothing was read for', () => {
    expect(J.leftoverFaults([{ label: 'A', processes: [seen] }], [])).toEqual([])
    expect(J.leftoverFaults([{ label: 'A', processes: [seen] }], [{ pid: 5, started: 'another' }])).toEqual([])
    expect(J.leftoverFaults([{ label: 'A', processes: [seen] }], [seen])).toHaveLength(1)
    expect(J.leftoverFaults([{ label: 'A', processes: [] }], [])[0]).toContain('not proven')
  })

  it('faults a tab with no program, or two', () => {
    expect(J.runningFaults([{ label: 'A', programs: 1 }])).toEqual([])
    expect(J.runningFaults([{ label: 'A', programs: 0 }, { label: 'B', programs: 2 }])).toHaveLength(2)
  })

  it('faults a second conversation, a lost one, and a reading not taken', () => {
    const kept = { id: 'a', said: ['first', 'later'] }
    expect(J.sameConversationFaults('A', ['a'], [kept], 'first')).toEqual([])
    expect(J.sameConversationFaults('A', ['a'], [kept, { id: 'b', said: [] }], 'first')).toHaveLength(1)
    expect(J.sameConversationFaults('A', ['a'], [{ id: 'b', said: ['first'] }], 'first')).toHaveLength(2)
    expect(J.sameConversationFaults('A', ['a'], [{ id: 'a', said: ['later'] }], 'first')).toHaveLength(1)
    expect(J.sameConversationFaults('A', [], [kept], 'first')[0]).toContain('not proven')
  })

  it('faults a program started on another tab\'s conversation', () => {
    const tabs = [{ label: 'A', own: ['id-a'], commands: ['claude --resume id-b'] }, { label: 'B', own: ['id-b'], commands: ['codex resume id-b'] }]
    expect(J.otherConversationFaults(tabs)).toEqual(['update: the program of A was started on the conversation of B'])
  })

  it('reads the count of the older close dialog', () => {
    expect(J.sessionCountFaults('You have 4 active sessions.', 4)).toEqual([])
    expect(J.sessionCountFaults('You have 1 active session.', 4)).toHaveLength(1)
    expect(J.sessionCountFaults('', 4)[0]).toContain('not proven')
  })

  it('picks the error, warning and crash lines of app.log', () => {
    const log = '[t] [INFO] fine\n[t] [WARN] slow\n[t] [ERROR] a thing\n[t] [ERROR] Uncaught exception: x\n[t] [ERROR] Uncaught exception (suppressed): y\n'
    expect(J.logTroubles(log).errors).toHaveLength(3)
    expect(J.logTroubles(log).warnings).toEqual(['[t] [WARN] slow'])
    expect(J.logTroubles(log).crashes).toEqual(['[t] [ERROR] Uncaught exception: x'])
  })

  it('faults every error line after the click, and a log that does not reach past it', () => {
    const at = (second: number, level: string, text: string) => `[2026-01-01T10:00:${String(second).padStart(2, '0')}.000Z] [${level}] ${text}`
    const click = '2026-01-01T10:00:10.000Z'
    const long = 'after ' + 'x'.repeat(400)
    const log = [at(5, 'ERROR', 'before the click'), at(11, 'INFO', 'fine'), at(12, 'ERROR', long), '    at [ERROR] a stack line', at(13, 'ERROR', 'Uncaught exception: y')].join('\n')
    const why = J.errorLineFaults(log, click)
    expect(why).toHaveLength(2)
    expect(why[0]).toBe(`log: ${at(12, 'ERROR', long).slice(0, 200)}`)
    expect(why[1]).toContain('Uncaught exception: y')
    expect(J.errorLineFaults(log, click, [{ line: /Uncaught exception: y/, why: 'a made-up allowance' }])).toHaveLength(1)
    expect(J.errorLineFaults(at(11, 'INFO', 'fine'), click)).toEqual([])
    expect(J.errorLineFaults(at(5, 'ERROR', 'before the click'), click)[0]).toContain('not proven')
    expect(J.errorLineFaults(log, '')[0]).toContain('not proven')
    expect(J.ALLOWED_ERRORS).toEqual([])
    const many = Array.from({ length: 50 }, () => at(20, 'ERROR', 'again')).join('\n')
    expect(J.errorLineFaults(many, click)).toHaveLength(41)
    expect(J.errorLineFaults(many, click)[40]).toContain('10 more error lines')
  })

  it('faults a window process that ended or changed, and one not read', () => {
    const fine = { pid: 7, gone: [] }
    expect(J.windowProcessFaults(7, fine)).toEqual([])
    expect(J.windowProcessFaults(7, { pid: 7, gone: [{ reason: 'crashed', exitCode: 5, main: false }] })).toEqual(['window: a window process of the new version ended (crashed, exit 5)'])
    expect(J.windowProcessFaults(7, { pid: 0, gone: [{ reason: 'killed', exitCode: 9, main: true }] })).toHaveLength(2)
    expect(J.windowProcessFaults(7, { pid: 8, gone: [] })[0]).toContain('in process 7')
    expect(J.windowProcessFaults(0, fine)[0]).toContain('not proven')
    expect(J.windowProcessFaults(7, null)[0]).toContain('not proven')
    expect(J.windowProcessFaults(7, { pid: 7, gone: null })[0]).toContain('not proven')
  })

  it('faults an untouched tab whose card does not say idle, and a card not read', () => {
    expect(J.idleCardFaults('A', { state: 'idle' }, 150)).toEqual([])
    expect(J.idleCardFaults('A', { state: 'working' }, 150)[0]).toContain('says working 150 s')
    expect(J.idleCardFaults('A', { state: null }, 150)).toHaveLength(1)
    expect(J.idleCardFaults('A', null, 150)[0]).toContain('not proven')
  })

  it('faults a turn at work that was read on a hidden tab, not read, or without a row that says Working', () => {
    expect(J.workReadFaults('A', true, ['', 'Working (2s)'])).toEqual([])
    expect(J.workReadFaults('A', true, [String.fromCharCode(0x25e6) + ' Working (1m 05s)'])).toEqual([])
    expect(J.workReadFaults('A', false, ['Working (0s)'])[0]).toContain('not proven')
    expect(J.workReadFaults('A', true, ['', '  '])[0]).toContain('not proven')
    expect(J.workReadFaults('A', true, ['> say Working', 'Conversation interrupted'])).toEqual(['update: the screen of A has no row that says Working while its turn is still held'])
  })

  it('faults an offer that did not come by itself from 2.2.0 on, unless GitHub limit was met', () => {
    const quiet = '[t] [INFO] [github-update] Public API returned 403 (not rate-limited)'
    for (const from of ['2.2.0-rc.1', '2.2.0', '2.10.0', '3.0.0']) expect(J.offerFaults(from, false, quiet), from).toHaveLength(1)
    expect(J.offerFaults('2.2.0-rc.1', true, quiet)).toEqual([])
    expect(J.offerFaults('2.1.2', false, quiet)).toEqual([])
    expect(J.offerFaults('2.1.9', false, quiet)).toEqual([])
    expect(J.offerFaults('2.2.0', false, '[t] [INFO] [update] The update check could not ask GitHub (rate-limited: the hourly limit resets at x)')).toEqual([])
    expect(J.offerFaults('2.2.0', false, '[t] [INFO] [update] The update check could not ask GitHub (rate-limited)')).toEqual([])
  })

  it('is given app.log as it stood before the check pressed Check now', () => {
    const spec = readFileSync(resolve(__dirname, '../../e2e/update-mac-linux.spec.ts'), 'utf8')
    const taken = spec.indexOf('const logBeforeCheckNow = appLog(DATA)')
    const pressed = spec.indexOf("click(old, 'button', 'Check now')")
    expect(taken).toBeGreaterThan(spec.indexOf("until('the update the app offers by itself'"))
    expect(pressed).toBeGreaterThan(taken)
    expect(spec.match(/offerFaults\(FROM[^)]*\)/g)).toEqual(['offerFaults(FROM, byItself, logBeforeCheckNow)'])
  })

  it('faults a service of the new version that crashed between its boot line and the quit', () => {
    const at = (second: number, text: string) => `[2026-01-01T10:00:${String(second).padStart(2, '0')}.000Z] [INFO] ${text}`
    const crash = (second: number) => at(second, '[services] hooks: listening -> crashed | feature=services.state')
    const boot = at(10, '[boot] AI Dev Conductor 2.2.0 running as linux-x64 | feature=app.run')
    const quit = '2026-01-01T10:00:30.000Z'
    expect(J.serviceCrashFaults([boot, at(11, '[services] hooks: starting -> listening'), at(12, '[open] closed 1 dangling run(s) as crashed')].join('\n'), '2.2.0', quit)).toEqual([])
    expect(J.serviceCrashFaults([boot, crash(20)].join('\n'), '2.2.0', quit)).toEqual([`service: ${crash(20)}`])
    // The old version's, before the new one's boot line, and one the quit itself brings are not the new version's at work.
    expect(J.serviceCrashFaults([crash(5), boot, crash(40)].join('\n'), '2.2.0', quit)).toEqual([])
    expect(J.serviceCrashFaults([at(10, '[boot] AI Dev Conductor 2.2.0-rc.1 running as linux-x64'), crash(20)].join('\n'), '2.2.0', quit)[0]).toContain('not proven')
    expect(J.serviceCrashFaults(boot, '2.2.0', '')[0]).toContain('not proven')
  })

  describe('the one known fault: the claude of the Claude tab left stopped by 2.1.2 on Linux', () => {
    const one = { tab: 'Claude rest', pid: 9, started: 's9', name: 'claude', ppid: 1, state: 'T' }
    const shape = (from = '2.1.2', platform = 'linux', left = [one]) => J.knownLeftProcess(from, platform, 'Claude rest', left)
    const now = { pid: 9, started: 's9', name: 'claude', ppid: 1, state: 'T' }
    const beside = { pid: 30, started: 's30' }
    const later = (over: Partial<J.KnownLater> = {}): J.KnownLater => ({ halfMinute: now, newVersion: { process: now, programs: [now, beside] }, afterQuit: now, ...over })

    it('is that shape and no other', () => {
      expect(shape()).toEqual(one)
      expect(shape('2.1.1'), 'another old version').toBeNull()
      expect(shape('2.2.0-rc.1'), 'another old version').toBeNull()
      expect(shape('2.1.2', 'darwin'), 'macOS').toBeNull()
      expect(shape('2.1.2', 'linux', []), 'nothing left').toBeNull()
      expect(shape('2.1.2', 'linux', [one, { ...one, pid: 10 }]), 'a second process').toBeNull()
      expect(shape('2.1.2', 'linux', [{ ...one, tab: 'Codex rest' }]), 'another tab').toBeNull()
      expect(shape('2.1.2', 'linux', [{ ...one, name: 'node' }]), 'not claude').toBeNull()
      expect(shape('2.1.2', 'linux', [{ ...one, state: 'S' }]), 'another state').toBeNull()
      expect(shape('2.1.2', 'linux', [{ ...one, ppid: 8 }]), 'another parent').toBeNull()
    })

    it('has to be found as it was at each later reading', () => {
      expect(J.stillKnown(one, later())).toBe(true)
      for (const [why, other] of [
        ['gone', null], ['another process', { ...now, pid: 11 }], ['started at another time', { ...now, started: 'x' }],
        ['another program', { ...now, name: 'node' }], ['another state', { ...now, state: 'R' }], ['another parent', { ...now, ppid: 2 }],
      ] as const) {
        expect(J.stillKnown(one, later({ halfMinute: other })), `half a minute later: ${why}`).toBe(false)
        expect(J.stillKnown(one, later({ newVersion: { process: other, programs: [now, beside] } })), `in the new version: ${why}`).toBe(false)
        expect(J.stillKnown(one, later({ afterQuit: other })), `after the quit: ${why}`).toBe(false)
      }
      expect(J.stillKnown(one, later({ newVersion: null }))).toBe(false)
    })

    it('is one of exactly two programs of its tab in the new version', () => {
      for (const programs of [[now], [beside, { pid: 31, started: 's31' }], [now, beside, { pid: 31, started: 's31' }], [{ pid: 9, started: 'x' }, beside], [{ pid: 12, started: 's9' }, beside]]) {
        expect(J.stillKnown(one, later({ newVersion: { process: now, programs } })), JSON.stringify(programs)).toBe(false)
      }
      expect(J.isOneOfTwo([now, beside], one)).toBe(true)
      expect(J.isOneOfTwo([now], one)).toBe(false)
    })

    it('is written as one KNOWN line that holds what it stands for', () => {
      const line = J.knownLine(one, ['first fault', 'second fault'])
      expect(line.startsWith('KNOWN ')).toBe(true)
      expect(line).toContain('pid 9')
      expect(line).toContain('first fault | second fault')
      expect(line).not.toContain('\n')
    })
  })

  it('lets a job be green only where the readings hold the last one', () => {
    expect(() => ranToTheEnd(JSON.stringify({ leg: 'x', 'after-quit': { left: [] } }))).not.toThrow()
    expect(() => ranToTheEnd(JSON.stringify({ leg: 'x', quit: {} }))).toThrow('did not run to its end')
    expect(() => ranToTheEnd('')).toThrow('did not run')
    expect(() => ranToTheEnd('null')).toThrow('did not run')
  })
})

describe('what the run is asked for', () => {
  const release = (tag: string, names: string[] = [`AI-Dev-Conductor-${tag.slice(1)}-linux-x86_64.AppImage`], draft = false) => ({ tag_name: tag, draft, assets: names.map((name) => ({ name })) })

  it('takes the two of a push where nothing is given', () => {
    expect(asked(undefined, undefined)).toEqual({ from: ['2.2.0-rc.1', '2.1.2'], channel: 'beta' })
    expect(asked('', '')).toEqual({ from: ['2.2.0-rc.1', '2.1.2'], channel: 'beta' })
    expect(asked('2.2.0-rc.2, 2.2.0  2.1.3-beta.42', 'stable')).toEqual({ from: ['2.2.0-rc.2', '2.2.0', '2.1.3-beta.42'], channel: 'stable' })
  })

  it('has the same defaults as the workflow inputs, which reach the jobs through env only', () => {
    const file = readFileSync(resolve(__dirname, '../../../.github/workflows/update-mac-linux.yml'), 'utf8')
    const flow = yaml.load(file) as { on: { workflow_dispatch: { inputs: Record<string, { default: string; options?: string[] }> } }; jobs: Record<string, { steps: Array<{ run?: string }> }> }
    const inputs = flow.on.workflow_dispatch.inputs
    expect(asked(inputs.from.default, inputs.channel.default)).toEqual(asked())
    for (const channel of inputs.channel.options!) expect(asked('', channel).channel).toBe(channel)
    for (const job of Object.values(flow.jobs)) for (const step of job.steps) expect(step.run ?? '').not.toContain('${{')
  })

  it('lets two starts by hand with other inputs run side by side', () => {
    const { concurrency } = yaml.load(readFileSync(resolve(__dirname, '../../../.github/workflows/update-mac-linux.yml'), 'utf8')) as { concurrency: { group: string } }
    for (const part of ['github.ref', 'github.event_name', 'inputs.from', 'inputs.channel']) expect(concurrency.group).toContain(`\${{ ${part} }}`)
  })

  it('refuses anything that is not a plain list of versions and a channel', () => {
    for (const from of [' ', '2.1', 'v2.1.2', 'latest', '2.1.2;id', '2.1.2 $(id)', '2.1.2\nchannel=stable', '2.1.2-dev.1', '2.1.2 2.1.2', '1.0.0 1.0.1 1.0.2 1.0.3 1.0.4 1.0.5 1.0.6']) {
      expect(() => asked(from, 'beta'), JSON.stringify(from)).toThrow()
    }
    for (const channel of ['Beta', 'nightly', 'beta stable', 'stable\n']) expect(() => asked('2.1.2', channel), JSON.stringify(channel)).toThrow('not an update channel')
  })

  it('picks the newest release the channel is offered', () => {
    const all = [release('v2.1.2'), release('v2.2.0-rc.1'), release('v2.2.0'), release('v2.2.1-beta.1'), release('v2.3.0', undefined, true)]
    expect(choose(all, '2.1.2', 'linux', 'beta').expect).toBe('2.2.1-beta.1')
    expect(choose(all, '2.1.2', 'linux', 'stable')).toEqual({ expect: '2.2.0', asset: 'AI-Dev-Conductor-2.2.0-linux-x86_64.AppImage', old: 'AI-Dev-Conductor-2.1.2-linux-x86_64.AppImage' })
    expect(() => choose(all, '2.2.0', 'linux', 'stable')).toThrow('on the stable channel is newer than 2.2.0')
    expect(() => choose(all, '2.1.2', 'linux', '')).toThrow('not an update channel')
  })

  it('says so where a release has no file for the system', () => {
    const all = [release('v2.0.0', []), release('v2.2.0')]
    expect(() => choose(all, '2.0.0', 'linux', 'beta')).toThrow('release v2.0.0 has no file for linux under a name this check knows')
    expect(() => choose(all, '2.2.0-rc.9', 'linux', 'beta')).toThrow('no published release v2.2.0-rc.9')
  })
})

describe('a new install of a build (build_run)', () => {
  const REPO = 'made-up/app'
  const RUN = '1234567890'
  const good = () => ({
    id: Number(RUN), repository: { full_name: REPO }, head_repository: { full_name: REPO },
    path: '.github/workflows/release.yml', event: 'workflow_dispatch', status: 'completed', conclusion: 'success',
  })
  const artifacts = (over: Array<{ name: string; expired: boolean }> = [{ name: 'macos-dmg', expired: false }, { name: 'linux-appimage', expired: false }, { name: 'windows-installer', expired: false }]) => ({ artifacts: over })

  it('takes only the number of a run', () => {
    expect(asked('', '', RUN)).toEqual({ from: ['2.2.0-rc.1', '2.1.2'], channel: 'beta', buildRun: RUN })
    expect(asked('', '', '')).toEqual({ from: ['2.2.0-rc.1', '2.1.2'], channel: 'beta' })
    for (const bad of [' ', 'latest', '12345', '0123456789', `${RUN} `, `${RUN};id`, `${RUN}\nfrom=x`, '1'.repeat(21), '-1234567', '1234567.0']) {
      expect(() => asked('', '', bad), JSON.stringify(bad)).toThrow('not the number of a run')
    }
  })

  it('takes a finished, green release.yml run of this repository on one of its own commits, and nothing else', () => {
    expect(buildProblem(RUN, good(), artifacts(), REPO)).toBeNull()
    for (const [why, over] of [
      ['another run\'s answer', { id: 1234567891 }],
      ['another repository', { repository: { full_name: 'other/app' } }],
      ['a commit of another repository', { head_repository: { full_name: 'other/app' } }],
      ['a commit of a repository that is gone', { head_repository: null }],
      ['another workflow', { path: '.github/workflows/ci.yml' }],
      ['not started by hand', { event: 'pull_request' }],
      ['still running', { status: 'in_progress', conclusion: null }],
      ['not green', { conclusion: 'failure' }],
    ] as const) {
      expect(buildProblem(RUN, { ...good(), ...over }, artifacts(), REPO), why).not.toBeNull()
    }
    expect(buildProblem(RUN, good(), artifacts(), ''), 'no repository named').not.toBeNull()
    expect(buildProblem(RUN, {}, artifacts(), REPO)).not.toBeNull()
    expect(buildProblem('x', good(), artifacts(), REPO)).toBe('not the number of a run')
    for (const [why, list] of [
      ['one package missing', [{ name: 'macos-dmg', expired: false }]],
      ['a package expired', [{ name: 'macos-dmg', expired: true }, { name: 'linux-appimage', expired: false }]],
      ['a package twice', [{ name: 'macos-dmg', expired: false }, { name: 'macos-dmg', expired: false }, { name: 'linux-appimage', expired: false }]],
    ] as const) {
      expect(buildProblem(RUN, good(), artifacts([...list]), REPO), why).toContain('artifacts named')
    }
    expect(buildProblem(RUN, good(), {}, REPO)).toContain('artifacts named')
  })

  it('takes the one package of the artifact, by the version and SHA-512 its update manifest gives', () => {
    const name = 'AI-Code-Conductor-9.9.9-rc.1-linux-x86_64.AppImage'
    const bytes = 'made-up package bytes'
    const sum = createHash('sha512').update(bytes).digest('base64')
    const manifest = (version = '9.9.9-rc.1', url = name, sha512 = sum) => `version: ${version}\nfiles:\n  - url: ${url}\n    sha512: ${sha512}\n    size: 1\npath: ${url}\nsha512: ${sha512}\n`
    const made = (files: Record<string, string>, run: (dir: string) => void): void => {
      const dir = mkdtempSync(join(tmpdir(), 'uml-build-'))
      try {
        for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text)
        run(dir)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
    made({ [name]: bytes, 'latest-linux.yml': manifest() }, (dir) => {
      expect(buildPackage(dir, 'linux')).toEqual({ expect: '9.9.9-rc.1', asset: name })
      expect(() => buildPackage(dir, 'darwin')).toThrow('holds 0 files for darwin')
    })
    made({ [name]: 'other bytes', 'latest-linux.yml': manifest() }, (dir) => expect(() => buildPackage(dir, 'linux')).toThrow('SHA-512'))
    made({ [name]: bytes, 'latest-linux.yml': manifest('9.9.9;id') }, (dir) => expect(() => buildPackage(dir, 'linux')).toThrow('names no version'))
    made({ [name]: bytes, 'latest-linux.yml': manifest('9.9.9-rc.1', 'another.AppImage') }, (dir) => expect(() => buildPackage(dir, 'linux')).toThrow('does not list'))
    made({ [name]: bytes, 'AI-Code-Conductor-9.9.8-linux-x86_64.AppImage': bytes, 'latest-linux.yml': manifest() }, (dir) => expect(() => buildPackage(dir, 'linux')).toThrow('holds 2 files'))
    made({ [name]: bytes }, (dir) => expect(() => buildPackage(dir, 'linux')).toThrow('latest-linux.yml'))
  })

  it('runs the new install only for a build run, checked before anything is taken from it, with actions read there alone', () => {
    const file = readFileSync(resolve(__dirname, '../../../.github/workflows/update-mac-linux.yml'), 'utf8')
    type Job = { if?: string; needs?: string; permissions?: Record<string, string>; steps: Array<{ name?: string; run?: string; env?: Record<string, string> }> }
    const flow = yaml.load(file) as { permissions: Record<string, string>; on: { workflow_dispatch: { inputs: Record<string, { default: string }> } }; jobs: Record<string, Job> }
    expect(flow.on.workflow_dispatch.inputs.build_run.default).toBe('')
    expect(flow.permissions).toEqual({ contents: 'read' })
    expect(flow.jobs.plan.permissions).toBeUndefined()
    expect(flow.jobs.update.permissions).toBeUndefined()
    expect(flow.jobs.update.if).toBe(`needs.plan.outputs.build_run == ''`)
    const installed = flow.jobs.installed
    expect(installed.if).toBe(`needs.plan.outputs.build_run != ''`)
    expect(installed.permissions).toEqual({ contents: 'read', actions: 'read' })
    const lines = installed.steps.map((s) => s.run ?? '').join('\n')
    const checked = lines.indexOf('update-target-unix.cjs build --run')
    const taken = lines.indexOf('gh run download')
    expect(checked).toBeGreaterThan(-1)
    expect(taken).toBeGreaterThan(checked)
    expect(lines.match(/gh run download[^\n]*/g)).toEqual(['gh run download "$BUILD_RUN" --repo "$REPO" --name "$artifact" --dir "$RUNNER_TEMP/build"'])
    // A step that fails stops the job: the check of the run stands in the same script as the download.
    expect(installed.steps.find((s) => s.run?.includes('gh run download'))!.run).toContain('update-target-unix.cjs build --run')
    for (const step of installed.steps) expect(step.run ?? '').not.toContain('${{')
  })
})
