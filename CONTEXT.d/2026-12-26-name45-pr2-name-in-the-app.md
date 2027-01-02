## 2026-12-26 -- the new name everywhere a person or an assistant reads it (NAME45 PR 2)

The rest of the name: main's messages, the descriptions of the app's tools, the help folder and its
skills, the canvas skills, the Ask Conductor welcome, Sentinel, the window, the pickers' scripts, the
launcher and release scripts, and the documents. A sentence that needs no name lost it ("the app").
The name comes from APP_NAME (src/shared/app-name.ts).

tests/unit/architecture/one-name.test.ts reads every tracked file of the program, the installer, the
helper, the scripts and the documents and fails on a former name or the former short form. It was red
with 342 finds before the changes. What keeps a former name stands on its list with a reason: two
rules for program files, folders and registry keys, one for a header name the hooks send, and places
in 34 files (former names said as former names, markers earlier releases wrote, names earlier
installs are recognised by). The list only shrinks. The mac permission messages and the training step named in the first pull request's fragment
needed nothing: the file name is already taken from MAC_FILE_NAME and the tour is gone.

The older letters, CCC as a word of their own, are gone too from the user guide, four other documents,
the canvas skill and what scripts/session-guard.mjs prints; the sentences say the app or need no
subject. The same test reads the documents and those two code files for them, not code comments. The
CCC_ variables, the ccc command and the ccc- file and folder names are as they were.

Markers that stay letter by letter, so an older session, a settings file already written and a held
terminal are still found: the CLAUDE.md head line, the two Codex settings markers, the staged skill
folder's mark, the tool server's and tools' names, the AICC_ and CCC_ variables. Nothing that reads a
text of an earlier release needed a second spelling. One stored text did: an open Sentinel finding
that the installed Codex is too old kept its old title; it is now raised afresh with the words in
hand, as a machine's finding already is.

Also here: the canvas plugin is version 1.5.2 (its texts changed); the status line script's head has
no name (the remote parity scan reads that script's template); the inactive account's refusal names
the menu item as written, Switch account; the services row for the app reads App.

Preview: every remote session goes through the session helper, so remote sessions, the Machines page
and the helper as a whole are no preview. The word stays on Codex on another machine, containers, the
setup token and a code review on another machine; tests/unit/architecture/preview-word.test.ts holds
it. The decision record of the helper keeps the old sentences as built; the test that compares them
with the code drops the three words.

What is new is covered by the first pull request's line about the name.
The guide (app-knowledge), the tips and the user guide are changed here. The README is the guide
work's (GUIDE45 PR 11).

Left for other pull requests, and which test lists what:
- tests/unit/architecture/one-name.test.ts lists src/renderer/onboarding/WhatsNewV2Step.tsx and
  src/renderer/components/LogsWipeModal.tsx (the update flow replaces them, SET45 PR 5) and README.md
  (the guide work's).
- tests/unit/architecture/preview-word.test.ts lists WhatsNewV2Step.tsx and
  src/renderer/onboarding/CodexReconfirmPage.tsx, which still call remote sessions a preview (SET45 PR 5).
- The README still calls remote sessions a preview in several lines, and no test holds those yet: the
  preview test does not read it.
Both tests fail on an entry that no longer matches, so whichever merges second removes it.

Also with this merge: Restart in Services keeps the picture of each session's screen and starts its
watcher afresh.

Review note (ADR-009): touches the text of the Conductor MCP server's tool descriptions and
refusals, one recovery sentence of that server, the app's account refusals, and deployed scripts'
messages and comments. No channel, argument, path, check or permission changed. The lane's one change
of behaviour is Sentinel's: an open version finding is dropped and raised again when its title differs.
To try against it: a muted or dismissed finding must stay as it is, and a finding of another subject
must not be dropped.
