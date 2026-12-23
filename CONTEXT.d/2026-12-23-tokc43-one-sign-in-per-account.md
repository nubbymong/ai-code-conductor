## 2026-12-23 -- The app keeps no second copy of a Claude account's sign-in

TOKC43, pull request 1 (2.1.3-beta.43). The identity folder inside each Claude
account keeps the account's `.claude.json`, written without token fields, and
no `.credentials.json`: Claude Code keeps the sign-in in the account's own
folder, and nothing the app runs read the second file. The first account's
sign-in is still kept in step with this computer's own Claude Code sign-in.

- Writers stopped: the salvage of retired session homes, the first-run capture,
  the layout migration, the exit backup, the rotation backup, the first
  account's sync with this computer's sign-in, and the capture of a /login to
  another account.
- At start, after the folder checks, `removeStoredSignInCopies` removes the
  files earlier versions kept, through `removeProfileIdentityCredentials` (never
  through a link, never the account folder's own file), writes an identity
  `.claude.json` that still holds a token field again without it (off the main
  thread, only where there is one), and logs one line with counts.
- The one-time snapshot (`claude-backup.ts`) leaves `.credentials.json` out and
  writes the identity file without token fields. The start removes the sign-in
  file from a snapshot an earlier version made and from a left-over
  `initial.tmp`, by exact path, then writes an identity file there that still
  holds a token field again without it, as an account's identity copy is
  written (`rewriteWithoutTokenFields`: never through a link, off the main
  thread), and changes nothing else of it.
- A folder a quit left behind goes back, or is cleared, without the identity
  folder's sign-in file.
- `restoreProfileHomeFromCanonical` and `copyCredentialFile` are gone: neither
  had a caller in the app. The write-gate cases drive the write the app runs.
- The rotation follower stays, for the identity copy, and after its reads asks
  only whether the watch ended. The sign-in check keeps the identity copy
  whichever of the two files is newer.
- An older version started again reads what it needs and writes its copy again;
  the next start of a newer one removes it.
