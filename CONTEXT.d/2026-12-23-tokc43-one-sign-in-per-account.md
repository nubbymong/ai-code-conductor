## 2026-12-23 -- Each Claude account keeps one sign-in file, not two

TOKC43, pull request 1 (2.1.3-beta.43). The identity folder beside each Claude
account keeps the account's `.claude.json`, now written without token fields,
and no `.credentials.json`: Claude Code keeps the sign-in in the account's own
folder, and nothing the app runs read the second file.

- Writers stopped: the salvage of retired session homes, the first-run capture,
  the layout migration, the exit backup, the rotation backup, the first
  account's sync with this computer's sign-in, and the capture of a /login to
  another account.
- At start, after the folder checks, `removeStoredSignInCopies` removes the
  files earlier versions kept, through `removeProfileIdentityCredentials` (never
  through a link, never the account folder's own file) and logs one line with
  counts.
- `restoreProfileHomeFromCanonical` is gone: it had no caller in the app. The
  rotation follower stays, for the identity copy.
- An older version started again reads what it needs and writes its copy again;
  the next start of a newer one removes it.
- Left as is: `copyCredentialFile` (no caller in the app now; the write-gate
  tests drive it), and an identity `.claude.json` written by an earlier version
  is rewritten at the account's next backup, not at start.
