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
// npm install says yes; hand the read no question in index.ts.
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
}))
vi.mock('../../../src/main/claude-start-lookup', () => ({
  claudeStartLookupSettled: () => { h.order.push('look settled asked'); return h.settled ?? Promise.resolve() },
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
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))

const { profileReadWantedAfterStartLookup } = await import('../../../src/main/profile-read-at-start')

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
