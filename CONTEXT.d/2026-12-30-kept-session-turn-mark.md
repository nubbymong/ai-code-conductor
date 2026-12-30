## 2026-12-30 -- a turn that ended before its tab was back after an update is marked too (#936)

- The attention source asks whose session an event is of: its run's assistant, else the one holding its gateway token, else the one the session helper keeps for the tab (`sessions/kept-launches.ts` `keptProviderOf`, answered by `session-helper/manager.ts`).
- So a Codex session kept through an update whose turn ends before its tab takes it over is read by Codex's own rule: its card says Needs you a minute after the turn. The take-over leaves a mark that is set already, as before.
- Seen by the update check on GitHub's Windows machine, where the look at the installed Codex took long enough for the event to come first. Unit tests hold both halves: the helper's answer until the take-over, and the wait that is set by it.

Lines for the 2.2.0-rc.2 entry:

- What is new (fix): After an app update, a Codex session whose turn ended before its tab was back shows Needs you too. (#936)
- app-knowledge, tips, guide and README: none.
