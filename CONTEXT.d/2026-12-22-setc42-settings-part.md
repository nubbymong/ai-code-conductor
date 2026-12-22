## 2026-12-22 -- A settings part on the session contract, Claude Code on it (#846, first part)

- One part, `ProviderPackage.settings` (file, account folder, whole, compose), the
  same object on the remote launch's accounts (ADR-068). `account-settings.ts`
  is now the only reader and writer of an account's settings copy (path checks in
  `path-checks.ts`); the remote launch's `settingsCopy`, the sanitiser operation,
  its registry wrapper and the uncalled resync entry point are gone.
- The checklist is 20 items: `settings`, level Full. Codex names the gap
  `userSettings` at all three places.
- A user sees one difference: on macOS and Linux the copy of Claude Code's
  settings in an added account is 0600 (the folder was 0700 already). A POSIX
  test holds it. Every guard, refusal word and record is as before, bar one path
  no start reaches (the providers are composed before anything else): with no
  registered package the record says no settings copy was written, and a copy
  from an earlier start is left in place, not removed, since the file's name
  comes from the part.
- Held before the move by `tests/wp1/managed-launch.test.ts` ("the profile
  settings copy on disk"): the sanitised copy and the untouched source; over 128
  KB; not JSON and not an object, with the stale copy removed; source deleted;
  nothing to copy; not evaluated; a hard link broken; a redirected config folder
  (write and removal); a linked copy (write, and now removal); unreadable by
  errno; one file both ways. It now names each refusal in whole.
- ADR-009 note. Touches what may reach an account's folder, here and on a machine
  (account isolation). What to try: a part whose `file` or `accountFolder` is not
  a plain name (the registry refuses it); a redirected or linked config folder or
  copy; a user's file that is the account's; a file over the bound or unreadable;
  a part whose compose throws or returns a key value in its words; a start on a
  machine whose read path is made from `links.home` and the part's file. No
  adversarial pass in a beta.
- Lines (git diff --numstat on src/, less changelog.ts and app-knowledge.ts):
  398 in, 419 out, 21 down. The plan asked for 80 down: the two moved files keep
  their reasons as comments (the checks move whole), the part's contract is
  documented where a third assistant reads it, and the feature map needed a node
  and a layer. Tests: 411 in, 52 out.
- Left for the later parts of the lane: the TOML statement reader; Codex's part,
  its merge (`whole` false in `bringAccountSettings`, the account's own file read
  and left when the user's is refused) and `LaunchPreparation.userHome`; the
  Accounts page's line for a file that could not be read; Codex on a machine.
  When Codex gets the part here, the stale-gap rule of the conformance test will
  call its machine gap closed (both its members then exist): a same-member row
  covers the time until it is closed.
