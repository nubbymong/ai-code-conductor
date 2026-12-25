## 2026-12-25 -- beta.45, one short setup, PR 1: the folders

**What changed**

- A typed or saved data or resources folder has one rule (`data-paths.ts`,
  `folderUnusable`): a full path by each system's own rules. A save that does not
  happen leaves no new folder behind; a folder that was there stays with its files.
- A saved folder that is not a full path (an earlier Windows installer could save
  one) is read where it leads when the app's own data is there, and saved as a
  full path. When nothing of the app's is there it is not used and not
  overwritten, the default folder is taken, and `savedFoldersNotUsed()` says so.
- The Windows installer asks for no data or resources folder: its two folder
  pages and the art only they used are gone. Nothing else in `installer.nsh`
  changed beyond that and the rule below; no name in it changed.
- csh and tcsh get their own shell file and line. While Run it for me asks, the
  line it will type is the one line of that command on screen. The restart
  sentence names the tool ("Codex is installed. Quit the app and open it again to
  use it."), and it also shows when Windows does not announce a PATH change.
- The footer's CLI help offers no install command and no "Already installed?"
  box while a notice there says Claude Code is installed, and that notice stays
  while a check runs (a note does not). The Settings row drops the line of an
  earlier Check again once the folder has been added.
- Stricter checks on the folder that is added to PATH and on the fixed install
  address.
- The CI install check: a fresh install saves no folder, every update keeps both
  saved values and their folders, and the installed app is started on two saved
  folders that are not full paths.

**Decisions**

- The folder is made and then saved (what the call made is removed again, only
  while empty, when the save fails). Saving first would record a folder that may
  then not be made, and setup would count as done.
- The second, elevated installer and an app-started update open on the program
  folder page. Its Back cannot be hidden from this script, so the Welcome page is
  skipped once only: Back shows it instead of leaving nowhere.
- After a PATH change Windows did not announce, Settings and the footer keep the
  sentence and run no new check. The first-run setup window and the Set up Codex
  page still check at once and carry on; the later pull requests of beta.45
  replace both.
- Until the later pull requests of beta.45, a new Windows install chooses its
  folders in the app's existing first-run step, as macOS and Linux do.

**Left for later**

- PR 2: the line at start that says which folder is used when a saved one is not.
  Until then nothing new is on screen for that case.
- The CI update entries do not yet start from the beta.44 installer: its sum is
  added when it is published.

**ADR-009 note**

Touches the installer script, the reading and saving of the two folder values,
the PATH append, the install line and the CI install check. An attacker should
try: a folder rule that refuses what a person uses today (a share, a drive root,
a trailing slash) or takes what it should not; a save that removes a folder it
did not make; a saved value of an earlier installer that is no longer read; the
second installer's pages and Back; an update that loses the two folders; and the
stricter checks on the folder that is added to PATH and on the fixed install
address.

### Lines for the beta.45 entry

What is new:

- Setup on Windows no longer asks for the data and resources folders. A new
  install chooses them when the app first opens; an install that has them keeps
  them.
- A folder that is not a full path is refused, and a save that did not happen
  leaves no new folder behind.
- A saved folder that is not a full path is read where your data is, and saved as
  a full path.
- With csh or tcsh, the line that adds a folder to PATH goes to `~/.tcshrc` or
  `~/.cshrc`.
- Run it for me shows one line, the one it will type.
- When Windows does not announce a PATH change, the app says to quit it and open
  it again.
- While the app says Claude Code is installed but not yet usable, the footer's
  CLI help no longer offers to install it again or asks whether it is already
  installed, also while it is checking.
- Stricter checks on the folder that is added to PATH and on the fixed install
  address.

app-knowledge: changed in this lane (the installer's pages, the folder rules, when
a restart is advised). README: changed in this lane (step 2 of getting started).
USER_GUIDE: changed in this lane. Tips: none needed.
