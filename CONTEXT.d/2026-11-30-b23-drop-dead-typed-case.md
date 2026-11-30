## 2026-11-30 -- the screen past Codex's image placeholder loses its dead `typed` case (2.1.3-beta.23)

aicc_planning#462, from the 2.1.3-beta.22 final read.

- **What was dead.** `codexScreenPastPlaceholder` (src/shared/codex-image-screen.ts)
  took a `typed` flag. Its one effect: once the sentence had been written, an
  empty composer with the placeholder gone was read as the screen it is
  (ready and empty) instead of no reading. That case served the C6 path
  rule's take-back, which read its Ctrl+U clear this way. The path route was
  deleted in 2.1.3-beta.22 (aicc_planning#459). The only caller left, the
  clipboard paste (src/main/providers/codex/session-screen.ts,
  pasteClipboardIntoCodexComposer), hands the sentence to the submit
  primitive with `takeBack: false`, and kept a `typed` variable and a wrapped
  `write` only to feed the flag.
- **Why it changed nothing.** With `takeBack: false` the primitive reads the
  screen after its write only to ask three things: is a prompt up, is the
  sentence confirmed, how tall is the composer. An empty composer and no
  reading both answer "no prompt" and "not confirmed". The height could only
  turn `not-drawn` into `too-tall`, and the clipboard rule answers
  `sentence-not-sent` for both. So no outcome, key or log line differs.
- **The change.** The flag and its branch are gone, and so are the caller's
  `typed` variable and wrapped `write` and the doc comment's bullet for it.
  The function's third argument is now the session's models, as the caller
  passes them. An emptied composer is no reading, as any other screen
  without the placeholder at the composer's start is.
- **Tests.** tests/unit/shared/codex-image-screen.test.ts: the cases that
  passed the flag pass nothing in its place. The two cases that pinned the
  take-back reading (an empty composer read as it is once typed, on the
  fixture screen and on the recorded Ctrl+U screen) now pin no reading, with
  the session's models given third. With the flag put back, those models land
  in it and both cases go red ("expected [...] to be null"). The clipboard
  paste's own tests are unchanged and stay green, as the premise says they
  must.
- **WP1.** The change touches Codex text, so the legacy Codex manifest and
  ledger head were regenerated (docs/wp1/legacy-codex-manifest.json,
  tests/wp1/legacy-codex-ledger.json). Path digest and predicate set are
  unchanged.
- **Users.** Nothing a user sees or reads changes, and nothing was left on
  disk, so there is no recovery step and no Feature Guide or tips change.
