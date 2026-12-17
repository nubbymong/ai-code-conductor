## 2026-12-17 -- LOGS40 pull request 2: the open conversation, Chat and Plain, paging both ways (beta.40)

Branch feat/b40-logs-reading, on top of the first pull request's branch (feat/b40-logs-list, 59b9c7e67).
The second of four pull requests of lane LOGS40 (1 the list, 2 reading, 3 actions, 4 settings); the
remote-machine lane LOGSR40 is separate. It ships in 2.1.3-beta.40 and adds lines to its changelog entry.
The decision stays ADR-060; no new ADR is needed (nothing here changes what a conversation is).

### What changed

- **The window pages both ways** (`hooks/useWindowedTurns.ts`): pages of 200 (`PAGE_SIZE`), three held
  (`MAX_PAGES`), Older and Newer both read the page past what is held (`loadNewer`, :344), a page that lets go
  of the oldest says so (`trimToken`) and a window that holds an end says so (`atStart`, `atEnd`); a jump reads
  100 rows before the line and 101 from it, anchored one row earlier so the line itself is read (also at idx 0);
  a page that could not be read says which (`pageError`). A tail shorter than a page is the whole conversation.
- **The one walk both views read** (`shared/logs-plain.ts`: `walkRows`, `buildPlainLines`; `logs/chat-blocks.ts`:
  `buildChatBlocks`): day lines, resume and rotation lines, a fold between messages. Chat folds everything
  between two messages into one line ("1 background result, 9 tools"), with a boundary that falls between tool
  rows sitting inside it; a background result is counted apart from the tools. Plain draws one line a row as
  text nodes, never Markdown.
- **The view** (`logs/ChatTranscriptView.tsx`): Chat (prompts raised, replies as sanitised Markdown clamped with
  More) and Plain, a log region named Messages in the tab order, Older and Newer rows at the two ends (grey bars
  while a page is on its way, Could not load with Retry), the line at the top kept across a switch and across a
  trim. `MarkdownMessage.tsx` clamps by wrapped lines and takes its own words and button class.
- **The head of an open conversation** (`logs/OpenConversation.tsx`, `logs/ConversationParts.tsx`,
  `logs/ViewSwitch.tsx`): the title and More, the Chat and Plain switch (the sidebar's `.t-switch`, a tablist
  named View, left of More, gone while Tools or Files shows), where it ran (project, machine, harness pill with
  the model when Tokenomics knows it, account, when), the chips Messages, Tools and Files (the Accounts page's
  Chip) with their counts, the facts row (prompts, replies, hours, runs only when more than one, cost only when
  Tokenomics answers), and the Tools and Files lists (a bar against the most; a file under the project folder
  shown without it; Could not load with Retry; None).
- **The pane** (`LogsPane.tsx`): it asks for its tab's conversation once when it shows
  (`LOGS2_CONVERSATION_FOR_SESSION`) and reads that conversation, as the page does, in the page's own view with
  the same switch in its chrome. The worker's push names the conversation the rows went into, so a rotation or
  a merge moves the pane on; an answer that was on its way when a push named the conversation does not take it
  back. Grey bars until it is known; Could not load with Retry. Its empty states and their words are unchanged.
- **One new read** (`LOGS2_CONVERSATION`, `shared/ipc-channels.ts:156`; handler `main/ipc/logs2-handlers.ts:146`;
  worker case `transcripts-worker.ts:1136`; db `conversationDetail`, `transcripts-db.ts:2125`; types
  `shared/logs-conversations.ts:102,126`; preload `conversation`, `preload/index.ts:492`): the facts and the
  Tools and Files lists of one conversation, counted over its SHOWN spans, so a replay is never counted twice.
  Read only; the handler checks its argument strictly (a whole conversation id).
- **A page anchored in a copy**: the first row after a replayed stretch is asked newer from the row before it,
  which lies in a copy span; the page read nothing and a jump to that row showed nothing. The read now falls to
  the next shown span (`stmtNextShownSpan`, `transcripts-db.ts:1078`).
- **The session scope goes**: nothing reads a conversation's messages by session now, so the handler's schema
  takes only a conversation id (a scope by session is refused), and the preload, the bridge types and the hook
  say the same. The worker's parser and the database's session page are still there, unreached from the app,
  and about thirty native tests exercise them; deleting them is a cleanup of its own.
- **The setting** `logsView` ('chat' or 'plain', Chat by default; `settingsStore.ts:434`), saved on a press and
  read by the page and the pane (`hooks/useLogsView.ts`).

### ADR-009 note

This pull request adds ONE read-only handler, `LOGS2_CONVERSATION`, with its worker query, its preload
function and its type. The argument is a strict whole conversation id and nothing else; the answer is counts
and names the app already holds (tool names, file paths the transcript recorded, the account emails the page
already lists). It narrows the other read (`LOGS2_READ_MESSAGES` no longer takes a scope by session). Plain draws
text nodes only; Chat keeps the sanitised Markdown it had. No adversarial pass was run; betas defer it.

### What this pull request leaves

- **For pull request 3**: Copy text (the Plain lines are the lines it will read: `buildPlainLines` already
  carries each line's time, who and text, and a `plainText` for a whole conversation is not written yet),
  Resume, Export, Rename, Open project folder, Open in Tokenomics (the More menu is still Delete only, menu 44).
- **For pull request 4**: Keep for and the settings it needs; nothing here prunes anything.
- **For LOGSR40**: a conversation that ran on another machine is read only where this app indexed it; Files of
  a conversation read from another machine's files are not listed here.
- **Not available from this app's data**: the Files of a Codex conversation read 0 (only the Claude edit
  tools' paths are recorded); the model is shown on the pill when Tokenomics knows it, but the effort has no
  source in Tokenomics' session detail, so the pill has no effort.
- **The place in Messages across Tools and Files**: leaving Messages for a list draws the transcript again at
  its end when you come back (the window is kept, the scroll offset is not).
- **ci.yml**: the Logs spec is still three tests (the shots are steps of the third), so the job's timeouts are
  unchanged and `Run the Logs shots` is the same step; its comment still lists PR 1's shot names.

### Guards and ledgers changed

- `tests/wp1/provider-name-ceilings.json` and `provider-name-ratchet.test.ts`: ChatTranscriptView's entry is
  gone (the view names no harness: it reads the registry), so the total of comparisons is 215, down from 216.
- `tests/unit/architecture/page-effects-run-once.test.ts`: the hook's allowed effect is renamed for the state
  it sets now (`setPageError`, `setHeld`); the number of allowed effects is unchanged.
- The legacy Codex gate (`tests/wp1/legacy-codex-gate.test.ts`) was green at the start and is RED at the end:
  the file `ChatTranscriptView.tsx` no longer mentions Codex at all, so the gate reports it STALE and the
  manifest digest drifted. The ledger row is to be marked resolved and the skeleton run again by whoever owns
  the ledger; this pull request does not touch the ledger or the manifest.

### Honest notes

- The message of the first commit (b72c05eb0) has a stray "green." line, and the one of the Plain lines'
  red commit (7acd2b0d8) says 16 cases for 15; a branch that others read is not amended.
- The switch test's layout mock was changed in the Chat and Plain commit to read a row's height from the DOM
  (`.lg-plain` or not), because no implementation could satisfy a mock whose height was set before the render.
- The older-page test in `page-hidden-idle.test.tsx` now serves full pages: a tail shorter than a page is the
  whole conversation and reads no older page.
- Three tests of `logs-follow.test.tsx` pinned the old unknown state of the pane (a transcript view reading by
  session scope for itself) and now pin the new one (grey bars until the conversation is known).
- Tests written after the code, not red first: the line kept across a trim (two tests, checked by a mutant), the
  pane's rejected read and the answer that loses to a push (two tests, each checked by a mutant), and the
  spec's shot names in `snap-e2e-job.test.ts`.
- The first dispatched Snap e2e run (50138802483, on 2a8bd7407) failed the Logs shots at one line of the FIRST test:
  PR 1's spec still expected the command between the two days as a quiet line of its own in the open conversation,
  and Chat now folds it ("1 command"). The spec finds the fold, opens it and closes it again (312ddd6d6). The same
  run's other failures were the two Test part 4 jobs, both only the legacy Codex gate above. The steps this pull
  request added to the third test were skipped by that first failure (serial tests), so their first run is the
  next dispatch.
- Mutants run on this pull request, each turning a named test red: no `loadNewer` (5 hook tests); a jump
  anchored at the line (3); pages of 100 (4); Plain drawing Markdown (1); the switch not saved (2); a switch that
  resets the scroll (1); background results counted as tools (1); cost shown as 0 (2); tools counted over copies
  (1, in the native db test); the trim that does not keep the line (1); the pane's answer over a push (1); the
  pane's rejected read (1).
