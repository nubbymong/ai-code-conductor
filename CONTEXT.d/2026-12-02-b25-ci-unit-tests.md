## 2026-12-02 -- The two beta.25 unit-suite failures, fixed in their tests

The 2.1.3-beta.25 aggregate (PR #769) failed the full unit suite on Windows and Linux, in two
files. Neither was a product bug.

- **tests/wp1/claude-characterization.test.ts, C1 (six cases).** aicc_planning#481 phase 2 backs
  `session.ssh` by the session provider's `remoteLaunch.launch` (it was
  `configureRemoteSettings`). C1 registers the real Claude package with a fake session that had
  no remote launch, so registration refused it. The fake now carries the real Claude session's
  `remoteLaunch`, and only that: the rest of the real session (lifecycle, exit keys, sign-in tab)
  acts on the local spawn and kill these cases fake, and the remote launch is read on the SSH
  path only. The registry check is unchanged. The file is host-quarantined: a scratch run proved
  the registration both ways, and CI runs C1 itself.
- **tests/unit/renderer/session-dialog-credentials.test.tsx.** The phase 2 case said a Codex SSH
  config saves no account. aicc_planning#482 phase 4 made such a config run on the Codex account
  picked for it on that machine, and its fix round keeps the account an edit was saved on there.
  The fixture is an edit of a config saved as SSH, so its id is that machine account: the test
  was stale. It now pins that the account is kept, and a new case pins that a Local Codex config
  on this computer's own sign-in (the external account, which no machine signs in), moved to
  SSH, offers and saves no account. Each new assertion fails under a mutant that lets a local
  account through: the dialog's SSH-only check on the saved account, the machine list's external
  filter, or the save line.
