## 2026-12-10 -- beta.34 lane UH: the restore notice after an update (planning #532 frames b and c)

The approved update hand-over mockup v1 (2026-12-05) had three frames. Frame
(a), the update dialog, shipped as KeepRunningDialog. Frames (b) and (c) were
not built: RestoreAfterUpdate restored the tabs and showed nothing, so a user
could not tell which tabs came back running, which wait for a click, or which
lost their session. This lane builds both frames.

### What main reports

A new read-only channel, update:restoreOutcomes (src/main/update-handover.ts,
shared/update-handover.ts). For each tab the restore brought back, the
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
  machine that is not a Windows one.
- sshWaits (SSH): not kept, with a closed reason key. The key comes from the
  route the tab's start would take (remote-helper/index.ts
  restoredTabStanding, asked as remoteHelperPty asks it, taking nothing),
  read back through route.ts routeReasonOf and mapped to a state.

The Route type is unchanged. About 100 tests compare routes exactly, so the
reason is read back from the route's own words (the longest match, the
detail after ": " allowed).

The session helper waits at most 4 s for this start's listing and keepers
before it answers (handoverOutcomes), so the answer is what holds by then.

### What the renderer shows

RestoreAfterUpdate now waits for the restore to land (resumeSaved returns
restoreSavedSessions' promise), then asks main. The answer is kept in
useHandoverNoticeStore with the tabs already started by then, and the
notice draws from it against the tabs open now. A later probe that finds a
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
and started.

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
- An unmarked restored tab to a Windows host that is not added reads as Not
  kept, because the route at its start says that, not Machine not added.

### Security-sensitive touches (ADR-009; betas skip the pass, for the
### pre-stable round, planning #320)

1. New IPC channel update:restoreOutcomes (ipc-channels.ts, preload
   update.restoreOutcomes, electron.d.ts, ipc/update-handlers.ts).
   - Read-only: nothing is started, ended or asked.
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

Tests:
- tests/unit/main/update-handover-helper.test.ts
- tests/unit/main/update-handover.test.ts
- tests/unit/shared/update-handover.test.ts
- tests/unit/renderer/update-handover-notice.test.tsx
- additions to tests/unit/main/update-handlers.test.ts
- additions to tests/unit/update-install-bridge.test.ts

Each of the 37 mutants turned its test red (run journal kept outside the
repo).
