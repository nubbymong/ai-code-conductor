## 2026-12-29 -- Full program paths for the resume lists, project settings read on another machine

- The GitHub panel reads a working tree with the review reader's switches.
  Where a git filter of the project cannot be left empty, the panel does not
  list the changed files and says so.
  It does not look inside a submodule; a project that has one and no change of
  its own reads "clean, submodules not read".
- On macOS and Linux the Codex resume list starts node, and the app's own
  Claude Code runs start claude, by full path. The Claude resume list starts
  Claude Code by full path.
- On another machine, a tab that names an account reads the project's settings
  there before it starts: the two files of the session folder, and on macOS and
  Linux the repository root's local file. These reads are their own kinds: a
  link is followed, no owner is asked, up to 2 MiB, and they feed no hook. A tab
  that attaches to a running session is never refused. On Windows a session
  folder on a network share is not read, which is one line of the app log. A tab on the machine's own
  sign-in whose session folder is the home folder reads none of them.

### Lines for the 2.2.0-rc.1 entry

On another machine too, a Claude Code session on one of your accounts does not
start when the project sets its own address or key. The tab names the setting to
remove.

In the GitHub panel, Local Git reads "clean, submodules not read" for a project
with submodules and no change of its own. It also says when it cannot list the
changed files.
