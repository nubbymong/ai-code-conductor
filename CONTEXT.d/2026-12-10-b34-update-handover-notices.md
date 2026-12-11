## 2026-12-10 -- beta.34 lane UH: the restore notice after an update (planning #532 frames b and c)

The approved update hand-over mockup v1 (2026-12-05) had three frames. Frame
(a), the update dialog, shipped as KeepRunningDialog. Frames (b) and (c) were
not built: RestoreAfterUpdate restored the tabs and showed nothing, so a user
could not tell which tabs came back running, which wait for a click, or which
lost their session. This lane builds both frames.

### What main reports

A new channel, update:restoreOutcomes (src/main/update-handover.ts,
shared/update-handover.ts), that starts nothing, ends nothing and asks the user
nothing. The one thing it runs is list mode on a machine, for a tab with the
mark (below). For each tab the restore brought back, the
renderer names its id, whether it is local or SSH, whether it is Terminal
only, and its config, provider and helper mark. Main answers with one outcome
per tab:

- kept: the session helper kept its session through the update. That is an
  agent session kept for its tab, or a Terminal only tab's held terminal,
  before or after the tab takes it over.
- stopped: an agent session the update kept, whose holder ended while the
  app was closed. Either its store record was gone at the start
  (keptAtStart's holder-ended reason), or the holder could not be reached
  (keep()'s catch). Its tab resumes the conversation.
- terminal or resume: nothing kept the tab's session. A terminal starts
  new, and an agent session resumes its conversation, when the tab is opened.
- reattach (SSH): the start goes back to the session its machine kept. That
  is the helper's session for a marked tab, or tmux's on the usual path to a
  machine that is not a Windows one. A marked tab is also asked of its
  machine (holdersGone, review fix round): one question of list mode for
  each machine (host, port, user), all at once, each bounded to 8 s, through
  remoteHelperLiveness, the function the left-running list's check
  (ssh:checkDetachedLive) uses for helper sessions. A verified answer that
  does not name the tab's holder turns it into sshWaits with the reason
  sessionEnded (a holder that ended while the app was closed, for example a
  machine that restarted). A machine that is not added, did not answer in
  time or whose answer did not read leaves the tab as reattach (fail-open).
- sshWaits (SSH): not kept, with a closed reason key. The key comes from the
  route the tab's start would take (remote-helper/index.ts
  restoredTabStanding, asked as remoteHelperPty asks it, taking nothing),
  read back through route.ts routeReasonOf and mapped to a state.

The Route type is unchanged. About 100 tests compare routes exactly, so the
reason is read back from the route's own words (the longest match, the
detail after ": " allowed).

The session helper waits at most 4 s for this start's listing and keepers
before it answers (handoverOutcomes), so the answer is what holds by then. The
session helper here and the machines are asked at once, so a slow machine does
not hold the local tabs back. The configs, the credentials file and the
machines added are each read once for the whole list (readOnce), and only when
an SSH tab asks, not once for each tab.

### What the renderer shows

RestoreAfterUpdate now waits for the restore to land (resumeSaved returns
restoreSavedSessions' promise), then asks main. The answer is kept in
useHandoverNoticeStore with the tabs already started by then, and the
notice draws from it against the tabs open now. A tab that starts after that
(a Go to, a click on the tab bar, Start the rest) is noted the moment its PTY
starts (ptyTracker's onSpawned, from markSpawned): it drops out of the lines
that say it waits, and stays out when its session ends. Once nothing waits and
nothing stopped, the notice draws nothing. A later probe that finds a
tmux session gone (sshRemoteReattachGone) still moves that tab to the SSH
list with Session ended. The notice draws nothing when every tab came back
running.

The words are states (#565): 8 tabs back; 3 kept running; 2 SSH tabs wait
for a click, then a row per tab with its name and its reason (Machine not
added, Password sign-in, Not persistent, Config removed and the rest); 2
terminals start on open; 1 session resumes on open. Frame (c) adds a title
such as 2 sessions stopped in update, in the warning colour, the line Helper
ended while app closed, and a row per stopped session: its name, then
Restarts with conversation.

A tab's name goes to its tab. Dismiss puts the notice away. Start the rest
starts every waiting tab without showing it: coveredPane's useStartNowStore
lays each one out behind the shown tab, hidden, until its view has fitted
and started. Start the rest is drawn only while some tab still waits: a notice
that says only that a session stopped (its tab has started again) has Dismiss
alone.

The notice sits inside the shown tab's main terminal pane (App.tsx), at its
top right, not in the row beside the GitHub rail. So it never covers the
rail's header, and it is out of sight whenever the Logs pane, the partner
terminal, the browser or the canvas is in front (that pane is not displayed
then), as their Close and way back buttons sit in that corner. There is no
floating GitHub button over that corner any more (GitHubPanel, beta.33).

The notice only reports. It asks nothing the app does by itself, which is
the owner's helper-update rule.

### Limits, stated

- A Terminal only tab whose holder ended while the app was closed cannot be
  told from one the update never kept: its record is gone either way. It
  reads as terminal (starts on open), not stopped.
- A kept agent session that ends before its tab takes it over (its CLI
  ended, the 5-minute limit, a new CLI started instead) reads as resume.
- An SSH tab on tmux is reported as reattach until the restore's own probe
  says its session is gone. Machines the probe cannot reach flag nothing.
- A marked SSH tab (its machine's session helper keeps its session) is read
  as reattach when its machine did not answer list mode within 8 s, or is not
  added, or its answer did not read. Only a machine that answers and does not
  name the holder moves the tab to Session ended. A holder that ends after
  main answered is not seen until the tab starts.
- The tab on screen starts while main asks its machine. If that start replaced
  an ended holder (list mode starts a new holder under the same remote session
  id) before main's question reached the machine, the list names the new
  holder: the tab reads reattach and counts in "N kept running", although it
  restarted on its conversation. It can affect only the tab on screen.
- An unmarked restored tab to a Windows host that is not added reads as Not
  kept, because the route at its start says that, not Machine not added.

### Security-sensitive touches (ADR-009; betas skip the pass, for the
### pre-stable round, planning #320)

1. New IPC channel update:restoreOutcomes (ipc-channels.ts, preload
   update.restoreOutcomes, electron.d.ts, ipc/update-handlers.ts).
   - Nothing is started, ended or asked of the user. The one exec is list
     mode on a machine for a marked tab (item 4).
   - The renderer's list is parsed by handoverTabsFrom: tab-id shape, each
     tab once, config ids of the credential-key shape, at most 512.
   - Only ids, outcome keys and reason keys go back.
   - The handler is registered like update:sessionsKept, with no sender
     check of its own.
2. Main reads the tab's SAVED config (findSavedConfig), not a block the
   renderer sends.
   - A saved password and sudo password are read through loadCredential,
     only as whether one is saved. A placeholder stands in for them in the
     block handed to the route, which reads nothing more of them.
   - The secret never leaves update-handover.ts.
   - Main also reads the added machines' systems (machineSystems). On an
     install with no records file, that read makes one, as any SSH spawn's
     read does.
3. The session helper manager gains handoverOutcomes and its records.
   - The records are in memory, keyed by tab id.
   - It sends no holder message and writes nothing.
4. New read-only code beside SSH route and PTY-launch decisions, for the
   pre-stable round to see named:
   - remote-helper/index.ts restoredTabStanding asks routeSshTab as
     remoteHelperPty does (same inputs from the SAVED config), but takes
     nothing (no usual path after a failed update, no Retry press) and starts
     nothing.
   - remote-helper/route.ts routeReasonOf only reads the route's own reason
     strings back into a key.
5. A remote exec from this channel, new in the review fix round
   (update-handover.ts holdersGone, called from the handler through
   remoteHelperLiveness).
   - The target is the host, port and user of the tab's SAVED config, found
     among the added machines (findByTarget). The renderer supplies a tab id,
     a config id and a mark, never a host.
   - The exec is list mode, the same one a tab's start runs and
     ssh:checkDetachedLive already runs for helper sessions. It drops only
     that machine's own records of holders that have ended.
   - One for each machine, all at once, each bounded to 8 s, fail-open. Its
     sign-in is the runner's own (ssh-exec.ts signInFor: the machine's key, or
     a saved password through the app's askpass), as the start-up list's: an
     automatic step, which shows no dialog and refuses where it has no answer
     (askpass.ts). This code reads no credential itself.
6. credential-store.ts: loadCredential now delegates to a new credentialReader
   (isEncryptionAvailable once, one read of the credentials file, then each key
   answers as before). Behaviour is the same for loadCredential; the handler
   uses the reader so a list of SSH tabs reads the file once, not once a key.

### Review fix round (2026-12-11)

An independent review of the first build found these, all fixed here:

1. The notice's facts went stale once a listed tab started. It now reads
   started tabs live (ptyTracker onSpawned, noteStarted), drops them from the
   lines, and draws nothing once none waits.
2. Start the rest was drawn with nothing to start. Only while a tab waits.
3. The notice, placed in the session row, covered the GitHub rail's header
   and the Logs pane's Close and the partner terminal's way back button. It
   now sits in the shown tab's main terminal pane. The review also named a
   GitHub floating button in that corner: there is none since beta.33
   (GitHubPanel returns nothing while hidden, and has no floating button).
4. A marked SSH tab was reported kept with no check of its holder. Main now
   asks the tab's machine (above) and says Session ended when it no longer
   holds the session.
5. Per-tab synchronous reads of the configs and the credentials file. Each
   is now read once for the list.
6. A branch of the shown prop that could not run went with the prop.
7. The ADR-009 list now names restoredTabStanding and routeReasonOf (item 4).
8. The changelog line sits at the end of the 2.1.3-beta.34 entry, as every
   lane's does. Left as the lane's scope asked; the cut owner merges it.

Tests:
- tests/unit/main/update-handover-helper.test.ts
- tests/unit/main/update-handover.test.ts
- tests/unit/main/credential-reader.test.ts
- tests/unit/shared/update-handover.test.ts
- tests/unit/renderer/update-handover-notice.test.tsx
- additions to tests/unit/main/update-handlers.test.ts
- additions to tests/unit/update-install-bridge.test.ts

Each of the 37 mutants of the build, and each of the mutants of the fix
round, turned its test red (run journals kept outside the repo).
