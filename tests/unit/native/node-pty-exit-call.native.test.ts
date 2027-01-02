// HOST QUARANTINE: starts real terminals (node-pty, cmd.exe) and ends them. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * [CI] Windows: the order of node-pty's exit call and its exit event for a killed terminal, on both console hosts, on the real binary this checkout
 * installs, under Electron-as-Node (2.1.3-beta.40, lane QSTALL40, issue 808, round 3).
 *
 * The will-quit hold (sessions/process-gone.ts, killedEndsWait) waits until that call has run for each terminal the quit killed, which it reads as
 * node-pty's exit code (node-pty-exit-call.ts). tests/unit/main/node-pty-exit-call.test.ts reads from node-pty's files that the two are not tied; here real
 * terminals are killed as a quit kills them, the call and the event are noted as they come, and both times are printed for each kill.
 *
 * Judged, on each host: no code while the program runs; none just before the call, one right after it; an event with no code exactly when it came before the
 * call, so the code is the sign of the call in either order; and the call within the hold's bound in the middle run. One slow run of a busy machine is
 * printed and not judged by the bound, and which of the two comes first is a reading only: neither host promises it.
 *
 * It runs in the Windows native step (windows-2025 and windows-11-arm) and is skipped elsewhere: macOS and Linux have no agent to read.
 */
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { exitCallRan } from '../../../src/main/node-pty-exit-call'
import { KILLED_END_WAIT_MS } from '../../../src/main/sessions/process-gone'

const require = createRequire(import.meta.url)
const RUNS = 5
const later = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms) })
/** Waits until `is` holds, looking every 5 ms; false when it did not within `ms`. */
async function until(is: () => boolean, ms: number): Promise<boolean> {
  for (const end = performance.now() + ms; !is(); await later(5)) if (performance.now() > end) return false
  return true
}

/** The one method of node-pty's Windows agent its exit call goes through (windowsPtyAgent.js: looked up on the agent at each call). */
interface Agent { _$onProcessExit(code: number): void }
interface Heard { what: 'call' | 'event'; at: number; code: number | undefined; before: boolean | null; after: boolean | null }

describe.skipIf(process.platform !== 'win32')('node-pty\'s exit call and exit event of a killed terminal, on a real console host', () => {
  it.each([['Windows\' own', false], ['node-pty\'s bundled', true]] as const)('%s: the code is there from the call on, in whichever order the event comes, and within the hold\'s bound of the kill', async (host, bundled) => {
    const pty = require('node-pty') as typeof import('node-pty')
    const cmd = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')
    const runs: Array<{ killedAt: number; heard: Heard[] }> = []
    for (let i = 0; i < RUNS; i++) {
      // /k with nothing to do: the prompt stays until the kill, as an idle tab's shell does.
      const term = pty.spawn(cmd, ['/d', '/k', 'ver'], { name: 'xterm-256color', cols: 80, rows: 24, cwd: os.tmpdir(), env: process.env as Record<string, string>, useConpty: true, useConptyDll: bundled })
      const heard: Heard[] = []
      const agent = (term as unknown as { _agent: Agent })._agent
      const keep = agent._$onProcessExit
      agent._$onProcessExit = (code) => {
        const row: Heard = { what: 'call', at: performance.now(), code, before: exitCallRan(term), after: null }
        heard.push(row)
        keep.call(agent, code)
        row.after = exitCallRan(term)
      }
      term.onExit(({ exitCode }) => { const ran = exitCallRan(term); heard.push({ what: 'event', at: performance.now(), code: exitCode as number | undefined, before: ran, after: ran }) })
      let shown = false
      term.onData(() => { shown = true })
      expect(await until(() => shown, 10_000), 'the terminal showed its first output, which node-pty holds a kill for').toBe(true)
      await later(200)
      expect(exitCallRan(term), 'its program runs').toBe(false)
      const killedAt = performance.now()
      term.kill()
      expect(await until(() => heard.some((h) => h.what === 'call'), 8_000), 'the exit call came').toBe(true)
      await until(() => heard.some((h) => h.what === 'event'), 2_500)
      runs.push({ killedAt, heard })
    }
    const ms = (r: { killedAt: number; heard: Heard[] }, what: Heard['what']): number | null => { const h = r.heard.find((x) => x.what === what); return h ? Math.round(h.at - r.killedAt) : null }
    const said = runs.map((r) => `${r.heard.map((h) => `${h.what} ${Math.round(h.at - r.killedAt)} ms${h.code === undefined ? ' (no code)' : ''}`).join(', ')}${ms(r, 'event') === null ? ', no event in 2,500 ms' : ''}`)
    console.log(`[exit-call] ${process.arch}, ${host} console host, ${RUNS} kills, in the order they came: ${said.join('; ')}`)
    for (const { heard } of runs) {
      const calls = heard.filter((h) => h.what === 'call')
      expect(calls.map((h) => [h.before, h.after]), 'once, and the code is its doing').toEqual([[false, true]])
      for (const event of heard.filter((h) => h.what === 'event')) {
        const callCameFirst = heard.indexOf(calls[0]) < heard.indexOf(event)
        expect(event.code !== undefined, 'the event has the code exactly when the call came first').toBe(callCameFirst)
        expect(event.before).toBe(callCameFirst)
      }
    }
    const took = runs.map((r) => ms(r, 'call') as number).sort((a, b) => a - b)
    expect(took[Math.floor(RUNS / 2)], took.join(', ')).toBeLessThan(KILLED_END_WAIT_MS)
  }, 90_000)
})
