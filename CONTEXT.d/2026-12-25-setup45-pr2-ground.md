## 2026-12-25 -- One short setup, PR 2, first pass: the ground (2.1.3-beta.45)

The first of two passes on this branch. It holds the parts of PR 2 that no other open branch holds. Nothing a person
sees changes yet, except that on a Mac or Linux an assistant is found where its own installer puts it.

What is in it:

- The app's name as a constant beside the request name (`src/shared/app-name.ts`), from the build.
- An assistant's install folder is a field of its package (`ProviderPackage.installFolder`). The lookups ask it after
  the login shell, never before it; the full path found there is what runs, for a version check, a session, a headless
  run, a cloud agent, a review and an account's sign-in status.
- The run of an install or update command on the row (`src/main/assistant-run.ts`): one recipe of one assistant, named
  by id and method, in a terminal main owns, with cleaned lines; unfinished text that stands still for two seconds is
  shown. Stop ends the whole tree and is told once the tree is gone or has been ended by force. The end is judged by
  looking for the program again; an update is done when another version answers or the one there is no longer too old.
  A recipe may answer a question its installer asks.
- The first sign-in on this computer, the package's side (`ProviderSetupOperations.firstSignIn`), with Claude Code's own
  way. It is signed in only when the app has an account to show for it.
- The move of the first run's data folder (`src/main/first-run-folder.ts`), in its own file, with nothing else built on
  it yet. Every copy is on the disk and checked before the new folder is recorded. A package declares the folders its
  program makes in an account home for one run (`ProviderPackage.homeThrowaway`; for Codex `tmp/arg0` and
  `tmp/arg0-<system>`): they are not copied, and the old ones are emptied without going through a link.

ADR-009 note, for the betas' one adversarial pass before stable. What it touches: a publisher's install script run by
the app; a sign-in started on this computer; a program found by its path in the home folder; and a folder that holds
sign-ins being copied and then taken away. What an attacker should try first: the move, with a link at or away from a
place the app makes one, a note file that names paths outside the folder, and a record that half succeeds; then the run, with a recipe id or method that is not in the package, and
installer output that tries to draw outside its lines.

Choices:

- The move takes the folder rule, the owner-only step, the record and the relinking from its caller, so that it reads
  nothing of the app's own settings and writes no log while the log is one of the files it moves.
- A link the app did not make, in the data folder, stops the move and nothing is changed. The one exception is what is
  inside a folder a package declares as made for one run.
- Claude Code opens the browser itself in this first sign-in, so the private window the app uses for its own sign-ins is
  not used here yet.

Lines for the beta.45 entry:

- What is new: On a Mac or Linux, Claude Code and Codex are now found where their own installers put them, even when
  your shell's PATH does not include that folder.
- app-knowledge: the sentence about an assistant in `~/.local/bin` is corrected in this pull request.
- tips: none.
- README: none.

Left for the second pass, once beta.45's own branch is open:

- The IPC, preload and window types for the run and the sign-in; `index.ts` (the app's name from the constant, the run
  stopped at quit, a move that is waiting done at start before anything opens a file).
- The caller of the move: only for the default folder with its resources folder inside it (a person who chose two keeps
  two), with PR 1's folder rule, and a record that saves both folders before it answers yes.
- The service side of the first sign-in and its terminal, with the stand-in package test of the one door.
- Codex's package fields: its install folder (the lookup already uses it) and its throwaway folders (the constant is
  beside its realm paths). The caller of the move passes the packages' throwaway folders, and quit calls
  `stopAssistantRun(true)`.
- Two texts that another open pull request of beta.45 also changes, so they are changed after it:
  - `cliHelpLooksText` in `src/renderer/onboarding/PathHintNotice.tsx`, not Windows: "Press Check again. The app asks
    your login shell for claude and, if the shell names none, looks in ~/.local/bin, where Anthropic's installer puts
    it, and runs it from there."
  - `docs/USER_GUIDE.md`, the bullet on `~/.local/bin`, from "When a check finds it there" to "Codex gets the same on
    macOS and Linux.": "On Windows, when a check finds it there and the folder is not on PATH, CCC says so: **Add it to
    PATH for me** adds that one folder to the end of your PATH for your Windows account (nothing else in it changes) and
    checks again; **Not now** leaves PATH as it is and says how to add the folder yourself. On macOS and Linux nothing
    has to be added: when your login shell names no Claude Code, CCC looks in that folder itself and runs the program by
    its full path (a terminal of your own finds it only when the folder is on your PATH). Codex is found the same way
    there."
- The reason text of the older status row in the spawn-site inventory, ADR-024's text, and steps 2.4, 2.5 and 2.6.
- To see on a machine before the page offers Change: Codex's folder for one run (read in Codex's source at
  rust-v0.180.0, not yet seen on a machine), and that neither program leaves a link anywhere else in an account's folder
  during the first run, which would stop the move.
