## 2026-12-07 -- beta.31 lane L18, second fix round: a lost-connection line stops Add at once only where nothing ran there

Premise (the independent recheck of the lane's fix round, tip bc85c16cc): the fix round made
`unreached` (src/main/remote-helper/machines.ts) stop at once on any unexplained 255 whose standard
error holds one of ssh's connection lines (sshConnectionLine, ssh-exec.ts SSH_CONNECTION_LINE). Some
of those lines are ones ssh prints AFTER a session started, when it loses a connection it had:
"Connection to <host> closed by remote host.", "client_loop: send disconnect: ...", "Timeout, server
<host> not responding", "Received disconnect from ...". Behind cmd.exe's own words (the measured
CMD_SH_STDERR) such a line made Add say "<host> could not be reached: ssh could not connect to it."
and mark the card Not reachable, with no Windows probe: the lane's own bug (item A) back on a host
variant, and a false sentence by the rule at the end branch (a shell's words are evidence the
machine was reached). At the lane's builder tip (56cc22dd5) the same result asked the Windows probe
and added the machine. The two Windows legs of CI never print such a line (run 47782142456), so it
was not seen live; it was a regression of the fix round, against the item it serves.

### What changed

- machines.ts `unreached`: an unexplained 255 stops at once on a connection line only when that
  result shows nothing ran there: no standard output (`r.stdout === ''`) and no shell's own words
  (`shellNamedBy([r]) === null`). A result that holds either stays no answer, so the other probe
  runs as at the builder's tip, and the end branch's evidence rule words the outcome ("<host> was
  reached, but neither ... answered ... (its ssh shell is cmd.exe)" for a second probe that ends so
  too). The mixed pin is unchanged: a first probe with only a lost-connection line (no shell's
  words, no output) still stops with scripts ['probe'], and so does the first-probe-alone pin.
  Two comments say the rule (the one above `unreached`, the one above the end branch). No sentence
  and no ssh argument changed.
- tests/unit/remote-helper/machines-windows-provision.test.ts, one new row in the lane L18 block:
  the first probe returns 255 with CMD_SH_STDERR + "Connection to render.lan closed by remote
  host." (and the same with "client_loop: send disconnect: Connection reset"): scripts are
  ['probe', 'w:probe'], the question is asked again, and that answer adds the machine; the same
  with any standard output instead of a shell's words; and a second probe that ends with cmd.exe's
  words and a closing line (the first got no answer) says the machine was reached, not that it
  could not be reached. Red on bc85c16cc (the first assertion), and red under each mutant below.

### Tests

- Through runsafe, explicit files: the WP1 legacy gate first and last (8 tests), and the two touched
  unit files (105 tests, was 104).
- Mutants, each red then restored byte for byte (machines-windows-provision.test.ts, 48 tests): the
  connection-line rule as at bc85c16cc (1 fails, the cmd.exe words loop); no standard-output clause
  (1, the output variant); no shell-words clause (1, the cmd.exe words loop); no connection-line
  clause, so every unexplained 255 with no output and no shell's words stops at once (7 fail: the
  cmd.exe Add, the Windows question, the second probe's lost connection, and the four pins on what
  is said when neither probe answered); and, on a copy of the test holding only its
  second-probe assertion, the rule as at bc85c16cc (1 fails).

### ADR-009 note for #320 (the pre-stable pass), A12

What this round gives the attack surface: it gives back part of what the first fix round took. A
first probe whose ssh ended with 255, a connection line and ALSO a shell's own words or output
(something ran on the target, so the first connection was made) now starts a second ssh to the same
target with the first one's options, as at the lane's builder tip: on an Add a second first
connection (StrictHostKeyChecking=accept-new, unless a saved password is given, which keeps =yes as
before). accept-new still refuses a key that differs from one the first kept; a typed password is
answered from the one held for the Add (askpass.ts), not asked again. A result with a connection
line and neither output nor a shell's words still stops at once with no second ssh. Text the
machine prints is only matched against the same fixed patterns; nothing it printed reaches a
sentence, a command line or a record. Case to attack: a machine (or a man in the middle) that ends
the first probe with 255, one of cmd.exe's two words and a connection line on purpose, to get the
second first connection after the first connection it already got; the second ssh then runs the
same fixed command to the same target under the same key rule.
