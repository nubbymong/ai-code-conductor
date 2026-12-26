## 2026-12-26 -- One short setup, PR 2, second pass: the channels and the move at start (2.1.3-beta.45)

The second of two passes. No page of the new setup is built here, so the channels have no caller in the window yet.

What is in it:

- One door for an assistant's first sign-in on this computer (`AccountsService.firstSignIn`): a package with a way of
  its own signs in, in a terminal main owns; for one without, the app makes an account and signs it in as Settings does.
  The answer names the account that signed in, read after the sign-in, or says that it was not checked.
- The setup's channels, in `src/main/ipc/first-setup-handlers.ts`: the installer run, the sign-in, the data folder and
  the two reads (the computer's name, whether a typed folder is there). Each asked channel has a strict schema and
  answers only the app's own window. ADR-024 says how a run is confirmed and what the window may send.
- The data folder the setup shows and a choice of another one (`src/main/first-setup-folder.ts`). A choice is saved as a
  note in the folder there is, and the app starts again. Choosing the folder already in use takes an earlier choice
  back.
- The move at that start (`src/main/first-setup-move.ts`), before anything opens a file: the log is held in memory, both
  saved folders are recorded or neither, a record saved in half is put back first, and a move that is given up says why.
  A start that cannot read the note or the saved folders, cannot put a half saved record back, or finds the recorded folder away or empty
  ends with a short error, with both folders as they are for the next start.
- The session helper's own folder, which the default data folder holds on Windows and macOS, stays where it is.
- Codex's package declares its installer folder and the folders its program makes in an account home for one run.
- One line at start when a saved folder cannot be used, naming the folder used instead.
- Quit stops an installer run and a first sign-in, and so does the exit that installs an update or follows a signal.
- The footer help's heading reads "Claude Code needs one more step" above a notice that says it is installed. The help
  and the user guide say what is done for an install left off PATH on a Mac and on Linux.

ADR-009 note, for the betas' one adversarial pass before stable. What it touches: new channels from the window; a sign-in
in a terminal main owns; a folder of the app's moved at start; two saved folder settings written.

Choices:

- The note of a chosen folder is a file in the default data folder, not a saved setting, so a start with none reads
  nothing more than whether that file is there.
- A drive or a share itself is refused as a chosen folder.
- The app does not start a second time after the move: the move runs before anything has read the folders.

Left for PR 4 (the pages):

- The pages that call the channels.
- Before a folder is chosen, the page's mark (`setupPage` in app-meta.json) must be on disk: the folder is moved only for
  a setup under way.
- Before a sign-in is asked, the assistant must be switched on, as for any sign-in.
- The page shows why a chosen folder was not moved to (`notMoved`).
- To see on a machine before Change is offered: Codex's folder for one run, and that neither program leaves a link
  anywhere else in an account's folder during the first run.

Lines for the beta.45 entry:

- What is new: nothing yet for a person, apart from the two help texts; the setup's own line comes with its pages.
- app-knowledge (with the pages): the app names the folder it uses when a saved one cannot be used; how the setup
  changes the data folder, that the app starts again once to do it, and that a start which cannot read the chosen
  folder says so and closes.
- Tips and README: nothing from this pass.
