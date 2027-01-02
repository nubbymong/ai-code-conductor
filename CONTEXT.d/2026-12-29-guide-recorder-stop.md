## 2026-12-29 -- the guide recorder asks the app itself before it ends it

- `launch.js stop` checks that the process it ends is the one it started. It now asks the app over the inspector that `start` opened (its pid and program). Without that answer it looks at the recorded pid, as before: up to three looks, and it fails when none of them could tell. Its line says which of the two it went by.
- A pid that nothing has is told by the system, with no program started for it (`processIdentity`).
- While an app is in the task list, the recorder's wait for the end makes no look at the single process.
- Why: on one of GitHub's Windows machines three of those looks in a row, each a PowerShell started for it, gave no answer in 20 s, and "The app is closed and started again" failed. Ten more machines showed no such stop; their first look took up to 14 s. What held them is not known.
- Release notes: none.
