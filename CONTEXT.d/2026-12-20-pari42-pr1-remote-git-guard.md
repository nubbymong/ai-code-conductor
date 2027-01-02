## 2026-12-20 -- a session on another machine is read nowhere on this computer (PARI42 pull request 1, 2.1.3-beta.42, #828, #829)

**What was wrong.** The GitHub panel ran git in a session's working folder on THIS computer, and opened the newest
conversation of that folder here, for a session that runs on another machine. A folder of the same name here gave a
wrong branch, pull request and set of changes; no folder gave the branch name `main` (`readCurrentBranch` falls back to it).
The repository detection and the Local Git read took only a folder from the window, so main could not tell whose it was.
A session enabled here and then started on a machine also kept its sync timer.

**What changed.**
- `runsElsewhere(sessionId, sessions, startedOnAMachine)` (`src/main/github/session/runs-elsewhere.ts`) is the one
  question, answered from main's OWN records and never from the window's word: the helper's record of the tab (started
  through the helper, also once the start failed: `isRemoteHelperTab`, handed in as `RegisterDeps.isRemoteTab`), else the
  saved session's type. A session neither knows runs here, so a fresh local session that is not saved yet still finds its
  repository. A tab just opened on a machine is in the same gap for about a second (its session file is written after a
  debounce, and the helper's record is set only once its terminal has started it), so the window holds the questions back for
  a tab whose own type says it runs on a machine (`useRunsOnAMachine`, read by the banner, the repository field of the
  session's GitHub settings and `useLocalGitRead`): it asks nothing and draws Not read from its first draw. That only holds a
  question back; main's guard does not take the window's word.
- Doors that ask it first and answer `notRead` (a `notRead: true` member of the channel's own answer shape), reading
  nothing: `GITHUB_REPO_DETECT`, `GITHUB_LOCALGIT_GET`, `GITHUB_SESSION_CONFIG_UPDATE` (the repository a user typed in stays
  saved, and is not synced), `GITHUB_SYNC_NOW`, `GITHUB_SYNC_FOCUSED_NOW`, `GITHUB_SESSION_CONTEXT_GET`, and the four
  buttons that act with the focused session's token (re-run, merge, ready, reply). The registration at the start of the
  app skips such a session. The helper's record is asked first at every question. A door that has loaded the saved sessions asks with
  its own list; the Local Git read and the repository detection do not, and a session's saved type is read from disk once
  and remembered (at most 512; one that is not saved yet is looked up again at its next question), so a 15 second poll does
  not parse the saved file each time. A refusal that a button draws says the approved words, `Not read`, and not a code.
- `GITHUB_REPO_DETECT` and `GITHUB_LOCALGIT_GET` take the session's id beside the folder (`preload`, `electron.d.ts`); a call
  without one is refused with the channel's refused answer. Both callers pass it: `AutoDetectBanner` and the repository
  field of the session's GitHub settings (`SessionGitHubConfig`).
- Asking is the guard: a session that runs elsewhere is dropped from the orchestrator and from the handlers' own maps at
  once. The orchestrator also asks its host at the start of each sync (`isElsewhere`, the helper's record in memory), so a
  session registered while it ran here and started on a machine afterwards loses its tick: no branch read, no fetch, no
  emit, no timer left. The orchestrator's branch reader answers none for such a session.
- The panel: one read of the session's local git (`useLocalGitRead`), which the header and the Local Git section both draw
  from. For a session main did not read, the header says Not read in place of the branch, the section says Not read, and
  nothing is asked again (the next ask is armed only when the last one said to go on). The panel's data is kept by
  repository, not by session, so the Pull request, Checks, Reviews and Issues sections would draw whatever another session of
  this computer synced for the same repository, and the header its sync state; and Session Context asks main for the session's
  context when it is drawn and every 20 seconds after, each ask loading the saved sessions. For a session that is not read the
  panel mounts none of those five sections (Session Context, Pull request, Checks, Reviews and Issues), draws Not read in their
  place (`NotReadSection`, which the Local Git section uses too) and shows the sync state as idle. Notifications stays: it is the
  account's, not a session's, so the header and every section but Notifications say Not read. A session main answered notRead
  for asks Session Context once, at its first draw, before the answer; a fresh tab on a machine asks it nothing.
- Deleted: `src/main/github/session/ssh-repo-detector.ts` with its test (nothing imported it); the removed baseline test is
  mapped in the ledger (`claudeTestChanges`).

**Left for later.** Reading a session's git ON the machine where it runs, and the panel's own redesign, are other work: what
they read goes behind `runsElsewhere` and `useLocalGitRead`. The list of every place that asks whether a session is remote
(PARI42 pull request 3) takes the two places this adds (`sessionType === 'ssh'` in `runs-elsewhere.ts`, in main, and the same question in the window's
`useRunsOnAMachine`, which only holds a question back) and the doors' calls of `runsElsewhere`. Two numbers this lane could not
make exact: how many places in the app ask the question (that is the list's), and how many sessions on a machine carry a
saved GitHub repository (no record reads it).

**Proof.** 65 cases in `tests/unit/main/github-remote-guard.test.ts` (ten doors, two ways a session is known to run on a machine, with a control for a local session in every door, a session not saved yet included), 5 in `tests/unit/github/sync-orchestrator-elsewhere.test.ts` (fake clock), 8 in `tests/unit/renderer/github-detect-session-id.test.tsx`, 26 in `tests/unit/renderer/github-panel-not-read.test.tsx`. The cases that show the fault were written red first (commits "red first" and "RED"); the controls (a session that runs here, drawn and polled as before) passed before the change and after it. Each of these mutants turns a case red: the helper record ignored; the saved type ignored; the start-of-app skip removed; the branch reader's guard removed; the tick guard removed; one button's guard removed; the poll armed after notRead; the banner or the settings field not passing the id; the header ignoring notRead. The four buttons' guard was written with the doors and covered by cases in a later commit (shown red by its mutant), not red first. The guards added in the review rounds (the window's hook for a tab on a machine, the remembered saved type, the refused words, the sections that are not mounted) are held by cases that were red on the tip before each fix; their mutants were not run, so they are not in the list above.

**ADR-009 note.** Touches IPC handlers (`src/main/ipc/github-handlers.ts`: what they answer for a session on another machine;
they only lose reach), the preload bridge (two channels take one more argument) and the orchestrator's tick. No secret, no
credential, no process start is added. What an attacker should try: a window that names a local session's id with a machine's
folder, and the reverse (a machine's session with a folder that exists here: main reads neither); an id that is empty, not a
string, or unknown; a focus change while a door runs (`SYNC_FOCUSED_NOW` takes the focused id once, and guards and reads that
one id); a tab started on a machine between a door's guard and its read; a session record that cannot be read (the door raises,
nothing is read); a session restored from disk and not started yet (only the saved file knows it runs on a machine); and the four
buttons pressed for a session on a machine. Not covered: a window naming a LOCAL session with another local folder (as before,
the trusted window may ask about any folder here).

**Surface sweep.** `src/renderer/changelog.ts` and `CHANGELOG.md`: one line. `src/shared/app-knowledge.ts`: one sentence in the
GitHub panel's paragraph (the header and every section but Notifications say Not read); no known-issue entry, because nothing here ships with a live workaround. `src/renderer/tips-library.ts`,
the guided tour, the Feature Guide cards and `README.md`: nothing they say is made untrue. The feature map needs nothing (the new
elements are not sites: no title, role or handler).
