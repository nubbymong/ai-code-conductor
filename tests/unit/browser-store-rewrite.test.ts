import { describe, it, expect, vi, afterAll } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import {
  afterRestore, recordAt, rewriteStores, storesUnder,
  type RewriteDeps, type RewriteRecord, type StoredValue, type StorePage,
} from '../../src/main/browser-store/rewrite'
import { beginRewriteTurn, yieldRewriteOf } from '../../src/main/browser-store/rewrite-yield'

/**
 * 2.1.3-beta.43 (lane WEBS43): the built-in browser keeps its sign-ins
 * encrypted with this computer's own key store. A store of an earlier version
 * is saved again once, value by value with every attribute kept, one store at
 * a time, never beside a sign-in or an open page of it, and marked done in a
 * record of the app's own. Every value here is made up.
 */

/** A stat that fails for a path holding 'denied-store', with this code. */
const denied = vi.hoisted(() => ({ code: 'EACCES' }))
vi.mock('node:fs/promises', async (orig) => {
  const real = await orig<typeof import('node:fs/promises')>()
  const stat = async (path: string) => {
    if (String(path).includes('denied-store')) throw Object.assign(new Error(denied.code), { code: denied.code })
    return real.stat(path)
  }
  return { ...real, default: { ...real, stat }, stat }
})

const NOW = 1_800_000_000
const value = (over: Partial<StoredValue> = {}): StoredValue => ({
  name: 'sessionKey', value: 'made-up-1', domain: '.example.test', path: '/', expires: NOW + 1000,
  httpOnly: true, secure: true, session: false, priority: 'Medium', sourceScheme: 'Secure', sourcePort: 443, ...over,
})
const keyOf = (v: { name: string; domain: string; path: string; partitionKey?: unknown }) => JSON.stringify([v.name, v.domain, v.path, v.partitionKey ?? null])

/** A store as the engine answers: a write replaces the value of the same name, domain, path and partition. */
class FakeStore {
  held = new Map<string, StoredValue>()
  writes: Array<Record<string, unknown>> = []
  opened = 0
  closed = 0
  flushed = 0
  refuse = new Set<string>()
  throwOn = new Set<string>()
  /** Changes what a write leaves, as an engine that does not keep an attribute would. */
  alter: ((v: StoredValue) => StoredValue) | null = null
  onWrite: (() => void | Promise<void>) | null = null
  constructor(values: StoredValue[]) { for (const v of values) this.held.set(keyOf(v), v) }
  page(): StorePage {
    this.opened++
    return {
      values: async () => [...this.held.values()].map((v) => ({ ...v })),
      write: async (p) => {
        this.writes.push(p)
        await this.onWrite?.()
        const name = String(p.name)
        if (this.throwOn.has(name)) throw new Error(`refused ${String(p.value)}`)
        if (this.refuse.has(name)) return false
        const next = { session: false, ...p } as unknown as StoredValue
        this.held.set(keyOf(next), this.alter ? this.alter(next) : next)
        return true
      },
      flush: async () => { this.flushed++ },
      close: () => { this.closed++ },
    }
  }
}

function world(stores: Record<string, FakeStore>, over: Partial<RewriteDeps> = {}) {
  let record: RewriteRecord = { done: [], complete: false }
  const lines: string[] = []
  const sessions = new Map(Object.keys(stores).map((name) => [name, { name }]))
  const keyReady = vi.fn(async () => true)
  const listed = vi.fn(async () => Object.keys(stores))
  const deps: RewriteDeps = {
    stores: listed,
    record: { read: async () => record, write: async (r) => { record = { done: [...r.done], complete: r.complete } } },
    keyReady,
    sessionOf: (name) => sessions.get(name)!,
    open: async (name) => stores[name].page(),
    busy: () => false,
    stopping: () => false,
    nowSeconds: () => NOW,
    log: (l) => { lines.push(l) },
    ...over,
  }
  return { deps, lines, keyReady, listed, sessionOf: (n: string) => sessions.get(n)!, record: () => record }
}

describe('a store of an earlier version is saved again once', () => {
  it('writes each lasting value with every attribute as it was', async () => {
    const values = [
      value(),
      value({ name: 'host-only', domain: 'app.example.test', sameSite: 'Lax', httpOnly: false, priority: 'High' }),
      value({ name: 'strict', path: '/a/b', sameSite: 'Strict', secure: false, sourceScheme: 'NonSecure', sourcePort: 80, priority: 'Low' }),
      value({ name: 'apart', sameSite: 'None', partitionKey: { topLevelSite: 'https://other.example', hasCrossSiteAncestor: true } }),
    ]
    const store = new FakeStore(values)
    const w = world({ 'account-a': store })
    await rewriteStores(w.deps)
    expect(store.writes).toEqual(values.map(({ session: _session, ...v }) => v))
    expect('sameSite' in store.writes[0]).toBe(false)
    expect(w.record()).toEqual({ done: ['account-a'], complete: true })
    expect(store.flushed).toBe(1)
    expect(store.closed).toBe(1)
  })

  it('leaves alone what is never on disk: a session value, an expired one, one of an opaque partition', async () => {
    const store = new FakeStore([
      value({ name: 'for-this-run', session: true, expires: -1 }),
      value({ name: 'over', expires: NOW - 1 }),
      value({ name: 'opaque', partitionKeyOpaque: true }),
      value({ name: 'kept' }),
    ])
    const w = world({ 'account-a': store })
    await rewriteStores(w.deps)
    expect(store.writes.map((p) => p.name)).toEqual(['kept'])
    expect(w.record().complete).toBe(true)
  })

  it('does nothing at the next start: no key asked for, no store listed or opened', async () => {
    const store = new FakeStore([value()])
    const w = world({ 'account-a': store })
    await rewriteStores(w.deps)
    w.keyReady.mockClear()
    w.listed.mockClear()
    await rewriteStores(w.deps)
    expect(store.opened).toBe(1)
    expect(w.keyReady).not.toHaveBeenCalled()
    expect(w.listed).not.toHaveBeenCalled()
  })

  it('marks a computer with nothing to save as done without asking for the key', async () => {
    const w = world({})
    await rewriteStores(w.deps)
    expect(w.keyReady).not.toHaveBeenCalled()
    expect(w.record()).toEqual({ done: [], complete: true })
  })

  it('opens nothing when the key store gives no key, and tries again at the next start', async () => {
    const store = new FakeStore([value()])
    const w = world({ 'account-a': store })
    w.keyReady.mockResolvedValueOnce(false)
    await rewriteStores(w.deps)
    expect(store.opened).toBe(0)
    expect(w.record()).toEqual({ done: [], complete: false })
    await rewriteStores(w.deps)
    expect(w.record().complete).toBe(true)
  })

  it('leaves a store with a sign-in or an open page of it, and saves it at a later start', async () => {
    const stores = { 'account-a': new FakeStore([value()]), 'account-b': new FakeStore([value()]) }
    let open = true
    const w = world(stores, { busy: (name) => open && name === 'account-a' })
    await rewriteStores(w.deps)
    expect(stores['account-a'].opened).toBe(0)
    expect(w.record()).toEqual({ done: ['account-b'], complete: false })
    open = false
    await rewriteStores(w.deps)
    expect(stores['account-a'].opened).toBe(1)
    expect(stores['account-b'].opened).toBe(1)
    expect(w.record().complete).toBe(true)
  })

  it('stops writing a store the moment a page of it opens', async () => {
    const store = new FakeStore([value({ name: 'one' }), value({ name: 'two' })])
    let pageOpen = false
    store.onWrite = () => { pageOpen = true }
    const w = world({ 'account-a': store }, { busy: () => pageOpen })
    await rewriteStores(w.deps)
    expect(store.writes).toHaveLength(1)
    expect(w.record()).toEqual({ done: [], complete: false })
    expect(store.closed).toBe(1)
  })

  it('stops at a quit, between two values and between two stores', async () => {
    const stores = { 'account-a': new FakeStore([value({ name: 'one' }), value({ name: 'two' })]), 'account-b': new FakeStore([value()]) }
    let quitting = false
    stores['account-a'].onWrite = () => { quitting = true }
    const w = world(stores, { stopping: () => quitting })
    await rewriteStores(w.deps)
    expect(stores['account-a'].writes).toHaveLength(1)
    expect(stores['account-b'].opened).toBe(0)
    expect(w.record().complete).toBe(false)
  })

  it('does not mark a store with a value that could not be written, writes the rest, and goes on', async () => {
    const stores = {
      'account-a': new FakeStore([value({ name: 'refused' }), value({ name: 'thrown' }), value({ name: 'fine' })]),
      'account-b': new FakeStore([value()]),
    }
    stores['account-a'].refuse.add('refused')
    stores['account-a'].throwOn.add('thrown')
    const w = world(stores)
    await rewriteStores(w.deps)
    expect(stores['account-a'].writes.map((p) => p.name)).toEqual(['refused', 'thrown', 'fine'])
    expect(w.record()).toEqual({ done: ['account-b'], complete: false })
  })

  it.each([
    ['the value', (v: StoredValue) => ({ ...v, value: 'other' })],
    ['host only', (v: StoredValue) => ({ ...v, domain: v.domain.replace(/^\./, '') })],
    ['same site', (v: StoredValue) => ({ ...v, sameSite: 'Strict' })],
    ['the expiry', (v: StoredValue) => ({ ...v, expires: v.expires - 100 })],
    ['the partition', (v: StoredValue) => ({ ...v, partitionKey: { topLevelSite: 'https://else.example', hasCrossSiteAncestor: false } })],
  ])('does not mark a store whose values read back changed in %s', async (_what, alter) => {
    const store = new FakeStore([value()])
    store.alter = alter
    const w = world({ 'account-a': store })
    await rewriteStores(w.deps)
    expect(w.record()).toEqual({ done: [], complete: false })
  })

  it('ends a store whose write is not answered in time, and goes on to the next store', async () => {
    const stores = { 'account-a': new FakeStore([value({ name: 'one' }), value({ name: 'two' })]), 'account-b': new FakeStore([value()]) }
    stores['account-a'].onWrite = () => new Promise<void>(() => {})
    const w = world(stores)
    vi.useFakeTimers()
    try {
      const run = rewriteStores(w.deps)
      await vi.advanceTimersByTimeAsync(60_000)
      await run
    } finally {
      vi.useRealTimers()
    }
    expect(stores['account-a'].writes).toHaveLength(1)
    expect(stores['account-a'].closed).toBe(1)
    expect(w.record()).toEqual({ done: ['account-b'], complete: false })
  })

  it('closes a page that arrives after its store was given up on', async () => {
    const store = new FakeStore([value()])
    let arrive!: () => void
    const w = world({ 'account-a': store }, { open: () => new Promise<StorePage>((done) => { arrive = () => done(store.page()) }) })
    vi.useFakeTimers()
    try {
      const run = rewriteStores(w.deps)
      await vi.advanceTimersByTimeAsync(60_000)
      await run
    } finally {
      vi.useRealTimers()
    }
    arrive()
    await new Promise((turned) => setImmediate(turned))
    expect(store.closed).toBe(1)
    expect(w.record()).toEqual({ done: [], complete: false })
  })

  it('stops nothing when a store cannot be opened', async () => {
    const stores = { 'account-a': new FakeStore([value()]), 'account-b': new FakeStore([value()]) }
    const w = world(stores, { open: async (name) => { if (name === 'account-a') throw new Error('gone'); return stores['account-b'].page() } })
    await expect(rewriteStores(w.deps)).resolves.toBeUndefined()
    expect(w.record()).toEqual({ done: ['account-b'], complete: false })
  })

  it('logs counts only: no name, value, domain or store', async () => {
    const store = new FakeStore([value({ name: 'thrown-name', value: 'made-up-secret' })])
    store.throwOn.add('thrown-name')
    const w = world({ 'account-private-id': store })
    await rewriteStores(w.deps)
    expect(w.lines.length).toBeGreaterThan(0)
    expect(w.lines.join('\n')).not.toMatch(/thrown-name|made-up|example\.test|account-private-id/)
    expect(w.lines.join('\n')).toContain('0 of 1')
  })
})

describe('the log line says why a store was left', () => {
  const line = (saved: number, of: number, why = '') =>
    `[account-web] browser sign-ins: ${saved} of ${of} store(s) saved again under this computer's key, ${of - saved} left for the next start${why}`
  async function run(deps: RewriteDeps): Promise<void> {
    vi.useFakeTimers()
    try {
      const saving = rewriteStores(deps)
      await vi.advanceTimersByTimeAsync(60_000)
      await saving
    } finally {
      vi.useRealTimers()
    }
  }

  it.each<[string, string, (store: FakeStore) => Partial<RewriteDeps>]>([
    ['the page could not be opened', 'an open that fails', () => ({ open: async () => { throw new Error('private-detail') } })],
    ['the page could not be opened', 'a store the key door keeps shut', () => ({ busy: () => 'shut' })],
    ['the engine did not answer', 'a page never opened', () => ({ open: () => new Promise<StorePage>(() => {}) })],
    ['the engine did not answer', 'a write never answered', (s) => { s.onWrite = () => new Promise<void>(() => {}); return {} }],
    ['a sign-in or an open page of that store', 'one before it starts', () => ({ busy: () => true })],
    ['a sign-in or an open page of that store', 'one during it', (s) => { let open = false; s.onWrite = () => { open = true }; return { busy: () => open } }],
    ['a clear or the app closing', 'a quit', () => ({ stopping: () => true })],
    ['the engine did not answer', 'an engine error after the open', (s) => ({ open: async () => ({ ...s.page(), values: async () => { throw new Error('private-detail') } }) })],
    ['a value was not taken', 'a write refused', (s) => { s.refuse.add('one'); return {} }],
    ['the values read back differently', 'a value changed', (s) => { s.alter = (v) => ({ ...v, value: 'other' }); return {} }],
  ])('%s: %s', async (why, _case, setUp) => {
    const store = new FakeStore([value({ name: 'one' })])
    const w = world({ 'account-a': store }, setUp(store))
    await run(w.deps)
    expect(w.lines).toEqual([line(0, 1, ` (${why}: 1)`)])
  })

  it('a clear of the store while it is being saved', async () => {
    const store = new FakeStore([value({ name: 'one' })])
    const w = world({ 'account-a': store })
    store.onWrite = () => { void yieldRewriteOf(w.sessionOf('account-a')) }
    await run(w.deps)
    expect(w.lines).toEqual([line(0, 1, ' (a clear or the app closing: 1)')])
  })

  it('counts each reason, the stores a quit never reached among them', async () => {
    const stores = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((n) => [n, new FakeStore([value({ name: 'one' })])]))
    stores.a.refuse.add('one')
    stores.c.refuse.add('one')
    let quitting = false
    stores.d.onWrite = () => { quitting = true }
    const w = world(stores, { stopping: () => quitting })
    await run(w.deps)
    expect(w.lines).toEqual([line(1, 5, ' (a value was not taken: 2; a clear or the app closing: 2)')])
  })

  it('counts every store a quit never reached, not one for all of them', async () => {
    const stores = Object.fromEntries(['a', 'b', 'c'].map((n) => [n, new FakeStore([value({ name: 'one' })])]))
    let quitting = false
    stores.a.onWrite = () => { quitting = true }
    const w = world(stores, { stopping: () => quitting })
    await run(w.deps)
    expect(w.lines).toEqual([line(0, 3, ' (a clear or the app closing: 3)')])
  })

  it('and says nothing more when every store was saved', async () => {
    const w = world({ 'account-a': new FakeStore([value()]) })
    await run(w.deps)
    expect(w.lines).toEqual([line(1, 1)])
  })
})

describe('a sign-out, a delete or a closed tab clears a store while it is being saved', () => {
  it('stops the writes and waits for the one under way, so nothing comes back after the clear', async () => {
    const store = new FakeStore([value({ name: 'one' }), value({ name: 'two' })])
    const w = world({ 'account-a': store })
    let release!: () => void
    const held = new Promise<void>((r) => { release = r })
    let writing!: () => void
    const inWrite = new Promise<void>((r) => { writing = r })
    store.onWrite = () => { writing(); return held }
    const run = rewriteStores(w.deps)
    await inWrite
    let cleared = false
    const clear = yieldRewriteOf(w.sessionOf('account-a'))!.then(() => { store.held.clear(); cleared = true })
    await new Promise((r) => setImmediate(r))
    expect(cleared).toBe(false)
    release()
    await clear
    await run
    expect(store.writes).toHaveLength(1)
    expect(store.held.size).toBe(0)
    expect(w.record().complete).toBe(false)
  })

  it('has nothing to wait for on another store, or with no save under way', () => {
    expect(yieldRewriteOf({})).toBeNull()
    const turn = beginRewriteTurn({ name: 'account-a' })
    expect(yieldRewriteOf({ name: 'account-a' })).toBeNull()
    turn.end()
  })

  it('gives up its wait in the end, so a clear never hangs on it', async () => {
    vi.useFakeTimers()
    try {
      const target = {}
      const turn = beginRewriteTurn(target)
      let over = false
      void yieldRewriteOf(target)!.then(() => { over = true })
      await vi.advanceTimersByTimeAsync(20_000)
      expect(over).toBe(true)
      expect(turn.stopped()).toBe(true)
      turn.end()
    } finally {
      vi.useRealTimers()
    }
  })

  it('is asked before every clear of a browser store in the app', () => {
    const root = resolve(__dirname, '../../src/main')
    const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []))
    const short = sources(root).flatMap((file) => {
      const text = readFileSync(file, 'utf8')
      const clears = (text.match(/\.clearStorageData\(/g) ?? []).length
      const asks = (text.match(/yieldRewriteOf\(\w/g) ?? []).length
      return clears > asks ? [`${relative(root, file).split(sep).join('/')}: ${clears} clears, ${asks} asked`] : []
    })
    expect(short).toEqual([])
  })
})

const dir = mkdtempSync(join(tmpdir(), 'aicc-store-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('which stores there are', () => {
  it('lists the default store and every partition that holds one', async () => {
    const data = join(dir, 'data')
    const file = (...parts: string[]) => {
      mkdirSync(join(data, ...parts.slice(0, -1)), { recursive: true })
      writeFileSync(join(data, ...parts), 'x')
    }
    file('Network', 'Cookies')
    file('Partitions', 'account-a', 'Network', 'Cookies')
    file('Partitions', 'webview-tab1', 'Cookies')
    file('Partitions', 'no-store', 'Preferences')
    file('Partitions', 'Not A Store Name', 'Network', 'Cookies')
    file('Partitions', 'a-file')
    file('elsewhere', 'Network', 'Cookies')
    expect((await storesUnder(data)).sort()).toEqual(['', 'account-a', 'webview-tab1'])
    expect(await storesUnder(join(dir, 'nothing'))).toEqual([])
  })
})

describe('a store that cannot be looked at is not no store', () => {
  it.each(['EACCES', 'EIO', 'EPERM'])('lets %s through, so the record stays incomplete and the next start tries again', async (code) => {
    const data = join(dir, `looked-${code}`)
    mkdirSync(join(data, 'Partitions', 'denied-store'), { recursive: true })
    denied.code = code
    await expect(storesUnder(data)).rejects.toMatchObject({ code })
    const w = world({})
    await expect(rewriteStores({ ...w.deps, stores: () => storesUnder(data) })).rejects.toMatchObject({ code })
    expect(w.record()).toEqual({ done: [], complete: false })
  })

  it.each(['ENOENT', 'ENOTDIR'])('reads %s as no store', async (code) => {
    const data = join(dir, `absent-${code}`)
    mkdirSync(join(data, 'Partitions', 'denied-store'), { recursive: true })
    denied.code = code
    expect(await storesUnder(data)).toEqual([])
  })

  it('reads a Partitions that is a file as no partitions', async () => {
    const data = join(dir, 'a-file-there')
    mkdirSync(data, { recursive: true })
    writeFileSync(join(data, 'Partitions'), 'x')
    expect(await storesUnder(data)).toEqual([])
  })
})

describe('the record of what was saved', () => {
  it('reads an absent or damaged record as nothing done, and keeps what is written', async () => {
    const file = join(dir, 'record', 'browser-store.json')
    const record = recordAt(file)
    expect(await record.read()).toEqual({ done: [], complete: false })
    mkdirSync(join(dir, 'record'), { recursive: true })
    for (const text of ['', '{', '[]', '{"version":2,"done":[],"complete":true}', '{"version":1,"done":"all","complete":true}']) {
      writeFileSync(file, text)
      expect(await record.read(), text).toEqual({ done: [], complete: false })
    }
    await record.write({ done: ['', 'account-a'], complete: true })
    expect(await record.read()).toEqual({ done: ['', 'account-a'], complete: true })
    expect(readdirSync(join(dir, 'record'))).toEqual(['browser-store.json'])
  })
})

describe('when it starts', () => {
  it('waits for the sessions to be back, and runs once', async () => {
    vi.useFakeTimers()
    try {
      const run = vi.fn()
      const word = afterRestore(run, 1000, 3000)
      word(true)
      await vi.advanceTimersByTimeAsync(5000)
      expect(run).not.toHaveBeenCalled()
      word(false)
      await vi.advanceTimersByTimeAsync(500)
      word(true)
      await vi.advanceTimersByTimeAsync(5000)
      expect(run).not.toHaveBeenCalled()
      word(false)
      await vi.advanceTimersByTimeAsync(1000)
      expect(run).toHaveBeenCalledTimes(1)
      word(true)
      word(false)
      await vi.advanceTimersByTimeAsync(5000)
      expect(run).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('starts on its own when the window says no word at all, as a start with no splash does', async () => {
    vi.useFakeTimers()
    try {
      const run = vi.fn()
      afterRestore(run, 1000, 3000)
      await vi.advanceTimersByTimeAsync(2999)
      expect(run).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(run).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
