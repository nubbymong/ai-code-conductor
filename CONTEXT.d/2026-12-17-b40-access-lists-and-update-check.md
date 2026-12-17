## 2026-12-17 -- FRZ40 PR 3: access lists proved beside the work, and an update check that asks the public address only (beta.40)

Built on 5db20d06b (beta.40 opened on the released beta.39), branch
fix/b40-access-lists-and-update-check. Two parts in one pull request, in separate commits so
each can be reverted alone: A, the access lists of credential folders; B, the update check.
The rule behind both: nothing a timer starts waits for a drive or a program on the main thread.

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

### Part A: access lists

- `followCredentialRotation` (claude-account-identity.ts) now asks `proveAccountIdentityFolder`
  (account-profiles.ts) first: the identity folder made if missing and proved owner-only OFF the
  main thread with the read-back that proves it (`hardenCredentialDirOffThread`). It then looks
  at the credential's stamp again: if it moved while the proof ran, it arms again and makes no
  backup (the same "settled, not merely changed" rule as before); otherwise the backup runs, and
  its own hardening finds the folder remembered and starts nothing.
- Not proven means no write. The next poll asks again, three polls in all, then once in ten
  minutes; the log says it once, in fixed words with no path. Nothing is written into a
  credential folder that was not proven. A proof that never answers is cut at 30 s so one folder
  cannot hold the poll.
- `ensureConfigDir` calls `hardenCredentialDirForWrite`. On Windows, by what the memo holds:
  proved this run and under 8 minutes ago, nothing is started; proved this run, 8 minutes or
  more ago and still the same folder (one lstat), the write goes on and the proof is made again
  beside it, off the thread; a folder never proved in this run, or another folder at the path,
  is hardened on the main thread first, exactly as before. A proof made again that fails is
  said once and the next write hardens as today. The memo's one way in is unchanged: an icacls
  read that shows the owner-only list. A read that shows another list now also ends a proof
  still remembered for the folder.
- At the start, `proveConfigDirOffThread` proves CONFIG off the thread right after the daily
  snapshot, not waited for.
- `tests/unit/architecture/access-list-starts.test.ts` freezes the list of callers of
  `hardenCredentialDir` that can still start icacls on the main thread, with a reason for each.
  The list only shrinks. Left on the main thread on purpose, each with its reason in the test:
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
  the hourly limit are answers: not asked again. Worst case 10 s + 3 s + 10 s = 23 s.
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

### Owner question, defaults taken

The question was whether the gh fallbacks may go. The default was taken: removed, with one
second try of the public address after 3 s, so a flaky first request no longer ends in a
program start but still gets a second chance. A private copy of the project that relied on gh
to update no longer does; the repository is public.

### ADR-009 note for the pre-stable round

This pull request touches two paths the adversarial pass names, so the pass is due before the
stable merge is recommended, not run here (the author does not attack the change):

- Credential code. The question to attack: when is a credential folder's access list proved,
  and what may be written into it before the proof. After this change: nothing is written into
  an account identity folder that was not proved owner-only first (the follower asks, and the
  write-side hardening reads one); a config write may go on while a folder that WAS proved in
  this run and is the same folder (lstat identity) is proved again beside it, and only a folder
  proved in this run gets that. A folder not proved in this run, or another folder at the path,
  still hardens on the main thread before any write. The memo has one way in (an icacls read
  that shows the owner-only list) and a read begun before a forget is not remembered.
- The updater. Two sources are removed from the check and both downloads (a token read from
  the GitHub CLI and the programs it started). It only removes: no source, header or parser is
  added, and the verification path (the CHECKSUMS.txt digest rule, the size caps, the staging
  directory and the redirect pinning) is not edited. Nothing about an unfixed finding is
  recorded here.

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
- Measurements, by count of icacls runs started on the main thread by the fakes (no wall time
  is claimed): the rotation backup 4 before, 0 after; a config write after 11 minutes 3 before,
  0 after. Synchronous-call ratchet: github-update.ts 45 to 43; every other figure unchanged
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

### Left for the later PRs

- The callers named in access-list-starts.test.ts that can still start icacls on the main
  thread, each with its reason; the session-exit and manual backups are the ones a timer is
  closest to.
- The awaited proof at the start (point 3 above), if the first-paint cost is judged worth it.
- The install path's re-check (`update:installAndRestart`) still logs its own line for a failed
  re-check; it is already an info line.
