/**
 * flush-cookies.ts - write a just recorded web sign-in's cookies to the disk.
 *
 * Chromium keeps a new cookie in memory and writes the store a little later.
 * Electron 44 does not have Electron 45.3.2's fix of cookies that were set
 * shortly before a quit and were sometimes not on the disk at the next start
 * (electron #55773), so the account's partition is asked to write them as soon
 * as the sign-in is recorded.
 *
 * An ask, never a condition: the caller does not wait for it, and a flush that
 * fails or never ends changes nothing about the sign-in, which is recorded.
 */
import { session as electronSession } from 'electron'
import { logError } from '../debug-logger'

export function flushPartitionCookies(partition: string, ownerId: string): void {
  const failed = (err: unknown): void => {
    logError(`[account-web] ${ownerId}: the sign-in's cookies could not be written to the disk at once (${(err as Error)?.message ?? err})`)
  }
  try {
    electronSession.fromPartition(partition).cookies.flushStore().catch(failed)
  } catch (err) {
    failed(err)
  }
}
