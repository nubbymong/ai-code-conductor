## 2026-12-24 -- The helper lists and reads a held session's own conversation files

UNI44, pull request 1 (2.1.3-beta.44). Helper 0.7.0.

- A new capability, `conversation`, offered last on every system, with two
  requests: `conversation.list` answers numbers, kinds, sizes, change times and
  a conversation's own id; `conversation.read` answers the bytes of one entry of
  the newest list, at most 1 MiB, on a channel of their own. No path is sent or
  answered (`helper/src/conversation.rs`; protocol section 15, "The conversation
  files").
- A launch says which members of its hook events name the files
  (`conversation: {named, beside, firstLine}`); the holder knows no assistant by
  name. The names are noted in the one place that keeps an event, so both ways
  an event comes (the hook mode and the tool events port) note them.
- Codex writes each sub-agent's conversation to a file of its own, in the day
  folder it was created in, whose first line names the conversation
  (`payload.session_id`, the root's id). `firstLine` is for that, and it covers
  only the day folders of files the events named.
- A session keeps 512 names, its conversations' own the last to go, and
  remembers the numbers of the 2048 files it listed last.
- The status line's reading opens a session's file, and checks its paths, by
  the same rule as the list and the read.
- Size: over the plan's (about 750 product lines and 650 of tests; about 1,000
  and 1,600 here), for the first-line rule that finds a sub-agent's file, a
  file's identity on each system, and the tests of each refusal against a real
  holder.
- On the Windows host legs the app's own reading is proved by one list and one
  read; a file that changes, is a link or is another user's is proved there by
  the Rust tests only (Linux and Mac hosts also by the app's reading).
- The app can ask (`listConversation`, `readConversation`). Nothing in it asks
  yet, and nothing sends the launch word yet: an older holder refuses a launch
  with a field it does not know, so the word goes only to a holder that offers
  the capability.

### ADR-009 note

- What it touches: the holder's endpoint (two new requests, a thread per
  request), the reading of files on the machine by names taken from hook
  events, and the app's reading of the holder's answers.
- What an attacker should try: a name that reaches a file the session did not
  name (a link, a junction, a pipe, a device, a share, another user's file, a
  `..` part, a device name); a link or a folder exchanged between the list and
  the read; a hook event of a hostile program in the session naming a file; a
  read that holds the terminal or the control frames back; a flood of requests;
  a holder that answers more bytes than asked, a wrong generation, bytes after
  the end, or a list naming a path.

### Left for the later pull requests

- Each assistant package's launch word, sent only where the hello offers
  `conversation`.
- The app's use of the list and the read (the index of a session on another
  machine), with its own bounds on what it keeps.
- The other parts of the plan.

### Lines for the beta.44 entry

- What is new: none for this pull request. It changes nothing a user sees.
- App knowledge, tips, README: no line needed, and none made untrue.
