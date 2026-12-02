## 2026-12-01 -- 2.1.3-beta.25: Sentinel's state read is answered while Sentinel is off

**Problem (aicc_planning#480).** Every start with Sentinel off logged
`Error occurred in handler for 'sentinel:getState': Error: No handler
registered for 'sentinel:getState'`. Main registered all of Sentinel's IPC
handlers inside the `isSentinelEnabled` gate in `src/main/index.ts`, but the
preload exposes `sentinel.getState` whatever the setting, and the renderer's
`sentinelStore.hydrate` calls it at every start. The renderer caught the
rejection, so nothing was visible in the app. The line still went into the
log, though, through Electron's own dispatcher (`console.error` in main). It
was already in the published 2.1.3-beta.23, and in the 2.1.0 and 2.1.1
packaged smoke runs (`docs/wp1/evidence/packaged-smoke.md`). The noise reaches
the "send logs" path and hides real errors in log reviews.

**Decision: register the read-only channel always, the acting ones only when
on.** The start-up gate moves out of `index.ts` into `startSentinel(enabled,
resourcesDir)` in `src/main/ipc/sentinel-handlers.ts`. Main calls it once, on
every start, with the saved switch. It starts the service (init, update
housekeeping, start-up check) only when Sentinel is on, exactly as before.
`registerSentinelHandlers(enabled)` registers `sentinel:getState` on both
paths, answering null while Sentinel is off and the live snapshot while it is
on. It registers apply, revert, set status and re-run, and the push of state
updates, only while Sentinel is on. Each channel is registered once on either
path (`ipcMain.handle` throws on a second handler for a channel). The argument
checks on the acting channels are unchanged. The renderer already treats null
as "no state": `snap` stays null and the dot stays hidden. Only its comment
changes. The other fix the ticket suggested, skipping the call in the renderer
while the setting is off, was not taken: main would still have no answer for
a read that the preload offers.

**Turning Sentinel on at runtime.** Not supported, then or now: main reads the
setting once, at start, and nothing re-runs the gate on a settings save. So
there is no second registration path to guard.

**Nothing to recover on disk.** The bug was a missing IPC answer. It left no
state behind.

**Tests.** `tests/unit/main/sentinel-state-when-off.test.ts` uses a fake
`ipcMain` that behaves as Electron's does, with Electron's own messages (a
second handler throws; an invoke with no handler logs the line and rejects),
and runs the real start and the real service. The tests: a start with
Sentinel off answers null and logs no `No handler registered` line; the
acting channels stay unregistered while off; a start with Sentinel on
registers each of the five channels once and answers the live state; and
`index.ts` calls `startSentinel` once, with the saved switch, outside any
branch, and registers no Sentinel channel itself.
`tests/unit/sentinel-handlers.test.ts` passes the new argument. Seen red
under five mutants: the old gate inside `startSentinel` (the logged-line
assertion fails), acting channels registered while off, the state channel
registered early and again by the full set (`Attempted to register a second
handler`), the old block back in `index.ts`, and the call wrapped in a branch.
