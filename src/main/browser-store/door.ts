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
 * whose door has not opened removes the store's folder unopened.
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
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { logInfo } from '../debug-logger'
import { KEY_STORE_CLOSED } from '../../shared/browser-store'
import { storesUnder } from './rewrite'

/** How long the key store may take to answer: a Mac may be asking the user. */
export const KEY_MS = 120_000

let opened = false
let asking: Promise<boolean> | null = null
let told = false

function enforced(): boolean {
  try { return app.isPackaged === true } catch { return false }
}

/** Whether a kept store may be opened now. Asks nothing. */
export const keyDoorOpen = (): boolean => opened || !enforced()

/** Ask this computer's key store, once for all who ask at a time. A yes holds for the run; after a no, the next call asks again. */
export function openKeyDoor(): Promise<boolean> {
  if (keyDoorOpen()) return Promise.resolve(true)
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
function sameKind(cipher: Buffer): boolean {
  if (process.platform !== 'linux') return true
  const now = cipher.subarray(0, 3).toString('latin1') === 'v10' ? null : safeStorage.getSelectedStorageBackend()
  const file = join(app.getPath('sessionData'), 'browser-store-key')
  let kept = ''
  try {
    kept = readFileSync(file, 'utf8').trim()
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err
  }
  if (kept) return kept === now
  if (now !== null) {
    writeFileSync(`${file}.tmp`, now, 'utf8')
    renameSync(`${file}.tmp`, file)
  }
  return true
}

async function ask(): Promise<boolean> {
  let cipher: Buffer
  try {
    cipher = await inTime(safeStorage.encryptStringAsync('probe'))
  } catch (err) {
    return closed(err === NO_ANSWER ? 'no answer' : 'refused')
  }
  try {
    if (!sameKind(cipher)) return closed('another kind')
  } catch (err) {
    return closed((err as NodeJS.ErrnoException)?.code ?? 'no code')
  }
  opened = true
  return true
}

/** One line for a run that stays closed: a count and a code. */
function closed(code: string): false {
  if (!told) {
    told = true
    void storesUnder(app.getPath('sessionData'))
      .then((stores) => stores.filter((store) => store !== '').length, () => 'unknown')
      .then((count) => logInfo(`[account-web] browser sign-ins: no key from this computer's key store (${code}); stores left closed: ${count}`))
  }
  return false
}

/** A window's web preference for a kept partition; throws while the door is closed. */
export function keptPartition(partition: string): { partition: string } {
  if (!keyDoorOpen()) throw new Error(KEY_STORE_CLOSED)
  return { partition }
}

/** The session of a kept partition; throws while the door is closed. */
export function keptSession(partition: string): Session {
  return session.fromPartition(keptPartition(partition).partition)
}

/** A clear in a run whose door has not opened: no session of the store exists, so its folder is removed unopened. */
export async function removeKeptStore(partition: string): Promise<void> {
  const name = partition.startsWith('persist:') ? partition.slice('persist:'.length) : ''
  if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error('not a kept store')
  // The engine names a partition's folder in lower case.
  await rm(join(app.getPath('sessionData'), 'Partitions', name.toLowerCase()), { recursive: true, force: true })
}
