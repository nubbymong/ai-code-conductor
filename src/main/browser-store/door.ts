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
 * every run. A store used under a key store of one kind is not opened under
 * another, or under none, so that kind (a word, no key) is kept in a file of
 * the app's own.
 *
 * Only in the packaged app: the development program does not encrypt its
 * stores. No default export.
 */
import { app, safeStorage, session, type Session } from 'electron'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { logInfo } from '../debug-logger'
import { KEY_STORE_CLOSED, type KeyStoreState } from '../../shared/browser-store'
import { storesUnder } from './rewrite'

/** How long the key store may take to answer: a Mac may be asking the user. */
export const KEY_MS = 120_000

let opened = false
let refused = false
let asking: Promise<KeyStoreState> | null = null
let told = false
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

/** Whether this run has its key, or needs none. */
const answered = (): boolean => opened || !enforced()

/** Whether the store of `partition` may be opened now. Asks nothing. */
export const keyDoorOpen = (partition: string): boolean => answered() && !removing.has(folderOf(partition))

/**
 * Ask this computer's key store, once for all who ask at a time. A yes and a
 * refusal hold for the run; a question nothing answered in time stands, and the
 * next call asks it again.
 */
export function openKeyStore(): Promise<KeyStoreState> {
  if (answered()) return Promise.resolve('open')
  if (refused) return Promise.resolve('refused')
  asking ??= ask().finally(() => { asking = null })
  return asking
}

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

/** On Linux, whether the key this run has is of the kind the stores were last used under; the kind is kept once there is one. */
async function sameKind(cipher: Buffer): Promise<boolean> {
  if (process.platform !== 'linux') return true
  const now = cipher.subarray(0, 3).toString('latin1') === 'v10' ? null : safeStorage.getSelectedStorageBackend()
  const file = join(app.getPath('sessionData'), 'browser-store-key')
  let kept = ''
  try {
    kept = (await readFile(file, 'utf8')).trim()
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err
  }
  if (kept) return kept === now
  if (now !== null) {
    await writeFile(`${file}.tmp`, now, 'utf8')
    await rename(`${file}.tmp`, file)
  }
  return true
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
  try {
    if (!(await sameKind(cipher))) return closed('another kind', 'waiting')
  } catch (err) {
    return closed((err as NodeJS.ErrnoException)?.code ?? 'no code', 'waiting')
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
  if (!keyDoorOpen(partition)) throw new Error(removing.has(folderOf(partition)) ? 'that sign-in is being removed' : KEY_STORE_CLOSED)
  return { partition }
}

/** The session of a kept partition; throws while the door is closed for it. */
export function keptSession(partition: string): Session {
  return session.fromPartition(keptPartition(partition).partition)
}

/** A clear in a run whose door has not opened: no session of the store exists, so its folder is removed unopened. */
export function removeKeptStore(partition: string): Promise<void> {
  const name = folderOf(partition)
  if (!name) return Promise.reject(new Error('not a kept store'))
  let removal = removing.get(name)
  if (!removal) {
    removal = rm(join(app.getPath('sessionData'), 'Partitions', name), { recursive: true, force: true })
      .finally(() => { removing.delete(name) })
    removing.set(name, removal)
  }
  return removal
}
