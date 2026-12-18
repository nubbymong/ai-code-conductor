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
  The file gone: the button reads Start from this and opens a NEW tab on that config with the words main wrote
  (the summary the harness kept, else the first prompt and the last 20 prompts and replies as Plain lines, at
  most 8,000 characters) as the session's one-shot `askPrompt` under a new `startFrom` flag. Off: `No config`
  (the config is gone, is another harness's, is a terminal-only or remote config), `Other machine` (a remote
  conversation, until LOGSR40), or the harness is off (the launch rule's own reason). A launch that comes back
  empty (a config that runs one at a time and is running) says `Already running`.
- **Export** (Markdown, JSON, Copy text; `shared/logs-export.ts`, `shared/logs-plain.ts`): Copy text is the clipboard
  written by main, exactly the lines Plain shows (`plainText`). An export reads the conversation in steps of 500
  rows (`EXPORT_STEP_ROWS`) with a `setImmediate` pause between them, so a page read waits behind at most one
  step; the file is written as it goes (partial file removed on failure). The file name is the day, then the
  title cleaned of every separator and reserved character, cut at 80 characters, with ` (2)` on a clash, never
  over a file that is there. Export all: one Markdown file per conversation in a folder the open dialog gives.
- **More**, in the order of the mockup: Rename (an inline field on the title; Enter or leaving the field sets it,
  Escape puts it back, a title left as it was asks nothing, an empty name clears; the last name asked wins),
  Open project folder (only the folder the index holds, only on this computer, only while it is a folder;
  a network path is refused), Open in Tokenomics (selects the newest file's session, then shows Tokenomics), a
  rule, Delete. The page's More: Export all, a rule, Delete all. What a press did is one word beside the buttons
  (Saved, Copied, Failed, Gone, Already running), gone after 2.5 seconds, in a status region.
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
- The target's `fileThere` is a `statSync` in main of the path the index holds; no path is sent to the page.
- `Other machine` is the title of a remote conversation's Resume.
- The word that says what a press did is mine (the mockup has none). The conversation's Rename item reads
  `Rename…` (the app's menu rule R2, `asks(MENU_WORDS.rename)`), the mockup says `Rename`.
- The page's menu is Export all, a rule, Delete all; the mockup's Logging settings item is pull request 4's.
- Resume does not send the account: the config's own account rule applies, as for any launch of the config.

### What this leaves

- Pull request 4: the Logging settings item of the page's More, and the settings it opens.
- LOGSR40: Resume of a conversation that ran on another machine (it is off here, with its title).
- BLOCKED, to be placed by the orchestrator: a Start from this tab on a **Claude** config opens without its words.
  The Claude branch of the spawn keeps the opening text only for an Ask session
  (`src/main/pty-manager.ts`, `const claudeAskPrompt = options?.isAsk === true ? options?.askPrompt : undefined`
  and the warn beside it), and that file is in the live SSH matrix's blast radius, which this lane does not
  touch. The patch is `options?.isAsk === true || options?.startFrom === true` in both lines, with
  `startFrom?: boolean` added to that file's spawn options type; it needs the live SSH matrix before merge.
  Until then the tab opens, a warn is logged, and the words are not typed. The other harness works (its launch
  file under `src/main/providers/` carries the words, and its ask-carrier test pins that).

### ADR-009 note (security-sensitive paths touched; no adversarial pass run, as betas defer it)

What changed on a path the policy names: new IPC handlers in main that touch the disk (export files, the
folder the index holds), the shell (`shell.openPath` on a folder), the clipboard (`clipboard.writeText`) and
the dialogs (save and open); the pty spawn schema gains `startFrom` (a boolean) and the rule that keeps
`askPrompt` widens from "Ask" to "Ask or Start from this" (`pty-handlers.ts`, and the other harness's launch file under `src/main/providers/`);
`Open project folder` refuses a network path (`\\host\share`, `//host/share`), a relative path and a remote
conversation. Every handler is behind the trusted-sender check, takes a strict schema, and takes an id, never
a path. The PTY argv is not built from any of it: the words travel as the existing `askPrompt`, which main
already carries by environment or by typing through the submit primitive, never in a command line.

### The user-facing surfaces

The changelog (beta.40 entry, with CHANGELOG.md), `src/shared/app-knowledge.ts` (pages), the Logs step of
`src/renderer/training-steps.ts`, `docs/USER_GUIDE.md` and the README's Logs section name the new actions. The
tips library needs no tip (the buttons are in the head, Rename is in More beside what it renames); no known-issue
line is added here, the Claude Start from this block above is the orchestrator's to place.

### Proof

Red then green, in the commits of the branch: the Tools count, the session scope removal (its tests converted),
the database and worker reads, the main handlers, the shared text builders, the pty keep rule, the head. The
mutants that turn a named test red are in the builder's report. The e2e shots (`logs-head.png`,
`logs-conversation-more.png`, `logs-more.png`) are taken by the Snap e2e job, not by hand.
