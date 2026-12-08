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
  - the session's UserPromptSubmit hook (main agent, after the key) sent a prompt holding an
    image placeholder: the answer is `placeholder` at once; nothing more is typed, also for a
    press with a sentence (it would go on its own, after the picture);
  - at the wait's end, the prompt's pictures fell below the start (a start read late counts
    from its first reading), or a prompt went whose text the hook feed did not carry whole
    (cut at 2048 characters, a stub, or a helper's `cut`): `no-placeholder` with the word
    `may-be-sent`;
  - otherwise as before.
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
- With the hooks switched off, a prompt sent inside one 150 ms poll, whose every reading looks
  the same as a picture that never came, still cannot be told apart: the old words stay there.

### ADR-009 note for #320

No IPC channel, preload member, check or credential path is added or changed. Main subscribes
to the hook events it already hands its consumers; the renderer reads the `hooks.onEvent` feed
it already has. The paste's new log lines carry counts and fixed words, never the prompt's text.
For the round before stable: a forged UserPromptSubmit for a session (an attacker who can post to
the gateway) could make a paste answer "pasted" or clear a hint early; it cannot type anything.

### Tests

- `tests/unit/main/claude-paste-sent-before-seen.test.ts`: red on 3ce896323 (10 of 14 fail),
  green after the fix (14 of 14).
- `tests/unit/renderer/paste-hint-clears-on-send.test.ts`: red on the base `imagePaste.ts`
  (3 of 7 fail), green after (7 of 7).
- Every existing paste test unchanged and green.
