## 2026-12-11 -- beta.34 lane RS: a holder that did not answer is not a holder that is gone (recheck of Reconnect, tip 31ea978af)

The independent recheck of the Reconnect round (fragment
2026-12-10-b34-restart-session-held-reconnect.md) left one MINOR. Fixed here.

### The finding

After a press (or any attach again), the connect's catch in
session-helper/helper-pty.ts reconnect() read every failed connect as "holder
gone" and called lost(): the tab is told to start again on its own (a new
start) and giveUp() sends term.end over a connection of its own (a kill
attempt). HolderConnection.open also fails when the holder is alive but did not
answer: a hello timeout after 10 s (`timeout`, `no-hello`). That is the
mockup's Disconnected ("The session helper did not answer."). The grant was
"never a kill, never a new start" and "a failed reconnect leaves Disconnected
with Reconnect live"; a holder slow to answer at the press instead restarted
the tab, and the old program could keep running in the hung holder.

### The fix

- helper-pty.ts, reconnect(), the connect's catch: a tab's own terminal
  (handReconnects) whose connect failed in a way that does not prove its holder
  gone now goes to waitForReconnect: link off, said `off` again, Disconnected
  with Reconnect live, holder kept. The decision is holderMayStillRun(err):
  - keeps waiting: HolderError `timeout`, `no-hello`, and `io` whose message
    does not name ENOENT or ECONNREFUSED (a reset, a refused open);
  - lost as before (proven absence or a refusal): `io` naming ENOENT (no pipe
    or socket file) or ECONNREFUSED (a socket file nothing listens on),
    `denied`, `proto-mismatch`, `hash-mismatch`, and anything that is not a
    HolderError (the holder answered and refused, or it is not the
    connection's own failure). The attach again's own refusal (term.attach
    answered with an error) stays lost, as the finding says.
  - `ending` (a close or a Restart pressed while it connected) still ends it as
    before, no `off`; `released` (an update's let-go) says nothing, as lost()
    says nothing for it.
- Judgment, recorded: the wait holds for every attach again of a tab's own
  terminal, not only a round a press started. The grant ("nothing ends and
  nothing starts until the tab's Reconnect, Restart or close") reads the same
  for a dropped connection whose attach again finds a hung holder; a partner
  terminal and a run of the app's own keep the old way (lost). No loop comes of
  it: leaving `off` still needs a press.
- waitForReconnect(why) now logs `${why}; its holder is kept, and its tab offers
  Reconnect`; the budget's caller passes `..., and it was attached again 3
  times within a minute` itself, so that log line is unchanged.
- Feature Guide (shared/app-knowledge.ts, status line): Disconnected also says
  "or the helper does not answer when the tab attaches again". "Reconnect ...
  ends nothing" now holds in every case with something to end: a holder that
  did not answer is kept; one proven gone has nothing left to end (the tab
  starts it again on its own, as the Machines section says).
- The flow test's rig worded a vanished endpoint as a bare io error; it now
  words it as connection.ts netStream does (`... connect ENOENT ...`), so
  "holder gone" is told from "holder not answering" by the same text the real
  stack gives.

### Security-sensitive touches (ADR-009; betas skip the pass, for the
### pre-stable round, planning #320)

1. session-helper/helper-pty.ts: a holder that did not answer an attach again
   is kept instead of ended (fewer term.end sends, not more). The attach again
   still opens the same checked connection (HolderConnection: endpoint folder,
   hello, nonce, session, hash checks). Of those, a refusal by the endpoint
   folder, the protocol or the hash (`denied`, `proto-mismatch`,
   `hash-mismatch`) stays lost, never kept waiting on a holder that is not
   the helper the app installed. A hello that names another nonce or another
   session is wrapped as `no-hello` by HolderConnection.open, so it waits for
   the tab's Reconnect like a hello that never came: nothing is sent to that
   endpoint (open() drops the stream before it writes), and Restart and close
   still work (corrected in the RSr4 round, see its fragment). No new IPC
   channel, start site, argument or credential.
2. Nothing else: no preload, IPC, argv or updater change.

### Proof

flow test (tests/unit/main/session-helper-flow.test.ts): a Reconnect whose
connect rejects with each of a hello timeout, a connection timeout, no-hello
and a reset io leaves a second `off`, no held-terminal-lost notice, no exit,
holder not ended, no direct start, and another press attaches it again; the
same with no press before it (a dropped connection); ENOENT, ECONNREFUSED,
hash-mismatch, denied and a plain Error are lost, told once before the exit,
no second `off`; a close pressed while the connect waits ends it and says no
`off`; an update's let-go while it waits says nothing; a partner terminal and a
run's terminal are lost as before. app-knowledge.test.ts pins the guide's
wording. 14 mutants, one change out each, all red (logs in the lane's scratch):
branch removed (5 red); keep for `timeout` only (2); keep every `io` (4); keep
every failure (7); `ending` unchecked (1); `released` unchecked (1);
handReconnects unchecked (2); wait for a press's round only (1); log text (5);
budget's log suffix (1); `off` not said (18); ECONNREFUSED not a proof (1);
ENOENT not a proof (3); guide wording reverted (1). A mutant with the
`exited` half of the guard removed stayed green: a terminal that is over while
it attaches again is `ending` or `released`, so that half was dead and is not
there.

### Open points

- (Closed in the RSr4 round, fragment 2026-12-11-b34-restart-session-held-
  reconnect-recheck-4.md.) A term.attach that timed out on an open connection
  (the holder said hello but did not answer the attach within replyTimeoutMs)
  went through attach()'s `mode === 'again'` catch to lost().
- The proof of absence reads the stream's message for ENOENT or ECONNREFUSED
  (HolderError carries the text, not the errno). A Node that words those errors
  differently would read as "may still run": the tab then waits for a press
  instead of starting again, never a kill.
