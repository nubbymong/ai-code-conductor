/**
 * partition-permissions.ts - the one permission-request handler of an
 * account's claude.ai partition (plan 2.1.3-beta.32, lane L9).
 *
 * Every surface on an account's partition (its pane view, its artifacts
 * window, the in-app sign-in window and the sign-in link window) denies every
 * permission request but the clipboard writes named below: a page holding a
 * live claude.ai session has no business reaching a camera, a microphone or
 * the clipboard on its own say-so.
 *
 * Electron keeps ONE request handler per session, and each surface used to
 * install its own deny-all, so the last one installed won. That was harmless
 * while every surface denied everything, but it means one surface cannot be
 * granted anything: another surface opening on the same account afterwards
 * would take it away again. The sign-in link window needs one thing (the
 * CLI's code page has a Copy button, which writes the clipboard), so every
 * surface now installs this same handler. It denies every request except one
 * that a webContents was granted here, by its id, for as long as it lives
 * (allowPartitionPermissions).
 *
 * What is granted, and to whom (each by its own webContents id, gone with it):
 *   - the sign-in link window: a clipboard write from an https page on
 *     Anthropic's own sites (sign-in-link.ts signInWindowMayUse);
 *   - the account's pane view and its artifacts window (plan 2.1.3-beta.33,
 *     lane V4): a clipboard write asked by a frame on exactly
 *     https://claude.ai (claudeAiPageMayUse), so claude.ai's own Copy buttons
 *     work there;
 *   - the in-app sign-in window: nothing.
 * Reading the clipboard, and every other permission, is granted to none.
 *
 * WHICH HANDLER A COPY ASKS. navigator.clipboard.writeText (what a Copy
 * button calls) asks this REQUEST handler, as `clipboard-sanitized-write`.
 * Seen on the installed beta.32: in the artifacts window,
 * navigator.permissions.query said the clipboard write was granted (the
 * check side, at Electron's default: no check handler is installed) while
 * writeText was refused with "Write permission denied" (this handler's no).
 * Ctrl+C and document.execCommand('copy') copied under that same refusal.
 *
 * No permission-CHECK handler is installed: this request handler is the one
 * place the partition's permissions are decided, and the check side stays at
 * Electron's default.
 *
 * No default export (project convention).
 */

import type { Session } from 'electron'

/**
 * What one webContents may be granted: a permission, asked from a URL.
 * `named`: true when that URL is the request's own (the frame that asked),
 * false when the request named none and the webContents' page stands in.
 */
export type PermissionAllowance = (permission: string, requestingUrl: string, named: boolean) => boolean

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
  const named = url !== ''
  if (!url) {
    try { url = wc?.getURL?.() ?? '' } catch { url = '' }
  }
  try {
    return allow(String(permission), url, named) === true
  } catch {
    return false
  }
}

/** The one origin whose pages may write the clipboard in an account's pane
 *  view and artifacts window. */
export const CLAUDE_AI_ORIGIN = 'https://claude.ai'

/**
 * PURE: the one permission an account's pane view and its artifacts window
 * are granted (plan 2.1.3-beta.33, lane V4): a clipboard WRITE
 * (`clipboard-sanitized-write`, what navigator.clipboard.writeText asks),
 * asked by a frame whose own URL is an https page on exactly
 * https://claude.ai: that scheme, that host, its default port. Refused: a
 * clipboard read and every other permission; any other origin, www.claude.ai
 * and any other host, scheme or port included; a frame embedded from another
 * origin (a request names its own frame's URL); and a request that names no
 * URL of its own (the page's address would stand in for a frame it may not
 * be).
 */
export function claudeAiPageMayUse(permission: string, url: string, named: boolean): boolean {
  if (permission !== 'clipboard-sanitized-write') return false
  if (named !== true) return false
  let u: URL
  try { u = new URL(url) } catch { return false }
  return u.protocol === 'https:' && u.origin === CLAUDE_AI_ORIGIN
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
