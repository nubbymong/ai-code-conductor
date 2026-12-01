## 2026-11-30 -- the screen past Codex's image placeholder loses the `typed` case the path route left (2.1.3-beta.23)

aicc_planning#462, from the 2.1.3-beta.22 final read.

- **What was left.** `codexScreenPastPlaceholder` (src/shared/codex-image-screen.ts)
  took a `typed` flag. Its one effect: once the sentence had been written, an
  empty composer with the placeholder gone was read as the screen it is
  (ready and empty) instead of no reading. That case served the C6 path
  rule's take-back, which read its Ctrl+U clear this way. The path route was
  deleted in 2.1.3-beta.22 (aicc_planning#459). The only caller left, the
  clipboard paste (src/main/providers/codex/session-screen.ts,
  pasteClipboardIntoCodexComposer), hands the sentence to the submit
  primitive with `takeBack: false`, and kept a `typed` variable and a wrapped
  `write` only to feed the flag.
- **What it changed for the clipboard rule.** Nothing on the emptied
  composer the ticket names, and nothing on any recorded screen. With
  `takeBack: false` the primitive reads the screen after its write to ask:
  is a prompt up, is the sentence confirmed, how tall is the composer. On an
  emptied composer, the screen as it is and no reading give the same
  answers, and the rule answers `sentence-not-sent` either way. But on one
  screen no recording shows (the placeholder gone, the composer row the
  prompt glyph alone, the whole sentence on a row under it above the
  footer), the composer reads empty, so the case handed the screen on as it
  is, the primitive's reader joined the empty composer row and the row
  under it, confirmed the sentence and pressed Enter: `sent`, with no
  placeholder at the composer's start. That screen needs the picture gone
  between the placeholder read and the sentence's draw, and Codex drawing
  the sentence wholly under an empty first row. Now it is no reading: no
  Enter, and the rule answers `sentence-not-sent`. That is the rule
  pasteClipboardIntoCodexComposer documents (Enter only once the screen
  shows the placeholder and the whole sentence), so the removal stands. The
  first commit's record ("no outcome, key or log line differs") was wrong
  for that screen; review round 1 found it.
- **The change.** The flag and its branch are gone, and so are the caller's
  `typed` variable and wrapped `write` and the doc comment's bullet for it
  (the bullet that replaces it records the one screen above). The function's
  third argument is now the session's models, as the caller passes them. An
  emptied composer is no reading, as any other screen without the
  placeholder at the composer's start is.
- **Tests.** tests/unit/shared/codex-image-screen.test.ts: the cases that
  passed the flag pass nothing in its place. The two cases that pinned the
  take-back reading (an empty composer read as it is once typed, on the
  fixture screen and on the recorded Ctrl+U screen) now pin no reading, with
  the session's models given third, and a new case pins no reading on the
  screen above. With the flag put back in its old third position, those
  models land in it and all three go red ("expected [...] to be null").
  tests/unit/main/codex-clipboard-paste.test.ts: a simulator option draws
  that screen once the sentence draws, and a new case expects
  `sentence-not-sent`, the key and the sentence only, and no turn. With the
  beta source restored it answers `sent`, writes Enter and sends a turn
  without the picture; so it does with the flag put back fourth, after the
  models, where the reader cases cannot see it.
- **WP1.** The change touches Codex text, so the legacy Codex manifest and
  ledger head were regenerated (docs/wp1/legacy-codex-manifest.json,
  tests/wp1/legacy-codex-ledger.json), the second time with every file
  staged so the manifest's file counts match the tree. The ledger rows of
  the four touched files note this change. Path digest and predicate set are
  unchanged.
- **Users.** On the emptied composer and every recorded screen, nothing a
  user sees changes. On the one screen above, they get the
  `sentence-not-sent` hint instead of a sentence sent without the picture.
  No Feature Guide entry or tip describes that screen, and nothing was left
  on disk, so there is no recovery step and no Feature Guide or tips change.
