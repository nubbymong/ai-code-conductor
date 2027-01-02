## 2027-01-01 -- A test app's close ends the Hyper-V read its helper left (#981)

- `tests/e2e/helpers/tools-leftover.ts`: on Windows, when the app's output is still held after its end, the close ends the PowerShell the session helper's `tools` mode had started to count Hyper-V's machines. It is known by the helper's own command and by its starter being gone, taken from the process list the close already reads, and the run's log says that it outlived the app and that it was ended.
- `tests/e2e/helpers/electron-app.ts`: that end and the vision browser's share one deadline, what the process list left of its 7 seconds.
- Why: on GitHub's Windows runners the command runs for about 20 to over 39 seconds, and the test runner waits at most 30 for an app's output. The pages job of two runs was red for it with all its tests passed.
- Still open: the command itself and its end with the helper (#980).
