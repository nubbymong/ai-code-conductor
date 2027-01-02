## 2026-12-24 -- macp43: one set of words for a pasted picture, here and on another machine

- The last stage of the picture route (public issues 813 and 814). One table in
  src/shared/picture-words.ts holds a row for every reason a picture was not
  pasted: the state, the words of action, the hover's sentence, and the sentence
  of a tab on another machine where it differs. Where a tab runs is a field of
  the row, never a system's name.
- The words a user reads did not change. tests/unit/renderer/picture-words-today
  was written and run on the code before the move and passes on the code after.
- New closed reason codes: too-large-to-send, not-connected, old-holder. The
  notice is taken away by its key when the prompt is sent, not by its text.
- The sentence rules of the toast that only the picture answers reached are gone.
  The other rules stay: a terminal that is not running, Snap with no desktop,
  nothing to paste, a start's notes and Plan mode not on.
- RemoteMachineView.lastCheck gains one closed field, reach (how far a failed
  Check got). The machine's record keeps it, read strictly. No new channel. The
  Needs check line of the Machines bar then names the setting and its place
  with the same function a tab's note uses.
  It names none where the machine is now listed out for another reason, and that
  one line wraps, so the place is read with no hover.
- A kept tab whose accounts read is refused says the next step once.
- CI: the Linux legs of the remote helper job run
  picture-bin-real-shell.test.ts in the step that runs the other login shell
  rows, since they install fish.
- Left for after the stable release, when no old holder can be alive: the line
  for a holder of an older app (pngOnly and its own note for a session that did
  not show the picture), the wayland member the helper still reads, and the
  shell marks in standin.json.
