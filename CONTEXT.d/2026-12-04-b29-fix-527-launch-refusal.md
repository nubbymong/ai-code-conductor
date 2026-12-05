## 2026-12-04 -- beta.29 planning #527: a refused helper launch is named outside Check too

What was wrong: the helper's launcher (src/main/remote-helper/scripts.ts LAUNCH) starts with
EXISTING: ~/.aicc and the device folder must be private folders of the user's, and the marker
this install's. A check that fails prints `AICC-RESULT <nonce> end refused <word>` and exits
before any AICC-HASH line. Plan step L4.10 made a Check name that refusal (`launchFailure` in
machines.ts). Four other readers of a launcher's answer still read only the hash line, so a
refused ~/.aicc read as "did not answer" there:

- a tab's start (session.ts `startHolder`, the hold or anchor exec);
- the kept-session list on the Machines card (kept.ts `listKept`, the list exec);
- a review's run on the machine (review.ts `runOnHost`, the run exec);
- the account read at a start (host-reads.ts `readAccountField`, the field exec; a log line).

Fix: `launchFailure` is exported from machines.ts and takes `LaunchWords`: how its caller says a
hash that failed (given its state), a refusal (given `refusalText`'s sentence) and an answer with
neither. It still reads the hash line first, so a failed hash reads as one even beside a refusal.
The Check passes its own words, unchanged. Each of the four places passes its existing sentences
for the hash and no-answer cases, and names a refusal as "<host> did not start the session
helper: <reason>" (the session helper "did not start: <reason>" in the account read's log line).
The review run keeps its "press Check on the Machines page" hint after it. The tab start's note
(session.ts `direct`) adds that step itself, so the tab start's refusal sentence does not say it
again. It stays in machines.ts beside `refusalText`: machines.ts imports none of the four files, so no
import cycle; ssh-exec.ts would have needed the refusal table moved as well. This is the lead's
call, following L4.10's shape; no owner design covers it.

The other `readHashLine(` calls in src/main, left as they are:

- host-accounts.ts `runAccountsRead` (the accounts exec) already names a refusal: it reads the
  script's result before the hash line, as its script also refuses after that line.
- machines.ts Remove's list step only learns whether a session is still held; any other answer
  goes on to the sign-outs and the remove script, which name their own refusals.
- machines.ts `sweep` (in a Check, after `selfCheck` passed) already names a refusal through its
  result; the hash line only says whether the launcher started the helper.
- session.ts `leftover` gives a holder or nothing and names no reason of its own.
- ssh-exec.ts is `readHashLine` itself, and machines.ts `launchFailure` its one reader above.

Tests: one per place (session.test.ts, kept-sessions.test.ts, remote-review.test.ts,
remote-account-field.test.ts), each with a refusal, a failed hash beside a refusal, and an answer
with neither. The refusal case was red at every place before the fix, each with its place's "did
not answer" sentence.

Open, not taken here: the bridge exec (ssh-exec.ts `openScriptStream`, used to attach) reads the
hash line by its own stream reader, not `readHashLine`. A launcher that refuses there reads as
"the session helper on the machine ended before it answered (exit 0)". A bridge opens only after
the hold or list exec passed the same launcher, so a user reaches it only if the folder changes
while a session runs.
