## 2026-12-30 -- a turn that ended before its tab was back after an update is marked too (#936)

- The attention source asks whose session an event is of: its run's assistant, else the one holding its gateway token, else the one the session helper keeps for the tab (`sessions/kept-launches.ts` `keptProviderOf`, answered by `session-helper/manager.ts`).
- So a Codex session kept through an update whose turn ends before its tab takes it over is read by Codex's own rule: its card says Needs you a minute after the app hears of the turn's end. The take-over leaves a mark that is set already, as before.
- A question of a kept session goes from its card when that session ends and its tab never took it over (`letGoAtKeptEnd`, asked by `session-helper/app-wiring.ts` `keptOver`). A tab that runs an assistant by then keeps what that one asked.
- Seen by the update check on GitHub's Windows machine, where the look at the installed Codex took long enough for the event to come first. Unit tests hold both halves: the helper's answer until the take-over, and the wait that is set by it; one describe in `session-helper-take-over.test.ts` runs them as one, from the event its holder queued to the mark.

Lines for the 2.2.0-rc.2 entry:

- What is new (fix): After an app update, a Codex session whose turn ended before its tab was back shows Needs you too. A question of a session that has ended meanwhile no longer stays on its card. (#936)
- app-knowledge, tips, guide and README: none.
