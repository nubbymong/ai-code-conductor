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
  - It stops at fixed bounds on entries and bytes, keeping what it copied.
- When it runs: only after a start on another account than the tab's start before, resuming a
  conversation by id, and only for the first other id a hook event names together with its
  transcript.
  - Local: launch-bindings.ts notes the start. The hook route in index.ts reports the id.
    `pty:kill` forgets a closed tab.
  - Remote (remote-helper/journals.ts, wired in remote-helper/index.ts): the same rule. The copy
    runs on the machine through a new fixed script, `journals`, in both script tables
    (scripts.ts; scripts-windows.ts, loaded on standard input). The provider names its CLI's
    folder in the home folder (`companionHome`, Claude: `.claude`).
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

First CI run (48370164595, on 01c6c3e1a) failed two guards on both Windows runners, and was not
run again:

- host-quarantine-headers.test.ts: carried-journals.test.ts plants junctions and had no HOST
  QUARANTINE header. Its three link cases moved, unchanged, to carried-journals-links.test.ts,
  which has the header. A new case without a link holds the same refusal (a file where the new
  id's folder goes).
- tokenomics-attribution.test.ts: its pin on the transcript route did not allow the carry line.
  The route's contract is unchanged (attribution first, then the bind step, neither gated by
  logging). The pin now names the carry line exactly, after the binder, and its import.

Cases that copy nothing (each logged): a tab restored and switched before its first start (no
launch before it to compare the account with); a machine whose account folder keeps a
`projects` folder of its own instead of the link to the shared one (the new transcript is not in
the shared folder, so the exec answers waiting until its tries run out).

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
