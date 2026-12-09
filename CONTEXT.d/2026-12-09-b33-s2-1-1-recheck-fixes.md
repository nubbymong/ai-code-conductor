## 2026-12-09 -- beta.33 lane S2.1.1, recheck fixes: isPtySessionLive held to the registry's own answer again

An independent Opus recheck of lane S2.1.1's review round (tip 8ffd85567) found one MINOR and two
NITs. All three fixed, new commits on top, base 4862cdfa9 unchanged. Tests, a comment and this
record only; no source file changed, so there is nothing new for the ADR-009 note for #320 (the
lane's own note stands) and nothing user-facing.

- MINOR, isPtySessionLive was no longer called by the ledger. The review round's fix 2 compared
  the live mark with the calls that set it and dropped the direct call, because the reader
  answers that fact by calling isPtySessionLive (launch-bindings.ts, the line that sets
  livePtySessions): the check was real only while the reader kept making that call. Plan S2.2
  moves exactly this fact into the directory (record.live) and re-points the reader at it, with
  no expectation changed. An S2.2 that left isPtySessionLive reading a set nobody writes any
  more, while the mark calls still went through the registry, would have passed. snap() now asks
  isPtySessionLive(id) itself and holds it to two signals: the reader's answer, and the calls
  that set the mark (h.marks). Today the first comparison is a self-check. It becomes the real
  cross-check once S2.2 re-points the reader. The file's header, the snap() comment and the five-answers list of the
  lane's fragment say so.
- NIT, the file's definition of a row proved by a call said "(a spy, a fake's count, a public
  answer)", while the 19 counted rows hold no public answer. The definition now reads "a spy, or a
  fake's count" and says the cross-checks of snap() are not counted. The 19 is unchanged.
- NIT, the CALL_ONLY text for launchLeases said the lifecycle unbind deletes the lease "at the
  end too". In a close the unbind runs in the kill's own cleanup, right after the kill
  (CLOSE_ORDER: kill, unbindLaunchProvider), which is why the lease still reads false at the
  killed snapshot with the kill's delete removed. The text now says that, and that the unbind
  releases the lease at once, which the call row catches (so S2.1.2 does not try to prove that
  line by state at the end).

### Mutants (each run on its own, the source put back after each)

The pin that changed is the new check of isPtySessionLive. Each mutant ran against the file before
this round and against the file after it. Logs are kept with the lane's scratch notes.

- S2.2 mimicked: the registry gets a second set that both mark calls write, the reader is
  re-pointed at it, and isPtySessionLive is left reading a set nobody writes. The file before the
  round: green, 105 of 105 (it passes the failure this check is for). The file after: red, 98 of
  105, first as "isPtySessionLive against the reader: expected false to be true".
- The registry's markPtySessionGone made a no-op (the mark is never cleared; the call is still
  made). Before: red, 73 of 105, as "the live mark against the calls that set it". After: red, 73
  of 105, as "isPtySessionLive against the calls that set the live mark".
- The two comment fixes are text; there is no mutant for them. The test still prints 19 rows proved
  by a call, 2 release lines proved only by a call and 162 cells.

### Open points

- The S2.2 lane is the one that turns the self-check into the cross-check; nothing in this lane
  edits the registry.
