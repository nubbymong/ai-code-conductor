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
- **One new read** (`LOGS2_CONVERSATION`, `shared/ipc-channels.ts:156`; handler `main/ipc/logs2-handlers.ts:186`;
  worker case `transcripts-worker.ts:1227`; db `conversationDetail`, `transcripts-db.ts:2259`; types
  `shared/logs-conversations.ts:104,126`; preload `conversation`, `preload/index.ts:499`): the facts and the
  Tools and Files lists of one conversation, counted over its SHOWN spans, so a replay is never counted twice.
  Read only; the handler checks its argument strictly (a whole conversation id).
- **A page anchored in a copy**: the first row after a replayed stretch is asked newer from the row before it,
  which lies in a copy span; the page read nothing and a jump to that row showed nothing. The read now falls to
  the next shown span (`stmtNextShownSpan`, `transcripts-db.ts:1116`).
- **The session scope goes**: nothing reads a conversation's messages by session now, so the handler's schema
  takes only a conversation id (a scope by session is refused), and the preload, the bridge types and the hook
  say the same. The worker's parser and the database's session page are still there, unreached from the app,
  and about thirty native tests exercise them; deleting them is a cleanup of its own, named for pull request 3
  (see "The review round"). Done in LOGS40 pull request 3 (3e703eaeb): the database and the worker no longer have a
  session scope, and the native tests that exercised it were removed or read through the conversation.
- **The setting** `logsView` ('chat' or 'plain', Chat by default; `settingsStore.ts:453`), saved on a press and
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
- **ci.yml**: the Logs spec is still three tests (the shots are steps of the third), so the job's timeouts are
  unchanged and `Run the Logs shots` is the same step; its comment still lists PR 1's shot names.

### Guards and ledgers changed

- `tests/wp1/provider-name-ceilings.json` and `provider-name-ratchet.test.ts`: ChatTranscriptView's entry is
  gone (the view names no harness: it reads the registry), so the total of comparisons is 215, down from 216.
- `tests/unit/architecture/page-effects-run-once.test.ts`: the hook's allowed effect is renamed for the state
  it sets now (`markBehind`, `setPageError`, `setHeld`); it is the same effect, so the list is the 52 entries of the
  lane's base and `MAX_ALLOWED` is 52. (The first review round had added one entry, `markBehind` at a show, and
  raised it to 53; the second round moved that catch-up onto `useOnChange` keyed on `onScreen` and took the entry
  out again. No exception.) Every other new effect of the lane is on `useOnChangeLayout`.
- The legacy Codex gate (`tests/wp1/legacy-codex-gate.test.ts`) was green at the start and is RED at the end:
  the file `ChatTranscriptView.tsx` no longer mentions Codex at all, so the gate reports it STALE and the
  manifest digest drifted. The ledger row is to be marked resolved and the skeleton run again by whoever owns
  the ledger; this pull request does not touch the ledger or the manifest.

### The review round

An independent review of this pull request (open conversation, Chat and Plain, paging both ways) found thirty
points; each is fixed, or said not to be a problem, here. Every fix is a red commit then a green one.

- **The window** (`useWindowedTurns`): a jump while an older or newer page is on its way no longer leaves
  Older or Newer grey for good (the flags are cleared by the jump and by a new scope, and a read that is no
  longer the window's does not touch them); a reader who is scrolled up and comes back after a hide holds a
  window that may not be the end (`atEnd` false, the Newer row is drawn); a Newer page that lands at the end
  for a reader who is still at the bottom makes them follow again (the second round: only for a window that held the
  end and missed rows, never for a jump's); a jump that cannot be read over rows held
  says Could not load with Retry, and Retry repeats the jump; Older and Newer are anchored on the first and last
  real row, never a divider (a divider of a run that appears twice stands at the run's first stretch).
- **The place** (`ChatTranscriptView`): the line at the top is read in the render that draws the change and
  found again by its name, for an older page (with a fourth page dropped from the bottom in the same commit), a
  newer page and a switch of view; a reader who follows the end stays at the end when they press Plain (and
  the follow is not ended); a fold the reader pressed stays as pressed when older calls join it; a fold at the
  edge of the window says "at least" (`5+ tools`); Older and Newer also load when what is drawn does not fill
  the view, and not for a box with no size, a page that failed or the start or end of the conversation; the
  focus goes back to the button that was pressed (or the log region, if it is gone); the log region is quiet
  (`aria-live="off"`) and a status line says the newest line of a live conversation to a reader who follows
  the end; the clamp of a long reply is a count of 20 px lines with the mockup's fade, the reply's mark is the
  list's harness mark, and the log region and More have the page's dashed focus ring.
- **The walk** (`shared/logs-plain.ts`, `chat-blocks.ts`): a divider is dated by its own day (a day line is drawn
  before it when its day is new, and a day's key carries the row's place so two days never share one); a
  rotation that ends the conversation says nothing after it; a subagent step with no tool is a quiet line of
  its own (Subagent) and never counted as a tool; one with a tool name is a tool, in Chat and in Plain.
  Tools, in the head, still counts the conversation's own calls only (`conversations.nTool` is a stored number;
  recounting it would need a migration), where a fold also counts the subagent's.
- **The head** (`OpenConversation`, `useConversationFacts`): the facts are asked for when the first page has
  landed, and read again only when THIS conversation moved on (a push that names it, its live state, the end of
  the one-time build), where they used to be read again for every push of any conversation. The outline reads on
  the same terms. The worker reads the tools and the files in one pass in place of three, and the cost is read
  again with the head. The model on the pill is the one of the file written last by Tokenomics' own time.
  `NotebookEdit` is out of the list of file tools: the app keeps one key of a tool's input, `file_path`, so its
  `notebook_path` was never found; a path longer than the app keeps is listed as it was kept, cut.
- **The place across Tools and Files**: the messages and the outline stay in place, unseen, while the list lies over
  them, so the reader finds the line they left (no new page, no jump to flash).
- **Dividers** are dated by the stretch they open, not by the run (`walkSpans` carries the stretch's start; the seam
  divider of an Older page is dated by the anchor's stretch).
- **The switch** is a group named View of two pressed buttons, both reached by Tab, as the mockup says (no arrow
  keys); 24 px high; the page's e2e spec reads it so.
- **The pane**: logging off is said in the page's words with the page's Turn on (only for the global switch); a pane
  opened during the one-time build asks again when the build ends. Left for a later lane: Turn on takes the pane out of its
  off state at once, but indexing resumes only for sessions started after (turning a switch on applies to those), so a
  session that main refused or stopped while it was off shows "No conversation detected yet. Watching ..." and is never
  indexed. LOGS40 PR 4 added a second way into the same state, Turn on for an assistant's Index row on a pane whose
  assistant is off. The later lane keeps a "starts with the next session" state for such a session, or offers Turn on
  only where it takes effect.
- **The home folder** is marked by the worker on an open conversation, a list row and a match, as it is on a project
  group, and named so; the facts row says hours as `h`; a long path in Files loses its start; the rest row has an
  empty count; a tool call reads the same line in Chat as in Plain.
- **Dead code**: the container `ChatTranscript.tsx` and its test are deleted (nothing used it). The worker's
  session scope, the database's session page and the native tests of both (about twenty-five, each of which
  needs its run bound to a file and its conversation built before it can read by conversation) are NOT deleted
  here: that is a cleanup commit of its own, named for pull request 3, since it rewrites tests and not behaviour.
  Nothing reaches them from the app.
- **Not changed, on purpose**: a conversation read from another machine's files is LOGSR40's. No changelog line was
  added: these are fixes inside the unreleased feature the entry already describes.

### The second review round

A second review (a recheck by Opus, a ruling by Fable that ran the cases) found two MAJOR regressions brought in by
the first round's own fixes, and two MINOR points. Each is fixed, red first (the red commit, then the green one).

- **A read the view makes by itself never trades one end for the other.** Opening a conversation whose last three
  pages do not fill the view (1,200 tool calls: Chat draws them as one line) read forever: Older and Newer were both
  asked in every pass, a fourth page let the other end go, and the window walked back and forth. The rule lives in the
  hook, which owns the pages: `loadOlder` and `loadNewer` take `fill`, and a fill reads nothing once three pages are
  held, in the call, and again where the page would be taken (two fills asked together: the second to land is let go).
  The view says which asks are fills: the self-load, and a scroll with BOTH edges within reach (the view filling
  itself). A press on Older or Newer, Retry, and a scroll that reaches one edge are the reader's own and always read
  (the third round corrected the last of these: a scroll event is the reader's only when it moved the scroller toward
  that edge; the second round took every scroll event for the reader's).
  The same run now settles in three reads (the tail and two older pages), with the end held and followed.
  What this gives up: with three pages held, an Older page that folds into the fold at the top no longer loads the next
  one by itself; the Older row waits for a press or a scroll.
- **Following comes back only where the end was.** A reader who read forward into the last page of a jump was carried
  past that whole page (the page landed, follow came on, the view scrolled to the bottom). The hook now tells a window
  that ended where the conversation did and has only not heard since (`behind`: a push heard while scrolled up, a pane
  that was away) from one that never held the end (a jump, pages let go). Only the first makes a reader who is at the
  bottom follow again, with its last page or an empty one; the second is read forward into, the reader stays on the
  first new row, and following comes back when they scroll to the bottom of the end (the view's own rule). A window
  cut at its end by an older page is not behind any more.
- **A page the window did not take moves nothing.** A Newer page that was let go (the window was formed again while it
  was on its way, or a fill met three pages) used to bump the trim token and could set follow. The window's record of
  itself (`heldRef`) is now written at once by every change (`setHeld`), where a render used to write it, so "taken" is
  read from the window itself (the window changed or not) and is right even when two pages land before React has drawn
  the first. A test lands a fill from each end in one batch; the literal shape of the ruling's pre-check fails it.
- **A jump that could not be read** is said in a notice that stays at the top of the scroller's view (`.lg-jumpfail`,
  sticky, opaque), wherever the reader has scrolled to, and any later read that succeeds lets it go (an older page, a
  newer page, the tail read again). A page that failed at an edge is still cleared by its own success only.
- **The effects guard** has no exception: the catch-up of a surface that was away is a `useOnChange` keyed on
  `onScreen`, not a second effect, and `MAX_ALLOWED` is back at 52.

The classes, and how they were searched (`grep -n "loadOlder\|loadNewer"`, `"setFollowState\|followRef.current ="`,
`"pageError"` and `"heldRef"` over `src`):

- *A read nobody asked for*: the view's four asks are the self-load effect (`ChatTranscriptView.tsx`, fill), the scroll
  handler (the second round: a fill only with both edges in reach, every other event the reader's; wrong, see the third
  round: an event is the reader's only if it moved the scroller toward that edge), the Older and Newer buttons and the two Retry rows (never fills);
  `OpenConversation.tsx` and `LogsPane.tsx` only pass the hook's functions on. The other reads the hook makes by itself
  are the live tail read (a push or a show, for a follower: it joins and keeps the end) and the first read; neither can
  let the end go.
- *Follow set from a read's continuation*: the new scope's first read (follow on, right: it is the tail) and `loadNewer`
  (changed). The view's scroll handler turns follow on only at the bottom of a window that holds the end.
- *A state said out of sight*: of the page's four notices (Older, Newer, the first read, a jump) only the jump's was not
  at the edge the reader is at; it is the one that is pinned now.
- *Stale reads of the window*: every read of `heldRef` in the hook (the gates of both loaders, the follow guard of
  `setFollow`, the catch of a failed jump) now sees the window as it is.

### The third review round

A third review (a recheck by Opus, and a ruling by Fable that ran the cases on a stand-in layout) found the same class
a third time: a read nobody asked for. This time the ask came from a scroll event the VIEW or the browser made, which
`onScroll` took for the reader reaching an edge. Each fix is a red commit, then a green one; one mutant that survived
got a test of its own.

- **A scroll event the reader did not make asks for nothing.** The view moves the scroller itself, and the browser
  clamps it, and each sends a scroll event: the place kept after a page lands (`keepTopLine`, the pin on a switch of
  view), the bottom anchor at the open, the jump's `scrollIntoView`, the follow's smooth scroll, a pane made taller, and
  the clamp where a window got shorter. The second round's rule (only a scroll with both edges in reach is a fill) left
  every other event the reader's, so a non-fill ask traded one end for the other and the restore that followed asked for
  the first end back: two reads and two redraws per cycle, for as long as the reader stayed parked at that edge (a window
  of pages that draw at half the view); endless after a jump near the end of a conversation that ends in a long tool run
  (the clamp where the window got shorter); and at the OPEN, with no input at all, when the last three pages overflow
  the view by 50 px (five reads for three, the end let go, follow off).
  The fix is the ruling's, in `ChatTranscriptView` only: `seenTop` is where the view last left or saw the reader (a layout
  effect with no deps, after every effect that moves the scroller, reads `scrollTop`: no state, no scroll, no focus, so
  the effects guard needs no entry); `onScroll` asks Older only when the scroller moved UP and is within reach of the
  top, and Newer only when it moved DOWN and is within reach of the bottom; a fill is both ENDS of what is drawn within
  reach, whatever edge rows there are (so a window that holds the end or the start is no exception). The hook's fill
  rule is unchanged. Neither of the review's simpler options (a "reader moved" flag set by wheel and key events, or one
  recorded position) would do alone: the reader's next wheel event sets the flag again while the restore has left them
  inside the other edge's reach; the direction is what closes it.
  What this gives up: a reader the view leaves exactly at an edge presses Older or Newer, or scrolls away and back (no
  scroll event fires for a wheel at a position that cannot move).
- **Following comes back at an end that does not overflow the view.** Everything drawn fits, nothing can scroll, so no
  scroll event ever said the reader was at the bottom: after Newer was pressed to the end, follow stayed off and a live
  row showed a Newer row instead of the row. A `useOnChangeLayout` (keyed on `atEnd`, the rows, the view and `loading`)
  turns it on when the end is held, follow is off, the box has a size and `scrollHeight <= clientHeight`. The orchestrator
  ruled that a jump into a window that is wholly in view and holds the end follows too (nothing can scroll, a live row
  must show); a window that holds the end but overflows is left alone (a control test).
- **A page the window did not take moves nothing, now for the older page too.** `loadOlder` reads the window the page
  lands on: a page let go as formed again (or a fill that met three pages) bumps no `prependToken` and ends no follow;
  the follow ends when the window the page LANDS on holds three pages and the end (a window that grew while the page was
  on its way: the old code read the window at the ask). `loadNewer` reads whether the oldest page goes from the window
  the page lands on (`trimToken`), not the one it was asked for.
- **The effects guard**: the new layout effect only reads, and the follow effect is on `useOnChangeLayout`; the list is
  the lane base's 52 and `MAX_ALLOWED` is 52.

Tests. `tests/unit/renderer/logs/laid-out-view.test.tsx` (new) turns the review's scratch harness into a guard of the
class: the window and the view together on a stand-in layout (lines at fixed heights, a scroll position kept in range as a
browser does, one scroll event owed whenever it changes, a smooth `scrollTo` that arrives a frame later, `getBoundingClientRect`
and `scrollIntoView` that read the layout). Cases T1, T3, T4, T6 and T7 by name (T1: pages at half the view, the reader goes to
the top and to the bottom; T3: a jump near the end of a conversation that ends in a long tool run; T4: the last three pages
overflow the view by 50 px, opened at the end, then a live row; T6: a pane made 100 px taller, then a reader who goes up
50 px; T7: every page short, Newer pressed to the end, a live row), a jump into a window wholly in view, three controls, and
a sweep: six page-height profiles (short, half the view, longer than the view, mixed, long then short, over by 50 px), two
conversation lengths (ending on a full page, ending part-way into one) and up to eight openings each (the end, and a jump to
a message from the first to the last): 89 cases, and 98 tests in the file. With NO reader input each asserts: at most four reads after the landing, three
pages at most, the end held and followed (or the jumped line still held), and then the window stands still (no read, no
scroll event owed). A jump lands on a message, as a search hit and an outline tick do: tool calls carry no words to find.
Against the old source (the red commit's hook and view) 21 of the 295 tests of the five touched files are red: the five
named cases, the whole-window jump, six sweep cases, six view tests and three hook tests (log `r4-red-final2.log` in the scratch folder). In `chat-transcript.test.tsx`: an event that moved
nothing asks for nothing; near the top but moving down asks nothing; near the bottom but moving up asks nothing; a window that
holds the end asks Older as a fill when both ends are in reach; the follow at a short end and its four controls. In
`use-windowed-turns.test.tsx`: a let-go older page moves no token and ends no follow; an older page that lands on three
pages ends the follow; a newer page that lands on three says it trimmed.
Three tests encoded the old rule and were changed to the new one, each still reading the same behaviour: `two rapid
top-sentinel scroll events` and `a scroll with both edges within reach` (chat-transcript), and the older-page test of
`page-hidden-idle.test.tsx` (the reader first scrolls away from the top: in jsdom every offset is 0, and a scroll that
moved nothing asks for nothing now). Test edits after the red commit, disclosed: the sweep's jump targets are messages, its
open-fold rows are 24 px, the whole-window test uses eight messages that fit, and the view's own move test draws the same
props again so that only a commit follows.

Mutants, each turning named tests red: no `seenTop` mark after a commit (5 tests); `seenTop` not updated by a scroll
event (5); no direction (6); a fill by edge rows (2); no follow at a short end (3); a follow at any end, overflowing or not
(3); the prepend token not gated by `taken` (1); the trim read from the window at the ask (1); and the follow-off of
`loadOlder` read from the window at the ask: that one survived at first, and the test of the older page that lands on three
kills it (red on the old hook too).

The class, and how it was searched. `grep -n "scrollTop\b.*=\|\.scrollTo(\|scrollIntoView\|onScroll"` over `src/renderer/components/logs`,
`GlobalLogsView.tsx`, `LogsPane.tsx`, `LogsButton.tsx` and `src/renderer/hooks` (the only other `scroll` listener, in
`useMenuFollowsAnchor.ts`, positions a menu and reads nothing), and `grep -rn "loadOlder\|loadNewer" src/renderer`:
the loaders are called from `ChatTranscriptView.tsx` only (`OpenConversation.tsx` and `LogsPane.tsx` pass the functions on).
Every place the view moves the scroller, and what became of its scroll event:
- `ChatTranscriptView.tsx:351` (`keepTopLine`, the place kept as a page lands) and `:418` (the pin at a switch of view while
  following): the last layout effect (`:603`) records the position they leave, so the event they owe moves nothing;
- `:462` (the bottom anchor at the open) and `:491` (the jump's `scrollIntoView`): the same;
- `:468` (the follow's smooth `scrollTo`): it moves down, to the bottom of the END, where there is no Newer row;
- the browser's own moves (the clamp where rows went, a pane made taller or shorter, scroll anchoring): an event that did
  not move from `seenTop` is ignored, one that did is a move toward an edge and is answered as the reader's, or as a fill
  when both ends are in reach (a pane made taller clamps the position up: both ends in reach, a fill, refused at three pages).
The view's asks are now: the self-load effect (`:581`, fill), `onScroll` (`:629`, `:630`, by direction), the Older and Newer
buttons and the two Retry rows (`:703` to `:739`, never fills). The follow is set from a read in `loadNewer` and in
`loadOlder` (off, `useWindowedTurns.ts:422`) and by the view in `onScroll` (`:624`) and in the short-end effect (`:575`).

Not verified: a real browser. The stand-in has no scroll anchoring and no smooth-scroll timing beyond a frame, so the
pin at a switch from Plain to Chat and the follow's own scroll are argued from the code and the stand-in, not seen. The
Snap e2e spec never makes a jump fail and does not scroll a long conversation, so no layout check of this runs there.

### Honest notes

- The commit "docs(context): the review round ..." also carries the deletion of `ChatTranscript.tsx` (the file was
  staged when the commit script ran and the script's own add of it failed); the next commit removes its test.
  A branch that others read is not amended.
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
- The review round changed tests that pinned the old behaviour: the view switch tests (a group, `aria-pressed`),
  the facts row (`2.5h`), the tab pane's logging-off test (the page's words), the Tools test (the messages are
  hidden, not gone), the day line test (Continued is drawn only where the window does not hold the end), the
  empty-state case for logging off, and the fold-row test (the scroll position is now exact, and was a range
  from 0 to 300 that a wrong answer also met; a mutant of the scroll's offset turns it red).
- The first CI run of the review round (50159570202, on ebfe32ba8) failed the Snap e2e at one line of the Logs spec:
  it still read the facts row's hours as `2.5hours` (now `2.5h`); the steps of the same test after that line had not
  run. The other failures of that run were the two Test part 4 jobs, both only the legacy Codex gate above. The
  spec line was fixed in the next commit and the run dispatched again.
- The second round's own mutants, each turning a named test red: no call-level refusal of a fill (4 tests); no landing-level
  refusal (2); follow without asking whether the window only missed rows (3); a page counted as taken though let go (2);
  the scroll with both edges in reach not a fill (1); the self-load not a fill (3); a cut that keeps `behind` (1); a jump
  notice that no later read lets go (1); the ruling's literal pre-check of "taken" from the last drawn window (1, the
  same-batch test only).
- The second round's red commit had one test with the wrong fixture (the jump test read a 1,000 row conversation, whose last
  page is a full page, so it failed on the end and not on the follow); a small test commit fixes it, and the test was run
  against the old window to show it fails on the follow. The tests' red logs are in the scratch folder of the lane.
- Mutants run on this pull request, each turning a named test red: no `loadNewer` (5 hook tests); a jump
  anchored at the line (3); pages of 100 (4); Plain drawing Markdown (1); the switch not saved (2); a switch that
  resets the scroll (1); background results counted as tools (1); cost shown as 0 (2); tools counted over copies
  (1, in the native db test); the trim that does not keep the line (1); the pane's answer over a push (1); the
  pane's rejected read (1).
