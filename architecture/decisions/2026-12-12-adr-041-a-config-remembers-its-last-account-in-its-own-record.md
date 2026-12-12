# ADR-041: A config remembers its last account in a record of its own

- Status: Accepted (the owner approved the Crash recovery plan on the Agent
  Canvas, "Approved v1 · canvas dc3c9452aad50911771eefce", 2026-12-12, after
  answering each of its questions). Built by lane RECP2 of 2.1.3-beta.37
  (crash recovery, phase 2: account per config).
- Date: 2026-12-12
- Related: ADR-009 (adversarial review; tabled to the round before stable),
  ADR-040 (the last ADR before this one)

## Context

Which account a saved config's next session starts on was decided from two
sources, and neither one knew what the config last ran on:

- the config itself: the account its dialog saved (a Codex config's
  `providerAccountId`, an older config's `profileId`), else the primary or the
  provider's default;
- the saved tabs (`session-state.json`): each restored tab's own account.

A Switch account moves a running tab to another account but leaves the config
as it was. So after a crash, or after Don't open at the next start, the saved
tabs are gone or unused, and a fresh start of the config opened the Start
picker on the config's first account, not the one the user had moved it to.
Main's sessions record (`session-accounts.json`) is keyed by session, and is
cleaned up with the tabs, so it cannot carry the answer either.

## Decision

1. **A record of its own.** `config-accounts.json`, in the config folder, kept
   by `src/main/config-accounts.ts`: one entry per config, place and provider
   (key: config id, the machine's device id or none for This computer, the
   provider id), holding the account id and a time. Ids only: no e-mail, path
   or credential. At most 2000 entries; the oldest goes first.
2. **Main writes it, at a launch it took.** Only a start that names its
   account writes: a start on This computer once `spawnSession` has taken the
   launch, and a start through the session helper once its tab is open there.
   A Switch account's restart is such a start, so the record follows the
   switch. A terminal only tab, Ask Conductor, a sign-in tab, a start on a
   machine's own sign-in and the usual SSH path write nothing. No renderer
   channel sets an entry.
3. **The copy started or switched last wins (Multi Spawn).** A restored tab's
   first start and a kept tab's re-attach only fill a key that has no entry,
   so a restore never overwrites a later choice.
4. **Read for fresh starts only.** A restored tab keeps its own saved account,
   and a reattach keeps its session's. A fresh start of a config
   (`buildLaunchSession` with no reused id) takes the recorded account first,
   while it can start a session at that place now; else the config's own
   account, as before. The Start picker preselects what the start names, so it
   shows that account. The picker's Most recent row is left as it is.
5. **Seeded at load.** `session:load` fills each config that has no entry from
   its last saved tab, before the user can answer Don't open, so the first
   start after updating already knows.
6. **Removed only with what it names.** A config removed from the saved list,
   an account deleted (a profile) or archived (a registry account), and the
   config dialog's pick, which makes the picked account the config's own and
   lets the record go. Don't open, the tab clean-ups and making an account
   inactive remove nothing (an inactive account is skipped while inactive and
   taken again once it is active).
7. **On the same terms as the sessions record.** A file that does not read is
   never written over until a read succeeds; a write happens only on a change;
   the record never stops or changes a launch.

## Consequences

- After Don't open or a crash, a config starts on the account it last ran on,
  on This computer and on each machine, and two configs keep their own.
- The config's own account becomes what a fresh start falls back to, and what
  the dialog's pick sets. Editing a Codex config shows the recorded account; an
  untouched save keeps what is stored.
- Three IPC channels (the list, the forget request, the push), behind the
  trusted-sender check: an ADR-009 surface for the round before stable. The
  launch's own checks in main are unchanged and still refuse an inactive,
  archived or blocked account.
- A start through the session helper notes its account when its tab opens on
  the machine, before the machine has said whether that account is signed in
  there; a start that then fails there has still written its entry, and its
  next start asks again.
