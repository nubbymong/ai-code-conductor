## 2026-12-09 -- beta.33 lane V5: a switched conversation keeps its workflows resumable (planning #570)

After Switch Account with Carry this conversation, the tab restarts with `--resume <old id>`, and
Claude Code goes on under a new session id. `Workflow resumeFromRunId` looks only in
`<new id>/subagents/workflows/`, so every run started before the switch said there was nothing to
resume. Now, once the switched session names its new id, the old id's companion folder
`subagents/` (with `workflows/<run>/journal.jsonl`) is copied under `<new id>/subagents/`. This
works on this computer and on another machine through the session helper, in a helper tab and in
an SSH Persistent tab.

What changed (base 80e2e0ecc):

- The copy's rules (sessions/carried-journals.ts):
  - It copies, never links, and never replaces a file already there.
  - It follows no link in the source and writes through none in the destination.
  - It copies only that conversation's folder, only inside the projects folder.
  - It refuses an id that is not a session id and a project folder name that is not plain.
  - It writes nothing until `<new id>.jsonl` is there.
  - It stops at fixed bounds on entries and bytes, keeping what it copied. The local walk
    recurses and also has a depth bound; the scripts' walks do not recurse and have none.
  - On another machine each file goes to a temporary name beside it first and gets its own name
    only when whole (a hard link on sh, a move on Windows; neither replaces a file), so an exec
    cut off mid-copy never leaves a short file under the name.
- When it runs: only after a start on another account than the one the tab's conversation last
  ran on, resuming a conversation by id, and only for the first other id a hook event names
  together with its transcript. A Switch back after Claude Code's question was answered with
  Exit is a start on that same account, so it arms nothing. A prompt on the carried id itself
  shows Claude Code stayed on it, which disarms the carry, so a later /clear takes nothing.
  - Local: launch-bindings.ts notes the start. The hook route in index.ts reports the id.
    `pty:kill` forgets a closed tab. These doors are in sessions/local-journal-carries.ts,
    whose carries log to the main log, and whose start (called by index.ts at boot) hears the
    hooks' prompts. A waiting check runs again at most 30 times; a projects folder that was
    refused is not checked again.
  - Remote (remote-helper/journals.ts, wired in remote-helper/index.ts): the same rule. The copy
    runs on the machine through a new fixed script, `journals`, in both script tables
    (scripts.ts; scripts-windows.ts, loaded on standard input). The provider names its CLI's
    folder in the home folder (`companionHome`, Claude: `.claude`). A UserPromptSubmit naming
    the carried id disarms it there too.
- No-ops for upgraders: an old-build layout, a missing companion or `subagents/` folder, and a
  new id that never arrives copy nothing. No adoption or migration code was touched.
- No UI change.

ADR-009 note: this is an account switch plus a file copy across profiles. Betas skip the attack
pass, and one round runs before stable.

- What changed at the boundary:
  - One new fixed remote script, `journals`. Its four values are checked twice: by the app
    before ssh starts (plain name, plain project folder, two session ids), and again by the
    script.
  - A local copy inside the shared projects folder, after a real-path check.
  - In the review round: the script writes to a temporary name it owns (`<name>.aicc-<nonce>`),
    then links or moves it to the name, then removes only that temporary name. The pre-stable
    round looks at this write path and at the local cross-profile copy.
- Not touched: IPC channels, preload, webPreferences, PTY argv, credentials, and the SSH
  statusline blast-radius files.
- The tests that hold it:
  - tests/unit/sessions/carried-journals.test.ts (local, on a temp profile tree; plants no link).
  - tests/unit/sessions/carried-journals-links.test.ts: the local link rules (a destination
    folder that is a link refused, a link in the destination never written through, a link in
    the source never followed). It plants junctions, so it carries the HOST QUARANTINE header
    and runs in CI and on the VM only.
  - tests/unit/main/tokenomics-attribution.test.ts: the carry's place in index.ts's transcript
    route, after the binder and outside its optional call.
  - tests/unit/remote-helper/carried-journals-remote.test.ts: the script texts, the exec, the
    tracker, and a helper tab and an SSH Persistent tab switched through the fake host.
  - tests/unit/remote-helper/journals-real-shell.test.ts: both scripts on a real sh and a real
    powershell.exe, CI only.
  - tests/unit/remote-helper/scripts-windows.test.ts: the pinned hash of the Windows text.
  - tests/unit/main/session-signals-hooks.test.ts (not changed): main subscribes to the hook
    stream in two places only. The prompt subscription is in local-journal-carries.ts's own
    start, as the guard asks of every other consumer.

First CI run (48370164595, on 01c6c3e1a) failed two guards on both Windows runners, and was not
run again:

- host-quarantine-headers.test.ts: carried-journals.test.ts plants junctions and had no HOST
  QUARANTINE header. Its three link cases moved, unchanged, to carried-journals-links.test.ts,
  which has the header. A new case without a link holds the same refusal (a file where the new
  id's folder goes).
- tokenomics-attribution.test.ts: its pin on the transcript route did not allow the carry line.
  The route's contract is unchanged (attribution first, then the bind step, neither gated by
  logging). The pin now names the carry line exactly, after the binder, and its import.

Cases that copy nothing, each logged (the main log on this computer, the helper's log line for a
machine):

- A tab restored and switched before its first start: there is no launch before it to compare
  the account with.
- A machine whose account folder keeps a `projects` folder of its own instead of the link to the
  shared one: the new transcript is not in the shared folder, so the exec answers waiting until
  its tries run out. On this computer the same layout is refused once, as from another projects
  folder.
- A Switch back after Exit, and a session that stayed on the carried id: see above.

The remote-helper e2e legs cannot exercise a switch. No leg starts a tab on one account and then
restarts it on another, and their fake CLI writes no transcript or `subagents/` folder. The
scripts run for real in journals-real-shell.test.ts: its Windows block in the Windows unit shards
(windows_tests), its sh block in the Linux and macOS unit job (a pull request with ci-run).

Live check, once on the Windows VM and once on the Rocky Linux host:

1. Open a helper tab on account A in a project folder. Have Claude Code run a background workflow
   to its end, so that `<projects>/<folder>/<id>/subagents/workflows/<run>/journal.jsonl` exists
   on the machine.
2. Choose Switch Account to account B with Carry this conversation. At Claude Code's question,
   choose Copy to the account and continue.
3. Check the app log for `[journals] <tab>: <old id> -> <new id> on its machine: copied N file(s)`.
4. Check the machine for `<new id>/subagents/workflows/<run>/journal.jsonl` under the same project
   folder (`~/.claude/projects` on Linux, `%USERPROFILE%\.claude\projects` on Windows).
5. In the session, `Workflow resumeFromRunId <run>` resumes the run.
6. Repeat steps 1 to 5 in an SSH Persistent tab.
7. Switch back to account A. The log now says `kept N already there`, and nothing is replaced.
8. Local tab: steps 1, 2 and 5 in a tab on this computer. The main log says
   `[journals] <tab>: <old id> -> <new id>: copied N file(s)`.
9. Switch to B again, answer Exit at Claude Code's question, then Switch back to A and run /clear.
   No `[journals] ... copied` line follows, and the cleared conversation's folder has no
   `subagents/` from the old one.

beta.33 surface lines (for the release sweep, not added here):

- Changelog: "Switch Account with Carry this conversation keeps background workflows resumable:
  their journals go with the conversation to its new session id, on this computer and on a
  machine through the session helper."
- app-knowledge: no known issue says workflows cannot resume after a switch. Add the fix to the
  known issue about a conversation resumed on another account: "After Copy to the account and
  continue, Claude Code goes on under a new session id. The app copies the conversation's
  workflow journals there, so a workflow started before the switch still resumes by its run id,
  in a tab on this computer and in a tab on another machine through the session helper."

No changelog entry (the cut writes it).

Review round (2026-12-10, an independent review of the build, one round):

- MAJOR, the local carry logged nothing. Its doors moved to sessions/local-journal-carries.ts,
  whose carries (makeLocalJournalCarries) log to the main log: the arm, every final answer, and
  the first answer of each kind that keeps the carry armed (a waiting carry is checked at every
  status line, so later waits are not logged). carried-journals.ts imports no logger, so the
  script tables that read its patterns load nothing more.
- MINOR, the carry stayed armed when Claude Code stayed on the carried id. A start arms only on
  another account than the one the conversation last ran on (a switched start's own report of
  the carried id does not count as running there), and a prompt on the carried id disarms it,
  locally (UserPromptSubmit from the session signals module) and on a machine (the helper's hook
  event). Tests: Switch back, then /clear, copies nothing, locally and through the helper.
- MINOR, an exec cut off mid-copy left a short file that a later exec kept. Fixed on both
  script tables with the temporary name (above). The local copy keeps its exclusive copy: libuv
  removes a partial destination on an error, and a quit mid-copy ends the carry with no retry
  that could keep a short file.
- MINOR, the sh half of journals-real-shell.test.ts has not run on a real sh. ci.yml is not this
  lane's file: the remote-helper e2e "real-shell rows" step could run it, or the lane waits for
  the aggregate PR's Linux and macOS test job. The new sh cases (a temporary file an earlier exec
  left; a folder that cannot be made) are in that file too.
- NIT, the local waiting carry had no bound: at most 30 checks (CARRY_CHECKS), and a refused
  projects folder is remembered.
- NIT, the helper's hook wrapper called the carry with no try: wrapped, before the tab's signal.
- NIT, the unused test seam is used by the doors' tests; the depth bound's difference is stated
  in the module comment and the scripts' comments; a folder that could not be made is refused as
  `target-unwritable`, not `target-not-a-folder`.
- NIT, a run still going at the switch: a case copies a journal whose last line is cut short and
  a run folder holding only a state file, as they are.
