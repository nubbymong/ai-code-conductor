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
set it, and no entry another tool adds there is removed. Each token file is
protected on its own (new hooks/session-token-files.ts): its bytes are first
written, exclusive-create at 0600, inside the app's own small folder in
~/.claude (ccc-session-staging, local-session-files-dir.ts
localSessionStagingDir), which the app made and made owner-only (the user and
SYSTEM, nothing passed down from ~/.claude), then moved into place. A new
file takes the list its folder passes down and a move within one volume keeps
a file's list, so the file is readable by the user and SYSTEM only from its
first byte. Making that folder owner-only is a few icacls runs, all off the
main thread: the start's step ahead now prepares it (prepareSessionStagingDir,
joined when one runs already) in place of ~/.claude. The writers start no
program at all; ten minutes after a proof a writer still writes through the
folder (it is the app's own, proven this run, and checked by its file
identity at each write) and has it read again off the thread without waiting.

Why this and not a move of the files to an app-owned folder outside
~/.claude: sessions kept through an update are Claude Code processes the old
version launched, whose arguments name ~/.claude/settings-<sid>.json and
mcp-<sid>.json, and the take-over, the held launch, the account switch and
the boot cleanups compute those paths from the session id. Moving them would
break the hand-over from beta.34 to beta.35. Keeping the location and
protecting each file keeps every path Claude Code and the app name.

Fallback. A writer that comes before the staging folder is proven (the step
failed, or it still runs past the start's wait, or main has not armed it)
writes where it always wrote, through the shared atomic write at 0600, as
the writers did until beta.34 whenever their folder's hardening did not
finish; it logs that once per run, and a later start proves the folder
again. Off Windows the file's own mode protects it from its first byte and
the write goes straight to its folder; ~/.claude is no longer chmodded to
0700.

The spawn's other main-thread icacls in the same family went too: once main
has armed the step ahead, ensureCanvasPlugin no longer rebuilds the canvas
plugin's tree on the main thread (six folders, twelve icacls runs) when it is
not ready; it starts the rebuild off the thread and that one session launches
without the plugin (canvas-plugin.ts rebuildCanvasPluginOffThreadOnly).

Files outside the lane's list, and why: hooks/session-hooks-writer.ts (it
writes the same token-bearing settings file at the same start, injectHooks,
and re-locked ~/.claude the same way); canvas/canvas-plugin.ts (the spawn's
remaining main-thread icacls); hooks/session-token-files.ts (new, shared by
both writers and the step ahead). Nothing in the SSH statusline blast radius
is touched (pty-manager.ts is not).

Left as it was: a profile's own folders are still hardened at the spawn
(setupProfileLinks, pty-manager.ts); that is a pre-existing path, not in
these reports, and in the SSH statusline blast radius. The comments of
ipc/pty-handlers.ts still say the start waits for ~/.claude; its logic is
unchanged.

### Part 2, planning #580: the update's kept sessions ended by the start after an unfinished one

Cause, proven with a red test. At the update, releaseForUpdate let go of five
sessions and wrote the running mark (app-running.json) with reason update.
The first start of beta.34 read it, and then rewrote the mark without its
reason (session-helper/manager.ts start, writeMarker()) before it kept the
five sessions for their tabs (keptAtStart). Keeping each one held its launch,
which wrote its status file through the Part 1 re-lock on the main thread
(4 killed runs, 20 s, per session): that start logged three setup lines and
never got further; its queued log lines were lost when it was ended. The
start after it waited about 20 s for the first one to let go of the
single-instance lock, then read a mark with no reason, judged a crash, and
ended all five kept sessions ("this start does not follow an app update").

Fix. A start that follows an update leaves the update's mark as it found it
until it has kept the sessions, and the mark says update for as long as a
session the update kept still waits for its tab, so a start that does not
finish leaves the next start the same mark and the same kept records: that
start keeps them for their tabs, and the tabs take them over. Once the last
one is taken over or ended the mark is the usual one, so a crash from there
reads as a crash. An update that does not start (reclaim) keeps update while
a kept session still waits.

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

ADR-009 note for planning #320: this lane touches credential file and folder
hardening (per-session-settings.ts, session-hooks-writer.ts, the new
session-token-files.ts, spawn-folders-ahead.ts, canvas-plugin.ts) and the
update hand-over (the running mark in session-helper/manager.ts). Both are
security-sensitive paths; betas skip the adversarial pass by the owner's
standing rule, and these go into the one pre-stable round.
