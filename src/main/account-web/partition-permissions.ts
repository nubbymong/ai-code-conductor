/**
 * partition-permissions.ts - the one permission-request handler of an
 * account's claude.ai partition (plan 2.1.3-beta.32, lane L9).
 *
 * Every surface on an account's partition (its pane view, its artifacts
 * window, the in-app sign-in window and the sign-in link window) denies every
 * permission request: a page holding a live claude.ai session has no business
 * reaching a camera, a microphone or the clipboard on its own say-so.
 *
 * Electron keeps ONE request handler per session, and each surface used to
 * install its own deny-all, so the last one installed won. That was harmless
 * while every surface denied everything, but it means one surface cannot be
 * granted anything: another surface opening on the same account afterwards
 * would take it away again. The sign-in link window needs one thing (the
 * CLI's code page has a Copy button, which writes the clipboard), so every
 * surface now installs this same handler. It denies every request except one
 * that a webContents was granted here, by its id, for as long as it lives
 * (allowPartitionPermissions). No surface but the sign-in link window is
 * granted anything, so for them nothing changes.
 *
 * No permission-CHECK handler is installed (account-pane.ts says why: a
 * blanket one silently breaks navigator.clipboard on every surface).
 *
 * No default export (project convention).
 */

import type { Session } from 'electron'

/** What one webContents may be granted: a permission, asked from a URL. */
export type PermissionAllowance = (permission: string, requestingUrl: string) => boolean

/** The webContents a surface granted something, by id. */
const allowances = new Map<number, PermissionAllowance>()

/** The parts of a request's webContents this reads. */
interface Requester {
  id?: unknown
  getURL?: () => string
}

/**
 * Grant this request? Only when its webContents was granted something here,
 * and that grant says yes to this permission from the requesting URL (the
 * request's own, else the webContents' page). Anything unexpected: no.
 */
export function partitionPermissionGranted(wc: Requester | null | undefined, permission: string, details?: unknown): boolean {
  const id = wc?.id
  if (typeof id !== 'number') return false
  const allow = allowances.get(id)
  if (!allow) return false
  const asked = (details as { requestingUrl?: unknown } | null | undefined)?.requestingUrl
  let url = typeof asked === 'string' ? asked : ''
  if (!url) {
    try { url = wc?.getURL?.() ?? '' } catch { url = '' }
  }
  try {
    return allow(String(permission), url) === true
  } catch {
    return false
  }
}

/** Install the partition's one request handler (every surface on it calls this). */
export function denyPartitionPermissions(ses: Pick<Session, 'setPermissionRequestHandler'>): void {
  ses.setPermissionRequestHandler((wc, permission, cb, details) => cb(partitionPermissionGranted(wc, permission, details)))
}

/**
 * Grant the webContents `id` what `allow` says, until the returned function
 * runs (its window's 'closed'). A webContents id is never reused while the
 * app runs.
 */
export function allowPartitionPermissions(id: number, allow: PermissionAllowance): () => void {
  allowances.set(id, allow)
  return () => {
    if (allowances.get(id) === allow) allowances.delete(id)
  }
}

/** Tests only: forget every grant. */
export function _resetPartitionPermissionsForTest(): void {
  allowances.clear()
}
