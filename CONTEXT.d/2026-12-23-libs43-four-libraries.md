## 2026-12-23 -- Four library updates (LIBS43)

Four updates, one commit each, so any one can be taken out alone (a revert of
marked, better-sqlite3 or node-pty needs a small merge by hand). In each, only
that package moves in the lock file.

- marked 18.4.0 to 18.4.2. Fixes only. 18.4.3 and 18.4.4 were one day old and
  are left for a later round.
- zustand 5.0.15 to 5.1.0. The app uses `create` and the equality-function hook
  only; 5.1.0's new work is in the middleware, which the app does not use.
  5.1.1 was one day old.
- better-sqlite3 13.0.3 to 13.2.0. SQLite 3.53.4 to 3.54.1. Eight prebuilt
  files as before, no install script. Its loader now tries build/Debug and
  build/Release before the prebuild, so the packaging check looks in that order.
  A database of the app's two schemas written by 13.0.3 was opened and written
  by 13.2.0, then read, written and integrity-checked by 13.0.3 again.
- node-pty 1.2.0-beta.15 to 1.2.0-beta.19. A kill now forgets the
  pseudoconsole it closed, so a later resize or clear does nothing;
  `setParentWindow` is new and unused; where `close_range` is not available,
  the Linux child now walks /proc/self/fd instead of trying descriptors one by
  one (on the Linux versions the app supports the first call normally works, so
  nothing changes there). No change to the output worker or to how an exit and
  its code are reported.
  node-pty still does not mark the app's copy of a terminal's master
  close-on-exec, so `scripts/node-pty-close-on-exec.mjs` still applies; it now
  also refuses a source where node-pty does that itself (ADR-051).

Publishers, maintainers, install scripts and the hosts named in each package are
as before. Floors for marked, zustand and better-sqlite3 are held by
`tests/unit/meta/dependency-floors.test.ts`; node-pty's exact version by the
close-on-exec test.

Left to do outside this change: the changelog entry, and closing the four public
update requests (794, 795, 796, 798) once this has merged.
