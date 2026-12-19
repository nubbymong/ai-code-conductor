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

### A conversation still not found is no longer silent

Main sends the tab ONE word, `conversation-not-found` (shared/resume-not-found.ts), on the tab's existing
start-note channel (`pty:usualPathNote:<id>`), only when the target was dropped and the launch does not open
the resume list itself. The tab's toast shows `Conversation not found` with one action, `Pick one`, which is
the tab's existing Restart with its resume list open. No new channel, no preload change, no new UI, no
sentence on screen (the hover sentence is the toast's usual title). The renderer acts on that exact word only.
The channel's second sender is a local launch, so an adversarial pass is the orchestrator's call.
One existing test changed meaning: terminalview-account-launch.test.tsx pinned that a tab on this computer
listens for no start note at all; it now pins that such a tab shows no SSH route line (its listener takes the one
word only).

### Remote tabs: the same mistake cannot happen

A remote tab's conversation is the id its hook events named (`conversationOf`), kept with the tab's OWN launch
folder on its machine (remote-helper/index.ts:1248 passes `remoteCwd(...)`, :1649 stores `{ id, cwd }`), and a
reconnect resumes it by id only when that folder equals the new launch folder (:1214). No remote tab reads a
transcript's first line: the capture is local only (pty-manager.ts:1468 `readable` is false over SSH), and a
saved remote tab takes the helper's record (session-resume-enrich.ts:292). Nothing changed.

### SSH gate

Not in the SSH statusline blast radius: pty-manager.ts, ssh-shim.ts, ui-detection.ts, ssh-tmux*.ts,
ansi-strip.ts and statusline-watcher.ts are untouched. No live SSH matrix needed.

### User-facing surfaces

- changelog (src/renderer/changelog.ts, CHANGELOG.md): one fix line, added.
- app-knowledge (src/shared/app-knowledge.ts): needs one clause in the notices paragraph naming the state
  `Conversation not found` and its action `Pick one`. Not edited here: every lane edits that one very long
  line, so it is batched in the surface sweep before the release.
- tips (src/renderer/tips-library.ts): nothing; the toast carries its own action.
- README: nothing; it does not describe resume behaviour.
- guided tour / Feature Guide cards: nothing; no page or panel is new.
