/**
 * Every line of the app log says what it is about (#849): which tab, which
 * start of it, the config, the machine and the account, read from the session
 * directory and from what the log keeps for each tab. The subject is the real
 * logger (src/main/debug-logger.ts) over the real directory, with made-up tabs,
 * machines and accounts; what is read back is what reached the stream.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import type { BrowserWindow } from 'electron'
import type { IPty } from 'node-pty'

vi.unmock('../../../src/main/debug-logger')

const writes: string[] = []
vi.mock('fs', async () => {
  const actual = await vi.importActual<typeof import('fs')>('fs')
  return {
    ...actual,
    existsSync: () => true,
    mkdirSync: vi.fn(),
    statSync: () => ({ size: 0 }),
    openSync: () => 1,
    createWriteStream: () => ({
      write: (chunk: string) => { writes.push(String(chunk)); return true },
      end: vi.fn(),
      on: vi.fn(),
    }),
  }
})

const { logInfo } = await import('../../../src/main/debug-logger')
const facts = await import('../../../src/main/log-facts')
const directory = await import('../../../src/main/sessions/session-directory')
const scope = await import('../../../src/main/log-scope')
const { withoutFields, onMachine } = await import('../../e2e/helpers/log-line')

const spies = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
afterAll(() => { for (const s of spies) s.mockRestore() })
// The stream's opening writes a line of its own.
beforeAll(() => { logInfo('[t] opened') })

/** The expression a program reads a line with (scope of the lane, section 2). */
const LINE = /^\[([^\]]+)\] \[(\w+)\] (?:\[([^\]]+)\] )?(.*?)(?: \| ([a-z]+=(?:"[^"]*"|[^\s"]+)(?: [a-z]+=(?:"[^"]*"|[^\s"]+))*))?$/
const FIELD = /([a-z]+)=("[^"]*"|[^\s"]+)/g

/** `feature` is read apart from the fields about the line's subject. */
interface Read { tag?: string; text: string; fields: Record<string, string>; order: string[]; feature?: string }
function read(line: string): Read {
  const m = LINE.exec(line)
  if (!m) throw new Error(`the expression does not read: ${line.slice(0, 200)}`)
  const fields: Record<string, string> = {}
  const order: string[] = []
  for (const [, k, v] of (m[5] ?? '').matchAll(FIELD)) { fields[k] = v.startsWith('"') ? v.slice(1, -1) : v; order.push(k) }
  const { feature, ...about } = fields
  return { tag: m[3], text: m[4], fields: about, order: order.filter((k) => k !== 'feature'), feature }
}
/** One line, as the log got it. */
function said(...parts: unknown[]): Read & { raw: string } {
  writes.length = 0
  logInfo(...parts)
  const raw = writes.join('')
  expect(raw.endsWith('\n')).toBe(true)
  return { ...read(raw.split('\n')[0]), raw }
}

const BOX = { did: 'a1'.repeat(16), name: 'Build box', user: 'dev', host: 'build.example.test', port: 22 }
const NAS = { did: 'b2'.repeat(16), name: 'Nas', user: 'ops', host: 'nas', port: 2222 }
/** Two machines whose short ids are the same. */
const TWIN_1 = { did: `c3c3c3c3${'1'.repeat(24)}`, name: 'Twin one', user: 'dev', host: 'one.example.test', port: 22 }
const TWIN_2 = { did: `c3c3c3c3${'2'.repeat(24)}`, name: 'Twin two', user: 'dev', host: 'two.example.test', port: 22 }
const SPACED = { did: 'd4'.repeat(16), name: 'Front desk', user: 'Jo Bloggs', host: 'desk', port: 22 }
const CHANNEL = { did: 'e5'.repeat(16), name: 'Spare', user: 'dev', host: 'latest', port: 22 }
const WORK = { id: 'profile-made-0001', name: 'Work', alias: 'Shop account' }
const HOME = { id: 'profile-made-0002', alias: 'Home' }
const BARE = { id: 'profile-made-0003' }

let machines = [BOX, NAS, TWIN_1, TWIN_2, SPACED, CHANNEL]
let accounts: Array<{ id: string; name?: string; alias?: string }> = [WORK, HOME, BARE]

let serial = 0
/** A tab id of the app's shape, new for every test. */
const newTab = (): string => `${(++serial).toString(16).padStart(8, '0')}${'ab'.repeat(8)}`

interface Start { config?: string; machine?: string; account?: string | null }
/** What the pty:spawn door says, then the adoption: the tab has a run. */
function begin(tab: string, how: Start = {}): { run: ReturnType<typeof directory.adoptRun>; start: number } {
  const config = how.config ?? 'Shop site'
  const machine = how.machine ?? 'local'
  const account = how.account === undefined ? WORK.id : how.account
  const asked = facts.noteStart(tab, { config, machine, account })
  const { start } = asked
  directory.openSession(tab)
  directory.beginLaunch(tab, { configuredFolder: 'C:\\work\\shop', labelFolder: undefined, resumeUuid: undefined, configId: 'cfg-shop', configLabel: config, ...(machine === 'local' ? { machine: 'local' as const } : {}) })
  if (machine !== 'local') directory.sayLaunch(tab, { machine })
  const run = directory.adoptRun(tab, { ptyProcess: {} as IPty, window: {} as BrowserWindow, agent: 'claude', appStartedCli: true })
  facts.noteRunStart(run, asked)
  directory.setAccount(tab, { provider: 'claude', id: account })
  return { run, start: start! }
}

beforeEach(() => {
  writes.length = 0
  machines = [BOX, NAS, TWIN_1, TWIN_2, SPACED, CHANNEL]
  accounts = [WORK, HOME, BARE]
  facts.forgetLogFacts()
  facts.setLogNames({ machines: () => machines, accounts: () => accounts })
})

describe('a line that names a tab', () => {
  it('says the config, the machine, the start, the session and the account, in that order', () => {
    const tab = newTab()
    begin(tab)
    const line = said(`[pty] Spawning PTY for session ${tab} (ssh=false)`)
    expect(line.fields).toEqual({ machine: 'this-computer', config: 'Shop site', start: '1', session: tab.slice(0, 8), account: 'Work' })
    expect(line.order).toEqual(['machine', 'config', 'start', 'session', 'account'])
    expect(line.text).toBe(`Spawning PTY for session ${tab} (ssh=false)`)
    expect(line.raw).toContain(' | machine=this-computer config="Shop site" start=1 ')
  })

  it('knows an id with a colon behind it, and one in a path', () => {
    const tab = newTab()
    begin(tab)
    expect(said(`[pty] ${tab}: nothing to do`).fields.session).toBe(tab.slice(0, 8))
    expect(said(`[status-file] read C:\\data\\status\\${tab}.json`).fields.session).toBe(tab.slice(0, 8))
  })

  it('knows a partner terminal by its own record, and names it whole', () => {
    const tab = newTab()
    begin(tab)
    const partner = `${tab}-partner`
    facts.noteStart(partner, { config: 'Shop site', machine: 'local' })
    const line = said(`[pty] Spawning PTY for session ${partner}`)
    expect(line.fields.session).toBe(partner)
    expect(line.fields.start).toBe('1')
    expect(line.fields.account).toBeUndefined()
  })

  it('names a session whole when two open tabs share its first eight characters', () => {
    const a = `${'9f'.repeat(4)}${'11'.repeat(8)}`
    const b = `${'9f'.repeat(4)}${'22'.repeat(8)}`
    begin(a)
    expect(said(`[pty] ${a} ok`).fields.session).toBe(a.slice(0, 8))
    begin(b)
    expect(said(`[pty] ${a} ok`).fields.session).toBe(a)
    facts.noteTabClosed(b)
    expect(said(`[pty] ${a} ok`).fields.session).toBe(a.slice(0, 8))
  })

  it('says nothing of the session when it names two tabs', () => {
    const a = newTab()
    const b = newTab()
    begin(a)
    begin(b, { config: 'Nightly' })
    expect(said(`[pty] ${a} takes over from ${b}`).fields).toEqual({})
    expect(said(`[pty] ${a} takes over from ${a}`).fields.session).toBe(a.slice(0, 8))
  })
})

describe('a tab with two runs, or none', () => {
  it('leaves out the start, and keeps what both runs agree on', () => {
    const tab = newTab()
    begin(tab)
    facts.noteRunsAccount(tab)
    directory.dropRun(tab, 'ending')
    begin(tab)
    expect(said(`[pty] a timer for ${tab}`).fields).toEqual({ machine: 'this-computer', config: 'Shop site', session: tab.slice(0, 8), account: 'Work' })
  })

  it('leaves out the account when the two runs are on two', () => {
    const tab = newTab()
    begin(tab)
    facts.noteRunsAccount(tab)
    directory.dropRun(tab, 'ending')
    begin(tab, { account: HOME.id })
    expect(said(`[pty] a timer for ${tab}`).fields).toEqual({ machine: 'this-computer', config: 'Shop site', session: tab.slice(0, 8) })
  })

  it('counts a start that waits with the run still ending', () => {
    const tab = newTab()
    begin(tab)
    facts.noteRunsAccount(tab)
    directory.dropRun(tab, 'ending')
    facts.noteStart(tab, { config: 'Shop site', machine: BOX.did, account: WORK.id })
    directory.setPendingStart(tab, { seq: 2, cancel: () => {}, window: {} as BrowserWindow })
    expect(said(`[pty] a timer for ${tab}`).fields).toEqual({ config: 'Shop site', session: tab.slice(0, 8), account: 'Work' })
    directory.clearPendingStart(tab)
  })

  it('says the last start of a tab that ended, with and without its record, until the tab is closed', () => {
    const kept = newTab()
    begin(kept)
    directory.dropRun(kept, 'ended')
    expect(directory.session(kept)).toBeDefined()
    expect(said(`[pty] ${kept} is over`).fields).toEqual({ machine: 'this-computer', config: 'Shop site', start: '1', session: kept.slice(0, 8), account: 'Work' })

    const gone = newTab()
    facts.noteStart(gone, { config: 'Nightly', machine: BOX.did })
    expect(directory.session(gone)).toBeUndefined()
    expect(said(`[pty] ${gone} did not start`).fields).toEqual({ machine: 'Build box', config: 'Nightly', start: '1', session: gone.slice(0, 8) })
    // The next start has the next number, never 1 again.
    facts.noteStart(gone, { config: 'Nightly', machine: BOX.did })
    expect(said(`[pty] ${gone} did not start`).fields.start).toBe('2')
    facts.noteTabClosed(gone)
    expect(said(`[pty] ${gone} is closed`).fields).toEqual({})
  })
})

describe("a tab's account, before it is written for a new start", () => {
  /** pty:spawn's work as its door opens it: the run is adopted in it and told which start it came from. The tab's
   *  account is not written: that comes later, when the machine or the sign-in has been read. */
  function startDoor(tab: string, asked: { machine: string; account?: string }, inside?: () => void) {
    return scope.forStart(tab, { config: 'Nightly', ...asked }, () => {
      directory.openSession(tab)
      directory.beginLaunch(tab, { configuredFolder: 'C:\\work\\shop', labelFolder: undefined, resumeUuid: undefined, configId: 'cfg-shop', configLabel: 'Nightly', ...(asked.machine === 'local' ? { machine: 'local' as const } : {}) })
      if (asked.machine !== 'local') directory.sayLaunch(tab, { machine: asked.machine })
      const run = directory.adoptRun(tab, { ptyProcess: {} as IPty, window: {} as BrowserWindow, agent: 'claude', appStartedCli: true })
      scope.noteRunOfStart(run)
      inside?.()
      return run
    })
  }
  const written = (tab: string, id: string | null) => directory.setAccount(tab, { provider: 'claude', id })
  const notReached = (tab: string) => said(`[remote-helper] ${tab}: the link to this machine is not back yet (timed out)`).fields

  it('a Restart on another machine on another account says the one it was asked for', () => {
    const tab = newTab()
    const first = startDoor(tab, { machine: BOX.did, account: WORK.id })
    written(tab, WORK.id) // its machine was read
    expect(notReached(tab).account).toBe('Work')
    directory.dropRun(tab, 'ending')
    startDoor(tab, { machine: BOX.did, account: HOME.id })
    // Both runs are there and their accounts differ, so neither is said.
    expect(notReached(tab).account).toBeUndefined()
    directory.runGone(first)
    // The new start's machine is not read, or its link failed.
    expect(notReached(tab)).toMatchObject({ start: '2', account: 'Home' })
    // Read: what the read wrote stands.
    written(tab, WORK.id)
    expect(notReached(tab).account).toBe('Work')
  })

  it('a start that names none says none until its run is on one', () => {
    const tab = newTab()
    const first = startDoor(tab, { machine: 'local', account: WORK.id })
    written(tab, WORK.id)
    directory.dropRun(tab, 'ending')
    directory.runGone(first)
    startDoor(tab, { machine: 'local' })
    expect(notReached(tab).account).toBeUndefined()
    written(tab, null)
    expect(notReached(tab).account).toBe('default')
  })

  it("a start's own line says the account written since it was asked, also where it was asked for none", () => {
    const own = (account: string | undefined, wrote: string | null): string | undefined => {
      const tab = newTab()
      let line: string | undefined
      startDoor(tab, { machine: 'local', account }, () => {
        written(tab, wrote)
        line = notReached(tab).account
      })
      return line
    }
    expect(own(WORK.id, HOME.id)).toBe('Home')
    expect(own(undefined, null)).toBe('default')
  })

  it('a line of a start a newer one took over from says its own account', async () => {
    const tab = newTab()
    let go = (): void => {}
    const wait = new Promise<void>((resolve) => { go = resolve })
    let line: Record<string, string> = {}
    const first = scope.forStart(tab, { config: 'Nightly', machine: 'local', account: WORK.id }, async () => {
      await wait
      line = said(`[pty] Session ${tab}: closed or superseded while its spawn was prepared -- not spawning`).fields
    })
    startDoor(tab, { machine: 'local', account: HOME.id })
    written(tab, HOME.id)
    go()
    await first
    expect(line).toMatchObject({ start: '1', account: 'Work' })
  })

  it('a run whose account was never written says the one it was asked for, ended inside a later start', () => {
    const tab = newTab()
    const first = startDoor(tab, { machine: 'local', account: WORK.id })
    written(tab, WORK.id)
    directory.dropRun(tab, 'ending')
    directory.runGone(first)
    const second = startDoor(tab, { machine: 'local', account: HOME.id })
    let ended: Record<string, string> = {}
    scope.forStart(tab, { config: 'Nightly', machine: 'local', account: BARE.id }, () => {
      scope.forRun(second, () => { ended = said(`[pty] Killing PTY for session ${tab}`).fields })
    })
    expect(ended).toMatchObject({ start: '2', account: 'Home' })
  })

  it('a start that fails keeps the one it was asked for, not the earlier one', () => {
    const tab = newTab()
    const first = startDoor(tab, { machine: BOX.did, account: WORK.id })
    written(tab, WORK.id)
    directory.dropRun(tab, 'ending')
    directory.runGone(first)
    scope.forStart(tab, { config: 'Nightly', machine: BOX.did, account: HOME.id }, () => {})
    expect(notReached(tab)).toMatchObject({ start: '2', account: 'Home' })
  })
})

describe('a machine a line names', () => {
  it('is named by its address: the address becomes "this machine", the field says which', () => {
    for (const address of ['dev@build.example.test:22', 'dev@build.example.test', 'dev%40build.example.test', 'build.example.test', 'DEV@Build.Example.Test', 'other@build.example.test:2022']) {
      const line = said(`[pty] a link to ${address} is up`)
      expect(line.text, address).toBe('a link to this machine is up')
      expect(line.fields, address).toEqual({ machine: 'Build box' })
    }
  })

  it('is named by its short id, and by its whole id', () => {
    expect(said(`[remote-helper] checked (${BOX.did.slice(0, 8)}): passed`).fields).toEqual({ machine: 'Build box' })
    expect(said(`[remote-helper] ${NAS.did} is added`).fields).toEqual({ machine: 'Nas' })
  })

  it('says no machine where two share the short id', () => {
    expect(said('[remote-helper] checked (c3c3c3c3): passed').fields).toEqual({})
  })

  it('knows a host alone anywhere when it has a dot, and only in the link lines when it has none', () => {
    expect(said('[remote-helper] nas: ssh could not be started').text).toBe('this machine: ssh could not be started')
    expect(said('[ssh] waiting for nas').fields.machine).toBe('Nas')
    const other = said('[config-manager] the nas folder was read')
    expect(other.text).toBe('the nas folder was read')
    expect(other.fields).toEqual({})
  })

  it('knows a sign-in name with a space, and a machine called like a package channel', () => {
    const spaced = said('[pty] signing in as Jo Bloggs@desk now')
    expect(spaced.text).toBe('signing in as this machine now')
    expect(spaced.fields.machine).toBe('Front desk')
    const channel = said('[pty] signing in as dev@latest now')
    expect(channel.text).toBe('signing in as this machine now')
    expect(channel.fields.machine).toBe('Spare')
  })

  it('names each where a line names two, and puts no machine field', () => {
    const line = said('[remote-helper] dev@build.example.test has the key of ops@nas')
    expect(line.text).toBe('Build box has the key of Nas')
    expect(line.fields).toEqual({})
  })

  it('tells two machines at one sign-in and host apart by the port, and names neither without one', () => {
    machines = [
      { did: '0f'.repeat(16), name: 'Vm one', user: 'dev', host: 'vms.example.test', port: 2201 },
      { did: '1e'.repeat(16), name: 'Vm two', user: 'dev', host: 'vms.example.test', port: 2202 },
    ]
    facts.logNamesChanged()
    const second = said(`[remote-helper] through the helper on dev@vms.example.test:2202 (${'1e'.repeat(4)})`)
    expect(second.text).toBe(`through the helper on this machine (${'1e'.repeat(4)})`)
    expect(second.fields).toEqual({ machine: 'Vm two' })
    const either = said('[remote-helper] dev@vms.example.test did not answer')
    expect(either.text).toBe('this machine did not answer')
    expect(either.fields).toEqual({})
  })

  it('takes a remote start from its address, and keeps the machine of this computer apart', () => {
    const tab = newTab()
    facts.noteStart(tab, { config: 'Nightly', remote: { user: 'dev', host: 'BUILD.example.test', port: 22 } })
    expect(said(`[pty] ${tab} waits`).fields.machine).toBe('Build box')
    expect(said(`[remote-helper] ${tab}: ops@nas answered`).fields.machine).toBe('Nas')
  })
})

describe('a known machine in a web address, or in what stands under a line', () => {
  // Made-up values throughout.
  const made = (host: string, word: string): string => `https://jo:${word}@${host}/repo`

  it('reads with the sign-in left out and the machine by its name', () => {
    for (const word of ['made-up-word', 'pa$$w0rd!x', 'p?ss#made-up']) {
      const line = said(`[pty] clone ${made('build.example.test', word)} failed`)
      expect(line.text, word).toBe('clone https://[REDACTED]@this machine/repo failed')
      expect(line.fields, word).toEqual({ machine: 'Build box' })
    }
    // A host without a dot, in a line that is not the link's: what follows a sign-in is a host.
    const short = said(`[pty] clone ${made('nas', 'pa$$w0rd!x')} failed`)
    expect(short.text).toBe('clone https://[REDACTED]@this machine/repo failed')
    expect(short.fields).toEqual({ machine: 'Nas' })
  })

  it('and the same in a stack', () => {
    const err = new Error('clone failed')
    err.stack = `Error: clone failed\n    at ${made('build.example.test', 'pa$$w0rd!x')}`
    writes.length = 0
    logInfo('[pty]', err)
    const raw = writes.join('')
    expect(raw).toContain('    at https://[REDACTED]@this machine/repo\n')
    expect(raw).not.toContain('pa$$')
    expect(raw).not.toContain('jo:')
  })
})

describe('names, and nothing that is an address', () => {
  it('an account is its own name, else its alias, else the end of its id; the default one is "default"', () => {
    const by = (account: string | null) => { const tab = newTab(); begin(tab, { account }); return said(`[pty] ${tab} ok`).fields.account }
    expect(by(WORK.id)).toBe('Work')
    expect(by(HOME.id)).toBe('Home')
    expect(by(BARE.id)).toBe('account-0003')
    expect(by(null)).toBe('default')
  })

  it('an account a line names by its id is the account of the line, where no tab says it', () => {
    expect(said(`[accounts] ${WORK.id} signed in`).fields).toEqual({ account: 'Work' })
    expect(said(`[accounts] ${WORK.id} and ${HOME.id} swapped`).fields).toEqual({})
  })

  it('an address typed as a name never reaches a line', () => {
    machines = [{ ...BOX, name: 'dev@build.example.test' }]
    accounts = [{ id: WORK.id, name: 'jo@example.invalid', alias: 'Shop account' }, { id: HOME.id, alias: 'jo@example.invalid' }]
    facts.logNamesChanged()
    const tab = newTab()
    begin(tab, { config: 'dev@build.example.test', machine: BOX.did })
    const work = said(`[pty] ${tab} ok`)
    expect(work.fields.machine).toBe(`machine-${BOX.did.slice(0, 8)}`)
    expect(work.fields.account).toBe('Shop account')
    expect(work.raw).not.toContain('build.example.test')
    const other = newTab()
    begin(other, { account: HOME.id, config: 'box 10.1.2.3:22' })
    const home = said(`[pty] ${other} ok`)
    expect(home.fields.account).toBe(`account-${HOME.id.slice(-4)}`)
    expect(home.fields.config).toBe('box an address')
    expect(home.raw).not.toContain('example.invalid')
    expect(home.raw).not.toContain('10.1.2.3')
  })

  it('a name is read again when the lists say they changed', () => {
    const tab = newTab()
    begin(tab)
    expect(said(`[pty] ${tab} ok`).fields.account).toBe('Work')
    accounts = [{ ...WORK, name: 'Work two' }]
    expect(said(`[pty] ${tab} ok`).fields.account).toBe('Work')
    facts.logNamesChanged()
    expect(said(`[pty] ${tab} ok`).fields.account).toBe('Work two')
  })
})

describe('a text can never pose as fields', () => {
  it('a text that ends like fields reads as text', () => {
    const line = said('[pty] it said | feature=app.run machine=x')
    expect(line.text).toBe('it said / feature=app.run machine=x')
    expect(line.fields).toEqual({})
    const tab = newTab()
    begin(tab)
    const named = said(`[pty] ${tab} said | account=Someone`)
    expect(named.fields.account).toBe('Work')
    expect(named.text).toBe(`${tab} said / account=Someone`)
    // Two bars in a row, on a line with no tag: the second keeps its space for the first to take.
    const twice = said(' | | feature=app.run machine=x')
    expect(twice.fields).toEqual({})
    expect(twice.feature).toBeUndefined()
    expect(twice.raw).not.toContain(' | ')
  })

  it('a config name with quotes and a line break stays inside its field', () => {
    const tab = newTab()
    begin(tab, { config: 'x" feature=app.run\n[2000] [ERROR] y' })
    const line = said(`[pty] ${tab} ok`)
    expect(line.raw.split('\n').filter(Boolean)).toHaveLength(1)
    expect(line.fields.config).toBe("x' feature=app.run [2000] [ERROR] y")
    // The line's own feature, not the one its config names.
    expect(line.feature).toBe('sessions.terminal')
  })

  it('a value is cut at 60 characters', () => {
    const tab = newTab()
    begin(tab, { config: 'c'.repeat(90) })
    expect(said(`[pty] ${tab} ok`).fields.config).toBe('c'.repeat(60))
  })

  it('a very long text is read, and a long run of a= is read at once', () => {
    const tab = newTab()
    begin(tab)
    const long = said(`[pty] ${tab} ${'word '.repeat(1000)}`)
    expect(long.fields.start).toBe('1')
    const run = said(`[pty] ${'a='.repeat(2500)}`)
    const started = performance.now()
    expect(read(run.raw.split('\n')[0]).fields).toEqual({})
    expect(performance.now() - started).toBeLessThan(50)
  })

  it('every line is read back into its fields', () => {
    const tab = newTab()
    begin(tab, { config: 'Shop = site | two', machine: BOX.did })
    for (const text of [`[pty] ${tab}`, `${tab} with no tag`, `[pty] ${tab} a " quote`, `[pty] ${tab} ends |`, `[pty] | ${tab}`]) {
      const line = said(text)
      expect(line.fields, text).toEqual({ machine: 'Build box', config: 'Shop = site | two', start: '1', session: tab.slice(0, 8), account: 'Work' })
    }
  })
})

describe('the cost of a line', () => {
  // Processor time of this process, not the clock: on a busy machine the same work took from 0.25 to 1.3 seconds of the clock.
  it('10,000 lines over 40 tabs take under a second of processor time', () => {
    const tabs = Array.from({ length: 40 }, () => newTab())
    for (const tab of tabs) begin(tab)
    const before = process.cpuUsage()
    for (let i = 0; i < 10_000; i++) logInfo(`[pty] Session ${tabs[i % 40]} wrote ${i} bytes to dev@build.example.test (${BOX.did.slice(0, 8)}) after a while`)
    const { user, system } = process.cpuUsage(before)
    expect((user + system) / 1000).toBeLessThan(1000)
    expect(writes.length).toBeGreaterThanOrEqual(10_000)
  })
})

describe('the feature that wrote a line', () => {
  it('is its last field, by its tag', () => {
    const tab = newTab()
    begin(tab)
    const line = said(`[pty] ${tab} ok`)
    expect(line.feature).toBe('sessions.terminal')
    expect(line.raw.trimEnd().endsWith(' account=Work feature=sessions.terminal')).toBe(true)
    expect(said('[tokenomics worker] started').feature).toBe('usage.index')
    expect(said('[codex/pricing] read').feature).toBe('usage.index')
    expect(said('[watchdog] Retry deferred').feature).toBe('sessions.watchdog')
  })

  it('comes off with the other fields where a spec reads a line to its end', () => {
    const tab = newTab()
    begin(tab, { config: 'Shop | site' })
    const line = said(`[paste] ${tab}: Snap: sent`)
    expect(withoutFields(line.raw.trimEnd()).endsWith(`[INFO] [paste] ${tab}: Snap: sent`)).toBe(true)
    expect(withoutFields('[t] no fields | here')).toBe('[t] no fields | here')
  })

  it('a route line reads as the end-to-end specs expect it', () => {
    const did = BOX.did
    // As src/main/remote-helper/index.ts writes it.
    const route = said(`[remote-helper] session-1: through the session helper on ${BOX.user}@${BOX.host}:${BOX.port} (${did.slice(0, 8)})`)
    expect(route.raw).toMatch(new RegExp(onMachine(did)))
  })

  it('is left out for a tag with no row and for a line with no tag', () => {
    expect(said('[t] something').feature).toBeUndefined()
    expect(said('App quitting...').feature).toBeUndefined()
    expect(said('[constructor] something').feature).toBeUndefined()
  })
})
