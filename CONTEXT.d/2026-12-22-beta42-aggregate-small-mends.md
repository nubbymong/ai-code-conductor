## 2026-12-22 -- Small mends on the beta.42 line after the checks of its last merges

- The privacy note now says that your own Codex `config.toml` and `AGENTS.md`
  are read and copied to the accounts you add, what stays out, the switch, and
  what differs on a machine you added: there the two `config.toml` files are
  read into this computer's memory, combined and written back there.
- A tool's two timeouts in seconds compare as one value whether written whole or
  as decimals, so they still follow your file after Codex writes a tool again.
- A CLI tab's PowerShell script on a Windows machine sets no flag of the app's
  before the After connecting command, so a stopped one leaves none.
- The guide and the changelog say that a Default session on an added account
  follows your own sandbox and approval choice.
- With your instructions gone and the account's file unreadable, the account
  says they could not be checked, not that they were not removed.
- Left: two gaps of the real-Codex tests of a long paste, for the change that
  rewrites those cases.
- README, tips and the guided tour need nothing: no new page, panel or control.
