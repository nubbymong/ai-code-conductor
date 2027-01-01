// Beta.36 lane SNAPD1: the question the app asks at its start before it reads
// the user's PowerShell profile (profile-read-at-start.ts). The read has one
// consumer, a direct start of a native claude.exe, so where the Claude Code
// the start's walk found is an npm claude.cmd (or the switch "Start in
// PowerShell" is on) nothing is read at start, and where it is a native
// claude.exe, or none was found, the profile is read as before. The question
// waits for the start's look for Claude Code, reads the answer that look
// kept, and reads this process's environment as it is then. What is left to
// the text of index.ts: that main hands the question to the read.
// Mutations to prove this can fail: ask before the look is over; read a copy
// of the environment instead of process.env itself; ask the recent answer when
// it is not known (that starts a PowerShell question); ignore the switch; an
// npm install says yes; hand the read no question in index.ts; let the wait's
// bound say the look for each CLI's line (hand it no bound line, or the look's).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'

const h = vi.hoisted(() => ({
  order: [] as string[],
  settled: null as Promise<void> | null,
  known: false, recent: null as string | null,
  settings: {} as { startClaudeInPowerShell?: boolean } | undefined,
  envSeen: [] as Array<NodeJS.ProcessEnv>,
  settingsThrows: false,
  /** What the question handed the wait for the look: its bound and its bound line. */
  waitMs: null as number | undefined | null,
  onBound: null as ((waitMs: number) => void) | null,
  log: [] as string[],
}))
vi.mock('../../../src/main/providers/claude/start-lookup', () => ({
  claudeStartLookupSettled: (waitMs?: number, onBound?: (waitMs: number) => void) => {
    h.order.push('look settled asked')
    h.waitMs = waitMs
    h.onBound = onBound ?? null
    return h.settled ?? Promise.resolve()
  },
}))
vi.mock('../../../src/main/claude-cli-probe', () => ({
  claudeOnWindowsKnown: (env: NodeJS.ProcessEnv) => { h.order.push('known'); h.envSeen.push(env); return h.known },
  recentClaudeOnWindows: (env: NodeJS.ProcessEnv) => { h.order.push('recent'); h.envSeen.push(env); return h.recent },
}))
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (key: string) => {
    h.order.push(`config ${key}`)
    if (h.settingsThrows) throw new Error('the settings could not be read')
    return h.settings
  },
}))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (line: string) => { h.log.push(`info: ${line}`) },
  logWarn: (line: string) => { h.log.push(`warn: ${line}`) },
  logError: () => {},
}))

const { profileReadWantedAfterStartLookup, profileQuestionBoundLine } = await import('../../../src/main/profile-read-at-start')
// The app asks the session's own package what a start waits for: Claude Code's real one is registered.
;(await import('../../helpers/claude-start-members')).registerClaudeStartMembers()

const NPM = 'C:\\Users\\someone\\AppData\\Roaming\\npm\\claude.cmd'
const NATIVE = 'C:\\Users\\someone\\.local\\bin\\claude.exe'

beforeEach(() => {
  h.order = []
  h.settled = null
  h.known = false
  h.recent = null
  h.settings = {}
  h.envSeen = []
  h.settingsThrows = false
  h.waitMs = null
  h.onBound = null
  h.log = []
})

describe('whether the profile is read at the app\'s start', () => {
  it('an npm claude.cmd found by the start\'s look: no', async () => {
    h.known = true
    h.recent = NPM
    expect(await profileReadWantedAfterStartLookup()).toBe(false)
  })

  it('a native claude.exe found: yes', async () => {
    h.known = true
    h.recent = NATIVE
    expect(await profileReadWantedAfterStartLookup()).toBe(true)
  })

  it('the switch Start in PowerShell on: no, even for a native claude.exe', async () => {
    h.known = true
    h.recent = NATIVE
    h.settings = { startClaudeInPowerShell: true }
    expect(await profileReadWantedAfterStartLookup()).toBe(false)
  })

  it('no answer kept yet, or none found: yes, as before, and the recent answer is not asked for (it starts a PowerShell question of its own)', async () => {
    h.known = false
    h.recent = NPM
    expect(await profileReadWantedAfterStartLookup()).toBe(true)
    expect(h.order).not.toContain('recent')
  })

  it('a step that throws (the settings cannot be read): yes, as before, and the question never rejects', async () => {
    h.known = true
    h.recent = NPM
    h.settingsThrows = true
    expect(await profileReadWantedAfterStartLookup()).toBe(true)
  })

  it('no settings file yet: the switch is off, so an npm claude.cmd is no and a native claude.exe is yes', async () => {
    h.known = true
    h.settings = undefined
    h.recent = NPM
    expect(await profileReadWantedAfterStartLookup()).toBe(false)
    h.recent = NATIVE
    expect(await profileReadWantedAfterStartLookup()).toBe(true)
  })

  it('asked only once the start\'s look for Claude Code is over, and of this process\'s environment as it is then', async () => {
    let end!: () => void
    h.settled = new Promise<void>((r) => { end = r })
    h.known = true
    h.recent = NPM
    const original = process.env.PATH
    let answer: boolean | null = null
    const asked = profileReadWantedAfterStartLookup().then((v) => { answer = v })
    await Promise.resolve()
    await Promise.resolve()
    // Nothing is read while the look runs.
    expect(h.order).toEqual(['look settled asked'])
    expect(answer).toBeNull()
    end()
    await asked
    expect(h.order).toEqual(['look settled asked', 'known', 'recent', 'config settings'])
    expect(answer).toBe(false)
    // Main's PATH is brought up to date during the look, in the same object: the answer is read from process.env itself.
    expect(h.envSeen.every((e) => e === process.env)).toBe(true)
    expect(process.env.PATH).toBe(original)
  })
})

describe('the question\'s wait for the look', () => {
  // Lane SNAPD1's review: armed at the app's start, this wait's bound passed
  // before the look for each CLI's, and said that look's line (that it was
  // going ahead on the PATH there is). claude-start-lookup.test.ts runs it on
  // the real wait; this pins what the question hands it.
  it('has the look\'s own bound, and when that ends it says the question\'s own [login-env] line, never the look for each CLI\'s', async () => {
    h.known = false
    expect(await profileReadWantedAfterStartLookup()).toBe(true)
    expect(h.waitMs, 'no bound of its own: claudeStartLookupSettled\'s, the look\'s').toBeUndefined()
    expect(h.onBound, 'a bound line of its own').toBeTypeOf('function')
    expect(h.log, 'nothing said while the look answers in time').toEqual([])
    h.onBound!(15_000)
    expect(h.log).toEqual([`info: ${profileQuestionBoundLine(15_000)}`])
    expect(h.log[0]).toMatch(/^info: \[login-env\] /)
    expect(h.log[0]).not.toMatch(/\[start\]|each provider's CLI/)
    expect(profileQuestionBoundLine(15_000)).toBe('[login-env] the look for Claude Code at start still running after 15 s; whether the PowerShell profile is read at start is answered on what is known')
  })
})

describe('index.ts hands the question to the read', () => {
  it('startClaudeProfileRead gets the question as its third argument, once', () => {
    /** The source with its comments removed, so a commented-out line fails. */
    const code = fs.readFileSync(path.join(__dirname, '../../../src/main/index.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(/\r?\n/)
      .map((l) => l.replace(/(^|[^:])\/\/.*$/, '$1'))
      .join('\n')
    expect(code.split('startClaudeProfileRead(').length, 'the read is started once').toBe(2)
    expect(code).toMatch(/startClaudeProfileRead\(\(\) => app\.getPath\('documents'\), claudeCliProbeAllowed, profileReadWantedAfterStartLookup\)/)
    expect(code).toMatch(/import \{ profileReadWantedAfterStartLookup \} from '\.\/profile-read-at-start'/)
  })
})
