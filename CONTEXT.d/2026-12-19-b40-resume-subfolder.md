## 2026-12-19 -- A Claude Code tab resumes a conversation kept under its own folder, and says when it cannot (RESUME40, beta.40)

Branch fix/b40-resume-subfolder, branched from the beta.40 integration branch at 35b903829. Issue 812.

### What was wrong

After an app restart (or a Restart), a local Claude Code tab could come back without its conversation though
the transcript was on disk. `resolveResumeTargetFromTranscript` (logging/transcript-discovery.ts) takes the
folder from the transcript's FIRST line that names one; `resolveResumeLaunch` (spawn-claude-command.ts) builds
the transcript's path from that folder. Claude Code keeps a transcript under the folder the session was
LAUNCHED in, and the first recorded folder can already be a subfolder of it, so the path was wrong, the resume
was dropped ("resume target dropped" in local-launch.ts), and `recoverOrphanResumeLaunch` did not help: it
stops when the subfolder still exists, and when it is gone it looks under the same wrong folder. Evidence, on
one install: 5 of 5 dropped conversations had their transcript under the tab's own configured folder, the
first recorded folder a subfolder of it.

### The fix

`resolveConfiguredFolderResume` (spawn-claude-command.ts, beside `resolveResumeLaunch`, pure, file calls
injected): when the exact check fails, look for THIS conversation's transcript under
`projectsRoot/<mangled configured folder>/<uuid>.jsonl`; if it is there, resume it with the configured folder
as the launch folder. Moves and copies nothing. It never derives a folder from the recorded one and never
walks up its ancestors: the recorded folder is transcript content, not a trusted value, and the launch folder
also decides what the canvas serves (tests/unit/main/canvas-root-provenance.test.ts). The configured folder is
the app's own value (`options.cwd`, new on `LocalLaunchOptions`; the launch's `resolvedCwd` is it resolved).
Guards kept: the uuid format check, containment in projectsRoot, a conversation another tab is live on is
never resumed (resumableTarget runs before any route), an Ask launch keeps its help folder (the Ask check
runs after every route), the home folder is never a stand-in for another folder (a configured folder that is
missing is not looked in; `resolveCwd`, which collapses it to home, is not used), a tab CONFIGURED to the home
folder may resume what is stored there, and the project-settings gate covers the folder the CLI really starts
in (the configured folder, the first folder the gate checks). Order: the exact check, the tab's own folder,
the deleted-worktree recovery (its relocation unchanged). One log line says which route was taken:
`T8b exact resume`, `T8b configured-folder resume`, `T8b ORPHAN-RECOVERED resume` or `T8b resume target dropped`.

### Every consumer of the resume target's folder

| Consumer | Misled by the recorded subfolder? |
| --- | --- |
| `resolveResumeLaunch` (the exact check) | Yes, the bug; the next route now finds the transcript |
| `recoverOrphanResumeLaunch` | Only when the exact route and the tab's own folder both fail; unchanged (a dead worktree's transcript lives under the dead folder's name) |
| Project-settings gate, `managedLaunchGateDirs` (pty-manager.ts) | Gates the recorded folder too: stricter than needed, never looser; the folder the CLI starts in is always the first one gated. Left as it is (narrowing it needs lines in pty-manager.ts, at its cap, and a second decision that could disagree with the launch's) |
| `assertGatedDirectory` on the launch folder | No: the launch folder is the configured one, in the gated set |
| Restart and Switch account capture (restart-resume-target.ts) | The captured folder is the recorded one; it only feeds the routes above |
| Transcript bind: `registerRun`, `notifyTranscriptPath`, run row, `runFolderNoted`, `transcriptNamed` | No: they read the launch folder and the resumed conversation, which are the tab's own folder and the transcript under it (tested, pty-resume-configured-folder.test.ts) |
| Saved state (session-resume-enrich.ts, session-restore-newest.ts) | Saves the recorded folder as `resumeCwd`; used only as input to the routes above and as a presence flag in the renderer. Harmless now |
| Canvas root | No: it is `resolvedCwd`, never the resume override (providers/claude/lifecycle.ts) |
| Logs page Resume (logs2-actions.ts) | No: the index's folder is the run row's launch folder |
| `labelFolder` (`launchOwnFacts`, pty-manager.ts:1328, from `options.resume.cwd`) | Holds the recorded folder after a configured-folder resume, while the CLI runs in the configured one. A label only (session-directory.ts:295, :324, :1066): no reader beyond the launch record, so no harm today |

### A conversation still not found is no longer silent

Main sends the tab one of TWO fixed words (shared/resume-not-found.ts), on the tab's existing start-note channel
(`pty:usualPathNote:<id>`), only when the target was dropped and the resume list is not what starts. Which word says
whether the resume list can start on this computer, and Pick one is not offered where main knows the list cannot start:

| What the list can do here | A launch that asks for the list (Restart, Recover, Switch account) | A launch that does not (a restored tab) |
| --- | --- | --- |
| It starts (script deployed; on Windows node.exe found) | Nothing: the list is the answer | `conversation-not-found`: `Conversation not found` with `Pick one` |
| It cannot (script not deployed; on Windows no node.exe, node at a path the line does not start, or a PATH folder that did not answer) | `conversation-not-found-no-list`: `Conversation not found`, no action | The same second word |
| Windows, node.exe still being looked for | `conversation-not-found` (Pick one) | `conversation-not-found` (Pick one) |

The decision is one function (`resumeNotFoundWord`, spawn-claude-command.ts) called once, in one place
(providers/claude/local-launch.ts), for a restored tab and a restarted one alike, from the ONE answer the launch asked of
this computer about the list's node (`pickerNodeFor`, asked as if the list were asked for, so a restored tab, which does
not ask, is judged by the same question). The launch asks it once and hands the answer to the program the agent
templates are written for (`claudeLaunchProgram`), to the PowerShell line or the direct start (`pickerAnswer`) and to the
note, so a kept answer running out between two asks can no longer send a note for a list that opened, and the comment in
spawn-claude-command.ts that said a launch asks twice is corrected. A launch that neither asks for the list nor lost its
conversation asks nothing, as before. On macOS and Linux the session's shell finds node itself and says so in the terminal
when it cannot, so there only the script missing counts: a restored tab on macOS or Linux with no node is offered Pick one,
and the press says in the terminal that the list was skipped. The Windows direct start (a native claude.exe by its full path) asks
with `direct`: node.exe in a folder with [ or ] in its name starts the list there (no PowerShell reads the path) and is no
reason to say the list cannot start; through PowerShell the same folder cannot start it (the direct cases in
tests/unit/main/pty-resume-configured-folder.test.ts fail when the argument is removed).

A temporary "still looking" answer (Windows, the look off the event loop has not answered) counts as can start, so a press
is never withheld for a slow check. A restored tab does not wait for the node lookup, so at the app's start its answer can
be that one; the toast then offers Pick one. The press is a Restart that asks for the list, and a launch that asks for it is
held for the lookup first (claude-launch-walk.ts), so by then the answer is in. If the lookup finds node.exe the list opens.
If it finds none, that Restart starts a new empty conversation and says nothing more (it has no captured conversation, so no
second note): the old dead end, now only in that narrow case. A PATH folder that did not answer in time is not "still
looking": it counts as cannot start.

The tab's toast shows `Conversation not found` with `Pick one` (the tab's existing Restart with its resume list open), save
where main knows the list cannot start. There the toast is the state alone and its hover is one line, `In the tab, type /resume to pick an
earlier conversation`, the words the Feature Guide gives for the skipped list. A Restart, Recover or Switch account of a
Claude tab always asks for the list, so before this the note was withheld for them even when no list opened
(tests/unit/main/pty-resume-configured-folder.test.ts, every route and state; resume-not-found-word.test.ts, the rule and
the builders taking the answer). No new channel, no preload change (it still passes a bounded line of text), no new UI, no
sentence on screen. The renderer reads exactly the two words (`readResumeNotFoundNote`) and nothing else on a tab on this
computer; any other text is no note.

The toast is only ever up while the new conversation is empty (recheck, MINOR 1). A Restart of a Claude Code tab
takes the conversation the tab captured itself over `useResumePicker` (providers/claude/local-launch.ts), so once the
user had sent a first message in the new conversation, Pick one would have ended it and resumed it again, and cut off a
running turn. The toast now goes when the tab's first prompt is sent: the one-shot listener the paste hints already had
(`clearHintWhenPromptSent`, utils/imagePaste.ts) is moved to utils/promptSent.ts (`whenPromptSent`) and both use it. It
hears the tab's own main agent's UserPromptSubmit hook event (the window's four-field `HookEventSignal`; another tab's,
a subagent's with an agent id, and any other event leave it). It takes away every Conversation not found notice of that
tab, the one on show and the one waiting behind another start note alike, by its number, so another start note of the
same giver (`start:<tab>`) stays. The listener ends with the toast (its own time, or taken away), with the tab's run
(`runHolds`) and with the tab, so none is left (tests/unit/renderer/conversation-not-found-first-prompt.test.ts).
With the hooks switch off (or the gateway down) the listener is registered but hears nothing, and the toast keeps its few
seconds, as the paste hints do; only a window with no hook feed at all gets no listener. Not done here, on purpose: no pick
flag on the launch options (a plain Claude Restart also sets `useResumePicker` and must keep resuming). The Ask header's Past discussions button makes the same `restartSessionNow`
call and may have the same older limit (read from the code, not tested): beta.42's small list, untouched here.

The app's own action (`appConversationNotFoundDeps().pick`) is tested for real now, with `restartSessionNow` mocked:
it asks for `{ pickConversation: true, keepPartner: true }` (two mutants of those flags had survived).

**Owed on the aggregate: the adversarial pass.** The change decides the folder and the `--resume` id of a Claude Code
launch (spawn-claude-command.ts, providers/claude/local-launch.ts) and adds a second sender on
`pty:usualPathNote` (shared/ipc-channels.ts), which are on the path table of ADR-009. The orchestrator runs
`/adversarial-review` on the aggregate that holds this lane; nothing to change in this lane. Both reviewers read the
code as an attacker and found no way in: the id comes only from the target and is checked again, the folder only from
`options.cwd`, the canvas root stays `resolvedCwd`, and a launch whose configured folder is outside the gated set is
refused.
One existing test changed meaning: terminalview-account-launch.test.tsx pinned that a tab on this computer
listens for no start note at all; it now pins that such a tab shows no SSH route line (its listener takes the two
words only).

### Remote tabs: the same mistake cannot happen

A remote tab's conversation is the id its hook events named (`conversationOf`), kept with the tab's OWN launch
folder on its machine (remote-helper/index.ts:1248 passes `remoteCwd(...)`, :1649 stores `{ id, cwd }`), and a
reconnect resumes it by id only when that folder equals the new launch folder (:1214). No remote tab reads a
transcript's first line: the capture is local only (pty-manager.ts:1468 `readable` is false over SSH), and a
saved remote tab takes the helper's record (session-resume-enrich.ts:292). Nothing changed.

### Known, older than this work

Three cases start a new conversation and only the app log says so, and none is new here: a restored tab whose conversation
is live in another tab, an Ask Conductor tab whose conversation ran in another help folder, and a Restart with no captured
conversation whose list cannot open on Windows. No conversation is lost in any of them. They go on beta.42's small list (for
example an Open in another tab state on the same toast).

### Issue

Issue 812 stays open until the aggregate merges to beta; it is labelled `in-beta` only then.

### SSH gate

Not in the SSH statusline blast radius: pty-manager.ts, ssh-shim.ts, ui-detection.ts, ssh-tmux*.ts,
ansi-strip.ts and statusline-watcher.ts are untouched. No live SSH matrix needed.

### User-facing surfaces

- changelog (src/renderer/changelog.ts, CHANGELOG.md): one fix line, added, and made true for the two cases: a restored
  tab says Conversation not found with Pick one, a restarted tab opens the list, and where the list cannot start the toast has
  no Pick one and its hover says to type /resume.
- app-knowledge (src/shared/app-knowledge.ts): needs one clause in the notices paragraph naming the state
  `Conversation not found` and its action `Pick one`: shown until seen, then a few seconds; it goes at once when the first
  message is sent; with no Pick one, and /resume as the way out, where the resume list cannot start on this computer (its
  script missing, or on Windows no node.exe it can start). Not edited here: every lane edits that one very long
  line, so it is batched in the surface sweep before the release.
- tips (src/renderer/tips-library.ts): nothing; the toast carries its own words, and its hover the way out where it has no action.
- README: nothing; it does not describe resume behaviour.
- guided tour / Feature Guide cards: nothing; no page or panel is new.
