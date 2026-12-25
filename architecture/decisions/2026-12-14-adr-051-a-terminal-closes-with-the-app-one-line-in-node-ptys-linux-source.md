# ADR-051: A terminal closes with the app: one line in node-pty's Linux source

- Status: Accepted (2.1.3-beta.38, lane LFD38; issue #791). The owner's
  question on it was open when it was built and took its stated default (see
  the lane's fragment).
- Date: 2026-12-14
- Related: ADR-048 (a held agent session outlives the app; the crash recovery
  lane recorded this defect and left it open). ADR-009 (a runtime
  dependency's source changed at build time counts as security-sensitive;
  the lane's fragment has the note). Numbered 051 because ADR-050 (one
  session contract, S2.10) is the last ADR on the beta.38 aggregate at this
  lane's push.

## Context

On Linux a terminal outlived a crashed or killed app. node-pty 1.2.0-beta.15
opens each terminal with forkpty. Its child marks every descriptor from 3
close-on-exec before it starts the program, but node-pty's own copy of the
master, in the app, is only made non-blocking. libuv on Linux closes nothing
a child was not given, so every child the app started while a terminal was
open held that master for as long as it ran: the vision browser the app
starts at boot, a sign-in window, the relaunched AppImage and the rest. With
the master still open the terminal gets no hang-up when the app dies, and
its CLI runs on, unseen, beside the session the user resumes. Measured in CI
(run 49206284391): 2 terminal masters in the vision browser in both route
states, and both resume lists with their CLIs still running 10 s after the
kill; on macOS none (libuv starts every child there with nothing inherited).
node-pty's newest source is the same here, so a version bump does not fix it.

## Decision

Mark the master close-on-exec where it is made. A dependency-free script,
`scripts/node-pty-close-on-exec.mjs`, puts one line into node-pty's
`src/unix/pty.cc` before it is built: in the parent's case of PtyFork's
non-Apple path, right after the non-blocking check, node-pty's own
`SetCloseOnExec(master)`, inside `#if defined(__linux__)`, failing as that
check fails. macOS drops it; Windows never compiles the file.

It runs in every place that builds node-pty from source, with the same
command: the postinstall off Windows; one line above the rebuild in each run
block of ci.yml and release.yml that rebuilds node-pty (their installs are
`npm ci --ignore-scripts`, so a postinstall-only change would be missing from
every CI and release build); `package:mac` and `package:linux`. A unit test
holds every such place to it, and fails a new build path that leaves it out.
The script knows one node-pty version: another version, or a source where
its anchor is not found exactly once, stops the build with one line.

2026-12-23 (2.1.3-beta.43, node-pty 1.2.0-beta.19): the script also refuses a
source whose own code calls `SetCloseOnExec(master)`, so a step with nothing
left to do fails the build instead of passing it.

On a tree that was built before, a changed source alone is not compiled:
@electron/rebuild, which the postinstall and electron-builder both run
(neither passes `--force`), leaves a module alone when
`build/<Release|Debug>/.forge-meta` matches the architecture and ABI, and
node-pty's own version has not changed. So when the script writes the change
it first clears both notes, before the write (a note that cannot be cleared
stops it with the source unchanged, and the next run tries again). A fresh CI
or release install has no build folder and nothing to clear.

This is the repo's first change to a dependency's own source.

## Why native, and why at the source

- Native, because nothing JavaScript can reach sets a flag on an open
  descriptor: Node has no fcntl, and reopening `/proc/self/fd/N` of a master
  makes a new terminal, not a flag on this one.
- At the source, because it covers every terminal the app opens (they all
  come from node-pty's one spawn function) and every child, a child of a child
  included, with one line and nothing to remember at a call site.

Dropped:

- patch-package: a new development dependency whose hook CI never runs (its
  installs skip scripts), so the explicit lines would be needed anyway.
- Starting each long-running child through a launcher that closes
  descriptors, or covering each master through the child's stdio list: no
  native code, but six call sites today, a new one can forget it, and a child
  of a child still inherits. `/bin/sh` cannot close descriptors above 9.
- Moving the terminals into a process of their own: right in the long run,
  not small.

## When it goes

At a node-pty version whose own source marks the parent's master
close-on-exec, delete the script, its lines (the postinstall's call, the
eight run blocks, the two package scripts, the CONTRIBUTING.md sentence) and
its guard together. Until then a node-pty version bump fails the script, and
its unit test, on purpose: whoever bumps it checks the new source and either
deletes all of it or carries the line over. The same line belongs upstream;
offering it is open (the lane's fragment).

## Consequences

- No file under `src/main` changes and no child is started differently.
- The packaged app's binary rests on the release build's rebuild blocks and
  the guard; it is not proven by a run of the packaged app.
- `npm run rebuild` (`electron-rebuild`) does not run the script itself; on
  macOS and Linux the postinstall has already put the line in, and cleared
  the "already built" note so that the rebuild after it compiles it. An
  install that skipped scripts, then `npm run rebuild`, would build without
  it.
- A residual window, not reachable today. The flag is set after forkpty
  returns, so a fork and exec on another thread of the main process between
  the master's creation and that call would still hand the master to its
  child. `PtyFork` is one synchronous native call, so the main thread starts
  nothing inside it. No other thread of the main process starts a child from
  JavaScript on Linux: the worker that does (`src/main/first-start-worker.cjs`,
  a `--version` probe with a timeout) runs on Windows only, and the other
  three workers (the freeze watchdog's two, `freeze-watchdog-worker.cjs` and
  its `hang-io-worker.cjs`, and the Memory page's reader,
  `memory-map-worker.cjs`) start none. A process Chromium's own launcher starts on its thread
  (a utility process, say) has the descriptors it was not given closed in the
  child, by Chromium's source (read, not measured here). Closing the window
  fully would mean opening the pair with the flag from the start
  (`posix_openpt` with `O_CLOEXEC`) and forking by hand: more native code than
  one line, and not needed while nothing can spawn in it.
