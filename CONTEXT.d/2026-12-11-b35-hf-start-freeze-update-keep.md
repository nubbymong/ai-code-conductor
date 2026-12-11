## 2026-12-11 -- beta.35 lane HF: no re-lock of ~/.claude at a session start (planning #579); an unfinished start keeps the update's mark (planning #580)

Two faults seen together at the update from 2.1.3-beta.33 to beta.34 on the
owner's machine, and again after a reboot (a 21 s freeze report from
beta.34).

### Part 1, planning #579: the session start re-locked ~/.claude on the main thread

Cause. Every local Claude Code start wrote three token-bearing files into
~/.claude (settings-<sid>.json with the hooks token, mcp-<sid>.json with the
MCP token, ccc-status-<sid>.url with the status token), and each writer first
made the whole of ~/.claude owner-only with icacls, synchronously
(per-session-settings.ts writeLocalSessionStatusUrl and writeJsonSecurely,
session-hooks-writer.ts writeJson, all through hardenCredentialDir). Another
tool's sandbox setup had added a read entry for its own group to ~/.claude.
Making a folder owner-only again after that rewrites the access list of every
file below it; ~/.claude is large, so each icacls run was killed at its 5 s
limit before it was done, the folder was never proven, and nothing was
remembered. The start's off-thread step (spawn-folders-ahead.ts) ran out its
10 s wait on the same work, and then each writer ran the re-lock again on the
main thread: four killed runs in the freeze report, 21.4 s held, with the
stack icaclsStatus < hardenDirAclWindows < hardenCredentialDir <
writeLocalSessionStatusUrl < writeLocalSessionSettings < spawnPtyResolved.
The same writer ran for each session kept through an update when the next
start held its launch (launch-bindings.ts holdKeptLaunchFiles writes the
status file empty), which is how Part 2 met it.

Fix. ~/.claude is never made owner-only again, by anyone, on either thread;
its access list (its mode off Windows) is left as the user and their tools
set it, and no entry another tool adds there is removed. Each token file has
an access list of its own instead (new hooks/session-token-files.ts): the
user and SYSTEM, explicit and protected, so nothing passed down from
~/.claude reaches it, now or later; a move within one volume keeps it. Node
cannot create a file with such a list, so the app makes empty files ahead
("blanks"), all off the main thread: in its own small folder in ~/.claude
(ccc-session-staging, local-session-files-dir.ts localSessionStagingDir),
made and proven owner-only, a batch of sixteen is created exclusive at 0600,
one `icacls <pattern> /inheritance:d` run makes the inherited pair each
blank's own list, and one `icacls <pattern> /save` run reads the batch back
(account-profiles.ts protectFilesOwnerOnlyOffThread, parsed by
fileAclIsOwnerOnlyProtected: protected, the user and SYSTEM alone, full
control, nothing inherited). A blank is kept only if that read proved it and
it and its folder are still the ones made. A token is written into the
oldest blank proved within the last ten minutes (opened in place after
checking it is still that file, empty, with one name), and the blank is
moved over the file's path. The writers start no program at all. The
start's step ahead (spawn-folders-ahead.ts) waits, bounded, for a batch
when fewer than eight blanks will be fresh a minute on (two starts' worth),
and a write that takes one starts the next batch off the thread then.

Measured with real icacls on Windows 11 before choosing this: a protected
file moved into a folder kept its own list through two later inheritable
grants on that folder; a wildcard `/inheritance:d` and a wildcard `/save`
each take one run for a whole batch, and `/save` writes name and SDDL lines
in pairs. A CI-only test (session-token-files-real-acl.test.ts, HOST
QUARANTINE) checks the same on the Windows legs, with a control file that
takes its folder's list.

Why this and not a move of the files to an app-owned folder outside
~/.claude: sessions kept through an update are Claude Code processes the old
version launched, whose arguments name ~/.claude/settings-<sid>.json and
mcp-<sid>.json, and the take-over, the held launch, the account switch and
the boot cleanups compute those paths from the session id. Moving them would
break the hand-over from beta.34 to beta.35. Keeping the location and
giving each file its own list keeps every path Claude Code and the app name.

No blank to hand (none made yet, the step ahead failed or ran past its
wait, every blank older than ten minutes, or a blank was changed after it
was proved, which also drops every blank and forgets the staging folder's
proof): a token file is not written. The writer gets a fixed reason and
logs it with the file's name, every time, and the session starts without
that file: its status line takes file delivery (no address file), the hooks
are left out of its settings, an MCP config with the app's server in it is
removed. A
failed batch is not tried again for two minutes. A write with no secret in
it (a kept session's empty status line file, settings before the hooks are
in, an MCP config with no server) still goes straight to its path, and logs
nothing. Off Windows the file's own mode protects it from its first byte
and the write goes straight to its folder; ~/.claude is no longer chmodded
to 0700. Before main arms the work ahead (start-off-thread.ts, set by
index.ts armSpawnFoldersAhead; unit tests that drive a writer alone) the
writers behave as before.

The spawn's other main-thread icacls went too, once main has armed it:
- ensureCanvasPlugin no longer rebuilds the canvas plugin's tree on the main
  thread (six folders, twelve runs) when it is not ready; it starts the
  rebuild off the thread and that session launches without the plugin. The
  line saying so is logged at most once a minute, with a count (the spawn
  path does not pass a session id here, and pty-manager.ts is in the SSH
  statusline blast radius).
- A profile's own folders as a start refreshes them (account-profiles.ts
  setupProfileLinks, buildHomeLinks) go through hardenProfileFolder: nothing
  when the sign-in folder rule passed them this run or the memo knows them,
  otherwise made owner-only off the thread while the start goes on.
- The Ask Conductor help folder (help-workspace.ts) is made ready ahead,
  off the thread, by pty:spawn (prepareHelpWorkspaceAhead, bounded wait);
  at the start itself ensureHelpWorkspace refuses rather than harden or
  rebuild on the main thread. The Ask Conductor mod's folder
  (ask-conductor/ask-mod.ts ensureAskMod) not yet proven: that launch goes
  without the mod and the folder is made owner-only off the thread.

Files outside the lane's list, and why: hooks/session-hooks-writer.ts (it
writes the same token-bearing settings file at the same start, injectHooks,
and re-locked ~/.claude the same way); canvas/canvas-plugin.ts,
help-workspace.ts, ask-conductor/ask-mod.ts and account-profiles.ts (the
start's remaining main-thread icacls); hooks/session-token-files.ts and
start-off-thread.ts (new, shared by the writers and the step ahead).
Nothing in the SSH statusline blast radius is touched (pty-manager.ts is
not).

### Part 2, planning #580: the update's kept sessions ended by the start after an unfinished one

Cause, proven with a red test. At the update, releaseForUpdate let go of five
sessions and wrote the running mark (app-running.json) with reason update.
The first start of beta.34 read it, and then rewrote the mark without its
reason (session-helper/manager.ts start, writeMarker()) before it kept the
five sessions for their tabs (keptAtStart). Keeping each one held its launch,
which wrote its status file through the Part 1 re-lock on the main thread:
that start logged three setup lines and never got further. Inferred, not
seen in a log (its queued lines were lost when it was ended): the same four
killed icacls runs, about 20 s, for each kept session, as the freeze report
of the later start shows for one. The start after it read a mark with no
reason, judged a crash, and ended all five kept sessions ("this start does
not follow an app update"). Also inferred, from the gap in the log's times:
it first waited about 20 s for the first start to let go of the
single-instance lock.

Fix. A start that follows an update leaves the update's mark as it found it
until it has kept the sessions; then, for as long as a session the update
kept still waits for its tab, the mark has the reason kept (not update). A
start that does not finish leaves the next start the update's mark, or the
kept mark, and the same kept records: that start keeps them for their tabs,
and the tabs take them over. A start after a kept mark logs the crash it was
("the app did not quit normally"), is not taken for one after an update (no
restore notice of an update), and still keeps the waiting sessions for their
tabs. Once the last one is taken over or ended the mark is the usual one, so
a crash from there keeps nothing. An update that does not start (reclaim)
writes kept again while a kept session still waits. A downgrade to beta.34
reads a kept mark as a crash's, and ends those sessions, as beta.34 did.

The 6.6 s stall logged during beta.33's exit for the update ("near icacls.exe
on one folder"): it fell between "Launching installer" and the hand-over's
last write, in beta.33's exit code, where the installer's synchronous spawn
was not timed and the config folder was hardened at the exit's last writes;
beta.33's label named the longest timed operation that overlapped the stall,
an icacls run, not necessarily its cause. It is not the ~/.claude re-lock:
the update's exit writes nothing into ~/.claude (the kept sessions' files are
kept, and the others' are only removed). beta.34 already hardens the config
folder ahead of the exit off the thread (update-handlers.ts
hardenDirsAheadOfExit) and times every program start (main-thread-timing.ts),
so this is explained by inference from the log, not reproduced.

### Review

An independent review of the first build led to one fix round, folded into
the design described above.

ADR-009 note for planning #320: this lane touches credential file and folder
hardening (per-session-settings.ts, session-hooks-writer.ts, the new
session-token-files.ts and start-off-thread.ts, spawn-folders-ahead.ts,
canvas-plugin.ts, help-workspace.ts, ask-mod.ts, account-profiles.ts) and the
update hand-over (the running mark in session-helper/manager.ts). Both are
security-sensitive paths; betas skip the adversarial pass by the owner's
standing rule, and these go into the one pre-stable round.

### Review round 2

- MAJOR 1 (the store of blanks could run dry when tabs start together): each
  local Claude Code start now sets aside its own blanks before its spawn,
  counted from the code: five token files at a start under the helper
  (status line address, hooks, MCP config, and the helper's two switches),
  two more for the way back when its holder refuses the launch, so seven; one
  at a take-over of a session the update kept (its status line address).
  session-token-files-per-start.test.ts pins those counts to every call of a
  token writer and fails when one is added. A start short of its set is held
  (pty-handlers.ts, through spawn-folders-ahead.ts) and awaits a batch made
  off the main thread, sized to what every waiting start still needs (at most
  64 a batch); concurrent starts join the same batch, and a start still short
  after one waits for the next. The wait is bounded at 30 s (six of icacls'
  5 s run limits: a first batch proves the folder and then makes and reads
  back the blanks, each run bounded on its own), and a batch not settled by
  then counts as failed. Eight tabs started together each get all seven
  files (red on 4466d2cc8, green now). Leftovers go back to the store when
  the session ends, or expire with the blank's ten minutes.
- Only a batch that failed (none made and proven owner-only, or none added,
  or none settled within the bound) lets a start go on without its token
  files. Its writes are refused, the log says why, and pty:spawn's answer
  carries withoutAppTools. The tab then shows one state, "Started without
  app tools", with a Restart action, through the tab toast. No app-knowledge
  known-issues entry: that state needs the staging folder or its blanks to
  be refused an owner-only list, which normal use does not do, and the
  toast's Restart is the workaround.
- MINOR 2: file-acl-owner-only-protected.test.ts only parses list text, so
  it is host-safe and carries no header; since 4466d2cc8 its prose names no
  ACL program, so the meta guard's rules no longer flag it (checked with the
  guard's own classify over the lane's test tree: nothing flagged without a
  header, no allowlist entry stale).
- MINOR 3: the changelog line says what is true now: tabs started together
  each get their files, and only if the files cannot be made does a session
  start without the hooks or tools, which its tab says, with a Restart.
- NIT 4: "(#579)" in the title of 56970b0c9 means planning #579, not this
  repository's #579; the commit is not rewritten, and later commits say
  "planning #579".
- NIT 5: prepareHelpWorkspaceAhead joins a call already running for the same
  folder, as prepareSessionStagingDir does.

ADR-009 note for planning #320, round 2: the preload's pty.spawn result type
(withoutAppTools) and the pty:spawn IPC answer gained one boolean; the token
writers now take blanks set aside per session (session-token-files.ts,
per-session-settings.ts, session-hooks-writer.ts, spawn-folders-ahead.ts).
Betas skip the adversarial pass; these join the pre-stable round.

### Review round 3

- MINOR 1 (a kept tab's refused take-over still found a dry store): a tab whose
  session the update kept now sets aside a whole start's seven, like any
  start; its take-over can be refused (another account, the helper updating or
  quitting) and the start then goes on as a fresh launch. A set is given back
  only at the session's own end and at a failed launch's unwinding
  (launch-bindings.ts unbindLaunchFiles, removeFailedLaunchFiles), no longer
  from removeLocalSessionSettings, which the kept session's cleanup also
  reaches. Red before: a store of four, another start in flight, and the
  fresh launch's hooks switch was not written. The changelog's "only if they
  cannot be made at all" now holds on this path too.
- MINOR 2 (one failed blank write dropped every start's set): it now drops the
  store and the staging folder's proof and keeps the sets, each blank being
  checked again at its own write. Red before: the second start's set was gone.
- NIT 3 (blank creation on the main thread unmeasured): the creation of a
  batch (up to 64 synchronous calls) and its check are noted main-thread
  operations ("make of N blanks", "check of N blanks"), so freeze tracking
  names a stall in them. They stay synchronous: fs.promises would change
  every test's turn counts for sixteen files a batch; revisit if freezes.jsonl
  names them.
- NIT 4 (first batch not sized to its start; a refused start kept its seven):
  a start is counted among those waiting before its first look at the store,
  so a twenty-file start gets one batch (two before). A start refused while it
  is still its tab's newest (its provider switched off while it was held,
  also in Ask Conductor's wait) gives its set back; one closed or superseded
  does not, as a newer start of the tab shares the set by its id, and one that
  throws keeps it until ten minutes or its Restart.

ADR-009 note for planning #320, round 3: the session-end paths of
sessions/launch-bindings.ts (what unbindLaunchFiles and removeFailedLaunchFiles
give back), pty:spawn's refusal paths (ipc/pty-handlers.ts) and the token
blanks' failure handling (hooks/session-token-files.ts) changed. Betas skip
the adversarial pass; these join the pre-stable round.

### Review round 4

- NIT 1 (a take-over left six of its seven blanks idle): a successful take-over
  of a session the update kept writes one file, and takeOverKeptLaunch now
  gives the rest of the start's set back to the store at once
  (session-token-files.ts giveBackSessionTokenFiles), keeping a start's mark
  of going without its files; a refused take-over gives nothing back (its
  start goes on as a fresh launch), a failed one forgets the whole set as
  before. A restore of N kept tabs makes about N blanks, not 7N. Red before:
  no give-back at all. The doc of startTokenFiles says what is true now.
- NIT 2 (a batch's other synchronous file work unnoted): the folder look
  (mkdirSecure and the listing) is a noted operation ("look at the staging
  folder") and so is the removal of expired and earlier-run blanks ("tidy of
  N blanks", by number alone); this run's own blanks, tracked in memory, are no
  longer lstat'ed by the sweep.
- NIT 3 (a failed write into a start's own blank was log-only): REVERTED in
  round 5, see below.
- Proof: red before, green after for NIT 1 (launch-bindings-take-over,
  spawn-folders-off-main-thread); mutants of the new guards, each killed by a
  test and each file restored (those of NIT 3 are gone with it, round 5).

ADR-009 note for planning #320, round 4: the take-over path of
sessions/launch-bindings.ts (what a take-over gives back) changed. No
direct-write path was added: a token is still written only into a blank proven
protected, and a start without its files is still refused. Betas skip the
adversarial pass; these join the pre-stable round.

### Review round 5

- NIT 3 reverted (the mark for a failed write into a start's own blank): the
  recheck found two MINORs in it. A start with an account defers its writes
  past the point where the answer read the mark, so the mark missed the common
  case (its test set the mark in the same turn, so it passed anyway); and off
  Windows nothing cleared a stale mark at a start, so a later start of the id
  could say it went without the app tools when it had not. The case itself
  needs a blank changed after its proof, or an open or write error: it waits
  for a report, as at round 3. A failed write into a start's own proven blank
  is a log line again.
- Gone with it: markStartWithoutAppFiles and the second mark, its two setters
  (injectHooks, the MCP config write), the read after the spawn in
  pty:spawn, and the tests that pinned them. The armed gate in
  startWithoutTokenFiles is back as it was at round 3. NIT 1 (the take-over's
  give-back) and NIT 2 (the noted main-thread tidy) are untouched.
- Proof: the files NIT 3 touched equal round 3's, except the NIT 1 and NIT 2
  hunks; the NIT 1 and NIT 2 tests pass; their mutants still die.

ADR-009 note for planning #320, round 5: nothing new. The two token writers'
failure handling and pty:spawn's answer are as they were at round 3.
