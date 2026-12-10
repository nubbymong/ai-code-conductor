## 2026-12-09 -- beta.33, the paste e2e reads the toast's words, not the paste module's sentence

An independent Opus recheck of lane PS found one MINOR: the Paste e2e leg (ubuntu-latest) of ci.yml
has been red since 2.1.3-beta.32 (#776, 0ef8e3dde). Premise: the problem is real and was still open
at the lane base (4862cdfa9). tests/e2e/paste-unix.spec.ts, the Linux case without xclip, expected
`PASTE_NOTES['no-clipboard-tool']` (the sentence) inside the text of the toast. Lane L19 (#553)
draws a paste note as a state plus a hint ("Clipboard tool missing", "install xclip / wl-clipboard",
src/renderer/lib/tab-toast-words.ts NOTE_RULES) and keeps the sentence only on the toast's title, so
the sentence is never in the toast's text. Nothing else in the leg was known to be wrong.

- The spec now reads the toast the app drew (title, text, hint, by the toast's own test ids) and
  expects the words from the table the toast uses: `wordsOfNote` and `hintText`, through
  tests/e2e/helpers/paste-toast-words.ts (pasteToastShown for what is expected, readToast for the
  reading). Nothing is copied into the spec, so a new wording cannot leave it behind. Its intent
  is kept: the hint names the missing program (`xclip`), checked on the expected words and on the
  locator the spec finds the toast by, and the sentence is still asserted, now where the app puts
  it, as the toast's title.
- That spec runs only on a dispatch of the paste-e2e job (paste_e2e=readings), so what it expects
  is also run here against the REAL toast: tests/unit/renderer/paste-e2e-toast-words.test.tsx
  renders TabToast for the note, finds it with the spec's locator (role="status" holding "xclip"),
  and checks the spec's two functions against it. It also holds the old expectation (the sentence
  in the toast's text) as a check that must NOT be met, so the pin that went red on CI is shown
  able to fail. Mutants, each red: the expectation as the old sentence, the hint dropped from the
  expectation, the reading taking the whole toast as its text, the reading with no title, the
  reading with no hint; and in the app, the xclip rule removed from NOTE_RULES and the toast's
  title removed.
- Swept: every e2e and live spec for PASTE_NOTES and for the notice sentences beta.32 shortened
  (the paste, Snap, remote machine and launch specs). paste-unix.spec.ts was the only spec expecting
  an old sentence. tests/e2e/tab-toast.spec.ts already expects the new words (written with the
  toast, run on the Snap job), and the Machines page toast in remote-app-machine.spec.ts reads
  only whether the toast went well, so neither was changed.
- PASTE_NOTES is still used in src (tab-toast-words.ts reads it, the paste module and its route
  build the notes from it), so nothing in src was left unused by this change.
- ADR-009: not applicable. Test files only: no IPC, preload, MCP server, PTY argv, credential,
  updater or webPreferences code was touched, and no file of the SSH statusline blast radius.
