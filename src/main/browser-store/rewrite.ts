/**
 * rewrite.ts: the built-in browser keeps its sign-ins encrypted with this
 * computer's own key store (2.1.3-beta.43, lane WEBS43; the switch is in
 * package.json build.electronFuses). A store of an earlier version is saved
 * again once: every lasting value set again with every attribute it had.
 *
 * The rules: one store at a time; never beside a sign-in or an open page of
 * that store; a clear of the store comes first (rewrite-yield.ts); a store
 * that could not be saved whole stays as it was, keeps working and is tried at
 * the next start; a store saved whole is marked in a record of the app's own.
 * Nothing here logs a name, a value, a domain or a store: counts only.
 *
 * Electron is behind RewriteDeps (wiring.ts). No default export.
 */
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { beginRewriteTurn } from './rewrite-yield'

/** One value of a store, as the engine's own protocol answers it. */
export interface StoredValue {
  name: string
  value: string
  /** With a leading dot for a whole domain, without one for a host alone. */
  domain: string
  path: string
  /** Seconds since 1970; -1 for a value of this run only. */
  expires: number
  httpOnly: boolean
  secure: boolean
  session: boolean
  sameSite?: string
  priority?: string
  sourceScheme?: string
  sourcePort?: number
  partitionKey?: { topLevelSite: string; hasCrossSiteAncestor: boolean }
  partitionKeyOpaque?: boolean
}

/** A store opened to be read and written. */
export interface StorePage {
  values(): Promise<StoredValue[]>
  /** Set one value; false when the engine did not take it. */
  write(value: Record<string, unknown>): Promise<boolean>
  flush(): Promise<void>
  close(): void
  /** The page that does the reading: not a page of the user's on this store. */
  readonly page?: unknown
}

export interface RewriteRecord { done: string[]; complete: boolean }

export interface RewriteDeps {
  /** The stores there are: '' the default one, else a partition's folder name. */
  stores(): Promise<string[]>
  record: { read(): Promise<RewriteRecord>; write(record: RewriteRecord): Promise<void> }
  /** Whether the computer's key store gives the engine a key now. */
  keyReady(): Promise<boolean>
  /** The session object a store's clears are asked of. */
  sessionOf(store: string): object
  open(store: string): Promise<StorePage>
  /** A sign-in under way, or a page other than `own` on this store; 'shut' when the key door does not open the store. */
  busy(store: string, own: StorePage | null): boolean | 'shut'
  /** The app is quitting. */
  stopping(): boolean
  nowSeconds(): number
  log(message: string): void
}

/** How long one call to the engine may take before its store is left for the next start. */
const CALL_MS = 15_000
const NO_ANSWER = new Error('no answer')

export function within<T>(call: Promise<T>): Promise<T> {
  return new Promise((done, failed) => {
    const timer = setTimeout(() => failed(NO_ANSWER), CALL_MS)
    timer.unref?.()
    call.then(
      (v) => { clearTimeout(timer); done(v) },
      (err) => { clearTimeout(timer); failed(err) },
    )
  })
}

/** A value of this run only, an expired one and one of an opaque partition are never on disk: left alone. */
const lasting = (v: StoredValue, now: number): boolean => !v.session && !v.partitionKeyOpaque && v.expires > now

const identity = (v: StoredValue): string => JSON.stringify([v.name, v.domain, v.path, v.partitionKey?.topLevelSite ?? null, v.partitionKey?.hasCrossSiteAncestor ?? null])

/** What a set is handed: every attribute the value had. An attribute it did not have is left out. */
function asSet(v: StoredValue): Record<string, unknown> {
  const out: Record<string, unknown> = { name: v.name, value: v.value, domain: v.domain, path: v.path, expires: v.expires, httpOnly: v.httpOnly, secure: v.secure }
  for (const key of ['sameSite', 'priority', 'sourceScheme', 'sourcePort', 'partitionKey'] as const) {
    if (v[key] !== undefined) out[key] = v[key]
  }
  return out
}

/**
 * Every value written reads back as it was, and nothing new stands beside it.
 * The reading is the engine's own, of what it holds in memory: it is not a
 * reading of the file. The file's writing is asked for by flush, which gives no
 * word of whether the engine committed it.
 */
function readsBack(wanted: StoredValue[], before: StoredValue[], after: StoredValue[], now: number): boolean {
  if (after.length > before.length) return false
  const held = new Map(after.map((v) => [identity(v), v]))
  return wanted.filter((v) => lasting(v, now)).every((v) => {
    const got = held.get(identity(v))
    return !!got
      && got.value === v.value && got.secure === v.secure && got.httpOnly === v.httpOnly
      && got.sameSite === v.sameSite && got.priority === v.priority
      && got.sourceScheme === v.sourceScheme && got.sourcePort === v.sourcePort
      && Math.abs(got.expires - v.expires) <= 1
  })
}

/* Why a store is left, in the log's words: never a store, a name or a value. */
const UNOPENED = 'the page could not be opened'
const SHUT = 'the key store did not answer'
const SILENT = 'the engine did not answer'
const CLOSING = 'a clear or the app closing'

function inUse(deps: RewriteDeps, store: string, own: StorePage | null): string | null {
  const busy = deps.busy(store, own)
  return busy === 'shut' ? SHUT : busy ? 'a sign-in or an open page of that store' : null
}

/** Save one store again. Null when every lasting value was written and reads back as it was, else why it is left. */
async function saveAgain(deps: RewriteDeps, store: string): Promise<string | null> {
  const turn = beginRewriteTurn(deps.sessionOf(store))
  let open: StorePage | null = null
  const halt = (): string | null => (turn.stopped() || deps.stopping() ? CLOSING : inUse(deps, store, open))
  // What an error that is no timeout means at this point.
  let failure = UNOPENED
  try {
    const opening = deps.open(store)
    open = await within(opening).catch((err) => {
      // A page that arrives after its store was given up on is closed here: nothing else would.
      opening.then((late) => late.close(), () => {})
      throw err
    })
    failure = SILENT
    let why = halt()
    if (why) return why
    const before = await within(open.values())
    const wanted = before.filter((v) => lasting(v, deps.nowSeconds()))
    let failed = 0
    for (const value of wanted) {
      // Asked before every write, with no wait between the asking and the write.
      if ((why = halt())) return why
      try {
        if (!(await within(open.write(asSet(value))))) failed++
      } catch (err) {
        // A write not answered in time ends this store's save: each one after it could wait as long.
        if (err === NO_ANSWER) return SILENT
        failed++
      }
    }
    if ((why = halt())) return why
    const after = await within(open.values())
    await within(open.flush())
    if (failed > 0) return 'a value was not taken'
    return readsBack(wanted, before, after, deps.nowSeconds()) ? null : 'the values read back differently'
  } catch (err) {
    // Not logged with its error: an engine's message may hold what it was handed.
    return err === NO_ANSWER ? SILENT : failure
  } finally {
    open?.close()
    turn.end()
  }
}

/** Save the stores not yet saved. Never throws for one store; a store list or a record that cannot be had is the caller's to log. */
export async function rewriteStores(deps: RewriteDeps): Promise<void> {
  const record = await deps.record.read()
  if (record.complete) return
  const all = await deps.stores()
  const done = [...record.done]
  const todo = all.filter((store) => !done.includes(store))
  if (todo.length === 0) {
    await deps.record.write({ done, complete: true })
    return
  }
  // A run with no key saves nothing and marks nothing; the door says so in the log.
  if (!(await deps.keyReady())) return
  let saved = 0
  const left = new Map<string, number>()
  const leave = (why: string, stores = 1): void => { left.set(why, (left.get(why) ?? 0) + stores) }
  for (const [at, store] of todo.entries()) {
    if (deps.stopping()) {
      leave(CLOSING, todo.length - at)
      break
    }
    const why = inUse(deps, store, null) ?? (await saveAgain(deps, store))
    if (why !== null) {
      leave(why)
      continue
    }
    saved++
    done.push(store)
    await deps.record.write({ done, complete: false })
  }
  await deps.record.write({ done, complete: all.every((store) => done.includes(store)) })
  const reasons = [...left].map(([why, stores]) => `${why}: ${stores}`).join('; ')
  deps.log(`[account-web] browser sign-ins: ${saved} of ${todo.length} store(s) saved again under this computer's key, ${todo.length - saved} left for the next start${reasons && ` (${reasons})`}`)
}

/** A partition's folder name as the app's own partitions are named (lower case, no escapes). */
const STORE_NAME = /^[a-z0-9_-]+$/

/** Only these mean there is nothing there. Any other failure is let through: a store that cannot be looked at is not no store. */
const absent = (err: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes((err as NodeJS.ErrnoException)?.code ?? '')

const isFile = (path: string): Promise<boolean> => stat(path).then((s) => s.isFile(), (err) => {
  if (absent(err)) return false
  throw err
})

const holdsStore = async (folder: string): Promise<boolean> =>
  (await isFile(join(folder, 'Network', 'Cookies'))) || (await isFile(join(folder, 'Cookies')))

/** The stores under the session data folder: '' for the default one, then each partition that holds one. A link is not followed. */
export async function storesUnder(sessionData: string): Promise<string[]> {
  const out: string[] = (await holdsStore(sessionData)) ? [''] : []
  const root = join(sessionData, 'Partitions')
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (err) {
    if (absent(err)) return out
    throw err
  }
  for (const entry of entries) {
    if (entry.isDirectory() && STORE_NAME.test(entry.name) && (await holdsStore(join(root, entry.name)))) out.push(entry.name)
  }
  return out
}

const RECORD_VERSION = 1

/** The app's record of the stores saved. Absent or damaged reads as nothing done: saving a store again is safe. */
export function recordAt(file: string): RewriteDeps['record'] {
  return {
    read: async () => {
      try {
        const raw = JSON.parse(await readFile(file, 'utf8')) as { version?: unknown; done?: unknown; complete?: unknown }
        if (raw?.version === RECORD_VERSION && Array.isArray(raw.done) && raw.done.every((s) => typeof s === 'string')) {
          return { done: raw.done as string[], complete: raw.complete === true }
        }
      } catch { /* absent or damaged */ }
      return { done: [], complete: false }
    },
    write: async (record) => {
      await mkdir(dirname(file), { recursive: true })
      await writeFile(`${file}.tmp`, JSON.stringify({ version: RECORD_VERSION, ...record }), 'utf8')
      await rename(`${file}.tmp`, file)
    },
  }
}

/**
 * The listener for the window's word on a restore (app:ready: true while the
 * sessions are coming back). `run` starts once, `settleMs` after the word was
 * last false. The window says the word only while a splash is up, so a start
 * with none says nothing: `run` then starts `silentMs` after this is made.
 */
export function afterRestore(run: () => void, settleMs: number, silentMs: number): (restoring: boolean) => void {
  let timer: ReturnType<typeof setTimeout>
  let started = false
  const arm = (ms: number): void => {
    timer = setTimeout(() => {
      started = true
      run()
    }, ms)
    timer.unref?.()
  }
  arm(silentMs)
  return (restoring) => {
    if (started) return
    clearTimeout(timer)
    if (!restoring) arm(settleMs)
  }
}
