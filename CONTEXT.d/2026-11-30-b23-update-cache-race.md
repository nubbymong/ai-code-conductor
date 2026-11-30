## 2026-11-30 -- A check that finds nothing clears the update offer, and the newest check wins

aicc_planning#461, for 2.1.3-beta.23. Main kept one cached release from the last update
check (`src/main/ipc/update-handlers.ts`). It was written only when a check found a release
and never cleared. After a switch to the stable channel, where nothing is newer, it still held
the beta offer: `update:getVersion` kept naming the beta, and an install started from a surface
still showing that offer downloaded and installed the beta on a stable-channel copy. Two checks
out at once (the #455 channel-change check and a scheduled or Check now one) each wrote it when
they answered, so the one asked on the earlier channel, answering last, could put its offer back.

- **Only the newest check writes the cache.** Every GitHub check goes through one helper that
  remembers the newest check started (by its promise). Only that check writes the cache, and a
  check that finds nothing writes null, which clears the offer. A check that a newer one
  overtook answers its caller with the newer check's answer, so Settings' Check now (which has
  no guard of its own against a late answer) is never told of an offer the cache no longer holds.
- **The cache is display only.** The install path downloads only what its own re-check answers
  (or what a newer check that overtook it answered). It never reads the cache. That is the
  ticket's "install refuses a stale cache unless its re-check succeeds" without a separate
  stale flag: there is nothing stale for install to refuse. A check that throws leaves the
  offered version as it was, but nothing can be installed from it.
- **"Nothing found" and "could not ask" look the same.** `checkGitHubRelease()` answers null
  both when the copy is up to date and when every fetch failed (network, proxy, GitHub's hourly
  limit). So a re-check made while GitHub cannot be reached now ends at "Installer not found"
  where the earlier offer used to install. That is what the ticket asks for; telling the two
  apart would mean changing `github-update.ts`, which this change leaves alone. The Feature
  Guide's update known issue says so, with the workaround (try later, or the Releases page).
- **Settings starts over on a channel change.** Check for Updates in Settings kept showing
  Install now and the earlier channel's version after a channel switch (the footer already
  re-checks, #455). It now goes back to Check now when the saved channel changes, ignores the
  answer of a check asked on the earlier channel, and clears its Installing... latch so an offer
  found on the new channel can be installed.
- **Unchanged:** how a downloaded installer is verified (signature, digest, the re-hash before
  launch, the AppImage checks) and version ordering. No IPC channel or preload change.
- **No recovery needed.** The cache lives only in memory; nothing was written to disk. A
  stable-channel copy that already took a beta this way stays on it until a stable release newer
  than that beta: the updater never downgrades.
- **Install now can be pressed again after an update that does not go ahead.** Since #142 the
  Settings button stayed on a disabled Installing... after the update dialog was cancelled, or
  after an install that failed, until Settings was opened again; this change made that more
  likely, since a re-check that cannot reach GitHub now ends at Installer not found. App now
  hands Settings `updateBusy` (its update dialog is showing, or an install is running), and the
  field lets go of Installing... when that goes back to false. App also resets its Updating
  state when an update fails, so a later plain close reads Closing..., not Updating...
- **Tests:** `tests/unit/main/update-handlers-check-order.test.ts` (9 tests; with the main fix
  reverted 7 fail and the 2 positive controls pass); five new cases in
  `tests/unit/renderer/settings-check-for-updates.test.tsx` and three in
  `tests/unit/renderer/app-lifecycle-wiring.test.ts`. With `App.tsx` and `SettingsPage.tsx` put
  back to origin/beta, all eight fail and the other 21 in those two files pass; each also fails
  under its own narrower mutant.
