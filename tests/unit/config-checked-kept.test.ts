/**
 * The settings readers that must know WHY a read gave nothing (readConfigChecked)
 * answer from the kept text too (FRZ40, 2.1.3-beta.40), when they ask for it:
 * `{ kept: true }`, only for a key in KEPT_CONFIG_KEYS, outcome 'ok'.
 *
 * Why: beta.39 made readConfig('settings') answer from memory, but eight callers read
 * settings.json through readConfigChecked, about 612 reads an hour in beta.38, and
 * each is a call that waits for the drive on the main thread. The rules of the kept
 * text are config-kept.ts's (a) to (f); this file proves the checked read follows
 * them, with `fs` wrapped as in config-manager-memory.test.ts: every synchronous
 * call is counted, and while `h.stalled` is set each one throws.
 *
 * The option is given WITHOUT a default: persist-latch.ts (its recovery read) and the
 * renderer's bulk load must see the file itself, so a read without the option reads
 * the file every time (the control cases below).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { join } from 'path'
import { tmpdir } from 'os'
import { readFileSync } from 'fs'

const h = vi.hoisted(() => ({
  /** While true, every synchronous fs call throws (the drive does not answer). */
  stalled: false,
  /** Every synchronous fs call made while `watch` is true, by name. */
  watch: false,
  calls: [] as string[],
  pending: 0,
  failWrite: false,
}))

vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const wrapped: Record<string, unknown> = { ...real }
  for (const name of Object.keys(real)) {
    const fn = (real as Record<string, unknown>)[name]
    if (!name.endsWith('Sync') || typeof fn !== 'function') continue
    wrapped[name] = (...args: unknown[]) => {
      if (h.watch) h.calls.push(name)
      if (h.stalled) throw Object.assign(new Error(`the drive did not answer (${name})`), { code: 'EIO' })
      return (fn as (...a: unknown[]) => unknown)(...args)
    }
  }
  return { ...wrapped, default: wrapped }
})

function track<T>(p: Promise<T>): Promise<T> {
  h.pending++
  return p.finally(() => { h.pending-- })
}

vi.mock('fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs/promises')>()
  const stat = (...a: Parameters<typeof real.stat>) => track(real.stat(...a))
  return { ...real, default: { ...real, stat }, stat }
})

// The check's read runs on a worker thread in the app (config-read-offthread.ts), which the
// test isolation guard refuses: here it is a plain asynchronous read of the same file.
vi.mock('../../src/main/config-read-offthread', async () => {
  const real = await vi.importActual<typeof import('fs/promises')>('fs/promises')
  return { readTextOffThread: (file: string) => track(real.readFile(file, 'utf-8')) }
})

// account-profiles' write helpers stand in with what they do for these paths: stage, then
// rename. (The real ones harden the folder's ACL, which a unit test must not.)
vi.mock('../../src/main/account-profiles', async () => {
  const fs = await vi.importActual<typeof import('fs')>('fs')
  return {
    atomicWriteSecure: (file: string, data: string) => {
      if (h.failWrite) throw Object.assign(new Error('the save did not land'), { code: 'EIO' })
      const staged = `${file}.stub.tmp`
      fs.writeFileSync(staged, data, { flag: 'w' })
      fs.renameSync(staged, file)
    },
    mkdirSecure: (dir: string) => { fs.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => {},
    // ensureConfigDir calls this one since the access-list change of beta.40.
    hardenCredentialDirForWrite: () => true,
    hardenCredentialFile: () => {},
  }
})

import { getResourcesDirectory } from '../../src/main/ipc/setup-handlers'
import { KEPT_CHECK_EVERY_MS } from '../../src/main/config-kept'
import { readConfig, readConfigChecked, writeConfig } from '../../src/main/config-manager'

const realFs = await vi.importActual<typeof import('fs')>('fs')
const T0 = 5_000_000_000_000
const OPTS = { quarantineUnparseable: false, kept: true } as const

let roots: string[] = []
let fileTime = 1_900_000_000

function makeRoot(settings?: unknown): string {
  const root = realFs.mkdtempSync(join(tmpdir(), 'kept-checked-'))
  roots.push(root)
  realFs.mkdirSync(join(root, 'CONFIG'), { recursive: true })
  if (settings !== undefined) editOutside(root, settings)
  return root
}

function editOutside(root: string, value: unknown, rawText?: string): void {
  const file = join(root, 'CONFIG', 'settings.json')
  realFs.writeFileSync(file, rawText ?? JSON.stringify(value, null, 2))
  fileTime += 60
  realFs.utimesSync(file, fileTime, fileTime)
}

function use(root: string): void {
  vi.mocked(getResourcesDirectory).mockReturnValue(root)
}

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setImmediate(r))
    while (h.pending > 0) await new Promise((r) => setTimeout(r, 2))
  }
}

beforeEach(() => {
  h.stalled = false
  h.watch = false
  h.calls = []
  h.failWrite = false
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
})

afterEach(() => {
  vi.useRealTimers()
  for (const r of roots) { try { realFs.rmSync(r, { recursive: true, force: true }) } catch { /* the temp root is swept */ } }
  roots = []
})

describe('{ kept: true } answers from the kept text', () => {
  it('100 reads after one good read make no file call (today 100 reads of the file)', () => {
    use(makeRoot({ theme: 'dark', watchdog: { enabled: true } }))
    expect(readConfigChecked('settings', OPTS)).toEqual({ value: { theme: 'dark', watchdog: { enabled: true } }, outcome: 'ok' })
    h.watch = true
    for (let i = 0; i < 100; i++) {
      expect(readConfigChecked<{ theme: string }>('settings', OPTS).value?.theme).toBe('dark')
    }
    expect(h.calls).toEqual([])
  })

  it('and a drive that does not answer does not hold it: a thousand reads, none waits', () => {
    use(makeRoot({ theme: 'dark' }))
    readConfigChecked('settings', OPTS)
    h.stalled = true
    h.watch = true
    for (let i = 0; i < 1000; i++) expect(readConfigChecked<{ theme: string }>('settings', OPTS).outcome).toBe('ok')
    expect(h.calls).toEqual([])
  })

  it('a read the readConfig side kept is answered too (one memory for both)', () => {
    use(makeRoot({ n: 1 }))
    // The first read in a run is readConfig's, as at the start of the app.
    expect(readConfig('settings')).toEqual({ n: 1 })
    h.watch = true
    expect(readConfigChecked('settings', OPTS)).toEqual({ value: { n: 1 }, outcome: 'ok' })
    expect(h.calls).toEqual([])
  })

  it('the app\'s own write is seen by the next one, with no file call', () => {
    const root = makeRoot({ n: 1 })
    use(root)
    expect(readConfigChecked('settings', OPTS).value).toEqual({ n: 1 })
    expect(writeConfig('settings', { n: 2, list: [1, 2] })).toBe(true)
    h.watch = true
    expect(readConfigChecked('settings', OPTS)).toEqual({ value: { n: 2, list: [1, 2] }, outcome: 'ok' })
    expect(h.calls).toEqual([])
    expect(JSON.parse(readFileSync(join(root, 'CONFIG', 'settings.json'), 'utf-8'))).toEqual({ n: 2, list: [1, 2] })
  })

  it('a write that did not land leaves what was kept as it was', () => {
    use(makeRoot({ n: 1 }))
    expect(readConfigChecked('settings', OPTS).value).toEqual({ n: 1 })
    h.failWrite = true
    expect(writeConfig('settings', { n: 2 })).toBe(false)
    expect(readConfigChecked('settings', OPTS).value).toEqual({ n: 1 })
  })

  it('an outside change is seen after the check config-kept.ts (d) describes, read off the main thread', async () => {
    const root = makeRoot({ n: 1 })
    use(root)
    readConfigChecked('settings', OPTS)
    await settle()
    editOutside(root, { n: 2, pad: 'xxxxxxxxxxxxxxxx' })
    vi.setSystemTime(Date.now() + KEPT_CHECK_EVERY_MS)
    h.watch = true
    expect(readConfigChecked('settings', OPTS).value).toEqual({ n: 1 }) // starts the check, answers at once
    await settle()
    expect(readConfigChecked('settings', OPTS).value).toEqual({ n: 2, pad: 'xxxxxxxxxxxxxxxx' })
    expect(h.calls).toEqual([])
  })

  it('a changed resources folder reads the new folder\'s file, never the kept one', () => {
    use(makeRoot({ where: 'first' }))
    expect(readConfigChecked('settings', OPTS).value).toEqual({ where: 'first' })
    use(makeRoot({ where: 'second' }))
    expect(readConfigChecked('settings', OPTS).value).toEqual({ where: 'second' })
  })

  it('a caller that changes what it got changes nothing else (a fresh parse each time)', () => {
    use(makeRoot({ list: [1, 2], nested: { a: 1 } }))
    const first = readConfigChecked<{ list: number[]; nested: { a: number } }>('settings', OPTS).value!
    first.list.push(99)
    first.nested.a = 7
    expect(readConfigChecked('settings', OPTS).value).toEqual({ list: [1, 2], nested: { a: 1 } })
    const a = readConfigChecked('settings', OPTS).value
    const b = readConfigChecked('settings', OPTS).value
    expect(a).not.toBe(b)
  })
})

describe('with nothing kept it reads the file as it does today', () => {
  it('absent is absent, and the first good read is kept', () => {
    const root = makeRoot()
    use(root)
    expect(readConfigChecked('settings', OPTS)).toEqual({ value: null, outcome: 'absent' })
    // Absent is never kept: the file appears, and the next read finds it.
    editOutside(root, { n: 1 })
    expect(readConfigChecked('settings', OPTS)).toEqual({ value: { n: 1 }, outcome: 'ok' })
    h.watch = true
    readConfigChecked('settings', OPTS)
    expect(h.calls).toEqual([])
  })

  it('an unparseable file is unparseable, never kept, and read again at the next call', () => {
    const root = makeRoot()
    use(root)
    editOutside(root, null, '{ not json')
    expect(readConfigChecked('settings', OPTS)).toEqual({ value: null, outcome: 'unparseable' })
    h.watch = true
    expect(readConfigChecked('settings', OPTS)).toEqual({ value: null, outcome: 'unparseable' })
    expect(h.calls.length).toBeGreaterThan(0)
  })

  it('an unreadable file is failed, never kept', () => {
    use(makeRoot({ n: 1 }))
    h.stalled = true
    expect(readConfigChecked('settings', OPTS)).toEqual({ value: null, outcome: 'failed' })
    h.stalled = false
    expect(readConfigChecked('settings', OPTS)).toEqual({ value: { n: 1 }, outcome: 'ok' })
  })
})

describe('what the option does not reach', () => {
  it('WITHOUT the option the file is read every time (the control; persist-latch and the bulk load must see the file)', () => {
    use(makeRoot({ n: 1 }))
    readConfigChecked('settings', { quarantineUnparseable: false })
    h.watch = true
    for (let i = 0; i < 100; i++) readConfigChecked('settings', { quarantineUnparseable: false })
    expect(h.calls.filter((c) => c === 'readFileSync')).toHaveLength(100)
  })

  it('without the option a read does not answer from what readConfig kept, and sees an outside edit at once', () => {
    const root = makeRoot({ n: 1 })
    use(root)
    readConfigChecked('settings', OPTS) // kept
    editOutside(root, { n: 2 })
    expect(readConfigChecked('settings')).toEqual({ value: { n: 2 }, outcome: 'ok' })
  })

  it('a key that is not kept ignores the option', () => {
    const root = makeRoot({ n: 1 })
    use(root)
    // 'commands' is not in KEPT_CONFIG_KEYS ('configs' joined it in FRZ40 pull request 2).
    realFs.writeFileSync(join(root, 'CONFIG', 'commands.json'), '[]')
    readConfigChecked('commands', OPTS)
    h.watch = true
    for (let i = 0; i < 10; i++) readConfigChecked('commands', OPTS)
    expect(h.calls.filter((c) => c === 'readFileSync')).toHaveLength(10)
  })
})

describe('who asks for it', () => {
  const read = (rel: string): string => realFs.readFileSync(join(__dirname, '..', '..', rel), 'utf-8')
  // Every reader of settings that only needs the value (or the outcome of a first read) asks for the kept text.
  const KEPT_READERS = [
    'src/main/conductor-tools-switch.ts',
    'src/main/index.ts',
    'src/main/provider-accounts.ts',
    'src/main/providers/compose.ts',
    'src/main/tokenomics/tokenomics-service.ts',
    'src/main/ipc/upgrade-move-handlers.ts',
  ]
  const callsOf = (text: string): string[] => text.split('\n').filter((l) => /readConfigChecked(?:<[^(]*>)?\(\s*'settings'/.test(l))

  it('every one of the eight calls of readConfigChecked(\'settings\', ...) in these files carries kept: true', () => {
    let total = 0
    for (const rel of KEPT_READERS) {
      const calls = callsOf(read(rel))
      expect(calls.length, `${rel} has a settings read`).toBeGreaterThan(0)
      for (const line of calls) expect(line, `${rel}: ${line.trim()}`).toMatch(/kept:\s*true/)
      total += calls.length
    }
    // Eight since 2.1.3-beta.44: the session helper reads no setting (nine from beta.43,
    // when index.ts began to read the account names the app log writes, #849).
    expect(total).toBe(8)
  })

  it('persist-latch and the read before a write must see the file: they never ask for the kept text', () => {
    expect(read('src/main/persist-latch.ts')).not.toMatch(/kept:\s*true/)
    const manager = read('src/main/config-manager.ts')
    // The option is defined here and read by readConfigChecked; no call inside the file passes it.
    expect(manager.split('\n').filter((l) => /readConfigChecked(?:<[^(]*>)?\(/.test(l) && /kept:\s*true/.test(l))).toEqual([])
  })
})
