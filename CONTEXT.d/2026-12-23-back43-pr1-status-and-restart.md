## 2026-12-23 -- Back after an update, part 1: each card's status, and tabs of other machines (#877)

- A status line posts to the app and writes its status file only when the post
  fails, so a session an update kept had no file to fill its card from, and the
  walk that lets a session go deleted the file anyway. The app now holds the
  last status of each local tab whose status comes from a status line, as a
  fact of the tab in the session directory.
  Letting go of a session the update keeps writes it into that session's status
  file; the take-over reads the file once and sends it to the window alone.
  Nothing is filed from it, no usage window past its reset is shown, and the
  name and transcript path are left out. A status the CLI writes while the app
  is away replaces it. A session that is not kept starts with an empty card.
- The first update to a build with this still shows empty cards for kept Claude
  Code tabs on this computer: the running app is the one that lets go of the
  sessions, and it deletes the files and writes nothing. The update after that
  one is the first to show it.
- Where a tab's status comes from after an update: Claude Code on this
  computer, the file above; Claude Code and Codex on another machine, the
  session helper's holder keeps the newest and sends it at the attach, so the
  tab only has to start; Codex on this computer, its own record, read at the
  take-over as before.
- A tab the app restarts now starts whether it is shown or not (after its
  machine's helper was updated, a lost terminal, and so on). One whose start
  would ask the user something still waits for its click.
- A tab that waits for its machine's helper update is not counted as back: main
  says it waits (`waits` on its flow state), and it is marked as a start that
  started nothing only if the update fails. Its own 10 s in the restore run do
  not count and it holds none of the three places. The update is no answer of
  the machine: its other tabs are begun meanwhile, and one never reached still
  reads No answer. The cover's 30 s are unchanged.
- Left for the next part of this lane: a session kept on this computer is still
  taken over at its old size and drawn at its own at the first look, and the
  cover still counts a tab back at its first output.
- Not changed: a partner terminal the app restarts still waits until its tab is
  shown. A session kept by a start after a run that did not quit shows only
  what its CLI wrote while the app was away.
- ADR-009: this part changes what the end of a run lets go of (the status file
  of a session an update keeps) and adds one flag to the flow state the preload
  types. The adversarial pass over the release candidate takes it. Not proven
  here: a real update, or a real other machine.
