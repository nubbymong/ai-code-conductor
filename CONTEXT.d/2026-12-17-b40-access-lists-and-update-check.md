## 2026-12-17 -- FRZ40 PR 3: access lists proved beside the work, and an update check that asks the public address only (beta.40)

Built on 5db20d06b (beta.40 opened on the released beta.39), branch
fix/b40-access-lists-and-update-check. Two parts in one pull request, in separate commits so
each can be reverted alone: A, the access lists of credential folders; B, the update check.
The rule behind both: nothing a timer starts WAITS for a drive or a program on the main thread.
Part A takes the wait for icacls off the main thread. It does NOT take the start of the program
off it: see "What this does not do" below, which a review of this pull request made necessary.

### The incident

On 15 Dec 2026 the main thread stood 22.9 s in one icacls start. The app's own freeze record
names the path: the account poll's 5 s timer (`recheckAllAsyncInner`) called
`followCredentialRotation`, which called `backupProfileHomeToCanonical`, then
`writeCanonicalIdentity`, then `hardenCredentialDir` on the account's identity folder. That
function reads the folder's access list and, when it is not owner-only, writes it, each with a
synchronous icacls run. A folder proved once is remembered for ten minutes, and the first
write after that waits for the drive again. `ensureConfigDir` did the same for CONFIG before
every config write. The update check had the same shape in another place: when the public
request failed it started `gh auth token`, then an authenticated request, then `gh release
list` and `gh release view`; the installer and CHECKSUMS.txt downloads had a `gh release
download` leg. A program start from a timer is a wait on a drive that may not answer.

### What this does not do

The proof "off the main thread" moves the WAIT for icacls to end. It does not move the START of
the program. On Windows `execFile` creates the process inside the call, on the calling thread:
a review timed eight starts of a small program on one PC (once) and each held the caller
2.4 to 10.6 ms; the app's own log has "git.exe took 37094 ms to start" for the same kind of
asynchronous start. For the 15 Dec incident the log has two icacls runs of 7,960 and 14,674 ms
against a 5 s limit on a run, so part of that hold was outside the limited wait (the start, or
the exit after the kill; the record cannot say which). So this change removes the usual wait,
and nothing shown here says the 22.9 s stop would not have happened.

- The plan's proof line, "0 starts of icacls on the main thread outside the app's start and an
  account action the user pressed", is NOT met by this pull request. It is met when the starts
  run in a worker thread: FRZ40 PR 2, on the file thread PR 1 builds (src/main/first-start-worker.cjs
  already starts programs from a worker for this reason). PR 4's program-start rows will show
  the starts.
- The backup's own file reads and writes (the home's two files read, the identity files
  written) are also still on the main thread.
- The changelog, the code comments and this fragment now say "no longer waits for", not "no
  longer stands still".

### Part A: access lists

- `followCredentialRotation` (claude-account-identity.ts) now asks `proveAccountIdentityFolder`
  (account-profiles.ts) first: the identity folder made if missing and proved owner-only, the wait
  for icacls off the main thread (the start of each run is not: see above), with the read-back that
  proves it (`hardenCredentialDirOffThread`). It then looks at the credential's stamp again: if it
  moved while the proof ran, it arms again and makes no backup (the same "settled, not merely
  changed" rule as before). Just before the backup it asks the memo once more
  (`credentialDirHardeningStartsIcacls`, which starts nothing): the proof is good for ten minutes
  and that second look at the stamp can last as long as a stall does, so a proof that lapsed in
  between would have made the backup's own check start icacls and wait, from the timer. A lapsed
  proof means no backup that poll and the watch stays armed; the next poll proves again.
  Otherwise the backup runs, and its own hardening finds the folder remembered and starts nothing.
- An account name icacls cannot take (a parenthesis in a Windows account name, for one;
  `windowsAclPrincipals` is empty) has no name to prove the folder with. Before this change the
  backup was made there when the separate owner-only check every write into a sign-in folder
  passes (`guardCredentialFolder`) allowed it, and `hardenCredentialDir` answered false with no
  program started. A proof that could never be made would have stopped that backup for good, so
  for that case `proveAccountIdentityFolder` answers "go on to that check", not "proven", and
  no icacls starts. Who is affected: only a Windows account whose name icacls cannot take. They
  keep the backup they had; the session-end and manual backups were never changed.
- Not proven means no write. The next poll asks again, three polls in all, then once in ten
  minutes; the log says it once, in fixed words with no path. Nothing is written into a
  credential folder that was not proven (the one exception is the account name icacls cannot
  take, above, where no proof can be made and the separate check decides). A proof that never answers is cut at 30 s so one folder
  cannot hold the poll.
- `ensureConfigDir` calls `hardenCredentialDirForWrite`. On Windows, by what the memo holds:
  proved this run and under 8 minutes ago, nothing is started; proved this run, 8 minutes or
  more ago and still the same folder (one lstat), the write goes on and the proof is made again
  beside it, off the thread; a folder never proved in this run, or another folder at the path,
  is hardened on the main thread first, exactly as before. A proof made again that fails is
  said once. What the next write does depends on why. A read that ends with a list, whatever it
  shows (another list, or none at all: `D:NO_ACCESS_CONTROL` gives everyone full access, and a
  list that cannot be parsed reads the same), ends the proof at once, so the next write hardens
  as today. A read that gets NO list back because the run did not end on its own with success
  (the drive did not answer, the 5 s limit) says nothing about the folder's rights: the folder stays remembered
  as due and counted, and the next write asks again beside itself, three times in all
  (`REPROOF_TRIES`); only then does a write fall to today's path (inside the ten minutes the
  memo still answers, as it always did). Before this round both were taken for a loosened list,
  so a stall turned the next write into a main-thread icacls wait, the kind of stop this lane
  exists to remove. A proof that repairs a loosened list and then cannot read it back is said too
  (it was silent). The memo's one way in is unchanged: an icacls read that shows the owner-only
  list.
- At the start, `proveConfigDirOffThread` proves CONFIG off the thread right after the daily
  snapshot, not waited for.
- `tests/unit/architecture/access-list-starts.test.ts` freezes the list of callers of
  `hardenCredentialDir` that can still start icacls on the main thread, with a reason for each,
  and the one place that names `hardenDirAclWindows` (its Windows half, so a new caller of it
  cannot go round the list). The list only shrinks. Left on the main thread on purpose, each with its reason in the test:
  the identity writers a user's action or a session's end starts (writeCanonicalIdentity), the
  profile folders before the start work is armed, the one-time and manual Claude folder
  backups (claude-backup.ts), the daily snapshot's own two folders, and the Ask Conductor,
  canvas and help folder writers (each asks the memo off the thread once the start work is
  armed).

Point 3 of the brief (CONFIG and today's backup folder proved before the first write, waiting
5 s at most) was NOT built as an awaited step. The first hardening happens in the start's
synchronous `whenReady` callback, before any window exists, so a stall there freezes no window
that is shown; awaiting a proof would turn that callback async and delay the first paint for
every start to guard a case that cannot freeze anything on screen. What it would cost to build
it: the callback's every later step moves behind an await, on every start, for about three
icacls runs of 12 to 25 ms idle (the source comment's figure, not a measurement made here) once
a day for the backup folders. What is built instead is the unawaited head start for CONFIG
only (`proveConfigDirOffThread`, after the snapshot, with a test that it is after the snapshot,
before the window and not awaited), so the first config write once the window is up finds
CONFIG proved. Today's backup folder cannot be proved ahead: `snapshotConfig` creates it.

### Part B: the update check

- `fetchReleases` asks the public address only. A timeout, a network error or a 5xx is asked
  once more, 3 s after the first request ended. 404, a redirect it does not follow, a 403 and
  the hourly limit are answers: not asked again. Worst case 10 s + 3 s + 10 s = 23 s. Since the
  review round that holds: ONE deadline of 10 s covers each ask (the request, a followed rename
  redirect and the body), the ask is destroyed when it passes, and a response that ends before it
  is complete, or errors, is a network error asked once more. Before, the 10 s was the socket's
  idle timeout only: a response cut off part way left the ask pending for ever (the reviewer
  reproduced it against a local server), one that dribbled bytes never went idle, and a followed
  redirect had a fresh 10 s of its own, so the worst case was 43 s. The probe of the next name
  (`repoIsLive`) uses the same function and has the same deadline.
- Removed: `getGhToken`, `fetchReleasesAuthenticated`, `fetchReleasesGhCli`, `runGh`, the gh
  leg of `fetchChecksumManifest` and of `downloadInstallerFile`, the `ghStartCommand` import,
  the token parameter of `httpGetJson`, and the asset `url` and release `tagName` fields only
  the gh leg filled. `github-update.ts` no longer imports `child_process`. The GitHub panel's
  sign-in keeps `ghStartCommand` (gh-program.ts); its Windows start rules are held by
  `tests/unit/main/gh-program-start.test.ts`, moved from the deleted gh lookup test.
- The checksum rule is untouched: no manifest, no install. A CHECKSUMS.txt that cannot be
  fetched, is empty, or names another file stops the install before the installer is asked for.
- `UpdateCheckFailedError` carries `resetAt` for the hourly limit (seconds since 1970, a time a
  date can hold, else null). `update:check` says a failed check as ONE info line with its
  reason and no error line (it was one error line, and two for the hourly limit: the updater
  said the limit as well). The limit is said once per reset time. Any other error stays an
  error. The answer Settings gets is unchanged. This is a change of log levels and counts only.
  The updater writes its own info lines as well (checking, the public address did not answer,
  asking once more): two timeouts give five info lines in all, a 404 three. So the claim, in the
  changelog too, is "information, not an error", not "one line": no error line is written by the
  updater for any failed outcome (update-check-public-only.test.ts), and the handler's own line
  is one (update-handlers-check-log.test.ts).

### Owner questions, defaults taken

Two of the owner's unanswered questions have a default built here; both can be answered later.

1. The CONFIG folder's access list. DEFAULT BUILT: after ten minutes without a write, the next
   write goes on and the list is proved off the main thread beside it (the wait; the start of
   the program is on the thread), when it is the same folder that was proven in this run. A list
   loosened from outside, which takes the owner's or an administrator's right, is then seen just
   after that write, not before it, and there is no upper limit on how old the proof may be.
   THE OTHER READING: prove every 8 minutes on a timer, so a write never meets an old proof;
   that is about 180 program starts a day for a check nobody is waiting for.
2. The update check's gh sign-in fallbacks. The default was taken: removed, with one
second try of the public address after 3 s, so a flaky first request no longer ends in a
program start but still gets a second chance. A private copy of the project that relied on gh
to update no longer does; the repository is public.

### ADR-009 note for the pre-stable round

This pull request touches three paths the adversarial pass names, so the pass is due before the
stable merge is recommended, not run here (the author does not attack the change):

- Credential code. The question to attack: when is a credential folder's access list proved,
  and what may be written into it before the proof. After this change: nothing is written into
  an account identity folder that was not proved owner-only first (the follower asks, and the
  write-side hardening reads one; the one exception is the next bullet); a config write may go on
  while a folder that WAS proved in this run and is the same folder (lstat identity) is proved
  again beside it, and only a folder proved in this run gets that. A folder not proved in this run, or another folder at the path,
  still hardens on the main thread before any write. The memo has one way in (an icacls read
  that shows the owner-only list) and a read begun before a forget is not remembered.
  The files a write that goes on beside the proof may reach are every file written to CONFIG,
  and two of them are secrets: the Conductor's own request secret (conductor-secret.json,
  config-manager.ts) and the saved SSH credentials (ssh-credentials.json, credential-store.ts; its
  entries are safeStorage ciphertext). The new exposure: if CONFIG's list was loosened from outside after a proof, a secret can now be
  written into it before the repair, where before that could only happen inside ten minutes of
  the last proof. Now there is no upper limit on the age of the proof; the check that the next
  write starts ends it. Loosening it takes the owner's or an administrator's right, which this
  hardening never defended against (see the note on the skip in account-profiles.ts).
- The IPC boundary. `update:check` in src/main/ipc/update-handlers.ts changes only what it logs (the
  level, and how often the hourly limit is said); its answer and its inputs are unchanged.
  `resetAt` comes from a response header and is range-checked in `knownUpdateCheckFailure`
  (src/shared/update-check.ts) before it reaches a Date and the log.
- A proof that cannot be asked at all: for an account name icacls cannot take,
  `proveAccountIdentityFolder` answers "go on" and the backup is decided by the separate
  owner-only check (`guardCredentialFolder`) alone, as before this change. It is not a proof
  and is named so in the code.
- A re-proof whose read gets no list back, because the run did not end on its own with success,
  keeps the memo's entry as due (counted, three tries) instead of forgetting the folder. Inside
  the ten minutes that is what the memo already answered; past them the write goes on beside a
  proof asked again, at most three times in a row, before the old path returns. A read that
  SUCCEEDED and gave no usable list (`D:NO_ACCESS_CONTROL`, or one that cannot be parsed) is not
  that: it ends the entry at once, as any other list does (taken in the merge into beta.40, see
  "Recheck round"). Before that change it was counted as a stall, so the loosest list there is
  (a folder everyone may write) kept the entry until the next proof; the same proof went straight
  on to write the owner-only grants, which normally repaired the folder. Loosening a list takes
  the owner's or an administrator's right, as above.
- The updater. Two sources are removed from the check and both downloads (a token read from
  the GitHub CLI and the programs it started). No source, header or parser is added, and the
  verification path (the CHECKSUMS.txt digest rule, the size caps, the staging directory and the
  redirect pinning) is not edited. The request function itself (`httpGetJson`) IS rewritten in
  the review round: one deadline per ask, the request and the response destroyed when it passes,
  a response that ends early or errors rejected, a followed redirect still pinned by
  `pinnedRenameRedirect` and never followed twice. So the request path is an attack surface of
  this pull request, not only a removal. Nothing about an unfixed finding is recorded here.

### Checked

- Red on the base, green on the change, for every new case; each of these mutants is red on a
  green baseline: the backup before the proof; a write into an unproven credential folder; the
  stamp not looked at again after the proof; no hold after three misses; the changed-folder
  case taking the fast path; the 8 minute proof not started; a read that shows another list
  not ending the proof; ensureConfigDir back on the main thread path; the second request
  without the 3 s wait; a third request; the manifest rule relaxed; a 404 asked again; a 5xx
  not asked again; a credential on the request; a program start back in the updater; a known
  reason written as an error line; the limit said at every check; an unknown error written as
  an info line.
- Measurements, by count of icacls runs the main thread WAITED for, as the fakes record them
  (the synchronous runs; no wall time is claimed, and the asynchronous runs are still started
  on the main thread): the rotation backup 4 before, 0 after; a config write after 11 minutes
  3 before, 0 after. Synchronous-call ratchet: github-update.ts 45 to 43; every other figure unchanged
  (account-profiles.ts 148, config-manager.ts 19, claude-account-identity.ts 2, index.ts 5).
- Deleted with their rule moved: the gh lookup and gh release-fields test files (the rule that
  gh is started by its full path moved to gh-program-start.test.ts; the rules of the removed
  legs went with them, and the public-only check, its timing and its 'no program, no credential'
  rule are held by update-check-public-only.test.ts), and the gh cases of github-update.test.ts,
  github-update-rename-ready.test.ts and github-update-repo-choice.test.ts, rewritten to the
  public-only answers. The two updater rows of the spawn-site inventory are gone with the
  starts.
- Two things to know before reverting a part alone. The deletion of the two gh test files
  went into the follow-up commit of Part A (c6d784db1) by a staging slip, not into the Part B
  commit: reverting Part A alone brings them back, and they fail against the Part B code;
  reverting Part B alone leaves the old updater without them. Revert the two parts together, or
  re-add and delete the files with the part.
- Six test files stand in for account-profiles with a plain object and reach the real
  ensureConfigDir through writeConfig; they named only hardenCredentialDir and failed on the
  missing export. They name hardenCredentialDirForWrite too (own commit, test files only).
  Two of them (the permissions test and the config-folder-follows-resources test) are
  host-quarantined, so CI runs them and this PC does not.

### Review round (an independent review of this pull request, same day)

What it found, and where each went: the claim that the timer no longer holds the window (it
still starts the program there; reworded everywhere and named under "What this does not do"
and "Left"); a stalled re-proof that was taken for a loosened list (now counted, three tries,
then today's path); the 10 s ask that was only an idle timeout (now one deadline, with the
cut-off and dribbling bodies as network errors); a proof that could lapse between the ask and
the backup (a second look at the memo just before the backup); "one info line" (now
"information, not an error"); the missing second owner-question default and the missing secret
files in the ADR-009 note (both added); the guard that did not count `hardenDirAclWindows`
(it does now); a repair whose read-back failed in silence (said once now); the account name
that icacls cannot take, which would have lost its mid-session backup (it keeps it); a stray
blank line.

Held by cases that were red on the pull request's previous tip: the no-list read keeps the
folder due (3 cases), the loosened-list read-back that fails (1), the lapse before the backup
(2, one over the real memo with a stat that lasts past ten minutes), the name icacls cannot take
(1), and the cut-off and dribbling bodies, the shared deadline of a followed redirect and the
error-line count of a body cut off twice (6, three of them hang on the old code). Mutants, each red on the green tip: no cap on the tries; a miss
not counted; the lapse look removed; the second read's failure not said; a read that shows
another list not ending the proof; the no-name case not let on; a new caller of
`hardenDirAclWindows`; the early-close rule removed; the deadline removed.

### Recheck round (an independent recheck, PASS with 1 NIT; the NIT taken at the merge into beta.40)

The recheck passed. Its one NIT: `readAndProve` took an EMPTY answer for "no list came back at
all", and an empty answer is not only that: `aclEntriesFromSddl` also gives none for a read that
succeeded and showed `D:NO_ACCESS_CONTROL`, or a list it cannot parse. So the loosest list there is
counted as a stalled drive and the entry stayed. The read step now says which it was (null for a
run that did not end on its own with success, [] for a read that did and gave no usable list;
`windowsAclRead`, `readAclStepOrNull`), and only the null is a miss. It moved no work between
threads. Held by one case, red on the merged tree before the change and green after
(harden-dir-acl-proven-memo.test.ts: a remembered folder whose list becomes `D:NO_ACCESS_CONTROL`
and cannot be repaired; the next write hardens on the main thread, with no proof asked beside it).
The unreadable-folder cases are unchanged and still green. At the merge a second, test-only
fix: config-checked-kept.test.ts (from FRZ40 PR 1, merged into the aggregate after this lane's base)
stands in for account-profiles and had no `hardenCredentialDirForWrite`, which `ensureConfigDir`
calls now; it names it, as this lane's own six did.

### Left for the later PRs

- The programs' starts. Every icacls and whoami run of the proof still starts on the main
  thread; a worker thread must create the process (FRZ40 PR 2, on PR 1's file thread). Until then
  the plan's proof line for icacls is not met, and the changelog says so.
- The backup's own file reads and writes in `backupProfileHomeToCanonical`.
- The callers named in access-list-starts.test.ts that can still start icacls on the main
  thread, each with its reason; the session-exit and manual backups are the ones a timer is
  closest to.
- The awaited proof at the start (point 3 above), if the first-paint cost is judged worth it.
- The install path's re-check (`update:installAndRestart`) still logs its own line for a failed
  re-check; it is already an info line.

After the merge: CI run 50035276299 went red on one case of claude-account-rotation-hardening.test.ts
("the proof is asked first, off the thread ..."). It allowed two event-loop ticks for a real file
stat. It now waits, with a bound, until the proof has been asked; "a watch that ended while the
proof ran" does the same, where before it could pass without a proof running. Test code only.
