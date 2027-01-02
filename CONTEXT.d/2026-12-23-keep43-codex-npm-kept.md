## 2026-12-23 -- Codex keeps through an app update when npm installed it (#876), and the resume list shows your own conversations (#878)

**#878.** Codex writes a rollout for every thread, its sub-agents and its own
among them, so the app's resume list could hold almost only those. The list, the
claim of a new conversation and a hook that names a transcript now take only one
the user started (`source` a word, or `{ custom }`, which Codex's own list takes
too; `thread_source` absent or `user`). One function says so, in the list's
library; the app reads by it. A sub-agent's transcript named by hooks is read
once a launch.
The list is ordered by the time of each conversation's last record, read from a
bounded tail, not by the file's time. There is one walk now; the synchronous
one, which only tests used, is gone. Cost: with 1,000 records the list takes
a quarter to a third of a second where the old walk, which stopped at 20, took
about 20 ms. Unchanged: the list looks at the last 30 day folders, by
the day a conversation was made.

**#876, first pull request of the plan.** An npm or pnpm codex.cmd is started as
node with the package's entry (ADR-030, "Codex from npm kept through an app
update"), so the session's tools go through its holder and an update keeps it.
What stays on the cmd.exe line: any other batch launcher.

Decisions on the way:

- The cmd.exe line and its network folder refusal are one rule, in the resume
  list's library, which the app's own launch reads too. Runs that are not tabs
  keep their own line, for constant arguments.
- The launcher is known by its exact text and the package beside it, not by its
  place alone: a launcher someone changed (a variable added, another program) is
  still run as written.
- pnpm's launcher sets NODE_PATH for Codex, so the app sets it the same way.
  Yarn's and older npm's also take .JS out of PATHEXT when node came from PATH;
  that is not copied, so Codex sees the environment it would as codex.exe.
- The launch builder is synchronous, so the three reads of the install are made
  there (listed in the sync file call ratchet).

Left for a later change: the automatic test of a whole update (another lane's),
which can use an npm install's session; runs that are not tabs.
