## 2026-12-23 -- b43: a restored tab with Transcripts off, the Watchdog and your own words, two left-overs

### Who reads the transcript binder, and what each means by it

With Transcripts off the binder was never made, so "there is a binder" meant two
things at once: "main knows which conversation a tab is on" and "Transcripts are
on". The binder is now made at every start. Each reader, and its answer with
Transcripts off:

| Reader | What it asks | With Transcripts off |
|---|---|---|
| session-resume-enrich.ts, through app-session-durability.ts | the conversation a tab is on (exact, latest, last exact) | answers: that is the point |
| app-session-durability.ts `isBinderAvailable` | are Transcripts on | removed; the Hooks Gateway question beside it stays |
| ipc/resume-handlers.ts | the conversation a tab is on | answers; its stored record is asked of the log service, which is not there |
| canvas/canvas-session-link.ts | a label for the resume list | answers |
| index.ts, the transcript route | tells the binder a conversation was named | tells it |
| restart-resume-target.ts | which tab is live on a conversation; what a Restart carries | answers: both now hold with Transcripts off |
| ipc/logs2-handlers.ts, Rename | which transcript takes the name file | a Transcripts write: asks the log service, so none is written |
| providers/claude/local-launch.ts `discoveryOn` | are Transcripts on | removed: a target main captured itself came from the binder |
| pty-manager.ts `managedLaunchGateDirs` | the same | removed |
| pty-manager.ts, the run's registration | records the run | every local run of a recorded conversation, with whether anything the run was given can report a move; the search for a transcript stays for an indexed run |

### A restored tab with Transcripts off

**Wrong.** With Transcripts off a restored Claude Code tab came back to the
resume list, not to its own conversation: main had nothing that knew which
conversation the tab was on.

**Mend.** The binder is made at every start and hears of every recorded local
run. With Transcripts off it searches for no transcript (`registerRun` takes a
null folder), stores nothing (there is no log service), starts no worker and
writes no name file. The places that took "there is a binder" for "Transcripts
are on" are gone (table above). The resume-bind log line names the conversation
by its id, not by its path. Rename asks the log service, so with Transcripts off
it writes no name file. A log service that fails to start now behaves as
Transcripts off.

With Transcripts off, a Restart or Switch account now carries the conversation
main knows, one conversation stays with one tab, and the resume list labels it.

**A conversation a tab was only started on.** It is saved as the tab's only
while something that can report a move is on for that run: the Hooks Gateway's
hooks or the app's status line, read from what was written for the run (a
session an update kept running: its holder's hooks while the gateway is on, or
the status line it was launched with). Neither counts where those settings turn
every hook off (`disableAllHooks`). With neither, the tab is saved with no
conversation and its next start, or a Restart, shows the resume list; a report
that does come counts. The same with Transcripts on and off, and for a new tab:
a transcript the search finds for it may name its canvas label, and no resume
takes it. So with the Hooks Gateway off and the status line on, a tab started on
a conversation comes back on it. Renaming such a tab still writes its name beside
that conversation.

**Still so, with Transcripts on or off.**
- Hooks Gateway off, status line on: a tab moved with /clear or /resume and
  closed before its next status line comes back on the conversation it was on
  before.
- Hooks Gateway off and status line off, or `disableAllHooks` in your settings:
  a tab comes back on the resume list, not on its conversation.
- `disableAllHooks` set only in a project's own settings file is not read: such
  a run still counts its hooks and status line.
- A Hooks Gateway switched off while a session with no status line runs is not
  counted until that tab's next start.

### The Watchdog and your own words

**Wrong.** An error or a limit notice you pasted into a prompt could be read as
the session's own, and its retry typed later. On a screen reader's screen the
send gate answered "ok" over a draft and over a question answered by letter.

**Recorded.** Probe P19, two new record-only launches (`claude-sent`,
`claude-sent-ax`), Claude Code 2.1.328, CI run 51459768761 on Linux, macOS and
Windows (both ConPTYs; Windows draws `>` for the pointer): a sent message is the
prompt glyph and its text at column 0, the rest and every further paragraph
indented two; a draft is drawn the same way with a no-break space after the
glyph; an API error right under a message is a flush-left row under a blank one.
With a screen reader there is no input box: the input row is `$`, a no-break
space and the draft, later rows flush left; a sent message is `you: ` and its
rows, flush left too.

A limit notice right under a sent message, CI run 51484706369 (the same three
systems): with an API key, `API Error: Request rejected (429) ...` flush left
behind Claude Code's own mark, under a blank row (`error: ` and flush left with
a screen reader); on a subscription, the limit row behind the result marker,
directly under the message, then a flush-left "Usage limit reached ...
continuing automatically" row. No indented notice without a marker stands
directly under a sent message, so the mask ends where it did; both forms are test
rows. The indented two-row warning-sign notice stands under the input box, below
its flush-left bottom rule, so below a box that holds a draft it is still read.

**Mend.** The tool-echo mask also covers a sent message and the draft in the
input box. It ends at a row with a result marker, at a flush-left row, and at a
blank row unless the row after it is indented with no marker. A row with the
pointer and a numbered answer is a menu. Your own patterns still read the raw
rows. The send gate reads the screen reader's prompt row (draft or empty) and
its lettered questions (menu), only where no input box follows them.

Two test rows drew a notice bare and indented right under a message. Such a row
is now that message's own text; the rows got the result marker the real one has.

**Codex** reads only its own error cells at column 0, so a message of yours is
not read there. Nothing changed for it.

**Not covered.** With a screen reader, a notice quoted in a sent message, or in
the draft on the input row, can still be read: those rows are flush left with
nothing to mark where your words end. While a draft is there the send gate holds
the typing. The screen reader's screen was recorded from Claude Code's own screen
reader mode, not under a running screen reader.

### Two left-overs

**Browser folders of closed tabs.** Each tab's browser pane has a folder of its
own; a tab that went without its folder being removed left it for good. At
start, the folders of tabs that are no longer saved are removed, in the
background: only names with the app's `webview-` prefix, only real folders
under this install's own `Partitions`, never through a link, and nothing when
the saved list is missing, unreadable or of an older shape. A development run
that shares the installed app's browser data skips it. Measured on a Windows PC
with 50 folders of 32 files of 16 KiB: the call returns in under 1 ms (the
window does not wait), 1.3 to 2.8 ms with nothing to remove, 720 to 845 ms in
the background to remove all 50.

The browser folders belong to the install, the saved list to the resources
folder: after that folder is changed, the next start removes the folders of the
tabs saved in the old one, and going back to it finds those tabs signed out in
their browser pane. The app keeps no record of the folder of the last start.

A terminal-only tab that the session helper still holds but that is not in the
saved list (after "Don't open") comes back without its browser pane's cookies if
attached again.

**A post after quit.** The transcript and tokenomics workers and the Hooks
Gateway's process posted to a main process that might have gone, and threw. All
three post through `quietPost`; they are the app's only utility processes (its
worker threads end with the main process, and a post on a closed thread port
does nothing).

### ADR-009 and what is left

This touches PTY launch bookkeeping and removes folders of user data, so it is
on the adversarial-review path; betas leave that pass to the round before
stable. No SSH statusline path is touched.

Later pull requests of this lane do the kept ids, the crash page, the selection
colour and the written surfaces.

### Surface lines

- Known issue (`app-knowledge.ts`, "With indexing turned off, a restored tab can
  come back to the resume picker..."), reword to: "With the HTTP Hooks Gateway
  switched off, a Claude Code tab that moved to another conversation with /clear
  or /resume, and was closed before its status line reported the move, can come
  back on the conversation it was on before. With the status line switched off
  too, or with disableAllHooks in your Claude settings, a tab opens on the resume
  list instead of its conversation. Pick the conversation with /resume."
- `app-knowledge.ts`, reopening after a crash: drop "This needs Indexing on,
  which is the default; with it off a tab reopens as before."
- Changelog: "With Transcripts off, a restored tab now comes back on its own
  conversation while the Hooks Gateway or the status line is on."
- Changelog: "With the Hooks Gateway and the status line both off, a restored
  Claude Code tab opens the resume list rather than a conversation you may have
  left."
- Changelog: "The Watchdog no longer takes an error or a limit notice in your
  own message or draft for the real thing."
- Changelog: "Browser data left behind by closed tabs is removed when the app
  starts."
