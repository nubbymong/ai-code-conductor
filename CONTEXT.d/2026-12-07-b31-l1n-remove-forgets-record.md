## 2026-12-07 -- beta.31 lane L1n: the Remove door forgets a removed machine's sessions (planning #534)

Premise: the independent recheck of lane L1 (branch tip 4e7076f06) found that the header and the
fragment promised too much. They said a removed machine's entry "is counted only through a live
source". That is wrong for the left-running list: `sessionsOnAccounts` counts a left-running
entry whenever the record holds its session id and never asks whether the machine is still
listed, and Remove anyway skips the "still holds sessions" refusal. So a helper session left
running on a machine the user then removed kept its account reading In use until the 500 bound
pushed the entry out. The call that ends it, `forgetMachineSessions(did)`, was built in lane L1
and handed over, because the Remove door is not in lane L1's files. Authority: the owner
approved the beta.31 scope on 2026-12-07 ("Yes") and plan v4 on the Agent Canvas on 2026-12-07
at 07:29Z ("Approved"); the owner's standing rule of 2026-11-01 is that a bug found is fixed,
not left as an issue. Base f0d8e38e0 (the lane's base); the fix is on top of the lane's tip.

### What changed

(Lane L12a later moved the call from the door into the machine list's `forgotten` hook; the
bullets below say what lane L1n built, with the call at the door.)

- `src/main/ipc/remote-machines-handlers.ts`, MACHINES_REMOTE_REMOVE: after the machine list's
  answer, an answer that is ok calls `forgetMachineSessions(did)`. That is the same answer for
  Remove and for Remove anyway (`forget: true`), so both paths are covered by the one line; a
  refusal, a failure, a machine that did not answer and a Remove that gave no answer call
  nothing. The import is the only other change in that file. `did` is the value the door
  already checked against REMOTE_DID_RE before anything ran.
- `src/main/session-accounts.ts`: the header's bullet and the two comments on
  `forgetMachineSessions` now say what is built (the door calls it, on both paths, so the
  machine's entries leave the record then and its left-running sessions stop counting). The
  catch's old comment ("nothing counts them without a listing") was the same wrong claim and
  now says the record keeps them, bounded by ENTRIES_MAX.
- `src/main/usage/usage-history.ts`, RESET_MOVE_MS: its comment still said a reset time that
  moved on by this much "between two readings" means the window reset. Since 9441fced3 a moved
  reset time counts only when the figure fell (`resetBetween`); the comment now says so.
- `CONTEXT.d/2026-12-07-b31-l1-accounts-data.md`: the record line, the hand-over line and the
  A14 line say what is built.
- `tests/unit/main/remote-machines-handlers.test.ts`: five tests drive the real door. A session
  left running on a machine (its tab saved, then a save whose left-running list names it); the
  account reads In use; then Remove (the fake host answers the list and the removal), and
  Remove anyway: the machine is off the list, its entries are gone and the account no longer
  reads In use. A Remove that failed (the default fake refuses the connection) leaves the
  machine listed and the account In use. Another machine's session is left alone.

### Mutants (each restored after its run; logs in the lane's scratch folder)

- The call removed: Remove, Remove anyway and the other-machine test red (3 failed).
- The call made unconditionally (no ok check): the failed-Remove test red (1 failed).
- The call only on Remove (not on Remove anyway): the Remove anyway test and the
  other-machine test red (2 failed).
- The call only on Remove anyway: the Remove test red (1 failed).
- The two comment edits (the header, RESET_MOVE_MS) are words only; no test pins a comment.

### Open points

- None that need a known-issues sentence: after this change no Remove path leaves a removed
  machine's session counting its account, so no workaround is live for L11 to describe. (The
  record is new in beta.31, so no earlier build left entries behind.)
- Closed by lane L12a (`CONTEXT.d/2026-12-07-b31-l12a-follow-ups.md`). Remove's answer waits up
  to REMOTE_REMOVE_TIMEOUT_MS (780 s), and that is shorter than Remove can run: its sign-outs
  run one exec per provider, each up to REMOVE_SIGN_OUT_EXEC_MS (600 s). A Remove past the wait
  got "no answer" from the door, which then forgot nothing, while the machine list went on to
  forget the machine. `forgetMachineSessions(did)` is now called in the machine list's own
  `forgotten` hook (wired in `src/main/ipc/remote-machines-handlers.ts`), which runs as the
  machine leaves the list on Remove and on Remove anyway, whenever that is; the door's own call
  was dropped.

ADR-009 note for #320 (as built here, with the call moved by lane L12a from the door to the
machine list's `forgotten` hook): the Remove door is an IPC handler, so this is on the
security-sensitive list; by the owner's rule for betas the adversarial round runs once before
stable. A15 (L1): the call is made by the machine list as it forgets a machine, which only
`RemoteMachines.remove` (`forget()` in `src/main/remote-helper/machines.ts`) does, and
`remove` is reached only through the door, after the door's own checks (the app window's main
frame, a device id of the 32-hex shape). So it runs when the machine leaves the list, on
Remove and on Remove anyway, also after the door answered "no answer"; a Remove that fails
forgets nothing. `forgetMachineSessions` checks the id again and only deletes entries of that
one machine from the record (ids and a title, no credential, no path, no terminal text), never
throws and writes through the same atomic write the record always uses. Attack: a stranger
window or a malformed id reaching the delete (refused before the machine list is asked,
pinned by the existing door tests); a failed Remove used to wipe another machine's record (the
machine id is the filter, pinned by the other-machine test); a Remove that fails still
forgetting (pinned by the failed-Remove test); a Remove past the door's wait forgetting too
early or not at all (pinned by lane L12a's slow-Remove test: nothing is forgotten while it
runs, the record is gone as it ends). No new channel, no new argument and no new data crosses
the bridge.
