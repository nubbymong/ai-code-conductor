## 2026-12-07 -- beta.31 lane L18, third fix round: a line ssh prints only before any session stops Add whatever else the result holds

Premise (the independent recheck of the second fix round, tip 2520d7ff4): the second round made
`unreached` (src/main/remote-helper/machines.ts) stop at once on a connection line only where the
result shows nothing ran there, and "nothing ran there" included `shellNamedBy([r]) === null`. That
clause cannot tell a shell's words printed on the machine from a shell's words printed on THIS
computer. On Windows a ProxyCommand that runs through cmd.exe (`cmd /c ncat ...`, a .cmd or .bat
jump script) or through PowerShell, and cannot find its program, prints that shell's "is not
recognized" words into ssh's standard error; ssh then prints "kex_exchange_identification:
Connection closed by remote host" and ends with 255. At bc85c16cc that stopped at once with
"<host> could not be reached: ssh could not connect to it." and a Check marked the card Not
reachable, which was right. At 2520d7ff4 it read as no answer, a second first-connection ssh was
opened, and the end branch said "<host> was reached, but neither /bin/sh nor PowerShell answered
... (its ssh shell is cmd.exe)" (PowerShell for the PowerShell variant): both halves false, and a
Check no longer marked the card Not reachable. Checked in node against the tip's own pattern and
sshFailure. Not seen live (CI uses no ProxyCommand); narrow, but the second round introduced it.

### What changed

The source and test change is commit d5374ebfb.

- ssh-exec.ts: SSH_CONNECTION_LINE is split by when ssh prints a line. SSH_BEFORE_SESSION_LINE holds
  the lines ssh prints only before any session exists ("connect to host ",
  "kex_exchange_identification: ", "ssh_exchange_identification: ", "banner exchange: ", "Unable to
  negotiate with "), so nothing on the machine can have run before one. SSH_LOST_CONNECTION_LINE
  holds the rest ("Connection closed|reset by ", "Connection to <host> closed by remote host" and
  "Connection to <host> port N: ", "Received disconnect from ", "Disconnected from ", "Timeout,
  server <host> not responding", "send disconnect: "), which ssh can print after a session started.
  `sshConnectionLine` is either (unchanged for its callers); the new export `sshBeforeSessionLine`
  is the first only. The two shapes the finding did not name ("Connection closed|reset by <host>"
  and "Connection to <host> port N: ...") can follow a session that started (ssh prints them for a
  connection it lost at any point), so they stay in the second class and give way as before.
- machines.ts `unreached`: an unexplained 255 stops at once on a before-session line whatever else
  the result holds (output, a shell's words); on any other connection line only where nothing
  shows that anything ran there, as the second round said. No sentence and no ssh argument changed.
  The comment above `unreached` says the two kinds, and the end branch's comment is re-wrapped (it
  stopped short at "... was said above, at once. Ends that") and now says a before-session line is
  said above whatever else the result holds.
- Tests. ssh-exec.test.ts: one new row, the before-session lines against the lines ssh can print
  for a connection it lost, bare, after cmd.exe's words and after PowerShell's words.
  machines-windows-provision.test.ts, lane L18 block: one new row, the first probe returns 255 with
  cmd.exe's, Windows PowerShell's and PowerShell 7's "not recognized" words and a
  kex_exchange_identification line: scripts stay ['probe'], the message is "render.lan could not be
  reached: ssh could not connect to it."; the same where a second probe would have answered (mixed),
  with standard output beside the line, for a Windows question (scripts ['w:probe']), and a Check
  marks the card Not reachable. The row is red on 2520d7ff4 (it says "was reached ... (its ssh
  shell is cmd.exe)", the finding's own sentence). Kept: the second round's row (the remote cmd.exe
  words with "Connection to ... closed by remote host" and "client_loop: send disconnect" still go
  to ['probe','w:probe'] and the machine is added) and the mixed UNNAMED_LOST pin.

### Tests

- Through runsafe, explicit files: the WP1 legacy gate first and last (8 tests); the two touched
  unit files, 107 tests (was 105).
- Mutants, each red, then restored byte for byte (logs under the lane's scratch folder): the rule as
  at 2520d7ff4 (1 fails, the new machines row); the before-session clause needing empty standard
  output (1, the new row); needing no shell's words (1, the new row); the clause off (1, the new
  row); `sshBeforeSessionLine` returning any connection line (2: the new unit row and the
  second round's row); `sshConnectionLine` without the second class (2: the earlier connection-line
  row and the new unit row); each of the five before-session alternatives moved to the other class
  (5, each red in the new unit row, the kex one also in the new machines row); each of the six
  other alternatives moved into the before-session class (6, each red in the new unit row, two also
  in the second round's machines row).

### ADR-009 note for #320 (the pre-stable pass), A12

What this round does to the attack surface: it makes it smaller again. A first probe whose ssh
ended with 255 and one of the lines ssh prints only before any session exists no longer starts a
second ssh to the same target, whatever else the result holds: no second first connection
(StrictHostKeyChecking=accept-new, unless a saved password is given) for a connection that never
came up. Text the machine or a proxy prints is only matched against fixed patterns; nothing it
printed reaches a sentence, a command line or a record. The patterns match at the start of a line
of standard error, so a machine whose shell prints such a line on purpose (after a session it
really had, and an exit of 255) gets the card read Not reachable instead of a second probe: the
same wording the lane already gave a lost connection, and no more authority than before. Case to
attack: a machine that ends the first probe with 255 and prints a before-session line itself, to
hide that it was reached; the outcome is the card marked Not reachable, and nothing is run, kept
or sent.

### Open points

- Lines ssh can print both before and after a session started ("Connection closed|reset by <host>
  port N") stay in the give-way class, so a ProxyCommand whose end prints only such a line behind
  its shell's words still reads as no answer (the second round's rule). The line a failed
  ProxyCommand ends with (kex_exchange_identification in OpenSSH 8.5 and later,
  ssh_exchange_identification before) is in the first class.
