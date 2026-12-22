## 2026-12-22 -- Your own Codex instructions reach every added account on this computer (#866, last part of this lane)

- The settings part (ADR-068) has a sixth member, `instructions`: Codex names
  `AGENTS.md` and, read before it in the user's folder, `AGENTS.override.md`
  (codex-rs/codex-home instructions at 0.153.4 and 0.179.0: the first that is a
  file with text). Claude Code says null; its CLAUDE.md stays with the home
  build, whose ownership rule is the opposite. A machine's shared list is built
  from the same name.
- At a session or agent start on an added account the user's file is copied into
  the account by the rule a Windows machine's account has: a record of its hash
  beside it, nothing over a file the account made its own, the copy gone when the
  user's is. A copy put there by hand that says the same follows from then on. A
  file over 128 KB, unreadable or not writable is one line on the account and in
  the log, never its text.
- Lines: the product code is about +188/-10 (without the changelog and guide) and
  the tests about +450/-2, against about 90 and 200 planned: the four refusals
  in their own words, the last look before the write, the guards and their
  tests.
- ADR-009 note. Touches the start of a session and an agent and writes into an
  account folder that holds its sign-in (the instructions file and its record
  only; the sign-in file is never opened). No IPC or preload change. What to try:
  a link or redirected folder at the file or its record; a write over a file
  changed meanwhile; the user's own file written where the folders are one; a
  copy that stays after the user removed the file; text of the file in a log or a
  line. A run on the account that takes no settings (a review, an analysis) reads
  the folder as Codex reads it. No adversarial pass in a beta.
- Left: on a machine the account takes `AGENTS.md` only, not the override. The
  words of the release (the user guide) come with the lane's words part.
