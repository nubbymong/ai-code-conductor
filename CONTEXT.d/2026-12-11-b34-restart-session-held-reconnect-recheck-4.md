## 2026-12-11 -- beta.34 lane RS: an attach no one answered is not a holder that is gone (recheck round 4 of Reconnect, tip f74407ccc)

The independent recheck of the previous fix (fragment
2026-12-11-b34-restart-session-held-reconnect-recheck.md) found the same class
still open on one path, and one wrong sentence. Both fixed here.

### Finding 1 (MINOR): the attach itself gets no reply

A connect that succeeds still lost the tab when the holder said its hello and
then did not answer term.attach within REPLY_TIMEOUT_MS (10 s). The request
rejects with HolderError `timeout` and does not close its connection, so
attach()'s catch saw an open connection and reached
`if (mode === 'again') lost(...)`: the tab was told to start again on its own
(a new start) and giveUp() sent term.end over the still-open connection (a
kill attempt on a live holder). Meanwhile helper-pty.ts, the earlier fragment
and the Feature Guide all said a press or an attach again "never ends" a
holder.

- helper-pty.ts, attach(), the catch: a tab's own terminal (handReconnects)
  whose attach again (mode `again`) failed with HolderError `timeout` now lets
  go of the connection and goes to waitForReconnect: link off, said `off`
  again, Disconnected with Reconnect live, holder kept. The order matters:
  `this.conn` is cleared BEFORE conn.close(), because the close handler acts
  only on the terminal's own connection (`this.conn !== conn` returns); with
  the connection still its own, the close would start another attach again
  behind the wait.
- Unchanged, on purpose: an error reply from the holder (term.attach answered
  `not-found`, the holder is ending) still goes to lost(), as the finding says;
  a closed connection still takes the budgeted attach again (above it in the
  catch); a partner terminal and a run's terminal (no handReconnects) are lost
  as before; the launch and take-over attaches keep their own endings. A close
  or a Restart pressed while the attach waits sets `ending`, and an update's
  let-go sets `released`; the catch checks both before this branch, so each
  ends or lets go as before and neither says `off`.
- Boundary, recorded: the check is the error code `timeout`. The holder's own
  error codes include `timeout` in the protocol table, but a holder answers
  term.attach only `not-found` (ending, or nothing launched) or `bad-field` (a
  `from` past the ring's end), never `timeout`; both error replies stay lost by
  the rule that an error reply is lost (and the connection-level `timeout`
  closes the connection, which the closed-connection branch takes first). A holder that
  did answer an attach with a `timeout` error would read as not answering: the
  tab then waits for a press, never a kill.
- Comments made exact: reconnectByHand's "A press never ends a holder and never
  starts a program" now says what holds ("never ends a holder that may still
  run ... only a holder known gone or refusing is lost, and its tab's start
  again is the tab's own"), and waitForReconnect's doc names both ways in.
- app-knowledge.ts is unchanged: its Reconnect sentence ("attaches to the
  session again, as it runs, and ends nothing") is true for every holder that
  may still run, and a holder proven gone or ending has nothing left to end.

### Finding 2 (NIT): nonce and session mismatches read as no-hello

HolderConnection.open wraps every HelloError from parseHelloLine as `no-hello`
(connection.ts), and that includes `another nonce` and `another session id`
(protocol.ts). So a hello that reads but belongs to another holder keeps the
tab waiting for Reconnect, where the earlier fragment's ADR-009 note said any
refused check stays lost. Chose the finding's first fix (say what the code
does) over reclassifying it: the outcome is harmless (nothing is sent to that
endpoint because open() drops the stream before it writes; Restart and close
still work), and endpoint names carry a random suffix (protocol.ts), so it
takes a local program that names the same endpoint.

- helper-pty.ts, holderMayStillRun's comment: now says a nonce or session
  mismatch reads as `no-hello` and waits for the tab's Reconnect, with nothing
  sent to it.
- The earlier fragment's ADR-009 note (item 1) is corrected the same way, and
  its first open point is marked closed by this round. That fragment is this
  lane's own and unmerged, so it was edited rather than left wrong beside this
  one.

### Security-sensitive touches (ADR-009; betas skip the pass, for the
### pre-stable round, planning #320)

1. session-helper/helper-pty.ts: a holder that did not answer an attach again
   is kept instead of ended (fewer term.end sends, not more). The connection
   is the same checked one (HolderConnection: endpoint folder, hello, nonce,
   session, hash checks) and is closed, not reused. Refusals by the endpoint
   folder, the protocol or the hash stay lost; a nonce or session mismatch
   waits for Reconnect with nothing sent to it (above). No new IPC channel,
   start site, argument or credential.
2. Nothing else: no preload, IPC, argv or updater change.

### Proof

flow test (tests/unit/main/session-helper-flow.test.ts), a fake holder that
says its hello and never answers term.attach (replyTimeoutMs 150):
- a press: a second `off`, no held-terminal-lost notice, no exit, h.ended false
  and no term.end (h.endsAsked 0), no direct start, the connection closed, and
  exactly one term.attach after the press even after waiting past a second
  timeout (no attach again behind the wait); the next press, once the holder
  answers, attaches it again;
- a dropped connection with no press: the same;
- the holder answering the attach with an error (it is ending): lost, told once
  before the exit, no second `off`;
- a partner terminal and a terminal that is no tab's own: lost as before, never
  kept waiting.
Mutants, one change out each, all red (logs in the lane's scratch):
branch removed (2 red); `this.conn` cleared after the close (2); never cleared
(2); connection not closed (2); handReconnects not checked (2); any attach
error read as no reply (2, one of them an earlier test); log text (1); `off`
not said (2). The WP1 legacy gate is green before and after; no file the gate
did not match gained the word.

### Open points

- The one boundary above (a holder that answers term.attach with an error code
  `timeout`) reads as not answering. Left as is: the protocol never has a
  holder answer term.attach that way, and the outcome is a wait, never a kill.
- Not re-run here: the live SSH matrix (nothing in its blast radius changed).
