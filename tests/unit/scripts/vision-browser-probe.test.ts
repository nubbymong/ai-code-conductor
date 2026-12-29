import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import yaml from 'js-yaml'
import { evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'
import { buildBrowserLaunchArgs } from '../../../src/main/vision-manager'
// @ts-expect-error: a plain .mjs script, held here to recorded output
import * as probe from '../../../scripts/ci/vision-browser-probe.mjs'

/**
 * The Vision browser probe (2.1.3-beta.42, lane MACU42, PR 2): the job of ci.yml
 * and the script it runs (scripts/ci/vision-browser-probe.mjs). Like the other
 * probes it starts ONLY on a dispatch that names its input, is none of the
 * checks a pull request or the release gate waits for, only reads, and pins its
 * actions by commit. The script's parsers are held to recorded output (a macOS
 * `lsappinfo list`, a `ps`, a Windows process list) and its launch arguments to
 * the app's own (buildBrowserLaunchArgs), so the probe measures the browser the
 * app starts and not one of its own.
 *
 * Not checked here: what the runners read (the dispatch shows it).
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; if?: unknown; uses?: string; run?: string; shell?: string; with?: Record<string, unknown> }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; steps: Step[]; strategy?: { 'fail-fast'?: boolean; matrix: { os: string[] } }; permissions?: Record<string, string>; 'timeout-minutes'?: number }
type Input = { type?: string; default?: unknown; required?: boolean; description?: string }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: Record<string, Input> } }; jobs: Record<string, Job> }
const job = ci.jobs['vision-browser-probe']
const SCRIPT = 'scripts/ci/vision-browser-probe.mjs'

const pr = (action: string, label?: string): GhaContext => ({
  github: { event_name: 'pull_request', event: { action, ...(label ? { label: { name: label } } : {}), pull_request: { number: 12, labels: [{ name: 'ci-run' }] } } },
  inputs: {},
})
const push = (): GhaContext => ({ github: { event_name: 'push', event: {} }, inputs: {} })
const dispatch = (inputs: Record<string, unknown>): GhaContext => ({
  github: { event_name: 'workflow_dispatch', event: { inputs: Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, String(v)])) } },
  inputs,
})

describe('ci.yml: the Vision browser probe starts only on a dispatch that names vision_browser_probe', () => {
  it('the input is a boolean that is off by default', () => {
    expect(ci.on.workflow_dispatch.inputs.vision_browser_probe).toMatchObject({ type: 'boolean', required: false, default: false })
  })

  it('the job exists once, on the three systems, each leg run whatever another does', () => {
    expect(job, 'ci.yml has no `vision-browser-probe` job').toBeDefined()
    expect(job.strategy?.matrix.os).toEqual(['macos-latest', 'windows-2025', 'ubuntu-latest'])
    expect(job.strategy?.['fail-fast']).toBe(false)
    expect(job['runs-on']).toBe('${{ matrix.os }}')
    expect(typeof job['timeout-minutes']).toBe('number')
    expect(Object.entries(ci.jobs).filter(([, j]) => String(j.name ?? '').startsWith('Vision browser (probe')).map(([id]) => id)).toEqual(['vision-browser-probe'])
  })

  it('its name is not one of the checks the release gate or the rulesets count', () => {
    for (const os of job.strategy!.matrix.os) {
      const name = String(evalValue(job.name, { matrix: { os } }))
      expect(name).toBe(`Vision browser (probe, ${os})`)
      expect(TEST_JOB_RE.test(name), name).toBe(false)
      expect(['Test (windows-2025)', 'Test (macos-latest)']).not.toContain(name)
    }
  })

  it('never starts on a pull request, whatever the action, nor on a push, nor on a dispatch that names something else', () => {
    for (const action of ci.on.pull_request.types) expect(evalIf(job.if, pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
    expect(evalIf(job.if, push())).toBe(false)
    expect(evalIf(job.if, dispatch({}))).toBe(false)
    for (const [name, spec] of Object.entries(ci.on.workflow_dispatch.inputs)) {
      if (name === 'vision_browser_probe') continue
      expect(evalIf(job.if, dispatch({ [name]: spec.type === 'boolean' ? true : 'set' })), `a dispatch that sets ${name}`).toBe(false)
    }
  })

  it('starts on a dispatch that sets it, and on that alone', () => {
    expect(evalIf(job.if, dispatch({ vision_browser_probe: true }))).toBe(true)
    expect(evalIf(job.if, dispatch({ vision_browser_probe: false }))).toBe(false)
  })

  it('no other job reads the input, and the probe waits for none', () => {
    for (const [id, j] of Object.entries(ci.jobs)) {
      if (id === 'vision-browser-probe') continue
      expect(JSON.stringify(j), `${id} names vision_browser_probe`).not.toContain('vision_browser_probe')
    }
    expect(job.needs).toBeUndefined()
  })

  it('only reads the repository, pins every action by commit, and puts no expression in a shell line', () => {
    expect(job.permissions).toEqual({ contents: 'read' })
    const uses = job.steps.filter((s) => s.uses).map((s) => String(s.uses))
    expect(uses.length).toBeGreaterThanOrEqual(3)
    for (const u of uses) expect(u, u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
    for (const s of job.steps) if (s.run) expect(s.run, String(s.name)).not.toContain('${{')
  })

  it('runs the one script, and uploads its readings whatever happens', () => {
    const run = job.steps.filter((s) => s.run)
    expect(run).toHaveLength(1)
    expect(run[0].run).toBe(`node ${SCRIPT} "$RUNNER_TEMP/vision-probe"`)
    const up = job.steps.find((s) => String(s.uses).startsWith('actions/upload-artifact'))
    expect(up?.if).toBe('always()')
    expect(String(up?.with?.name)).toBe('vision-browser-probe-${{ matrix.os }}')
  })
})

describe('the probe script starts the browser the way the app does', () => {
  it('its launch arguments are the app\'s own, headless', () => {
    expect(probe.launchArgs('/tmp/vp/profile')).toEqual(buildBrowserLaunchArgs('/tmp/vp/profile', true))
    expect(probe.launchArgs('/tmp/vp/profile')).toContain('--remote-debugging-port=0')
  })

  it('names no host, address or account but the runner\'s own loopback', () => {
    const src = read(SCRIPT)
    expect(src.match(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g)?.every((a) => a === '127.0.0.1')).toBe(true)
    expect(src).not.toMatch(/https?:\/\/(?!127\.0\.0\.1)/)
  })
})

describe('the probe script reads what it reads, from recorded output', () => {
  const PS = [
    '  412     1  81234 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-port=9355 --remote-debugging-address=127.0.0.1 --user-data-dir=/var/folders/x/vprobe-1/vision-profile --headless=new',
    '  413   412  40100 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/140/Helpers/Google Chrome Helper (GPU).app/Contents/MacOS/Google Chrome Helper (GPU) --type=gpu-process --user-data-dir=/var/folders/x/vprobe-1/vision-profile',
    '  414   412  52000 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/140/Helpers/Google Chrome Helper (Renderer).app/Contents/MacOS/Google Chrome Helper (Renderer) --type=renderer --user-data-dir=/var/folders/x/vprobe-1/vision-profile',
    '  415     1   9000 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/140/Helpers/chrome_crashpad_handler --monitor-self --database=/var/folders/x/vprobe-1/vision-profile/Crashpad',
    '  500     1  91000 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=/var/folders/x/vprobe-1/user-profile --no-first-run',
    '  501   500  30000 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/140/Helpers/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper --type=utility --user-data-dir=/var/folders/x/vprobe-1/user-profile',
    '  777     1   1000 /usr/sbin/cfprefsd agent',
    'not a row',
  ].join('\n')

  it('parsePs reads a row of ps and skips what is not one', () => {
    const rows = probe.parsePs(PS)
    expect(rows).toHaveLength(7)
    expect(rows[0]).toMatchObject({ pid: 412, ppid: 1, rssKb: 81234 })
    expect(rows[0].command).toContain('--remote-debugging-port=9355')
  })

  it('treeOf takes the root, what it started, and what names its profile folder (a crash handler the system reparented), and nothing of the user\'s own', () => {
    const rows = probe.parsePs(PS)
    const mine = probe.treeOf(rows, 412, '/vision-profile')
    expect(mine.map((r: { pid: number }) => r.pid).sort()).toEqual([412, 413, 414, 415])
    expect(probe.costOf(mine)).toEqual({ processes: 4, megabytes: Math.round((81234 + 40100 + 52000 + 9000) / 1024) })
  })

  it('isMainBrowser is a main process only: not a helper, not the crash handler', () => {
    const rows = probe.parsePs(PS)
    expect(rows.filter((r: { command: string }) => probe.isMainBrowser(r.command)).map((r: { pid: number }) => r.pid)).toEqual([412, 500])
  })

  it('isOurs tells the app\'s browser from the user\'s by the profile folder it names', () => {
    const rows = probe.parsePs(PS)
    expect(probe.isOurs(rows[0].command, '/var/folders/x/vprobe-1/vision-profile')).toBe(true)
    expect(probe.isOurs(rows[0].command, '/var/folders/x/vprobe-2/vision-profile')).toBe(false)
    expect(probe.isOurs(rows[4].command, '/var/folders/x/vprobe-1/vision-profile')).toBe(false)
  })

  it('parseLsappinfo reads the name, pid and type of each app (Foreground is what the Dock shows)', () => {
    const text = [
      'Currently running applications: (3 apps)',
      ' 0) "loginwindow" ASN:0x0-0x1001:',
      '    bundleID="com.apple.loginwindow"',
      '    bundle path="/System/Library/CoreServices/loginwindow.app"',
      '    pid = 150 type="Foreground" flavor=3 Version="1.0" fileType="APPL" creator="lgnw" arch=arm64',
      ' 1) "Google Chrome" ASN:0x0-0x2002:',
      '    bundleID="com.google.Chrome"',
      '    pid = 412 type="UIElement" flavor=3 Version="140.0" fileType="APPL" creator="rimZ" arch=arm64',
      ' 2) "Google Chrome" ASN:0x0-0x3003:',
      '    pid = 500 type="Foreground" flavor=3',
    ].join('\n')
    expect(probe.parseLsappinfo(text)).toEqual([
      { name: 'loginwindow', pid: 150, type: 'Foreground' },
      { name: 'Google Chrome', pid: 412, type: 'UIElement' },
      { name: 'Google Chrome', pid: 500, type: 'Foreground' },
    ])
  })

  it('parseWin reads a process list as Windows prints it, one process as an object too', () => {
    const many = JSON.stringify([
      { ProcessId: 10, ParentProcessId: 4, WorkingSetSize: 10485760, CommandLine: 'chrome.exe --user-data-dir=C:\\t\\p' },
      { ProcessId: 11, ParentProcessId: 10, WorkingSetSize: 20971520, CommandLine: 'chrome.exe --type=renderer' },
      { ProcessId: 12, ParentProcessId: 4, WorkingSetSize: 1, CommandLine: null },
    ])
    const rows = probe.parseWin(many)
    expect(rows.map((r: { pid: number }) => r.pid)).toEqual([10, 11, 12])
    expect(rows[0].rssKb).toBe(10240)
    expect(rows[2].command).toBe('')
    expect(probe.parseWin(JSON.stringify({ ProcessId: 9, ParentProcessId: 1, WorkingSetSize: 2048, CommandLine: 'x' }))).toHaveLength(1)
    expect(probe.parseWin('')).toEqual([])
    expect(probe.parseWin('not json')).toEqual([])
  })

  it('tableOf says what could not be read in the cell, and draws a row for each start', () => {
    const t = probe.tableOf('macOS 25 arm64', [
      { label: 'direct', version: 'Chrome/140', bare: { processes: 9, megabytes: 410 }, withPage: { processes: 10, megabytes: 470 }, listed: 'Foreground', openA: 'started nothing new', quit: 'ours kept running and answering', leftAfterEnd: 0 },
      { label: 'edge', note: 'not installed on the runner' },
    ])
    expect(t).toContain('| direct | Chrome/140 | 9, 410 | 10, 470 | Foreground |')
    expect(t).toContain('| edge | - | - | - | - | - | - | - | not installed on the runner |')
    expect(probe.tableOf('Linux 6 x64', [{ label: 'direct', bare: { processes: 8, megabytes: 300 }, leftAfterEnd: 0 }])).not.toContain('open -a')
  })

  it('reads what the processes hold of their own: footprint (macOS), private working set (Windows), PSS (Linux)', () => {
    expect(probe.parseFootprint('Footprint: 25 MB (16384 bytes per page)')).toBe(25)
    expect(probe.parseFootprint('Footprint: 2048 KB')).toBe(2)
    expect(probe.parseFootprint('Footprint: 1.5 GB')).toBe(1536)
    expect(probe.parseFootprint('no such process')).toBeNull()
    const win = probe.parsePrivateWin(JSON.stringify([{ IDProcess: 4, WorkingSetPrivate: 1048576 }, { IDProcess: 8, WorkingSetPrivate: 2097152 }]))
    expect([...win.entries()]).toEqual([[4, 1048576], [8, 2097152]])
    expect(probe.parsePrivateWin(JSON.stringify({ IDProcess: 5, WorkingSetPrivate: 7 })).get(5)).toBe(7)
    expect(probe.parsePrivateWin('not json').size).toBe(0)
    expect(probe.parsePss('Rss:  100 kB\nPss:   60 kB\nPss_Anon: 5 kB\n')).toBe(60)
    expect(probe.parsePss('')).toBeNull()
  })

  it('the table draws the own-memory figure after the resident one, and says when it was not read', () => {
    const t = probe.tableOf('Linux 6 x64', [{ label: 'direct', bare: { processes: 8, megabytes: 300, privateMb: 120 }, withPage: { processes: 9, megabytes: 340, privateMb: null }, leftAfterEnd: 0 }])
    expect(t).toContain('| 8, 300, 120 | 9, 340, not read |')
  })
})
