## 2026-12-22 -- The post-connect command and the PowerShell of a Windows machine (#865)

- A command stopped with Ctrl+C could leave the app's variable behind in that
  PowerShell: the wrapper removed it afterwards, and that step does not always
  run. The wrappers now have no such variable: the command goes from the
  environment variable straight to Invoke-Expression, inside a child scope that
  also clears the environment variable.
- A Claude Code or Codex tab's script still set its own failure flag before
  the command, so a stopped one left that flag behind. It sets none before now:
  the line that runs after the command sets it, and no flag counts as failed
  (asked for first, as a profile's strict mode refuses to read a variable that
  was never set). Seen in both PowerShells with a stopped, a working, a failing
  and a throwing command, with and without strict mode.
- The plain form keeps a `try`, so an error that stops a statement stops the
  rest of the command as before.
- Seen in Windows PowerShell 5.1 and PowerShell 7 with the old and the new
  texts: the variable, the environment variable, what a command's own variable
  and folder keep, and a statement that fails. The live case on a Windows
  machine was not run here; a wait of it that runs out now prints what the tab
  answered.
- The macOS remote helper e2e entry tries the Rust toolchain and target
  download up to three times.
