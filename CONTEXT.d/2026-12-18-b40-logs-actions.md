## 2026-12-18 -- LOGS40 pull request 3: Resume, Export, Rename and Open (beta.40)

Branch feat/b40-logs-actions, on top of the second pull request's tip (e67c7aa1b, feat/b40-logs-reading).
The third of four pull requests of lane LOGS40 (1 the list, 2 reading, 3 actions, 4 settings); the
remote-machine lane LOGSR40 is separate. It ships in 2.1.3-beta.40 and adds lines to that entry of the
changelog. The decision stays ADR-060; no new ADR is needed (nothing here changes what a conversation is).

### What changed

- **Every action names the conversation by its id and nothing else.** Main finds the files, the project folder
  and the config from its index (`main/ipc/logs2-actions.ts`, strict zod schemas; four channels,
  `LOGS2_RESUME_TARGET`, `LOGS2_EXPORT`, `LOGS2_RENAME_CONVERSATION`, `LOGS2_OPEN_PROJECT_FOLDER`). No path,
  folder or command crosses from the renderer. Export writes only where the save dialog in main says (Export
  all: the folder the open dialog in main says). Delete never touches a harness's own transcript file (unchanged).
- **Resume** (`logs/useConversationActions.ts`, `logs/ConversationButtons.tsx`): the head reads the resume
  target once, WITHOUT its text, after the first page and again when the conversation moved on (is the newest
  file there, which config, which machine); the press asks again, WITH the text (`text: true`), because the file
  may have gone since. The newest file is the first of the files main orders by run start (`conversationPlace`),
  not the first of the facts' `fileKeys`, which are sorted by key. A file there: `launch(config, { resume: { uuid,
  cwd } })`, which becomes the session's `resumeUuid` and `resumeCwd`, the app's own resume path (TerminalView
  reads them at the first spawn, as it does for a restored tab); the tab is not marked for the resume picker.
  The file gone, on a harness whose launch carries the words (`carriesStartFrom`, below): the button reads Start
  from this and opens a NEW tab on that config with the words main wrote (the summary the harness kept, else the
  first prompt and the last 20 prompts and replies, flattened to ONE line: a line break or any control character
  would be refused by the harness's argv/composer carriers; at most 8,000 characters) as the session's one-shot
  `askPrompt` under a new `startFrom` flag. **What cannot work is said before the press**, beside the button
  (`resumeState`, a pure function, tested): `No config` (the config is gone, is another harness's, is a
  terminal-only or remote config), `Other machine` (a remote conversation, until LOGSR40), the harness is off
  (the launch rule's own reason, as the tag), `Live` (a second tab on a conversation being written opens a
  blank one), `Already running` (a config that runs one at a time and is running; the head subscribes to the
  session store, so the button comes back on when that tab closes), `No folder` (the file is there, the index
  holds no folder) and `File gone` (the file is gone and the harness does not carry the words). The button is
  `aria-disabled` with `aria-describedby` the visible word (reachable by keyboard; a real `disabled` only
  while the target is still unread), and keeps its width between its two labels. A target read that failed
  leaves the button ON (the press asks again and says Failed). A press with nothing to start from (no
  uuid/cwd, no words) opens no tab and says Gone: an unrelated new conversation under the word Resume is worse
  than none. A launch that still comes back empty says `Already running`.
- **Export** (Markdown, JSON, Copy text; `shared/logs-export.ts`, `shared/logs-plain.ts`): Copy text is the clipboard
  written by main, exactly the lines Plain shows (`plainText`). An export reads the conversation in steps of 500
  rows (`EXPORT_STEP_ROWS`) with a `setImmediate` pause between them, so a page read waits behind at most one
  step; it is written as it goes to a new file beside the one it becomes (`.export-<hex>.part`, made with `wx`), which
  gets its name by a rename only when it is whole and on the disk (synced: what it was exported for may be deleted
  next), so a failure removes that new file and nothing else: the file the
  user picked to replace stays as it was (one that is read-only is refused before anything is read, and one in use on
  Windows fails at the rename, after the same short waits the app's other writes take; the press says Failed). On macOS an
  export to a file the user picked makes nothing beside it (`writeOver`): it is first made whole in the app's own
  `sessions/export-parts` folder (this user's only), then written into the picked file. A file that is there has its old content
  kept in that folder meanwhile, and put back when the writing fails; a new one that fails is left empty. The two files in
  the app's folder are then removed. One exception: an old content that could not be put back either exists nowhere else, so
  it stays there under a `.kept` name and the log names it. Of what a run that ended in the middle left there, the next
  export removes the unfinished export and keeps the old content the same way, because the picked file may be half written. A
  folder the user picked (Export all, Export first) keeps the new file and the rename on every system. The file
  name is the day, then the
  title cleaned of every separator and reserved character, cut at 80 characters, with ` (2)` on a clash, never
  over a file that is there (Export all takes each name with `wx` and the next number on EEXIST, so a clash
  made after the check is not an overwrite either). JSON holds the stored messages only (no row the reader never
  saw), and a day heading in a FILE names its year (Copy text does not: it is exactly what Plain shows). Export
  all: one Markdown file per conversation in a NEW folder `Logs YYYY-MM-DD` (` (2)` on a clash) inside the folder
  the open dialog gives; one at a time in main (`{ busy: true }` for a second); a conversation that cannot be
  written, or that has no rows any more, is skipped, leaves no file and is counted (`{ written, failed? }`, the word says both), and nothing to export is `{ written: 0 }`.
- **More**, in the order of the mockup: Rename (an inline field on the title; Enter or leaving the field sets it,
  Escape puts it back, a title left as it was asks nothing, an empty name clears; the last name asked wins),
  Open project folder (only the folder the index holds, only on this computer, only while it is a folder;
  a network path is refused; `{ otherMachine: true }` for a remote conversation, so the page can say which of
  the two it is), Open in Tokenomics (hands the newest file's session to Tokenomics as a one-shot
  `pendingSession` in its store, then shows the page; the page's opening effect takes it once, before it lets go of
  a pick, and honors it only while Tokenomics is on and the request is under 10 seconds old), a rule, Delete.
  Open project folder and Open in Tokenomics are off with their reason (`Other machine`, `No folder`, `No data`)
  rather than failing after the press. The page's More: Export all (off with `Exporting` while one runs), a rule,
  Delete all. What a press did is one word beside the buttons (Saved, Copied, Failed, Gone, ...) in an always-present
  status region: a word that says a press did not do what it said is red and stays until the next press or a
  dismiss button; the others go after 2.5 seconds, and when the page is hidden. A rename that main did not take
  says Failed, and the focus returns to More after Enter or Escape.
- **Two leftovers of pull request 2**: the Tools count of a conversation now counts a subagent's calls the way
  the Chat folds do (bc5c91266 red, 335bf7bf3 green); the session scope is gone from the database and the worker,
  nothing reaches it from the app (3e703eaeb; its own tests removed, or converted to read through the conversation).
- **Reads nobody asked for**: none added. The one new read is the target's, sent after the facts, once for a
  conversation and again only when it moved on; a hidden page does not read it and a shown one reads afresh, as
  the facts do. Every other action starts from a press.

### Defaults taken (change them in review if they are wrong)

- Start from this is the label when the newest file is gone; it is a new tab on the config, not a resume.
- Export all writes one Markdown file per conversation into a folder (the brief's "Export all" gave no format).
- The harnesses' names for the lines of a reply are sent BY THE RENDERER with an export (`names`, at most 8
  entries): the sidebar owns those words (`harnessName`), main's registry says "Claude Code", and a shared file
  naming the second harness would add a file to the legacy-harness gate.
- The target's `fileThere` is an `fsp.stat` in main of the path the index holds; no path is sent to the page.
- `Other machine` is the title of a remote conversation's Resume.
- The word that says what a press did is mine (the mockup has none). The conversation's Rename item reads
  `Rename` as the mockup says (rule R2 asks for an ellipsis only where a press asks first; this one opens a field
  on the title, as Markdown, JSON, Export all and Delete do not either).
- The page's menu is Export all, a rule, Delete all; the mockup's Logging settings item is pull request 4's.
- Resume does not send the account: the config's own account rule applies, as for any launch of the config.

### What this leaves

- Pull request 4: the Logging settings item of the page's More, and the settings it opens.
- LOGSR40: Resume of a conversation that ran on another machine (it is off here, with its title).
- Follow-up, not this lane's (a recheck nit): on the second harness's typed route (the `.cmd` shim) a Start from this
  tab is not an Ask session, but the ask door (`session-input/index.ts`, `askQuestion`, reached from that harness's local
  launch) still raises Ask Conductor notices for it: `removed` when the text held emoji, which the door strips, and
  `not-delivered` for a trust screen at first run or a timeout. They are worded for the Ask dock ("... removed from your
  question", "Your question was not sent"). The one-line text removes the common refusal, so it is rare now. A Start from
  this launch's notices should go to its own tab, or be dropped, rather than to the Ask dock; `session-input` is not one
  of this lane's files.

### The beta.40 merge round (what was settled when this lane joined the integration branch)

- **Start from this on a Claude Code config now works** (the lane's BLOCKER, kept off by the lane with a known-issues
  entry). The live SSH matrix that kept the lane out of `src/main/pty-manager.ts` is retired (the manager has no SSH
  branch to guard), so the change is made here: the Claude branch keeps `askPrompt` when `options?.isAsk === true ||
  options?.startFrom === true` (the same fixed sentence still drops it from any other launch), `startFrom?: boolean` is on
  that file's spawn options type, and `CLAUDE_LOCAL_LAUNCH` (`providers/claude/local-launch.ts`) declares
  `carriesStartFrom: true`. The words reach Claude by the session's environment (`CCC_ASK_PROMPT`), as an Ask question's do, and from there by
  one of three routes (listed in the ADR-009 note below): one argument after `--` on a Windows native claude.exe, a
  reference named after the config's own extra arguments on PowerShell and POSIX, and the same reference through
  cmd.exe for an npm `claude.cmd`. Pinned by `codex-ask-carrier.test.ts` (the builder is
  given the text for `startFrom` and for no other launch), `claude-launch-seams.test.ts` (the declaration) and
  `pty-extra-args-order.test.ts` (the launch line keeps the extra arguments and ends on the reference). The known-issues
  paragraph, and "on a Claude Code config it is off and says File gone", are gone from the changelog line, the README,
  the User Guide and the `pages` body of app-knowledge. `File gone` stays the state of a harness whose launch does not
  carry the words (none today).
- **Export all keeps the Logs page while it runs** (`usePageKeep(exporting)`, and `GlobalLogsView.tsx` is in the closed
  list of `page-keep.test.tsx`): another page opening hides the page and does not close it, so the count is there on return.
  A busy answer from main (a run a page opened earlier started) says Exporting for the usual moment and is not kept, so it
  cannot say it after the run has ended.
- **A join that merges the open conversation away no longer runs the reader's picked match again**: the page marks the
  jump it holds `taken`, and the open conversation mounted afresh for the one that took it starts with that request taken.
- **A conversation opened on a picked match opens its window on that line**: `useWindowedTurns(scope, opening)` reads the
  jump's two windows as its first read and never the 200-row tail the jump used to throw away. A later match in the open
  conversation still jumps. This moved `useWindowedTurns.ts:408` of the Logs reading fragment to `:422`.
- Two test words changed: the Export all fixture is 1,234 saved (a figure that is no count of any install), and the title
  of the chat transcript's first test says the name is the shared `harnessName` map's and the mark the registry's.

### ADR-009 note (security-sensitive paths touched; no adversarial pass run in the lane, the beta.40 pass on the integration branch carries it)

What changed on a path the policy names: new IPC handlers in main that touch the disk (export files, the
folder the index holds), the shell (`shell.openPath` on a folder), the clipboard (`clipboard.writeText`) and
the dialogs (save and open); the pty spawn schema gains `startFrom` (a boolean) and the rule that keeps
`askPrompt` widens from "Ask" to "Ask or Start from this" (`pty-handlers.ts`, the Claude branch of PTY spawn in
`src/main/pty-manager.ts`, and the other harness's launch file under `src/main/providers/`; the last two are PTY spawn, which
the policy names);
`Open project folder` refuses a network path (`\\host\share`, `//host/share`), a relative path and a remote
conversation, and on macOS shows a folder that may be a bundle (its name has an extension, or it holds `Contents/Info.plist`
or `Contents/PkgInfo`) in Finder instead of opening it. Every handler is behind the trusted-sender check, takes a strict schema, and takes an id, never
a path. One value does travel main to renderer and back to a spawn: Resume's `{ uuid, cwd }` (the newest file's
session id and project folder, from the index) goes into the pty spawn's existing `resume` field, whose schema
(`pty-handlers.ts`, `resume`) takes the uuid only in the canonical UUID form (it is put into the spawn command
unquoted, so that regex is the guard) and the cwd as a bounded string used as the working directory, as for a
restored tab; it is the one place a folder the renderer holds reaches a spawn. New result shapes on the existing channels: `busy` and `failed` (Export all),
`otherMachine` (Open project folder), `canStartFrom` (resume target); none carries a path.

**The opening text of Start from this is transcript-derived, so untrusted, and it does reach a process command line on
two routes, and a cmd.exe line on a third.** It is built in main (`startFromText`, `shared/logs-export.ts`) from the summary the
harness kept, else the first prompt and the last 20 prompts and replies, flattened to ONE line (no line break or control
character, no lone surrogate, at most 8,000 characters) and travels as the existing `askPrompt`. Where it goes:

- The second harness, direct route: ONE argument after `--` (`askPromptOnArgv`, `providers/codex/spawn.ts`: the existing
  Ask route, where `askQuestionForArgv` refuses what cannot ride and `askArgvSurvives` checks the quoting survives). Its
  `.cmd` route: typed through the submit primitive, never in a command line.
- Claude on Windows with a native claude.exe (`claudeStartWay` says direct: Start in PowerShell off, Claude named by a full
  path to an .exe, the profile in hand), which is Claude's default Windows route: `claudeDirectStart` reads `CCC_ASK_PROMPT`
  from the spawn's environment (`claude-direct-launch.ts:283`) and `buildClaudeDirectLaunch` appends `--` and the text as ONE
  argument of claude.exe's command line (`:237`; not on a resume, and not with the resume list). `windowsArgument` writes it
  for the C runtime's rule, no shell reads that line, and a line over `DIRECT_COMMAND_LINE_LIMIT` (32,766 characters) is
  refused with a sentence before anything starts.
- Claude through PowerShell (Start in PowerShell on, a Claude Code that is not a native .exe, or the profile not in hand) and
  on POSIX: by environment reference only. The line names `$env:CCC_ASK_PROMPT` (PowerShell) or `"$CCC_ASK_PROMPT"` (POSIX)
  after the config's own arguments (`askPromptRef`); the text is never in the command string, and
  `askPromptEnvValue` makes the PowerShell value one quoted argument.
- Claude's npm `claude.cmd` shim, which is the PowerShell route: the value is one quoted argument there too, and a percent
  sign in it stays as written instead of being read as a variable's name (`askPromptEnvValue` writes it as U+FF05 on
  Windows, as a session's name has it). An exclamation mark stays as written too: U+FF01 in the text and in the tab's name
  where Claude Code is not a native .exe (`startsAsExe`, asked of the launcher this launch found). cmd.exe reads at most
  8,191 characters of that line, so there the text is cut to the room the built line leaves (`openingTextRoom`: the
  launcher, the options, the agent templates, the name and a reserve counted; `fitOpeningText`: at a word's end where one
  is near, with an ellipsis), and the rest of the line is never cut. That is known once the options are built, so on this
  route the shell starts after them, as a direct start does. A text that does not fit where under 200 characters are left is
  not given at all: main sends the tab `opening-text-not-sent` (`shared/opening-text-note.ts`) and it says Not sent: text
  refused, the words a prompt button has. A native .exe gets the whole text, and so do macOS and Linux.

The text reached argv on the second harness's direct route only after the one-line rule (before it, it always held line
breaks and was only ever typed). The guards on every route are the existing Ask ones. Tests: `claude-direct-launch.test.ts`
pins an opening question as one argument after `--` for the direct builder, and `codex-ask-carrier.test.ts` and
`pty-extra-args-order.test.ts` pin the builder's input and the PowerShell line; no test runs a Start from this launch through
pty-manager's direct route. This is the item for the pre-stable adversarial round: untrusted transcript text as
claude.exe's argument on the Windows direct route (and the second harness's).

### The user-facing surfaces

The changelog (beta.40 entry, with CHANGELOG.md), `src/shared/app-knowledge.ts` (pages), the Logs step of
`src/renderer/training-steps.ts`, `docs/USER_GUIDE.md` and the README's Logs section name the new actions. The
tips library needs no tip (the buttons are in the head, Rename is in More beside what it renames). The lane's
known-issues entry for Start from this on a Claude Code config is gone with the fix (see the merge round above).

### Proof

Red then green, in the commits of the branch: the Tools count, the session scope removal (its tests converted),
the database and worker reads, the main handlers, the shared text builders, the pty keep rule, the head. The
mutants that turn a named test red are in the builder's report. The e2e shots (`logs-head.png`,
`logs-conversation-more.png`, `logs-more.png`, and `logs-resume-off.png`, `logs-resume-start.png`,
`logs-rename.png`, in the same third test) are taken by the Snap e2e job, not by hand; light mode is not shot (it
waits for the light-mode pass).
