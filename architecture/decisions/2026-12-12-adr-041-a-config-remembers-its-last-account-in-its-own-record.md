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
   machine's own sign-in and the usual SSH path write nothing, and neither does
   a start that names the provider default only to carry its acknowledgement
   (decision 8). No renderer channel sets an entry.
3. **The copy started or switched last wins (Multi Spawn).** A restored tab's
   first start and a kept tab's re-attach only fill a key that has no entry,
   so a restore never overwrites a later choice. Through the session helper,
   that is a marked tab's first start this run (no path recorded for it yet);
   a later start of the same kept tab, a Restart or the restart of a Switch
   account, is a start like any other, because the tab keeps its path and
   its mark across a restart. On This computer, a restored tab's first start
   that names another account than its saved tab named was chosen at that
   start (the Start picker of Ask each time): it writes as a choice. A saved
   tab that named no account (it ran on the primary) has nothing to compare,
   so its first start stays a seed. On a machine that rule does not apply: a
   tab there never gets the Start picker, so a first start on another account
   than its saved tab named is the Machines page's re-attach of a kept
   session, built with the config's own stored account. It stays a seed, so a
   re-attach after Don't open never undoes a Switch account.
4. **Read for fresh starts only.** A restored tab keeps its own saved account,
   and a reattach keeps its session's. A fresh start of a config
   (`buildLaunchSession` with no reused id) takes the recorded account first,
   while it can start a session at that place now; else the config's own
   account, as before. The Start picker preselects what the start names, so it
   shows that account. The picker's Most recent row is left as it is.
   A machine's entry is read only while a start there goes through the
   session helper (the switch on, or a provider that runs on other machines
   through the helper only): on the usual SSH path the machine's own sign-in
   runs the tab, and naming another account on it would only mislabel it.
   The renderer reads the added machines once as soon as the record names
   one, because nothing else reads them at start-up when no tab runs on a
   machine (after Don't open, the case this record exists for).
   The record wins over the account a registry provider's config stores
   (`providerAccountId`) because a Switch account pins only the tab: the
   config's own field goes stale at the first switch, while the record is
   what last ran. Picking an account in the config dialog makes that pick the
   config's own and lets the record go, so the two never disagree for long.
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

8. **A start on the provider default is no choice, also when it needs an
   acknowledgement.** A registry provider's config that stores no account
   follows the provider default, and its start names nothing, so nothing is
   written. When that default needs an acknowledgement, the launch names the
   default all the same, only to carry the acknowledgement (an acknowledgement
   counts only with the id it names: `resolveLaunchAccount`,
   src/renderer/utils/launchAccount.ts), and main could not tell that start
   from one bound to the same account. Recorded, it pinned the config to that
   account: after the default moved, the config still started on the old one
   and asked for its acknowledgement, so what the config ran on followed an
   acknowledgement rule, not a choice. Such a start now says what it is: the
   renderer's launch step sets the spawn field `accountFromDefault: true`
   when `resolveLaunchAccount` had no bound account and named the default,
   and main hands the record no registry account for that start. The config
   goes on following the default, whichever account that is at its next
   start, exactly as when the default needs nothing. The acknowledgement still
   covers its one launch only (the confirm is asked again at the next).
   The field is a new `pty:spawn` input, an ADR-009 surface, and its limits
   are main's, not the renderer's: it is a strict boolean (any other value is
   refused at the door with the request, as for every boolean field there);
   it is refused on a start of the profiles provider, with the account and the
   acknowledgement it travels with; main acts only on `true`, and only while
   the account the start named is the provider default as main's own registry
   has it (an active account marked default: the one `chooseSessionAccount`
   names for a start that names none, read through the accounts service's
   snapshot, never from a value the renderer sends). A marked start of any
   other account, or one main cannot check, is noted as the choice it is. The
   one effect is that the record leaves the default's start out. The account
   named, the acknowledgement check, the lease, argv and env are the same with
   or without it. So a compromised renderer cannot use the field even to keep a
   start out of the record: it can already omit the config id or call the
   forget channel, and the field adds nothing to those. (Review round 3's
   NITs, fixed in round 4.)
   Decided by the orchestrator on 12 Dec 2026 under the owner's scope grant
   ("you can decide scope you knwo the score."), taking the review's first
   option over keeping the start recorded as an exception; the owner may
   reverse it.

## Consequences

- After Don't open or a crash, a config starts on the account it last ran on,
  on This computer and on each machine, and two configs keep their own.
- The config's own account becomes what a fresh start falls back to, and what
  the dialog's pick sets. Editing a Codex config shows the recorded account; an
  untouched save keeps what is stored.
- Three IPC channels (the list, the forget request, the push), behind the
  trusted-sender check, and one optional `pty:spawn` field
  (`accountFromDefault`, decision 8, checked against main's own provider
  default): ADR-009 surfaces for the round before stable. The
  launch's own checks in main are unchanged and still refuse an inactive,
  archived or blocked account.
- A start through the session helper notes its account when its tab opens on
  the machine, before the machine has said whether that account is signed in
  there; a start that then fails there has still written its entry, and its
  next start asks again.
