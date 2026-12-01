## 2026-12-01 -- A Check names the ended sessions' folders it removes, and the start-up list removes none

aicc_planning#475, for 2.1.3-beta.25: the remainder of #442. The owner's rule (#442): a removal on
a machine may be silent in a beta but must be named before stable, and happens only inside a
Check (or Add, or Remove) the user started, over that Check's own connection.

- **Cause, confirmed on beta.24.** Two unnamed removals of `~/.aicc/<did>/sessions/<sid>/`
  folders whose holder had no record. The Check's `sweep` (`scripts.ts` SWEEP_GONE_FOLDERS)
  printed only `swept <n>`, and the app logged a count (`machines.ts` sweep). The `sessions`
  script ended with the same delete, and `kept.ts` listKept runs it at the app's start, when the
  Machines page opens, before an End or a sign-out, and for a session left running: connections
  the user did not start for a clean-up.
- **Now, the start-up list only lists.** listKept runs `list`, list mode and nothing else (the
  `sessions` script is gone since the recheck below); its script deletes
  nothing, so it removes no session folder and no helper copy (list mode itself still drops the
  store's records of holders that have ended, with their socket files, and the store's old
  temporary files), and listKept claims no removal even from an answer that says one. A folder a quit or a dropped
  connection left stays until the next Check. Only a session's own end (`unsession`, over its
  tab's own connection), the Check's sweep and Remove delete a session folder; a test pins that
  no other script does.
- **Now, the Check names each one.** The sweep prints `sessions-removed <sid>:<bytes> ...` (each
  folder once it is gone, with the bytes of its files read first from their metadata: `find -type
  f`, which follows no link, then `ls -lnq`) and `sessions-kept <sid> ...` (its holder has a
  record). It touches a
  folder only when `sessions/` and the folder are private real folders of the user's (`pv`, so not
  a link) and the name has the session id's shape (SID_RE, checked in the script); before, any
  name of the id's characters could go. So every folder that goes can be named. The app reads the
  words strictly (SID_RE, plain digits, no cut last line, at most 1024 session folders and 64
  helper folders), logs one line per
  folder removed or kept, counts the rest in one line, and adds one sentence to the Check's
  answer: "Removed the files of 2 ended sessions there (52 KB).", also when the Check then fails.
  A kept session's folder is a running session's own, so only the log names it. `machines.ts`
  reads both kinds of the sweep's lines with one reader now (readSwept). An answer cut short
  after the session folders' lines (the link dropped before the end line) still names them, and
  its log line says the answer ended early instead of "its session folders were not checked".
- **No recovery needed.** Nothing was left wrong on disk: the old rule removed only folders whose
  holder had no record. Folders a quit leaves now wait for the next Check, which removes and names
  them; until then they sit in the user's own private folder on that machine.
- **Tests.** `machines.test.ts` (each folder named in the log, the answer's sentence and size, a
  failing sweep, strict reading, a DeviceTree Check that removes two ended sessions' folders,
  keeps a held one's and leaves another name, then removes the held one's after its holder ends,
  a Check that fails after its sweep, an answer cut short after the session lines, and Add, which
  sweeps nothing), `session-folders-6.3.test.ts`
  (the 6.3 pins rewritten on purpose: the start-up list's script deletes nothing, only `unsession` and the
  sweep delete under `sessions/`, the sweep's delete word for word), `fake-ssh.ts` DeviceTree
  (models whichever rule the sweep's text states, so a reverted script turns the Check tests
  red), and `sweep-earlier-helpers-sh.test.ts` on a real /bin/sh (CI and VM only: the named
  sizes, a `bin/` counted, a link, a short name, a name with no leading letter or digit and a
  folder its group may read all left, and the start-up list removing nothing). The live
  device test's 3.2 and 6.3 cases expect the new log lines and the start-up list leaving the
  folder for the next Check. The other fakes stopped answering `swept 0`.
- **User-facing text.** `app-knowledge.ts` (Remote sessions paragraph) now says the next Check,
  not the next start, removes what a quit left, that its message says how many sessions' files
  and their size, and that listing a machine's sessions removes none of them. The tip about Check
  after an update names only the helper copies and stays true, so `tips-library.ts` is unchanged.
  `docs/remote/helper-protocol.md` and `helper-threat-model.md` state the new rule.
- **Review round (same day).** The independent review found, and this round fixed:
  - The Settings switch text (`remote-machines.ts` REMOTE_SWITCH_TEXT) still said the settings a
    quit left go "at the next start". It now says the next Check removes them and its message
    says how many sessions' files; `remote-machines-section.test.tsx` pins it, and
    `app-knowledge.test.ts` pins the reference's wording.
  - `session.ts`: the log line for a tab's end whose `unsession` fails, and its comments, still
    named the next start. Both log paths share one line now ("the next Check on the Machines page
    removes it"), pinned in `session-folders-6.3.test.ts`.
  - "Removes nothing" claims in app-knowledge, kept.ts, machines.ts, scripts.ts and both remote
    docs are exact now: no session folder and no helper copy, while list mode still drops the
    store's records of ended holders, their socket files and the store's old temporary files.
  - The sweep's loop had no limit while the app names at most 1024 a kind. It stops after
    SWEEP_SESSIONS_MAX removals (1024, in `scripts.ts`; the app's reader uses the same constant); the rest wait for
    the next Check. That keeps every removal named and bounds how many folders one Check goes
    through (not their bytes; see the recheck below).
    A DeviceTree Check of 1025 ended folders removes and names 1024 and the next removes the last;
    the real-sh test runs the loop with its limit set to 2 (CI only). A well-formed word past the
    app's limit is logged as "more" than one Check names, not as a word it does not read.
  - A sweep answer cut short (a dropped link or the time limit) could log "its session folders
    were not checked" when the loop may have run: a dropped link does not stop the script on the
    machine. `machines.ts` sweepCutText now says, by how far the answer came, that it ended before
    it named the session folders (or the helper and session folders) and any it removed are not
    named; "were not checked" stays for a refusal or a launcher that ran nothing.
  - Cosmetics: one byte is "1 byte", a kept folder's line says its session "is still running
    there", the check's local is `sweptNote`, and the protocol doc names Remove beside
    `unsession` and the sweep as what removes a session folder.
- **Recheck round (same day).** The recheck found, and this round fixed:
  - The sweep's name check used bracket ranges (`[!A-Za-z0-9]`), which follow the host's locale
    in bash before 5.0 (globasciiranges off; RHEL and Rocky 8 run bash 4.4 as /bin/sh). Under a
    UTF-8 locale there `[A-Za-z]` also takes an accented letter, so a folder such as
    `rm<e-acute>aaaa...` was removed and only counted. Every shell pattern in `scripts.ts` now
    writes its characters out (DIGITS, UPPER, LOWER and named lists such as NOT_SID), not only
    the sweep's: `[a-f]` took `B` in the hex checks and `[0-9]` a superscript two, and the account
    folder loops that read names from the host had the same class. `tr A-Z a-z` writes its sets
    out, and the two greps that pick git's variables run under `LC_ALL=C` like #442's helper
    folder check. `scripts-locale-ranges.test.ts` holds that no script has a range outside a grep
    run under `LC_ALL=C`, checks that check, and reads the sweep's gate character by character
    against SID_RE; the real-sh test runs the sweep on bash with globasciiranges off under
    en_US.UTF-8 where the runner has it, with an accented name left and not named.
  - Sizes are read from each file's metadata (`find -type f` then `ls -lnq`, block size set back
    to one byte, a word that is not a plain number not counted), not by piping every byte through
    `cat`, so a folder of large pasted pictures takes no longer than a small one. Links stay
    unfollowed. The real-sh test adds a 3 MB file, a name with a line end and a link outside.
  - The start-up list had become `list` plus an end line no code read. `sessions` is gone:
    listKept runs `list`, the protocol doc says so, and the tests' fakes answer `list` only.
- **Not in this ticket.** The helper's own list mode still drops the records (and socket files)
  of holders that are gone from its store, on every list; that is its own run state, not a
  user's folder, and its listing reports only a count. Linux hosts only, as #442; re-apply when
  macOS or Windows hosts land.
