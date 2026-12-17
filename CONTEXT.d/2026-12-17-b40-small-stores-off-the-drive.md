## 2026-12-17 -- FRZ40 pull request 2: the small stores, the usage saves, git's lookup and the access-list start leave the main thread (beta.40)

Built on 2b6856d61 (the beta.40 integration branch with FRZ40 pull requests 1, 3 and 4 merged), branch
fix/b40-small-stores-off-the-drive. Second of four pull requests of lane FRZ40. It ships in
2.1.3-beta.40. The rule is ADR-058: nothing a TIMER starts waits for a drive or a program on the main
thread. One file thread (file-thread.ts and file-thread-worker.cjs) gained job kinds; there is no second
thread class.

### Why (the app's own records, 17 Dec 2026)

- About 223 reads an hour of account-web-sessions.json, 66 of remote-machines.json on the system drive
  and 51 of configs.json were file calls on the main thread; the usage files were saved about 62 times
  an hour from the 30 s timer, each a stage, a flush and a rename (with a folder check for CONFIG), and
  one of those saves held the window for 5.5 s on 12 Dec 2026, in the mkdir of CONFIG.
- The review counts of the library read each canvas's reviews.json (438 reads an hour in beta.38).
- The GitHub sync made a fresh git runner for each call, and each runner looked git up with up to 86
  synchronous stats down PATH on a machine with 86 PATH folders.
- A picker launch searched the day folders for its rollout every 250 ms for as long as the picker stayed
  open (14,400 looks an hour).
- A credential rotation's backup read and wrote its files on the main thread and started the Windows
  access-list program on it, and the start itself costs a wait on the main thread (figure below).

### What this pull request does

A. **Kept stores** (rules (a) to (f) of config-kept.ts: text kept after the last good read or write,
   outside changes noticed by an asynchronous stat at most once per 5 s, a fresh parse each time).
   - account-web-sessions.json (channel-storage.ts and session-store.ts, through kept-file-io.ts) and
     remote-machines.json (remote-helper/machines.ts fileStore, remote-machines-handlers.ts). A WRITE
     never trusts the memory: the version rule (a store a NEWER build wrote is left alone) reads the disk.
   - configs.json is the second key of KEPT_CONFIG_KEYS (config-manager.ts). The `config:save` guard
     (config-handlers.ts) reads it with `{ fresh: true }`, so the SSH-credential check sees the file.
   - reviews.json counts: a small memo of the file's TEXT (canvas-review-store.ts `reviewTextMemo`, at
     most 64 canvases, oldest out first, never a parsed record, so every read still parses, cleans and
     heals afresh). Dropped by persist, by a rebind, by a settle and by dropReviewsForCanvas; an entry
     names the file it came from.
   - WHO ELSE MAY WRITE EACH FILE is stated in tests/unit/main/kept-stores.test.ts (and the memo's own
     test): account-web-sessions.json only session-store.ts (a second running copy on the same folder is
     covered by the stat check); remote-machines.json only fileStore; configs.json only config-manager's
     writeConfig; reviews.json only persist.
B. **Usage saves.** usage-snapshots.json and usage-history.json are saved by a `save` job
   (offthread-save.ts `createOffThreadSaver`): stage beside the file with an exclusive create and mode
   0600, flush, rename; the newest text wins and one save is on the thread at a time per file, so a burst
   of ten writes the first and the newest and an older text is never written last. The worker checks the
   CONFIG folder by the file identity PR 3 recorded (account-profiles.ts `provenFolderForOffThreadSave`,
   read from memory); another folder at the path refuses the save (nothing written), app.log says so
   once, and the next save takes today's synchronous path once. Until saved, reads answer the pending
   text. At a normal quit `flushConfigSavesAtQuit()` (index.ts) writes a waiting save on the main
   thread. The first load and persist-latch's recovery read stay synchronous (a file that could not be
   read is never written over). A secret file is never staged on another thread. github-cache.json's
   existence check (cache-store.ts `pathExists`) is asynchronous; the ratchet fell with it.
C. **Git.** One kept git path per process (github/session/git-found-once.ts): the candidates are
   findGit's own, in its order, looked up asynchronously; shared while in flight; kept for the PATH it was
   found with (a changed PATH looks again); an ENOENT at a start looks again, once per run; "none" is kept
   30 s. `getBranch` and `readCurrentBranch` read `.git/HEAD` with a `read` job (branch-from-head.ts; a
   worktree's `.git` file is followed once); anything the file cannot say exactly (reftable's
   `refs/heads/.invalid`, a name git refuses, a HEAD over 4 KB, a thread that does not answer in 10 s) asks
   git as before. No handle is held between turns (a Windows rename over HEAD is never lost to ours);
   a test runs 200 reads beside a loop that renames over HEAD on a Windows runner. The GitHub panel's own
   polls are untouched.
D. **Ratchet** (tests/unit/architecture/sync-fs-ratchet.json): 1069 calls in 129 files before, 1066 in
   127 after (cache-store.ts and repo-detector.ts left the list); it never rises, and every new file adds
   no synchronous call.
E. **Four small points**, each in its own commit.
   - (a) The access-list start. One start was timed on a CI runner (test removed after the figure was
     read): over 21 runs windows-2025 min 6.65, middle 8.41, p90 9.76, max 10.41 ms; windows-11-arm min
     12.30, middle 13.05, p90 13.66, max 13.76 ms. The plan's rule is over 2 ms at the middle: start the
     program from the file thread AND move the rotation backup's file calls. Both done: a `run` job (the
     worker starts only whoami.exe or icacls.exe, by absolute path, at most 64 string arguments of 4096
     characters, a timeout of 1 to 120 s, output as UTF-8 or Latin-1 or none, no shell, no window, stdin
     and stderr closed, an answer of the exit code and the text; its own lane per drive,
     `run:<drive>`, so a program never waits behind a file job) and `backupProfileHomeToCanonicalOffThread`
     (account-profiles.ts), which reads .claude.json, profiles.json and the credentials with `read` jobs
     and saves through a second saver whose proof is the same memo plus the credential-folder verdict from
     memory. Any answer it cannot give runs the old synchronous backup whole; the email guard is
     unchanged. A file thread that does not take a `run` job answers null at once and the old
     `execFile` runs in the same turn.
   - (b) The picker's claim search is asked at 250 ms for 5 minutes, then every 2 s. A late pick is claimed
     at the next look (2 s at most). A look the thread answers in a later turn starts the claim as the
     answer arrives, not at the look after it (a real thread answers on its own clock; without this a late
     pick would wait up to 4 s). An older test asserted a claim within 600 ms after 20 minutes at the
     picker: it waits 2.1 s now (it runs in the CI-only group). 1200 + 1650 looks an hour against 14,400,
     about 80 percent fewer. Only a launch that waits for the user.
   - (c) `takeAclSaveFile` is exported, and a save file that cannot be read is a failed read, not an
     empty access list.
   - (d) One exported `windowsAclEntries` read answers the entries, or null when the run did not end on its
     own with success or its answer file could not be read ([] is a success with no usable list); the
     second read, which answered [] for both and which only a test used, is gone.

### What differs from the plan, and why

- A second saver (`identitySaves`) in account-profiles.ts for the rotation backup's three files, because
  its proof is the identity folder's verdict as well as the CONFIG memo; the CONFIG saver's proof would
  not have covered it. `flushIdentitySavesAtQuit` runs inside `flushConfigSavesAtQuit`.
- The `run` job is its own lane (`run:<drive>`); a start of a program shares no queue with file jobs.
- The unit tests' stand-in file thread REFUSES `run` jobs (tests/helpers/in-process-file-threads.ts), so
  a unit test can never start a process; one quarantined test starts the real `whoami` on a CI runner.
- The icacls timing test was added and removed in this pull request (its figure is the record above).
- tests/unit/main/canvas-library-rows.test.ts lets go of the kept saved configs after it hand-edits
  configs.json (a CI leg found it).

### Behaviour notes

- Quit: a normal quit flushes a waiting usage save on the main thread (flushConfigSavesAtQuit, after the
  usage checker's stop). The update-install and SIGTERM exits run hardExitTeardown, which is unchanged and
  does not flush: a save still waiting or on the thread at one of those exits is not written, where it was
  written before (it was synchronous). The two files are repeated by the next readings (neither is a
  source of truth), so the loss is at most the last 30 s of figures.
- An unborn branch (a repository with no commit yet) is answered by its name from HEAD where git said
  "unknown revision" and the callers fell back to 'main' or none. The name is the truth.
- A test or a script that edits configs.json by hand while the app runs sees it within 5 s (the stat check).
- A quarantined test that hand-edits configs.json or reviews.json resets the kept text after the edit
  (resetKeptConfig, _resetCanvasReviewStoreForTest, dropReviewsForCanvas).

### ADR-009 note (security-sensitive paths this pull request touches)

Betas skip the adversarial pass; this is the list a later pass starts from. Touched: ipc/config-handlers.ts
(the `config:save` SSH-credential guard now reads configs through the kept text, fresh), ipc/remote-
machines-handlers.ts, ipc/github-handlers.ts, account-profiles.ts (credential-folder hardening, the
rotation backup, the whoami and access-list starts), claude-account-identity.ts (backup call site),
owner-only-folders.ts (the native tools now start from the file thread), account web sessions answered
from memory, two owner-only files written from a worker (mode 0600, exclusive create, staged name never
followed through a link), the worker's folder identity check, and the worker's `run` job (two system
programs only, no shell, jobs from the main process alone). The worker itself checks that the path is
absolute and that its file name is whoami.exe or icacls.exe; that the folder is the system folder is the
main process's doing (systemFolder), which a later pass may want the worker to check as well.
No finding of an unfixed vulnerability was made.

### What this pull request leaves for later

- The PowerShell starts (`runWindowsPowerShell`), the temp-file reads of `takeAclSaveFile` and the
  synchronous access-list paths of the first save of a run stay on the main thread.
- The GitHub panel's own polls, the account folder listings and the other readers named in the plan's
  later pull requests (service-health, title bar, the conversation index and the Logs page belong to
  other lanes).
- MEASURE (one hour of the performance harness's idle run with 2 GitHub sessions): NOT run here; it
  needs a CI runner or a test VM, never the owner's PC, and the workflow that runs it belongs to another
  lane. The counts above come from the app's records and the unit tests' call counters.

### Surfaces

changelog.ts has one line in the 2.1.3-beta.40 entry (CHANGELOG.md refreshed). app-knowledge.ts,
tips-library.ts, the guided tour, the Feature Guide cards, USER_GUIDE and README need nothing: no page,
panel, switch or setting changed.
