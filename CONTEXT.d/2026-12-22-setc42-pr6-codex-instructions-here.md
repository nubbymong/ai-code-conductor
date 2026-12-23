## 2026-12-22 -- Your own Codex instructions reach every added account on this computer (#866, last part of this lane)

- The settings part (ADR-068) has a sixth member, `instructions`: Codex names
  `AGENTS.md` and, read before it in the user's folder, `AGENTS.override.md`
  (codex-rs/codex-home instructions at 0.153.4 and 0.179.0: the first that is a
  file with text). Claude Code says null; its CLAUDE.md stays with the home
  build, whose ownership rule is the opposite. A machine's shared list is built
  from the same name.
- The one function brings the file before EVERY Codex run on an added account of
  this computer, whatever that account has run before: on the user's own sign-in
  all of these runs have always read the user's file, and an added account is to
  behave as the own one does. The settings still go before a session or a
  background run only.
- What each run reads on an added account:
  - a session and a Cloud Agent: the account's config.toml (with the user's keys
    brought), the account folder's AGENTS.md (the user's, or the account's own)
    and the project's;
  - a code review: no config.toml and no rules files; the account folder's
    AGENTS.md and the project's;
  - Sentinel's analysis and an Insights report: no config.toml, no rules files
    and no project's AGENTS.md; the account folder's AGENTS.md, for which Codex
    has no switch. The real-Codex block asks it with the keys those runs pass.
- The copy follows the rule a Windows machine's account has: a record of its hash
  beside it, nothing over a file the account made its own, the copy gone when the
  user's is. A copy made by hand that says the same follows from then on. A new
  copy whose record cannot be written is taken out again. A copy that cannot be
  taken out is said as that. A name before `AGENTS.md` that cannot be read is
  passed by, as Codex passes it by. A file over 128 KB, unreadable or not
  writable is one line on the account and in the log, never its text.
- Left: a line of the user's own instructions can spoil the one JSON object an
  analysis and a report ask for, on an added account as on the own sign-in. The
  mend is `codex exec --output-schema <FILE>`, which the minimum version has
  (codex-rs/exec/src/cli.rs, lines 48-49 at rust-v0.153.4; 89-90 at
  rust-v0.179.0). Not built here.
- Left: on a machine the account takes `AGENTS.md` only, not the override.
- Lines, this branch against the integration branch: product code +250/-31
  (without the changelog and guide) and tests +802/-9, against about 90 and 200
  planned: the refusals in their own words, the last look before a change, the
  record's and the removal's failures, the guards and their tests.
- ADR-009 note. Touches the start of a session, an agent, a review and an
  analysis, and writes into an account folder that holds its sign-in (the
  instructions file and its record only; the sign-in file is never opened). No
  IPC or preload change. What to try: a link or redirected folder at the file or
  its record; a write or a removal over a file changed meanwhile; the user's own
  file written where the folders are one; a copy that stays after the user
  removed the file; text of the file in a log or a line. No adversarial pass in a
  beta.
