## 2026-12-04 -- beta.29 planning #527, review round: the bridge exec names a launcher's refusal too

An independent review of the planning #527 fix (see 2026-12-04-b29-fix-527-launch-refusal.md)
passed its four places and left three findings. All three are fixed here, none left as a
known issue. That fragment's "Open, not taken here" paragraph (the bridge exec) is taken by
this one.

1. The bridge exec (MINOR). It runs the same launcher as every other exec, to attach, to
   reconnect and to end a session. A launcher that refuses (scripts.ts EXISTING, before its
   hash line) prints its end line and exits 0. ssh-exec.ts `ExecStream` dropped every line
   before the hash line, so the refusal read as "the session helper on the machine ended
   before it answered (exit 0)", and, not being final, was tried again through the whole
   back-off (RECONNECT_DELAYS_MS, 95 s). Now `ExecStream` reads that end line (only before the
   hash line, with this exec's nonce) and ends with an error that carries the refusal's word.
   `refusalWord` is the one reading of an end line, shared with `readScriptResult`.
   `openScriptStream` rejects with it as `refused`. session.ts `connectOnce` says it in plain
   words, the same sentence a tab's start uses ("<host> did not start the session helper:
   <reason>", `launcherRefusedText`), through machines.ts `refusalText`. ssh-exec.ts cannot
   import `refusalText` (machines.ts imports ssh-exec.ts), so the word travels on the error.
   Where a user reads it: a start's bridge, in the tab's note; a link that came back to a
   refusing launcher, in the app log line for the tab's give-up; an End, in the reason the End gives.

   The decision the review asked for: a refusal on the bridge is FINAL, no reconnect back-off.
   It is the lead's call, not an owner-approved design. Reasons: a hash that failed (exit 97)
   and no holder (exit 3) are final on the same exec, a start that meets the same refusal
   already stops at once (session.ts `startHolder`), and what the launcher checks (the home
   folder, ~/.aicc, the device folder, this install's mark) is not mended by waiting; the
   user's fix is a Check. The cost if it is wrong: a home folder that is briefly not a folder
   (a network home not yet mounted) ends a tab's reconnect at once instead of after 95 s.
   To undo it: `final` in the `stream.on('error')` handler of `openScriptStream` and the
   `FinalError` in `connectOnce`, two lines.

2. The comment on `launchFailure` (NIT) said every reader of a launcher's answer reads it
   there. It now lists the five that do and names the two that do not: the accounts read
   (host-accounts.ts `runAccountsRead`, which reads its script's result first because that
   script also refuses after the hash line) and the bridge's stream above. Comment only.

3. "Press Check" twice in a tab's note (NIT, there before #527). The note (session.ts
   `direct`) always ends with its own next step, so three of `startHolder`'s sentences must
   not end with one: the hash failure, the answer with none, and a holder of another kind
   than the tab asked for. The review named the first two; the third had the same fault in
   the same function and is fixed with them. Now each gives only its reason, and the tests
   pin exactly one "press Check" in each note.

Tests, each red before its fix (and under a mutant of it): ssh-exec.test.ts (the stream ends
with the word; a failed hash, another exec's nonce, an end line that is not a refusal, a cut
line and the holder's own output after the hash line are not a refusal; the rejection carries
`refused` and is final); session.test.ts (a link that comes back to a refusing launcher is
named and tried once, not through the back-off; a start's bridge names it in the note; one
"press Check" in each of the hash, no-answer and refusal notes); no-reattach-anchor.test.ts
(one "press Check" for a holder of another kind). FakeSsh (fake-ssh.ts) gets `bridgeRefused`
for a bridge whose launcher refuses.
