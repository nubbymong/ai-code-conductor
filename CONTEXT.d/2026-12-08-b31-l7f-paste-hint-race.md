## 2026-12-08 -- beta.31 lane L7f: a picture the user already sent is never reported as not shown

Premise: planning #536 (beta.31). The owner, on beta.30, in a Claude Code tab on this computer:
Ctrl+V showed `[Image #N]`, they pressed Enter, the picture reached the model, and the tab then
said "The picture is on the clipboard, but the session did not show it. Press Alt+V in the
session to paste it." The paste watch (`src/main/providers/claude/run-screen.ts`
`pasteClaudeClipboard`) takes only a placeholder count above the one it started from as the
picture, every 150 ms for 10 s. A prompt the user sends reads empty, so a picture sent before a
reading saw it never raised the count; a running turn's output under the prompt then stopped
the screen reading at all, and the last reading's why went on the old words.

### What changed

- `pasteClaudeClipboard`, strongest signal first:
  - the session's UserPromptSubmit hook (main agent, after the key) sent a prompt holding MORE
    image placeholders than the count the paste started from (a placeholder already at the
    prompt is not the new picture; a start never read counts as none): the answer is
    `placeholder` at once; nothing more is typed, also for a press with a sentence (it would go
    on its own, after the picture);
  - at the wait's end, `no-placeholder` with the word `may-be-sent` when any of these holds: the
    prompt's pictures fell below the start (a start read late counts from its first reading);
    the session's main agent sent a prompt after the key, whatever its hook text held (the real
    hook text is not known to keep the `[Image #N]` words, so nothing leans on them being
    there; a cut text or a stub counts the same); or the start was read only after the key,
    already held a picture and none rose (that picture may be the new one: nothing tells them
    apart); or a reading after the key could not find the prompt (a running turn's output under
    it, a failed read, an answer with no why; a question or a picker up does not count: it took
    the key) and the last reading found the prompt with no picture above the start (review
    round 2);
  - otherwise as before.
- Review round 1 (an independent review, five findings, all fixed): the hook's placeholder was
  taken without comparing it with the start (an old picture at the prompt hid a failed paste);
  a late start that already held a picture, with no rise, still said "did not show it"; the
  hook text's placeholder was assumed; the 2048 cut limit was a hand copy of
  `hooks/bound-feed-payload.ts` MAX_STRING_CHARS (gone: a cut text now says the same as any
  sent prompt, so no copy is needed and `bound-feed-payload.ts`, not this lane's file, is
  untouched); a hook from before the key was not pinned by a test.
- Review round 2 (an independent recheck, one MINOR, two NITs, all fixed): a run of failed readings
  after the key followed by a good one at the start count, with no word from the hook, still gave
  the old "did not show it" line (readings [0, -1, -1, -1, 0]: the last good reading cleared the
  fall and nothing else was left). That is the owner's "busy or soon after": output under the
  prompt blinds the reader, and the send redraws the screen. It also happens with the hooks
  switched off, or when the hook comes late (the gateway passes a UserPromptSubmit on only after
  its reply wait, up to 1.5 s, `hooks-gateway.ts` `replyFor`). The watch now notes a reading
  after the key that finds no prompt for any reason but a question or a picker up
  (`pasteKeyTakenWhy`, `src/shared/clipboard-paste.ts`; a reading with no why, as the local
  reader's untagged answer, counts as blind), and a wait that ends on a reading that found the
  prompt with no picture above the start answers `may-be-sent`; its log line adds "the prompt
  could not be read for part of the wait". A question that comes and goes keeps the plain line. A
  wait that ends on a reading that still finds no prompt keeps its own words and why, as before
  (an untagged reader that never finds the prompt at all, as in the old "cannot be read" test,
  still says the old words). The 'late' count in the log line now also shows beside a blind
  run, not only when it is the one reason.
- `src/shared/clipboard-paste.ts`: `PASTE_MAY_BE_SENT_WHY`, `PASTE_MAY_BE_SENT_NOTE` and
  `notSeenNote`. The new line says the picture may already be at the prompt or sent, "check the
  prompt or the conversation for [Image #N]", and only then Alt+V. A screen why that means the
  app could not see the prompt (output under it, the history, a failed read, vim's normal mode)
  takes the new line with its why; a question or a picker that took the key keeps "did not show
  it" with its why; no why keeps the old words. `src/main/paste/helper-route.ts` says the same
  with its own words (`HELPER_MAY_BE_SENT_NOTE`, the session's machine).
- `src/renderer/utils/imagePaste.ts`: a hint about a picture that may be at the prompt clears on
  that session's main-agent UserPromptSubmit, read on the renderer's existing hook feed; the
  watch ends with its hint.
- The hook feed in main is `session-signals/hooks.ts` `onHookEvent`, imported lazily and only in
  Electron's main process: its imports read Electron as they load, and two checks load
  `run-screen.ts` under plain Node.

### Not done here

- The user's own Enter after the key, the brief's first signal, is read in main only in
  `src/main/ipc/pty-handlers.ts` / `src/main/pty-manager.ts` (an SSH statusline blast-radius
  file), or in the renderer's `src/renderer/components/TerminalView.tsx`: none in this lane.
  The hook and the honest words stand in.
- With the hooks switched off, a picture that appears and is sent between two readings that both
  found the prompt (one 150 ms poll: the user's Enter within a poll of the placeholder showing)
  reads the same as a picture that never came, and the old words stay there. A blind run of
  readings is NOT this case any more (review round 2): that says "may".
- Two narrow windows stay where the hook's placeholder hides a paste that truly failed, with the
  hint gone and nothing wrong said. Each needs the paste itself to fail AND the prompt of an
  EARLIER picture to be sent inside these bounds (the hook carries no time of its own, so a hook
  cannot be tied to its Enter closer than this):
  (a) the prompt of an earlier picture was sent before the key and its hook reached main after
  the key was written: bounded by the hook's latency, up to the gateway's reply wait before it
  passes the event on (`INBOX_REPLY_WAIT_MS`, 1.5 s, `hooks-gateway.ts` `replyFor`);
  (b) the reading before the key failed, an older picture was at the prompt, the new key failed,
  and the user sent that prompt before any reading after the key found the prompt: it lasts as
  long as the run of failed readings after the key (not one poll), and the first good reading
  after the key becomes the start and closes it.
  A start read before the key is compared with the prompt's count and cannot be fooled by (b).

### ADR-009 note for #320

No IPC channel, preload member, check or credential path is added or changed. Main subscribes
to the hook events it already hands its consumers; the renderer reads the `hooks.onEvent` feed
it already has. The paste's new log lines carry counts and fixed words, never the prompt's text.
Review round 2 adds none of these either: `pasteKeyTakenWhy` is a pure function of a why word, and
the one new log part is a fixed sentence.
For the round before stable: a forged UserPromptSubmit for a session (an attacker who can post to
the gateway) could make a paste answer "pasted" or clear a hint early; it cannot type anything.

### Tests

- `tests/unit/main/claude-paste-sent-before-seen.test.ts`: red on 3ce896323 (10 of 14 fail),
  green after the first fix (14 of 14); 25 tests after review round 1, of which 7 are red on the
  first fix's tip and green after, and four mutants (no comparison with the start, no late-start
  case, no sent-prompt case, a hook from before the key taken) and the two filter mutants (another
  session's, an agent's) each turn it red. 37 tests after review round 2: the failed-readings run
  on this computer ([0, -1, -1, -1, 0]) and on a holder's screen ([holder(0), Error, Error, Error,
  holder(0)] and a turn's output under the prompt), with a sentence, with a start also unread, a
  question that comes and goes (this computer and a holder's screen, plain line kept), a rise
  after a blind run (still the placeholder), a wait ending on a reading with no prompt (its own
  words), the key-taken words, and two controls (an old picture read before the key and still
  there, no hook: plain line, this computer and a holder's screen). Eleven mutants, each red under
  its own pin: no blind note; the end taken without "the last reading found the prompt" (red in
  `session-input-clipboard.test.ts` and `claude-paste-holder-screen.test.ts` too); a question up
  counted as blind; an untagged reading not counted; a tagged one not counted; the late start
  taken from the first reading after the key even when the reading before it succeeded; the same
  as "a picture before the key" (`before > 0`); the blind part dropped from the log line or from
  what the paste saw; `pasteKeyTakenWhy` always false or true for no why.
- `tests/unit/renderer/paste-hint-clears-on-send.test.ts`: red on the base `imagePaste.ts`
  (3 of 7 fail), green after (7 of 7).
- Existing paste tests are green. Review round 1 changed ONE of them: the R1-6 test in
  `tests/unit/main/session-input-clipboard.test.ts` (a prompt that cannot be read before the
  key, an earlier picture still there after it) now expects the answer `may-be-sent` instead of
  the bare `no-placeholder`, because nothing tells that picture from the new one (the new line
  asks the user to check for `[Image #N]`). Round 2 changed none.
