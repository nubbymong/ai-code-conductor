/**
 * [host] What the README stage's launcher says when the recorded process is not
 * the app it started (scripts/readme-shots/stage/launch.js): what it recorded
 * and what it found, so a run's log says why; and that a look which failed is
 * never taken for an app that has gone. Nothing is started or ended.
 */
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const STAGE = join(__dirname, '../../../scripts/readme-shots/stage')
const req = createRequire(join(STAGE, 'launch.js'))
const { notOursLine, saysItIsOurs, stop, endTreeWin } = req('./launch.js') as {
  notOursLine: (rec: { pid: number; exe: string; startedAt: string }, ident: { command: string; startedAt: number } | null) => string
  saysItIsOurs: (rec: object, ask: (port: number) => Promise<unknown>) => Promise<boolean>
  stop: (ask?: (port: number) => Promise<unknown>, end?: (rec: object) => void) => Promise<void>
  endTreeWin: (rec: object, deps: { exec: () => void; wait: () => void; log: (line: string) => void }) => number
}
type Ident = { command: string; startedAt: number } | null | undefined
const { processIdentity, checkLaunchedApp, psLocale } = req('./stage-root.js') as {
  psLocale: (env: Record<string, string>) => Record<string, string>
  processIdentity: (pid: number, platform: string, exec?: (cmd: string, args: string[]) => string) => Ident
  checkLaunchedApp: (rec: object, deps: { platform: string; exec: () => string }) => void
}
const { nothingHas } = req('./stage-root.js') as { nothingHas: (pid: number) => boolean }
const stageRoot = req('./stage-root.js') as Record<'resolveStage' | 'ensureMarker' | 'readLaunchRecord' | 'processIdentity', (...given: unknown[]) => unknown>
const rec = { pid: 10072, exe: 'C:\\Programs\\app\\app.exe', startedAt: '2026-12-25T07:00:00.000Z' }

describe('the launcher’s line about a process that is not its app', () => {
  it('says what was recorded and what was found', () => {
    const line = notOursLine(rec, { command: 'C:\\Windows\\other.exe', startedAt: 1000 })
    for (const part of ['pid 10072 is not the app launch.js started', 'not touched', JSON.stringify(rec.exe), rec.startedAt, 'C:\\\\Windows\\\\other.exe', '"startedAt":1000']) expect(line).toContain(part)
  })

  it('says so where nothing has the pid', () => {
    expect(notOursLine(rec, null)).toContain('found null')
  })

  // The staging folders, the record and the look for the process are fakes.
  it('is what stop prints of such a pid', async () => {
    const said: unknown[] = []
    const fakes = [
      vi.spyOn(stageRoot, 'resolveStage').mockReturnValue({ ROOT: 'a-root' }),
      vi.spyOn(stageRoot, 'ensureMarker').mockReturnValue(undefined),
      vi.spyOn(stageRoot, 'readLaunchRecord').mockReturnValue(rec),
      vi.spyOn(stageRoot, 'processIdentity').mockReturnValue(null),
      vi.spyOn(console, 'log').mockImplementation((line: unknown) => { said.push(line) }),
    ]
    try {
      await stop()
    } finally {
      for (const fake of fakes) fake.mockRestore()
    }
    expect(said).toEqual([notOursLine(rec, null)])
  })
})

describe('a look for the process that failed', () => {
  const failed = (props: object) => () => { throw Object.assign(new Error('failed'), props) }
  const timedOut = failed({ code: 'ETIMEDOUT', status: null })

  it('is told apart from a process that has gone', () => {
    expect(processIdentity(4242, 'win32', timedOut)).toBeUndefined()
    expect(processIdentity(4242, 'win32', failed({ status: 1 })), 'the query ends with 1 for all but no such process').toBeUndefined()
    expect(processIdentity(4242, 'win32', () => '')).toBeNull()
    expect(processIdentity(4242, 'darwin', timedOut)).toBeUndefined()
    expect(processIdentity(4242, 'linux', failed({ status: 1 })), 'ps ends with 1 where there is none').toBeNull()
  })

  it('and so is an answer that cannot be read', () => {
    expect(processIdentity(4242, 'win32', () => 'C:\\x\\app.exe|')).toBeUndefined()
    expect(processIdentity(4242, 'win32', () => '|2026-01-02T10:00:00.0000000Z')).toBeUndefined()
    expect(processIdentity(4242, 'darwin', () => 'Fri  2 Jan 10:00:00 2026     /Applications/App')).toBeUndefined()
    expect(processIdentity(4242, 'darwin', () => '')).toBeNull()
  })

  it('on Windows the query itself exits with 1 for all but no such process', () => {
    let script = ''
    processIdentity(4242, 'win32', (_cmd, args) => { script = args.join(' '); return '' })
    expect(script).not.toMatch(/SilentlyContinue|-EA\b|ErrorActionPreference/i)
    // Else a path comes in the console's code page, and one with an accent is not the recorded one.
    expect(script).toContain('[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; try {')
    expect(script).toContain('try { $p = Get-Process -Id 4242 -ErrorAction Stop; if ($p.Path) {')
    expect(script, 'a process that does not say its program').toContain('} else { exit 1 } } catch {')
    expect(script).toContain("catch { if ($_.CategoryInfo.Category -ne 'ObjectNotFound') { exit 1 } }")
    // powershell -Command exits 1 after a caught error unless told otherwise.
    expect(script).toMatch(/\}; exit 0$/)
  })

  it('ps is asked for one form of the date, and for the letters of the computer\'s own character set', () => {
    expect(psLocale({ LANG: 'en_GB.UTF-8' })).toEqual({ LC_ALL: '', LC_CTYPE: 'en_GB.UTF-8', LC_TIME: 'C' })
    expect(psLocale({ LANG: 'C', LC_CTYPE: 'UTF-8' }).LC_CTYPE).toBe('UTF-8')
    expect(psLocale({ LANG: 'C', LC_CTYPE: 'C', LC_ALL: 'de_DE.UTF-8' })).toEqual({ LC_ALL: '', LC_CTYPE: 'de_DE.UTF-8', LC_TIME: 'C' })
    expect(readFileSync(join(STAGE, 'stage-root.js'), 'utf8')).toContain('env: { ...process.env, ...psLocale(process.env) }')
  })

  it('attaches to nothing', () => {
    expect(() => checkLaunchedApp(rec, { platform: 'win32', exec: timedOut as () => string })).toThrow(/could not be told/)
  })

  /** What stop does when the looks answer `idents` in turn. */
  const stopped = async (idents: Ident[]): Promise<{ said: unknown[]; looks: number; error: string }> => {
    const said: unknown[] = []
    let looks = 0
    let error = ''
    const fakes = [
      vi.spyOn(stageRoot, 'resolveStage').mockReturnValue({ ROOT: 'a-root' }),
      vi.spyOn(stageRoot, 'ensureMarker').mockReturnValue(undefined),
      vi.spyOn(stageRoot, 'readLaunchRecord').mockReturnValue(rec),
      vi.spyOn(stageRoot, 'processIdentity').mockImplementation(() => idents[looks++]),
      vi.spyOn(console, 'log').mockImplementation((line: unknown) => { said.push(line) }),
    ]
    try { await stop() } catch (e) { error = (e as Error).message } finally { for (const fake of fakes) fake.mockRestore() }
    return { said, looks, error }
  }

  it('is made again by stop, which then goes by the answer', async () => {
    expect(await stopped([undefined, null])).toEqual({ said: [notOursLine(rec, null)], looks: 2, error: '' })
  })

  it('fails stop after the third, so no app is left open in silence', async () => {
    expect(await stopped([undefined, undefined, undefined])).toEqual({ said: [], looks: 3, error: expect.stringContaining('could not be told whether pid 10072') })
  })

  it('counts as still running after taskkill failed', () => {
    const fake = vi.spyOn(stageRoot, 'processIdentity').mockReturnValue(undefined)
    try {
      expect(() => endTreeWin(rec, { exec: failed({ status: 128 }), wait: () => {}, log: () => {} })).toThrow(/still running/)
      fake.mockReturnValue(null)
      expect(endTreeWin(rec, { exec: failed({ status: 128 }), wait: () => {}, log: () => {} })).toBe(128)
    } finally { fake.mockRestore() }
  })
})

// A look starts a program for each answer; the app itself, and the system's own
// answer that nothing has a pid, need none.
describe('what stop needs no look for', () => {
  const RECORDED = { ...rec, inspectPort: 9229 }
  const says = (me: unknown) => async () => me

  it('the app says that it is the recorded one', async () => {
    const asked: number[] = []
    expect(await saysItIsOurs(RECORDED, async (port) => { asked.push(port); return { pid: rec.pid, exe: rec.exe } })).toBe(true)
    expect(asked).toEqual([9229])
  })

  it('another process on that port, no answer, or a record with no port is not its word', async () => {
    expect(await saysItIsOurs(RECORDED, says({ pid: 4, exe: rec.exe }))).toBe(false)
    expect(await saysItIsOurs(RECORDED, says({ pid: rec.pid, exe: 'C:\\Windows\\other.exe' }))).toBe(false)
    expect(await saysItIsOurs(RECORDED, says(undefined))).toBe(false)
    expect(await saysItIsOurs(RECORDED, async () => { throw new Error('refused') })).toBe(false)
    expect(await saysItIsOurs(rec, says({ pid: rec.pid, exe: rec.exe }))).toBe(false)
  })

  it('nor is an answer that never comes', async () => {
    vi.useFakeTimers()
    try {
      const word = saysItIsOurs(RECORDED, () => new Promise(() => {}))
      await vi.advanceTimersByTimeAsync(5000)
      expect(await word).toBe(false)
    } finally { vi.useRealTimers() }
  })

  it('stop leaves nothing that keeps the script open: the wait for an answer goes with the answer, and the script ends itself', async () => {
    vi.useFakeTimers()
    try {
      expect(await saysItIsOurs(RECORDED, says({ pid: rec.pid, exe: rec.exe }))).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
    } finally { vi.useRealTimers() }
    expect(readFileSync(join(STAGE, 'launch.js'), 'utf8')).toContain('stop().then(() => process.exit(0))')
  })

  it('start records the port the app is asked on', () => {
    expect(readFileSync(join(STAGE, 'launch.js'), 'utf8')).toMatch(/const rec = \{ pid: child\.pid,.*, inspectPort: plan\.inspectPort \}/)
  })

  it('the recorder goes by the task list while an app is in it, and looks at the single process only then', () => {
    expect(readFileSync(join(STAGE, '../../guide-walks/record.cjs'), 'utf8')).toContain('while (LAUNCH.appRunning() ||')
  })

  it('with its word stop ends it and makes no look; without it, it looks', async () => {
    const run = async (me: unknown, found: Ident = null) => {
      let looks = 0
      const ended: unknown[] = []
      const said: unknown[] = []
      const fakes = [
        vi.spyOn(stageRoot, 'resolveStage').mockReturnValue({ ROOT: 'a-root' }),
        vi.spyOn(stageRoot, 'ensureMarker').mockReturnValue(undefined),
        vi.spyOn(stageRoot, 'readLaunchRecord').mockReturnValue(RECORDED),
        vi.spyOn(stageRoot, 'processIdentity').mockImplementation(() => { looks++; return found }),
        vi.spyOn(console, 'log').mockImplementation((line: unknown) => { said.push(line) }),
      ]
      try { await stop(says(me), (r) => { ended.push(r) }) } finally { for (const fake of fakes) fake.mockRestore() }
      return { looks, ended, said }
    }
    expect(await run({ pid: rec.pid, exe: rec.exe })).toEqual({ looks: 0, ended: [RECORDED], said: ["ended the app's tree (pid 10072; known by its own word)"] })
    expect(await run({ pid: 4, exe: rec.exe })).toEqual({ looks: 1, ended: [], said: [notOursLine(RECORDED, null)] })
    if (process.platform !== 'win32') return // a Windows path is the recorded program on Windows only
    expect(await run(undefined, { command: rec.exe, startedAt: Date.parse(rec.startedAt) })).toEqual({ looks: 1, ended: [RECORDED], said: ["ended the app's tree (pid 10072; known by a look at the process)"] })
  })

  it('only the answer that there is no such process says that nothing has a pid', () => {
    const kill = vi.spyOn(process, 'kill')
    const answers = (code?: string) => { kill.mockImplementation(() => { if (code) throw Object.assign(new Error(code), { code }); return true }); return nothingHas(4242) }
    try { expect([answers('ESRCH'), answers('EPERM'), answers()]).toEqual([true, false, false]) } finally { kill.mockRestore() }
  })

  it('a pid that nothing has is told without a program', () => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => { throw Object.assign(new Error('none'), { code: 'ESRCH' }) })
    try {
      expect(processIdentity(4242, process.platform)).toBeNull()
      expect(kill.mock.calls).toEqual([[4242, 0]])
    } finally { kill.mockRestore() }
  })
})
