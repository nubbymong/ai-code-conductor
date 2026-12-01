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
- **Now, the start-up list only lists.** `sessions` runs list mode and ends; it deletes nothing,
  and listKept claims no removal even from an answer that says one. A folder a quit or a dropped
  connection left stays until the next Check. Only a session's own end (`unsession`, over its
  tab's own connection), the Check's sweep and Remove delete a session folder; a test pins that
  no other script does.
- **Now, the Check names each one.** The sweep prints `sessions-removed <sid>:<bytes> ...` (each
  folder once it is gone, with the bytes of its files read first by `find -type f`, which follows
  no link, through `cat`) and `sessions-kept <sid> ...` (its holder has a record). It touches a
  folder only when `sessions/` and the folder are private real folders of the user's (`pv`, so not
  a link) and the name has the session id's shape (SID_RE, checked in the script); before, any
  name of the id's characters could go. So every folder that goes can be named. The app reads the
  words strictly (SID_RE, plain digits, no cut last line, at most 1024 a kind), logs one line per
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
  (the 6.3 pins rewritten on purpose: the start-up list deletes nothing, only `unsession` and the
  sweep delete under `sessions/`, the sweep's delete word for word), `fake-ssh.ts` DeviceTree
  (models whichever rule the sweep's text states, so a reverted script turns the Check tests
  red), and `sweep-earlier-helpers-sh.test.ts` on a real /bin/sh (CI and VM only: the named
  sizes, a `bin/` counted, a link, a short name, a name with no leading letter or digit and a
  folder its group may read all left, and the `sessions` script removing nothing). The live
  device test's 3.2 and 6.3 cases expect the new log lines and the start-up list leaving the
  folder for the next Check. The other fakes stopped answering `swept 0`.
- **User-facing text.** `app-knowledge.ts` (Remote sessions paragraph) now says the next Check,
  not the next start, removes what a quit left, that its message says how many sessions' files
  and their size, and that listing a machine's sessions removes nothing. The tip about Check after
  an update names only the helper copies and stays true, so `tips-library.ts` is unchanged.
  `docs/remote/helper-protocol.md` and `helper-threat-model.md` state the new rule.
- **Not in this ticket.** The helper's own list mode still drops the records (and socket files)
  of holders that are gone from its store, on every list; that is its own run state, not a
  user's folder, and its listing reports only a count. Linux hosts only, as #442; re-apply when
  macOS or Windows hosts land.
