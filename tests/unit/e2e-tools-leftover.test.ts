// The PowerShell an e2e app's session helper left running (tests/e2e/helpers/tools-leftover.ts, #981): known by the helper's own command, ended by its
// pid only when the helper that started it is gone, and only for the app that is being closed.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { survivors, type Running } from '../e2e/helpers/app-end'
import { endToolsLeftovers, HYPERV_READ, isHyperVRead } from '../e2e/helpers/tools-leftover'

const SINCE = 1_000_000
const SHELL = String.raw`"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"`
const READ = `${SHELL} -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop';${HYPERV_READ};if($s.Status -ne 'Running'){'stopped';exit 0}"`
const proc = (pid: number, ppid: number, name: string, args: string, at = SINCE + 5_000): Running => ({ pid, ppid, name, at, args })
const APP = 100
const SELF = 50
/** The list as the system gives it: this test process is in it. */
const listed = (rows: Running[]): Running[] => [proc(SELF, 1, 'node.exe', 'node.exe', SINCE - 90_000), ...rows]
const left = (rows: Running[], ended: number[] = []) => survivors(listed(rows), { appPid: APP, ended, since: SINCE, self: SELF })

function run(rows: Running[], opts: { ended?: number[]; fail?: string } = {}) {
  const said: string[] = []
  const asked: number[] = []
  const ended = endToolsLeftovers(left(rows, opts.ended), listed(rows), (l) => said.push(l), (pid) => {
    asked.push(pid)
    if (opts.fail) throw new Error(opts.fail)
  })
  return { ended, asked, said }
}

describe("the Hyper-V read an app's helper left", () => {
  it("is known by words that stand in the helper's own command", () => {
    const rust = readFileSync(resolve(__dirname, '../../helper/src/tools.rs'), 'utf8')
    const script = rust.slice(rust.indexOf('const HYPERV_SCRIPT'), rust.indexOf('const HYPERV_ARGS'))
    expect(script).toContain(HYPERV_READ)
  })

  it('is ended when the helper that started it is gone', () => {
    const r = run([proc(200, 199, 'powershell.exe', READ), proc(201, 200, 'conhost.exe', String.raw`\??\C:\Windows\system32\conhost.exe 0x4`)])
    expect(r.ended).toEqual([200])
    expect(r.said).toEqual(["[e2e] the app's helper left its Hyper-V read running (#980): ended pid 200"])
  })

  it('is ended when the tree kill named its helper', () => {
    expect(run([proc(200, 199, 'powershell.exe', READ)], { ended: [199] }).ended).toEqual([200])
  })

  it('is left alone under a helper that still runs, and when it started before this app', () => {
    expect(run([proc(199, 150, 'session-helper.exe', 'session-helper.exe tools'), proc(150, SELF, 'electron.exe', 'electron.exe .'), proc(200, 199, 'powershell.exe', READ)]).asked).toEqual([])
    expect(run([proc(200, 199, 'powershell.exe', READ, SINCE - 60_000)]).asked).toEqual([])
  })

  it("is left alone under another app's helper that runs: one open before this app, one started again meanwhile, one of a second test run", () => {
    const helper = (ppid: number, at: number) => [proc(301, ppid, 'session-helper.exe', 'session-helper.exe tools', at), proc(302, 301, 'powershell.exe', READ, at + 10)]
    expect(run([proc(300, 299, 'app.exe', 'app.exe', SINCE - 60_000), ...helper(300, SINCE + 4_000)]).asked).toEqual([])
    expect(run([proc(300, 299, 'app.exe', 'app.exe', SINCE + 1_000), ...helper(300, SINCE + 4_000)]).asked).toEqual([])
    expect(run([proc(290, 289, 'bash.exe', 'bash.exe', SINCE + 500), proc(300, 290, 'electron.exe', 'electron.exe .', SINCE + 1_000), ...helper(300, SINCE + 4_000)]).asked).toEqual([])
  })

  it("is ended when its helper's id has gone to a program that started after it", () => {
    const [read, later] = [proc(302, 301, 'powershell.exe', READ, SINCE + 4_000), proc(301, 1, 'notes.exe', 'notes.exe', SINCE + 8_000)]
    expect(run([read, later]).ended).toEqual([302])
  })

  it('is no other PowerShell, and no other program whose command line holds the words', () => {
    expect(run([proc(200, 199, 'powershell.exe', `${SHELL} -NoProfile -Command "Get-Service -Name vmms"`)]).asked).toEqual([])
    expect(isHyperVRead(proc(200, 199, 'cmd.exe', READ))).toBe(false)
    expect(isHyperVRead(proc(200, 199, 'pwsh.exe', READ))).toBe(false)
  })

  it('that cannot be ended is said, and nothing is thrown', () => {
    const r = run([proc(200, 199, 'powershell.exe', READ)], { fail: "no time was left of the list's limit" })
    expect(r.ended).toEqual([])
    expect(r.said).toEqual(["[e2e] the app's helper left its Hyper-V read running (#980), pid 200, and it could not be ended: no time was left of the list's limit"])
  })

  it('a close with nothing left says nothing', () => {
    expect(run([])).toEqual({ ended: [], asked: [], said: [] })
  })
})

describe('tests/e2e/helpers/electron-app.ts: the close ends it from the list it reads, on Windows, in one deadline with the vision browser', () => {
  const helper = readFileSync(resolve(__dirname, '../e2e/helpers/electron-app.ts'), 'utf8').replace(/\r\n/g, '\n')
  const close = helper.slice(helper.indexOf('export async function closeIsolatedApp'), helper.indexOf('function dirSizeBestEffort'))
  it('after the reading that names it, and before the data dir goes', () => {
    const order = ['await readAppEnd(', 'if (!came) {', 'const endTree = taskkillTree(listed.leftMs)', "process.platform === 'win32'", 'endToolsLeftovers(survivors(listed.rows, { appPid: pid, ended, since, self: process.pid }), listed.rows, ', 'fs.rmSync(a.dataDir'].map((s) => close.indexOf(s))
    expect(order.every((i) => i >= 0), String(order)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })
})
