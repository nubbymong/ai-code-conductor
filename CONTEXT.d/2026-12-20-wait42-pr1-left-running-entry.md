## 2026-12-20 -- A remote session left out at the start keeps its left-running entry (2.1.3-beta.42, #825, PR 1 of 8)

**The gap.** The prompt for saved sessions has Don't open, which drops the saved set. For a local tab main kept after a
crash, `closeDeclinedTabs` ends that session. An SSH tab was left alone on the reasoning that "its machine's
left-running entry is the registry's", but no such entry existed: only Leave running makes one. A session the session
helper keeps for the tab ran on at its machine with nothing in the app pointing at it.

**The mend.** `keptOnMachine(tab)` in `src/shared/ssh-persistent.ts` is the one reading of "its machine keeps this tab's
session": an SSH tab with the saved mark (`remoteVia` helper with a device id that matches `REMOTE_DID_RE`, as main's own
reading of the saved file takes it) AND `persistentTab(sshConfig, shellOnly)`, which main routes by and a launch reads.
The mark alone is not enough: a marked tab whose own record says SSH (`detachable` false) ended with the
app, and a Terminal only tab is never kept. `closeDeclinedTabs` now adds, for each declined tab that is kept on its
machine and is not open now, the entry `buildDetachedRemote` makes of it (the store's `add` replaces an entry for the same
session). Any other SSH tab gets none: the registry would record it as a tmux session, and the app knows of none there.
The saved tab holds every field `buildDetachedRemote` reads but the account's address, which stays absent as for any
entry without one. Two guards beside it, both the registry's own rules: an entry `sanitizeRestoredDetachedRemotes` would
drop at the next start is not added, and the registry stays within `DETACHED_REMOTES_MAX`.

**The order in App's Don't open** is now: hydrate the saved registry, close and add (`closeDeclinedTabs`), ping when the
registry holds anything after that (it used to follow the hydrate's count), count the tally, save
(`persistAfterDontOpen`, which writes the registry by `persistDetachedOnlyOrClear` or `buildSessionState`).
`app-lifecycle-wiring.test.ts` pins that order. The ping is the one REACH41 PR 5 takes out; until then it runs as before.
The next start has the entry back from the file, in the section, where a click on its card resumes it
(`detached-remotes-store.test.ts`, `remote-resumable-section.test.tsx`, one case each).

**Not here.** Nothing here ends, starts or attaches a remote session (a local tab's session main kept still ends,
as before). `keptOnMachine` is read today by `closeDeclinedTabs` alone. It is meant for PR 8's window (a tab left out
one by one; Running and Saved from the saved tab) and for main's own read of the saved file, and PR 1 moves neither:
main (`config-accounts.ts`, `session-accounts.ts`) and the renderer (`hostAccountsStore.ts`, `helperSwitch.ts`,
`isHelperTab` in `sessionLaunch.ts`) still hold a reading of the mark of their own, and `RestartControl.tsx` has a
local const of the same name with a different rule. They may move onto `keptOnMachine` later; this PR does not move
them. `buildDetachedRemote` carries no `resumeUuid` or `resumeCwd` yet: the entry type has neither field in this tree,
so the call carries them once REACH41 PR 5 adds them. The section's name is not written on screen by this PR (REACH41
PR 7 renames it). No new setting, channel or product file; the new files are a test and this fragment.

**ADR-009.** No security-sensitive path is touched: renderer and shared code only, no IPC, preload, process argument,
credential or webPreferences. What to try, in the one round before stable: a saved file with many SSH tabs, or tabs
with a device id or an SSH block of the wrong shape (the entry is checked against the registry's own acceptance rule and
bound before it is added).

**Tests.** `session-persistence-crash-restore.test.ts` (the red case first; its neighbours: local, no mark, Connection
SSH, Terminal only, open now, no sessions, replaced not doubled, wrong shapes, the bound, nothing ended),
`tests/unit/shared/ssh-persistent.test.ts` (the rule alone). Mutants run, each red: the mark ignored, the Connection
ignored, the add after the save, the open-now check dropped, the registry's rule or its bound dropped, a replace
turned into a skip, the SSH filter dropped, the ping reading the hydrate's count.
