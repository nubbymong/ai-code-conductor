/**
 * 2.1.3-beta.39 (lane LEG39, after PR 4 and PR 5): the NOT-YET list is EMPTY, so no route the app gives starts a tab on the usual
 * SSH path any more. That path's code stays in the build until the deletion lane (LEG39 PR 6) removes it, and its own tests (the
 * line a tab says it took it, the folders and login names it cannot take, the arguments node-pty gets from it, the registry of a
 * tab started on it) pin it until then.
 *
 * A test of that code takes the path with this: for its own length, one reason of the route's map counts as NOT-YET (its class
 * reads `notYet`), which is exactly what the route reads to answer `today`. The saved shape is still the one the test names; only
 * the map's class changes, and `restoreUsualPaths` puts it back. A later build never ships a class changed this way: REMOTE_NOT_YET
 * (computed once, empty, and pinned empty in saved-shape-map.test.ts) is never touched, so every test that reads the list still
 * reads it empty.
 *
 * PR 6 deletes this file with the tests that need it.
 */
import { REMOTE_ROUTE_REASONS, type RemoteRouteClass, type RemoteRouteReason } from '../../../src/shared/remote-machines'

const was = new Map<RemoteRouteReason, RemoteRouteClass>()

/** Count `reason` as NOT-YET until restoreUsualPaths: its start takes the usual SSH path. */
export function takeTheUsualPath(reason: RemoteRouteReason): void {
  // The map is frozen one level deep: its rows are not.
  const row = REMOTE_ROUTE_REASONS[reason] as { class: RemoteRouteClass }
  if (!was.has(reason)) was.set(reason, row.class)
  row.class = 'notYet'
}

/** Put every class changed by takeTheUsualPath back. */
export function restoreUsualPaths(): void {
  for (const [reason, cls] of was) (REMOTE_ROUTE_REASONS[reason] as { class: RemoteRouteClass }).class = cls
  was.clear()
}
