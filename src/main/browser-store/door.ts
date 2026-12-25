/**
 * door.ts: the one way to a kept store of the built-in browser: an account's
 * web sign-in and a tab's browser (every `persist:` partition of the app).
 * Those stores are encrypted with this computer's own key store, so the key
 * store is asked before the first of a run is opened. A run in which it gives
 * no key opens none of them: each stays as it is on the disk, and a later run
 * finds every sign-in.
 *
 * Only this module makes a session of such a partition, or names one for a
 * window (tests/unit/architecture/kept-store-door.test.ts). A clear in a run
 * whose door has not opened removes the store's folder unopened, and nothing
 * opens that store until the removal has ended.
 *
 * The answer is the engine's own: safeStorage.encryptStringAsync shares the one
 * encryptor the stores are read with, made once in a run. On Linux the engine
 * also holds a key of its own for a computer with no key store (tag v10), in
 * every run, so a key store that does not answer is not a refusal there. A
 * store used under a key store of one kind is not opened under another, or
 * under none, so the kind of each store (a word, no key) is kept in a file of
 * the app's own, by the store's folder name. In a run with no key store's key
 * such a store stands as refused: its sign-in is kept for a run that has one.
 * Under a key of another kind it stands as other-kind, which offers to empty
 * it. A store with no record, or whose folder is gone, takes the kind in use
 * when it is opened; a store that is removed loses its record.
 *
 * Only in the packaged app: the development program does not encrypt its
 * stores. No default export.
 */
import { engineKeyCipher } from '../key-store'
import { app, safeStorage, session, type Session } from 'electron'
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { logInfo } from '../debug-logger'
import { closedSentence, type KeyStoreState } from '../../shared/browser-store'
import { storesUnder } from './rewrite'

/** How long the key store may take to answer: a Mac may be asking the user. */
export const KEY_MS = 120_000

let opened = false
let refused = false
let asking: Promise<KeyStoreState> | null = null
let told = false
/** The kind of key store this run's key is from; null for the engine's own key, and off Linux. */
let kind: string | null = null
/** The kind each store was last used under, by its folder's name (Linux). */
let kinds: Record<string, string> = {}
let saving: Promise<void> = Promise.resolve()
/** The stores being removed, by their folder's name. */
const removing = new Map<string, Promise<void>>()

function enforced(): boolean {
  try { return app.isPackaged === true } catch { return false }
}

/** The folder a kept partition is filed in, or '' for another name. The engine names it in lower case. */
function folderOf(partition: string): string {
  const name = partition.startsWith('persist:') ? partition.slice('persist:'.length) : ''
  return /^[A-Za-z0-9_-]+$/.test(name) ? name.toLowerCase() : ''
}

const folder = (name: string): string => join(app.getPath('sessionData'), 'Partitions', name)
const recordFile = (): string => join(app.getPath('sessionData'), 'browser-store-key')

/** Whether this run has its key, or needs none. */
const answered = (): boolean => opened || !enforced()

/**
 * Why the record keeps a store closed in this run, or null when it does not:
 * this run has no key of a key store at all (refused), or one of another kind
 * than the store was last used under (other-kind).
 */
function keptBack(name: string): 'refused' | 'other-kind' | null {
  if (!Object.hasOwn(kinds, name) || kinds[name] === kind) return null
  return kind === null ? 'refused' : 'other-kind'
}

/** Whether this run has a key and the store of `partition` is kept back by its own record alone, saved with a key store that gave this run none (Linux). Asks nothing. */
export function keptBackByItsRecord(partition: string): boolean {
  return answered() && keptBack(folderOf(partition)) === 'refused'
}

/** Whether the store of `partition` may be opened now. Asks nothing. */
export function keyDoorOpen(partition: string): boolean {
  const name = folderOf(partition)
  return answered() && !removing.has(name) && !keptBack(name)
}

/**
 * Ask this computer's key store, once for all who ask at a time, and say how
 * the store of `partition` stands. A yes and a refusal hold for the run; a
 * question nothing answered in time stands, and the next call asks it again.
 */
export async function openKeyStore(partition?: string): Promise<KeyStoreState> {
  const name = partition === undefined ? '' : folderOf(partition)
  await removing.get(name)?.catch(() => {})
  if (!answered()) {
    if (refused) return 'refused'
    asking ??= ask().finally(() => { asking = null })
    const stands = await asking
    if (stands !== 'open') return stands
  }
  if (!name) return 'open'
  const back = keptBack(name)
  if (back) {
    // A store whose folder is gone is a new one.
    if (!(await gone(folder(name)))) return back
    delete kinds[name]
  }
  try {
    await note(name)
  } catch (err) {
    delete kinds[name]
    return closed((err as NodeJS.ErrnoException)?.code ?? 'no code', 'waiting')
  }
  return 'open'
}

const gone = (path: string): Promise<boolean> => stat(path).then(() => false, (err) => (err as NodeJS.ErrnoException)?.code === 'ENOENT')

const NO_ANSWER = new Error('no answer')

function inTime<T>(call: Promise<T>): Promise<T> {
  return new Promise((done, failed) => {
    const timer = setTimeout(() => failed(NO_ANSWER), KEY_MS)
    timer.unref?.()
    call.then(
      (v) => { clearTimeout(timer); done(v) },
      (err) => { clearTimeout(timer); failed(err) },
    )
  })
}

/**
 * The kind of key store a run's key is from, as the cookie store's own provider
 * tells them apart: each KWallet for itself, and one Secret Service for the
 * rest. v10 is the engine's own key: none.
 */
function kindOf(cipher: Buffer): string | null {
  if (engineKeyCipher(cipher)) return null
  const backend: string = safeStorage.getSelectedStorageBackend()
  return backend.startsWith('kwallet') ? backend : 'secret_service'
}

/** The record; none, or another form of one, reads as empty. A file that cannot be read is let through. */
async function readKinds(): Promise<Record<string, string>> {
  let text: string
  try {
    text = await readFile(recordFile(), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return {}
    throw err
  }
  try {
    const read: unknown = JSON.parse(text)?.kinds
    return Object.fromEntries(Object.entries(read ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string'))
  } catch {
    return {}
  }
}

/** One write at a time, each of the record as it then is. */
function save(): Promise<void> {
  saving = saving.catch(() => {}).then(async () => {
    const file = recordFile()
    await writeFile(`${file}.tmp`, JSON.stringify({ version: 1, kinds }), 'utf8')
    await rename(`${file}.tmp`, file)
  })
  return saving
}

/** The store is used under this run's kind from now on. */
function note(name: string): Promise<void> {
  if (kind === null || !name || kinds[name] === kind) return Promise.resolve()
  kinds[name] = kind
  return save()
}

async function ask(): Promise<KeyStoreState> {
  let cipher: Buffer
  try {
    cipher = await inTime(safeStorage.encryptStringAsync('probe'))
  } catch (err) {
    if (err === NO_ANSWER) return closed('no answer', 'waiting')
    refused = true
    return closed('refused', 'refused')
  }
  if (process.platform === 'linux') {
    try {
      kind = kindOf(cipher)
      kinds = await readKinds()
    } catch (err) {
      return closed((err as NodeJS.ErrnoException)?.code ?? 'no code', 'waiting')
    }
    const left = Object.keys(kinds).filter(keptBack).length
    if (left > 0) {
      const why = kind === null ? "no key from this computer's key store (none given)" : 'saved with another key store of this computer'
      logInfo(`[account-web] browser sign-ins: ${why}; stores left closed: ${left}`)
    }
  }
  opened = true
  return 'open'
}

/** One line for a run that stays closed: a count and a code. */
function closed(code: string, stands: KeyStoreState): KeyStoreState {
  if (!told) {
    told = true
    void storesUnder(app.getPath('sessionData'))
      .then((stores) => stores.filter((store) => store !== '').length, () => 'unknown')
      .then((count) => logInfo(`[account-web] browser sign-ins: no key from this computer's key store (${code}); stores left closed: ${count}`))
  }
  return stands
}

/** A window's web preference for a kept partition; throws while the door is closed for it. */
export function keptPartition(partition: string): { partition: string } {
  const name = folderOf(partition)
  if (removing.has(name)) throw new Error('that sign-in is being removed')
  if (!keyDoorOpen(partition)) throw new Error(closedSentence(keptBack(name) ?? 'waiting'))
  // Opened here without a page having asked: it takes the kind in use now.
  note(name).catch(() => {})
  return { partition }
}

/** The session of a kept partition; throws while the door is closed for it. */
export function keptSession(partition: string): Session {
  return session.fromPartition(keptPartition(partition).partition)
}

/** A store that was removed loses its record. */
export async function forgetKeptKind(partition: string): Promise<void> {
  const name = folderOf(partition)
  if (!Object.hasOwn(kinds, name)) return
  delete kinds[name]
  await save()
}

/** A clear in a run whose door has not opened for the store: no session of it exists, so its folder is removed unopened. */
export function removeKeptStore(partition: string): Promise<void> {
  const name = folderOf(partition)
  if (!name) return Promise.reject(new Error('not a kept store'))
  let removal = removing.get(name)
  if (!removal) {
    removal = rm(folder(name), { recursive: true, force: true })
      // The record is read again against the folder, so a record not written now is no harm.
      .then(() => forgetKeptKind(partition).catch(() => {}))
      .finally(() => { removing.delete(name) })
    removing.set(name, removal)
  }
  return removal
}
