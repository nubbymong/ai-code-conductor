## 2026-12-24 -- What the app leaves on the disk stops growing

SWEP43, pull request 1 (2.1.3-beta.43).

- One module removes left files (`src/main/leftover-files.ts`): by the whole
  name, older than an age, in one folder, never through a link. The channel
  ledger's clean-up uses it too.
- At the window's first draw (`src/main/leftover-sweep.ts`): in each account
  home, a file Claude Code left when a write of its settings file did not
  finish; in CONFIG and the channels folder, copies set aside because they could
  not be read, except the copies of a web sign-in's records, which a start still
  reads; the empty `skills` folder of the resources folder. Files of both kinds
  are kept 30 days: after a start, a disk holds the last 30 days of them, the
  web sign-in copies, and up to three copies of the GitHub cache, which has its
  own limit. After a write that failed, Claude Code can leave the only copy of
  the new content in such a file, which is why it is kept as long as a set-aside
  copy.
- A provider's package names what its program leaves in a home
  (`ProviderPackage.homeLeftovers`). Building an account home no longer brings
  those files over from the real home.
- The app and the installer no longer make the `skills` folder.
- Paths that get an adversarial pass before stable: files are removed inside
  the account homes, and what an account home takes from the real home
  changed. No environment variable of a session changed.

Read and left as they are:

- What an assistant keeps for itself (conversations, file history and the
  rest) is never looked at: going back in a conversation needs it. Claude Code
  removes its own old files after `cleanupPeriodDays` (30 days unless set).
- Insights run folders: the Insights page lists every run and compares with the
  run before, so each is still read.
- The browser profile the vision tool uses can hold a sign-in someone expects
  to keep, so it stays.
- The shim log on other machines: nothing writes it since 2.1.3-beta.39. Old
  browser stores of closed tabs: already swept (`webview-manager.ts`).
- Tools' caches in an account home: pip's cache follows the home on Windows.
  `PIP_CACHE_DIR` would move it, but it also outranks a `cache-dir` written in a
  pip config file, so it is not set. Graphics shader caches have no single
  variable.
- `app-meta.json.bak` files: no version of the app writes that name, so they are
  left.

Left for later: an offer to remove old canvases and sizes in Settings (both
screens); the old `tokenomics.json` of before 1.5.36, which grew by one record
a session until then and has no reader, to be removed with the user's word on
the page after an update.
