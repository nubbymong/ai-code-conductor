/**
 * The install check's start of the app (scripts/ci/windows-install-check.mjs checkAppStarts): it judges what THIS start
 * wrote to app.log, never what an earlier start left there, and the app must still run ten seconds after its own boot
 * line. A clock and an app of the test's own; the log files are real files in a folder of the test's own.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { APP_UP_MS, FORMER_NAME, bootLine, checkAppStarts, countsLineOf } from '../../../scripts/ci/windows-install-check.mjs'

const VERSION = '2.1.3-beta.44'
const WANT = bootLine(VERSION, 'x64', FORMER_NAME)
const counts = (machines: number): string => `[upgrade] old configs: machines ${machines}, configs 1, left-running 0, left elsewhere 0, skipped entries 0, switch never saved; page due`
const line = (at: string, text: string): string => `[2026-12-26T${at}Z] [INFO] ${text} | feature=app.run\n`
/** What an earlier start of the same build left in the log: the same boot line, and a counts line. */
const EARLIER = line('07:33:28.617', WANT) + line('07:33:30.000', counts(1))

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A data folder as an earlier start left it: its log and its database. */
function dataFolder(log = EARLIER): { data: string; appLog: string } {
  const data = mkdtempSync(join(tmpdir(), 'wic-start-'))
  made.push(data)
  mkdirSync(join(data, 'debug'))
  const appLog = join(data, 'debug', 'app.log')
  writeFileSync(appLog, log)
  writeFileSync(join(data, 'transcripts.db'), Buffer.from('SQLite format 3\0rest', 'latin1'))
  return { data, appLog }
}

type Step = { at: number; run: () => void }

/** An app and a clock of the test's own: each step runs once the clock reaches its time; `exit` ends the app. */
function fake(steps: (exit: (code: number) => void) => Step[]) {
  let clock = 0
  let exited: number | null = null
  let pending: Step[] = []
  const stopped: { pid: number; at: number }[] = []
  return {
    stopped,
    clock: () => clock,
    system: {
      start: () => {
        pending = steps((code) => { exited = code })
        return { pid: 4321, exited: () => exited }
      },
      stopTree: (pid: number) => { stopped.push({ pid, at: clock }) },
      processesUnder: () => [] as [number, string][],
      sleep: async (ms: number) => {
        clock += ms
        const due = pending.filter((s) => s.at <= clock)
        pending = pending.filter((s) => s.at > clock)
        for (const s of due) s.run()
      },
      now: () => clock,
    },
  }
}

const run = async (data: string, system: ReturnType<typeof fake>['system']) => {
  const said: string[] = []
  const seeded = { data, counts: null as string | null }
  const problems: string[] = await checkAppStarts('C:\\x', 'x64', VERSION, (l: string) => said.push(l), seeded, FORMER_NAME, system)
  return { problems, seeded, said }
}

describe('the install check: only what this start wrote counts', () => {
  it('an old boot line and an old counts line in the log do not count: an app that writes nothing fails the check', async () => {
    const { data } = dataFolder()
    const app = fake(() => [])
    const { problems, seeded, said } = await run(data, app.system)
    expect(problems.join('\n')).toContain(`the app did not write "${WANT}" to app.log`)
    expect(seeded.counts).toBeNull()
    expect(said.join('\n')).not.toContain('app.log says')
  })

  it('takes the boot line and the counts line this start added, not the ones before them', async () => {
    const { data, appLog } = dataFolder()
    const app = fake(() => [{ at: 4000, run: () => appendFileSync(appLog, line('07:34:54.448', WANT) + line('07:34:55.000', counts(9))) }])
    const { problems, seeded, said } = await run(data, app.system)
    expect(problems).toEqual([])
    expect(seeded.counts).toBe(countsLineOf(line('07:34:55.000', counts(9))))
    expect(said.find((l) => l.startsWith('app: app.log says:'))).toContain('07:34:54.448')
  })

  it('reads a log that rotated during the start: the lines that went into app.log.1 and the new app.log, and none of the older copies', async () => {
    const { data, appLog } = dataFolder()
    writeFileSync(`${appLog}.1`, line('07:00:00.000', WANT) + line('07:00:01.000', counts(7)))
    // The new app.log outgrows every file there was before, with the boot line at its start: only its first bytes, not
    // its length, tell it from them.
    const rest = Array.from({ length: 20 }, (_, i) => line(`07:34:57.${String(i).padStart(3, '0')}`, 'more of this start')).join('')
    const before = Math.max(statSync(appLog).size, statSync(`${appLog}.1`).size)
    const app = fake(() => [{
      at: 4000,
      run: () => {
        appendFileSync(appLog, line('07:34:55.000', counts(9)))
        renameSync(`${appLog}.1`, `${appLog}.2`)
        renameSync(appLog, `${appLog}.1`)
        writeFileSync(appLog, line('07:34:56.000', WANT) + rest)
      },
    }])
    const { problems, seeded, said } = await run(data, app.system)
    expect(problems).toEqual([])
    expect(seeded.counts).toBe(countsLineOf(line('07:34:55.000', counts(9))))
    expect(said.find((l) => l.startsWith('app: app.log says:'))).toContain('07:34:56.000')
    expect(existsSync(`${appLog}.2`)).toBe(true)
    expect(statSync(appLog).size).toBeGreaterThan(before + line('07:34:55.000', counts(9)).length)
  })

  it('fails an app that ends within ten seconds of its own boot line', async () => {
    const { data, appLog } = dataFolder('')
    const app = fake((exit) => [
      { at: 2000, run: () => appendFileSync(appLog, line('07:34:54.448', WANT) + line('07:34:55.000', counts(9))) },
      { at: 8000, run: () => exit(3) },
    ])
    const { problems } = await run(data, app.system)
    expect(problems.join('\n')).toMatch(/exited 3 .*after its boot line/)
  })

  it('waits the ten seconds out before it stops an app that is still up', async () => {
    const { data, appLog } = dataFolder('')
    const app = fake(() => [{ at: 2000, run: () => appendFileSync(appLog, line('07:34:54.448', WANT) + line('07:34:55.000', counts(9))) }])
    const { problems } = await run(data, app.system)
    expect(problems).toEqual([])
    expect(APP_UP_MS).toBe(10_000)
    expect(app.stopped).toHaveLength(1)
    expect(app.stopped[0].at).toBeGreaterThanOrEqual(2000 + APP_UP_MS)
  })
})
