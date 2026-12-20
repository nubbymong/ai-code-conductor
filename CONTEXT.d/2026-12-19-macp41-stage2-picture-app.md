## 2026-12-19 -- MACP41 stage 2: the app asks for a picture the same way on every machine, and a Mac tab takes it (2.1.3-beta.42, #813)

Built on feat/b41-picture-app (from feat/b41-picture-helper, 8db923135). Stage 2 of "image paste and Snap into a tab on
any added machine": the app side of the one request. No Windows or Linux way of making the picture readable changed
(the stand-in, the socket, the host clipboard stay as they are, behind the same request); the helper is untouched.
Design record: ADR-032 (amended in stage 1), protocol section 15 ("The session's picture").

### What was built

- One request, one path, no choice by system in the app. Both launches name `pictures` (Claude Code `programs`, Codex
  `clipboard`), and a launch that names it asks the holder for the screen and the title. The helper takes the field
  only when it offers `picture` (a Mac holder in this stage); an older holder is never sent it (it would refuse the
  launch with `bad-field`).
- The press: a picture's paste key is one use, held by the connection that answered `file.stored`. It is written by
  that connection's own input queue (never by `HelperPty.write`), at most 15 s after `file.stored`, and never on a
  connection that was replaced in between. `file.done` ends the machine's turn, sent only from that connection and
  only to a holder that offers `picture`.
- The route waits while the machine's turn is taken (`busy`): it asks again every 500 ms for up to 10 s, then says
  "Not pasted: machine busy". `signed-out` says "Nobody signed in there"; `no-reader` and `wrong-type` read their
  closed answer by code. No text from a machine reaches the screen or the prompt.
- The Mac: a Mac tab pastes with Alt+V and Snap, in Claude Code and in Codex, through the same route and door. The
  Mac-only sentence, its rule and "Not on Macs yet" are gone. A holder that offers none of `picture`, `clipboard` or
  `wayland` (a tab kept from before the update) is told apart by what it offers, never by system, and the tab says
  "Image paste not available here", restart tab. In practice that is a Mac tab kept from before the update: a kept
  Linux holder that offers `wayland` and a kept Windows holder that offers `clipboard` paste as before, and a Windows
  holder older than that keeps its own "update helper" words, which are read first.
- New rows are in `src/shared/picture-words.ts` and are read by code (`pictureRow`), applied by `applyPasteResult`
  in the toast's own words with the sentence on the hover. The known gap `pictureOnMacMachine` is closed in both
  harness claims, and the copied-image limit (10 MB) is one constant beside the remote-picture limit (20 MB).

### Where the key can wait, and why none outlives its connection

1. In the connection's unsent queue, behind a ping or the window: the connection's close, `takeUnsent` and the
   re-queue after a `busy` all drop or filter it; a connection that was replaced never sends it.
2. After the holder sent it back as not taken (`busy`), in the resend wait (25 to 400 ms): the re-queue asks the press
   (`sentBack`) whether it may still go: only while its 15 s window is not over, the door has not answered and the
   link is still this connection; otherwise the key is dropped.
3. In the door's own chain before it presses: bounded by the same 15 s; when the door answers first, `settle()`
   withdraws a key that has not left, and that counts as never sent, so `file.done` is sent.

### Turn end, by outcome

Refused, failed or the link closed before `file.stored`: the holder frees the turn at once. The placeholder showed
(`placeholder`, `sent`, `sentence-not-sent`): `file.done`. The key never left on the same connection: `file.done`. The
key left and no placeholder (including a prompt already on screen): no `file.done`, the holder's 30 s ends it. The
link closed after `file.stored`: no `file.done`. An assistant whose key cannot be sent: `file.done` at `file.stored`.

### The four recheck items

1. The placeholder wait starts when the key is really written; a key that has not left is withdrawn as soon as the
   door answers (`picture-press-tab.test.ts`, `session-helper-picture-key.test.ts`: a key behind a ping when the door
   gives up is never sent).
2. "Image too large": a copied image file is at most 10 MB in any tab, any other picture at most 20 MB into a tab on
   another machine; each row's hint reads its constant (`tab-toast-words.test.ts`).
3. `no-reader` carries a closed `why` that picks the hover sentence; its row gives no "update helper" hint. An old
   holder's row says restart tab (`tab-toast-words.test.ts`).
4. `disconnected-reconnect-copy.test.ts` changed with the known issue (the beta.40 warning stays as that release said it).

### Runs

- `npm run typecheck` clean. Stage 2 test files, each run with `--no-cache`, after the review fixes:
  session-helper-picture-key 24 tests, paste-helper-route-picture 22, picture-press-tab 8, mac-paste-tab 10,
  codex-clipboard-paste 23, session-input-clipboard-helper-tab 11, picture-words 4, tab-toast-words 31,
  macp41-picture-copy 11, paste-handlers-helper-route 5, run-screen-doors-wired 5.
- Red first, each its own commit: connection and press tests, route and driver tests, door tests, the Mac and words
  tests, the copy tests; the code after each. The review's fixes follow the same order; its test-only items (the
  press handed on by the IPC handler and by Codex's door member, Claude Code's wait from the write, the rule that a
  program that ended is not written to) were each shown to fail against a one-line mutant of the code and pass on it.
- CI, `ci.yml` dispatched on stage 2's own tip (4f7081ea8, run 50551294447): 32 jobs passed and 22 were skipped, the
  ones the dispatch did not name. Passed: Test on every system, Helper, and Remote helper e2e on Linux x64 and arm64,
  macOS x64 and arm64, and Windows x64 and arm64. The live paste check against real Claude Code 2.1.332 and Codex
  0.157.1 ran on Linux x64 and arm64 (6 of 6 on each); the device check ran 33 of 33 on Linux and on both Mac legs.
  Paste e2e and Snap e2e were among the skipped there.
  Which run showed what (corrected in stage 3; a skipped job is never counted as a green one): run 50551294447 on 4f7081ea8,
  above, 32 jobs ran and passed, 22 were skipped. Run 50556486612 on d51726520 (the review fixes): the paste and Snap
  checks on this computer ran and passed (Paste e2e on Ubuntu and on macOS, Snap e2e on Windows), 34 jobs passed, and one
  was red, Test on Ubuntu: a test of a reading "from today" that fails in the first minutes after midnight, mended in
  3352a4edf. Run 50559534656 on 3352a4edf (the tip after that mend): 32 jobs ran and passed, 22 were skipped, among
  them Paste e2e and Snap e2e (which that dispatch did not name); no job was red.

### What is not shown

- No whole paste into Claude Code or Codex on a real Mac was run: the live paste job on a Mac is stage 3. Everything
  said of a Mac here is "the helper's part was run on Macs (stage 1), the app's part against a stand-in helper".
- The live remote-paste checks (`tests/live/remote-paste.live.ts`) pass the press now; they ran in CI only (above), on
  Linux hosts and, for the device check, on Macs. They build their own door, so the IPC handler's hand-over of the
  press is held by a unit test (`paste-handlers-helper-route.test.ts`), not by them.
- Windows and Linux hosts behind `picture` (their holders do not offer it yet) are stages 4 to 6; the `/proc`-neutral
  live test is stage 3.

### The independent review of stage 2, and what it changed

- A program that ends while its key waits behind a ping said "Not pasted: not connected, retry once back" for a session
  that will not come back. Both doors now ask whether the run is still live when the press answers anything but sent,
  and say "Not pasted: session not running" first.
- A key the holder took stayed in the connection's table until the connection closed. The pong that counts it taken
  lets it go; a key sent back stays for its resend.
- The beta.42 "Changed" line said an older helper's tab says the same words on every system. It now says the words reach
  a Mac tab kept from before the update, and that Linux and Windows tabs go on taking pictures as before.
- Four places that carry the press on, or time the placeholder wait from the write, had no test that failed when the
  line was lost: the IPC handler, Codex's door member, Claude Code's wait, and "the program has ended" as a reason the
  key is not written. Each has one now.

### For the ADR-009 pass (security-sensitive; the author does not attack it)

Surfaces to attack: the connection input queue and the one-use press (`session-helper/connection.ts`,
`picture-press.ts`: a key on a connection that was replaced, sent twice, or sent after the turn was freed); the PTY key
path (the key written by the connection, not by `HelperPty.write`); the paste route and the IPC door
(`paste/helper-route.ts`, `ipc/paste-handlers.ts`, `session-input`: the press handed through, `file.done` only from
the sending connection); the use of `pictures` and `file.done` in the helper protocol (a holder that offers `picture`
or that lies about it); and the closed answers (`signed-out`, `no-reader`, `wrong-type`), which must never carry
machine text to the screen or the prompt.

### Open

- The threat model's rows for the app side (`docs/remote/helper-threat-model.md`) are not updated yet.
- The helper crate says 0.4.0 where the docs say 0.5.0 (left as stage 1 left it; not this stage's to bump).
- The WP1 legacy Codex ledger and manifest got two rows (the stage 1 helper file and the stage 2 copy test).
