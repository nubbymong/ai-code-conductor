// The setup token (2.1.3-beta.44): made by the program's own command in a terminal that is not shown, kept in the system's own
// key store, and never anywhere else. A stand-in prints a made-up token; no program runs and nothing of this computer is read.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createSetupTokens, type SetupTokenDeps, type HiddenTerminalStart } from '../../../src/main/setup-token'
import { CLAUDE_SETUP_TOKEN } from '../../../src/main/providers/claude/setup-token'

const TOKEN = `sk-ant-oat01-${'Q7x_'.repeat(23)}AA`
const OTHER_TOKEN = `sk-ant-oat01-${'Zz9-'.repeat(23)}BB`
const ACCOUNT = 'profile-abc123'
const OTHER = 'profile-def456'
const DID = 'a'.repeat(32)
const DID2 = 'b'.repeat(32)
const DAY = 86_400_000

const printed = (body: string): string => `\x1b[2J\x1b[H\x1b[32mLong-lived authentication token created successfully!\x1b[39m\r\n\r\nYour OAuth token (valid for 1 year):\r\n\r\n${body}\r\n\r\nStore this token securely.\r\n`

let dir = ''
let logs: string[] = []
let store: Map<string, string>
let clip: string[]
let starts: HiddenTerminalStart[]
let kills: number
let script: (s: HiddenTerminalStart) => void

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-setup-token-'))
  logs = []
  store = new Map()
  clip = []
  starts = []
  kills = 0
  script = (s) => { s.onData(printed(`\x1b[33m${TOKEN}\x1b[39m`)); s.onExit(0) }
})
afterEach(() => { if (path.basename(dir).startsWith('ccc-setup-token-')) fs.rmSync(dir, { recursive: true, force: true }) })

function deps(over: Partial<SetupTokenDeps> = {}): SetupTokenDeps {
  return {
    file: () => path.join(dir, 'setup-tokens.json'),
    keys: {
      save: (k, v) => { store.set(k, v); return true },
      read: (k) => (store.has(k) ? { password: store.get(k)! } : { missing: true }),
      remove: (k) => { store.delete(k); return true },
    },
    keyStore: () => 'own',
    setupTokenOf: () => CLAUDE_SETUP_TOKEN,
    email: (id) => (id === ACCOUNT ? 'jane@work.example' : id === OTHER ? 'sam@home.example' : null),
    prepare: async () => ({ file: 'claude', args: ['setup-token'], env: {}, cwd: dir, release: () => {} }),
    terminal: (s) => { starts.push(s); queueMicrotask(() => script(s)); return { kill: () => { kills++ } } },
    now: () => Date.UTC(2026, 11, 25, 12),
    log: (m) => { logs.push(m) },
    clipboard: (t) => { clip.push(t) },
    timeoutMs: 60_000,
    ...over,
  }
}

const recordFile = (): string => { try { return fs.readFileSync(path.join(dir, 'setup-tokens.json'), 'utf8') } catch { return '' } }
const everywhere = (value: unknown): string => [logs.join('\n'), recordFile(), JSON.stringify(value ?? null)].join('\n')

describe('making a setup token', () => {
  it('takes the token from its line, keeps it in the key store, and puts it nowhere else', async () => {
    const t = createSetupTokens(deps())
    const made = await t.make(ACCOUNT)
    expect(made).toEqual({ ok: true, check: 'unchecked' })
    expect([...store.values()]).toEqual([TOKEN])
    expect(starts).toHaveLength(1)
    expect(starts[0].cols).toBeGreaterThanOrEqual(400)
    const state = await t.state()
    expect(state.accounts[ACCOUNT]).toEqual({ made: Date.UTC(2026, 11, 25, 12), until: Date.UTC(2026, 11, 25, 12) + 365 * DAY, check: 'unchecked', machines: [], stands: 'ok' })
    expect(everywhere([made, state])).not.toContain(TOKEN.slice(13))
  })

  it('says beforehand why an account cannot make one here, and starts nothing for it', async () => {
    const t = createSetupTokens(deps({ supported: () => [ACCOUNT, OTHER], refusal: (id) => (id === ACCOUNT ? 'Only the primary account can here.' : null) }))
    expect((await t.state()).cannotMake).toEqual({ [ACCOUNT]: 'Only the primary account can here.' })
    expect(await t.make(ACCOUNT)).toEqual({ ok: false, reason: 'refused', message: 'Only the primary account can here.' })
    expect(starts).toEqual([])
  })

  it('says for each account whether a start would take its token now, by the rule the start itself takes it', async () => {
    let email = 'jane@work.example'
    let now = Date.UTC(2026, 11, 25, 12)
    const t = createSetupTokens(deps({ email: () => email, now: () => now }))
    await t.make(ACCOUNT)
    await t.tick(ACCOUNT, DID, true)
    const stands = async () => [(await t.state()).accounts[ACCOUNT].stands, !!(await t.forStart(ACCOUNT, DID))]
    expect(await stands()).toEqual(['ok', true])
    email = 'sam@home.example'
    expect(await stands()).toEqual(['other-account', false])
    email = 'jane@work.example'
    now += 366 * DAY
    expect(await stands()).toEqual(['ended', false])
    now -= 366 * DAY
    store.clear()
    expect(await stands()).toEqual(['unreadable', false])
  })

  it('refuses a token that is not whole on one line, and keeps nothing', async () => {
    script = (s) => { s.onData(printed(`${TOKEN.slice(0, 50)}\r\n${TOKEN.slice(50)}`)); s.onExit(0) }
    const made = await createSetupTokens(deps()).make(ACCOUNT)
    expect(made).toMatchObject({ ok: false, reason: 'broken' })
    expect(store.size).toBe(0)
    expect(recordFile()).toBe('')
    expect(everywhere(made)).not.toContain(TOKEN.slice(13, 40))
  })

  it('refuses a screen with two different tokens', async () => {
    script = (s) => { s.onData(printed(`${TOKEN}\r\n${OTHER_TOKEN}`)); s.onExit(0) }
    expect(await createSetupTokens(deps()).make(ACCOUNT)).toMatchObject({ ok: false, reason: 'broken' })
    expect(store.size).toBe(0)
  })

  it('says so when the program ends with no token, without its words', async () => {
    script = (s) => { s.onData('something went wrong: secret-words\r\n'); s.onExit(1) }
    const made = await createSetupTokens(deps()).make(ACCOUNT)
    expect(made).toMatchObject({ ok: false, reason: 'no-token' })
    expect(everywhere(made)).not.toContain('secret-words')
  })

  it('refuses where this computer has no key store of its own: nothing starts and nothing is written', async () => {
    for (const kind of ['none', 'closed'] as const) {
      const made = await createSetupTokens(deps({ keyStore: () => kind })).make(ACCOUNT)
      expect(made).toMatchObject({ ok: false, reason: 'no-key-store' })
    }
    expect(starts).toHaveLength(0)
    expect(store.size).toBe(0)
    expect(recordFile()).toBe('')
  })

  it('refuses when the key store will not keep it', async () => {
    const t = createSetupTokens(deps({ keys: { save: () => false, read: () => ({ missing: true }), remove: () => true } }))
    expect(await t.make(ACCOUNT)).toMatchObject({ ok: false, reason: 'not-saved' })
    expect(recordFile()).toBe('')
  })

  it('does not keep a token the program says is another account', async () => {
    script = (s) => { s.onData(`Logged in as someone@else.example\r\n${printed(TOKEN)}`); s.onExit(0) }
    const made = await createSetupTokens(deps()).make(ACCOUNT)
    expect(made).toMatchObject({ ok: false, reason: 'other-account' })
    expect(store.size).toBe(0)
    expect(recordFile()).toBe('')
  })

  it('says it is checked when the program names this account', async () => {
    script = (s) => { s.onData(`Logged in as Jane@Work.example\r\n${printed(TOKEN)}`); s.onExit(0) }
    expect(await createSetupTokens(deps()).make(ACCOUNT)).toEqual({ ok: true, check: 'ok' })
  })

  it('ends the program on Cancel and keeps nothing', async () => {
    script = () => {}
    const t = createSetupTokens(deps())
    const run = t.make(ACCOUNT)
    await vi.waitFor(() => expect(starts).toHaveLength(1))
    expect((await t.state()).making).toBe(ACCOUNT)
    expect(await t.make(OTHER)).toMatchObject({ ok: false, reason: 'busy' })
    t.cancel(ACCOUNT)
    expect(await run).toMatchObject({ ok: false, reason: 'cancelled' })
    expect(kills).toBe(1)
    expect(store.size).toBe(0)
    expect((await t.state()).making).toBeNull()
  })

  it('ends the program when the approval never comes', async () => {
    script = () => {}
    const made = await createSetupTokens(deps({ timeoutMs: 1 })).make(ACCOUNT)
    expect(made).toMatchObject({ ok: false, reason: 'timeout' })
    expect(kills).toBe(1)
  })
})

describe('the window that shows it once', () => {
  it('copies while it is open, and not after it closed; the window is given only the part every token begins with', async () => {
    const t = createSetupTokens(deps())
    expect(t.copy(ACCOUNT)).toBe(false)
    await t.make(ACCOUNT)
    expect(t.shownStart(ACCOUNT)).toBe('sk-ant-oat01-')
    expect(t.copy(ACCOUNT)).toBe(true)
    expect(clip).toEqual([TOKEN])
    t.closeCopy(ACCOUNT)
    expect(t.copy(ACCOUNT)).toBe(false)
    expect(clip).toEqual([TOKEN])
    expect(logs.join('\n')).not.toContain(TOKEN.slice(13))
  })
})

describe('which machines use it', () => {
  it('gives a start the token only on a ticked machine, for its own account, while it is valid', async () => {
    let now = Date.UTC(2026, 11, 25, 12)
    const t = createSetupTokens(deps({ now: () => now }))
    await t.make(ACCOUNT)
    expect(await t.forStart(ACCOUNT, DID)).toBeNull()
    expect(await t.tick(ACCOUNT, DID, true)).toBe(true)
    expect(await t.forStart(ACCOUNT, DID)).toEqual({ token: TOKEN, email: 'jane@work.example' })
    expect(await t.forStart(ACCOUNT, DID2)).toBeNull()
    expect(await t.forStart(OTHER, DID)).toBeNull()
    now += 365 * DAY
    expect(await t.forStart(ACCOUNT, DID)).toBeNull()
  })

  it('a machine that goes takes its tick, an account that goes takes token, dates and ticks, and Delete takes the same', async () => {
    const t = createSetupTokens(deps())
    await t.make(ACCOUNT)
    await t.tick(ACCOUNT, DID, true)
    await t.tick(ACCOUNT, DID2, true)
    await t.forgetMachine(DID)
    expect((await t.state()).accounts[ACCOUNT].machines).toEqual([DID2])
    await t.forgetAccount(ACCOUNT)
    expect(store.size).toBe(0)
    expect((await t.state()).accounts[ACCOUNT]).toBeUndefined()
    await t.make(ACCOUNT)
    await t.tick(ACCOUNT, DID, true)
    expect(await t.remove(ACCOUNT)).toBe(true)
    expect(store.size).toBe(0)
    expect(await t.forStart(ACCOUNT, DID)).toBeNull()
  })

  it('a tick needs a token', async () => {
    const t = createSetupTokens(deps())
    expect(await t.tick(ACCOUNT, DID, true)).toBe(false)
    expect(await t.tick(ACCOUNT, '../x', true)).toBe(false)
    expect(recordFile()).toBe('')
  })

  it('Replace keeps the ticks, and a Replace that fails keeps the token it had', async () => {
    const t = createSetupTokens(deps())
    await t.make(ACCOUNT)
    await t.tick(ACCOUNT, DID, true)
    script = (s) => { s.onData('nothing\r\n'); s.onExit(1) }
    expect(await t.make(ACCOUNT)).toMatchObject({ ok: false })
    expect([...store.values()]).toEqual([TOKEN])
    expect((await t.state()).accounts[ACCOUNT].machines).toEqual([DID])
    script = (s) => { s.onData(printed(OTHER_TOKEN)); s.onExit(0) }
    expect(await t.make(ACCOUNT)).toMatchObject({ ok: true })
    expect([...store.values()]).toEqual([OTHER_TOKEN])
    expect((await t.state()).accounts[ACCOUNT].machines).toEqual([DID])
  })

  it('a record that does not read is never written over', async () => {
    fs.writeFileSync(path.join(dir, 'setup-tokens.json'), '{not json')
    const t = createSetupTokens(deps())
    expect(await t.make(ACCOUNT)).toMatchObject({ ok: false, reason: 'not-saved' })
    expect(recordFile()).toBe('{not json')
    expect(store.size).toBe(0)
  })
})
