# ADR-040: A session on another machine has two partner terminals

- Status: Accepted (the owner approved the Command buttons mockup v1 on the
  Agent Canvas with no notes, "Approved v1, canvas b02fbd202cb3fb4394897d10",
  2026-12-11; the asks behind it: "we need ot be able to run on this machine
  as well", and "all remote sesisons should have thebaility for a partneter
  terminal to belocal or remote first off so clciking partner would gie that
  optoin, then you can also decide to execute comands on local or partner
  too"). Built by lane CBB1 of 2.1.3-beta.36 (PR 1 of the brief: parts 1
  and 2, the second partner and its view).
- Date: 2026-12-12
- Related: ADR-009 (adversarial review; tabled to the round before stable),
  the rule that a session's partner runs where the session runs, and the rule
  that a partner is mounted only once it is opened

## Context

Up to 2.1.3-beta.35 every session had ONE partner terminal, `<id>-partner`.
On a session on this computer it is a shell here; on a session on another
machine (a "far" session: its partner has an ssh block, the same as
`sessionCapabilities(...).partnerRunsOn === 'remote'`) it is a shell on that
machine. A user on a far tab had no terminal on this computer beside it, and a
command button that has to run here (open a local editor, a local build) had
nowhere to run.

## Decision

1. **A far session holds two partners.** Its machine's, `<id>-partner`
   (place `session`, unchanged), and this computer's, `<id>-partner-here`
   (place `here`). A session on this computer has its one partner, place
   `session`; nothing ever starts a `here` partner for it.
2. **One id rule** (`src/shared/multi-spawn-rule.ts`): `partnerPtyIdOf(id,
   place)` builds both; `partnerPlaceOfPtyId` and `parentOfPartnerPtyId` read
   them (the longer suffix first, and a partner of a partner is none);
   `isPartnerPtyId` holds for both, so every rule that reads it (the launch
   gate's copy count, the prompt-button and CLI-command refusals, the
   Machines page's naming) holds for the second partner by itself. No
   renderer site spells a partner id; a source guard in
   `tests/unit/shared/multi-spawn-rule.test.ts` holds that.
3. **This computer's partner never carries an ssh block.** It is started
   exactly as a This computer tab's partner is: shellOnly, no ssh block, no
   folder (main starts it in the home folder), with the session's configId,
   so its command secrets are the Global and the config's by the existing
   rule (`collectCommandSecrets`: a shell-only spawn with no ssh block and no
   local sign-in). The launch gate (`claimConfigLaunch`) and the pty:spawn
   door (`spawnSession`) both refuse a `-partner-here` id with an ssh block,
   before anything is read or spawned, with the one-line reason "This
   computer's partner terminal runs on this computer only." Why: an id that
   says "here" must never open a connection to another machine, and the
   partner rule that lets a session's partner beside its SSH session is keyed
   on that id shape; an ssh block on it would be a second connection the user
   believes is local.
4. **The view is the renderer's, per session, and not persisted**
   (`hooks/usePartnerView.ts`): one of the agent, `session` or `here` is in
   view; the partners opened in this run stay mounted; a closed tab forgets
   both. The Partner tool on a far tab with no partner in view opens a menu of
   the two places; the header above the partners is the switch.
5. **Every site learns two.** Closing a tab kills both partners. A restart
   of one partner (a lost or updated terminal, the SSH connection screen's
   Retry, a Disconnected toast's Reconnect) is that partner's alone, by its
   own count (`partnerGeneration` for the session's machine's,
   `herePartnerGeneration` for this computer's): it never mounts the tab or
   the other partner again. A session's Restart or Recover ends both, as it
   ended the one. A session on another machine that is lost starts again at
   once (it has no conversation to read first), keeping both partners, and
   each partner that is lost starts alone, so a shell on this computer that
   runs is never ended for the sake of the machine's. The toast, the paste shortcut and the image paste read the
   terminal in view; the command bar follows the connection of the session's
   machine's partner only (this computer's has none to follow).
6. **The Machines page's Re-attach names the place.** Its result's tab gains
   `place: 'here'` (a closed set, sent only for this computer's partner), so
   the app shows the partner the user re-attached.
7. **One new invoke, `app:homeDir`**, answers this computer's home folder for
   the header of this computer's partner (asked once, on demand, by the app's
   own window only, with no argument).
8. **The place a command button runs in (PR 2, part 3)** is stored on the
   button as `session` or `here`; absent means the session's machine, as a
   partner button runs today, and a This computer tab reads any place as its
   one partner (`partnerPlaceFor`).

## Consequences

- The second partner is one more PTY a far tab can hold, only once the user
  opens it.
- Restarting the machine's partner no longer mounts the whole tab again, as it
  did before this decision; it restarts alone by its own count, as a lost
  terminal always has. A session on this computer keeps its one partner and
  its rule: a partner lost while the session's conversation is read starts
  with the session, in one Restart of the tab.
- A session's own Restart or Recover still ends and mounts again every partner
  that was open, this computer's included, as it did the one partner.
- The security surfaces (the second partner id class, the new channel, the
  Re-attach result's place) are listed for the pre-stable ADR-009 round in
  this lane's CONTEXT.d fragment.

## PR 2 (2026-12-12): where a command button runs

Decided with the build of point 8:

- **Absent stays the session's.** A button with no `place` runs where every
  partner button ran before, so no stored button is rewritten and no version
  moves: a healthy start writes nothing. A place the app does not know (one a
  later version saved) fails closed: the button is greyed with Unknown place
  and never runs.
- **This computer runs only in this computer's partner.** On a tab on
  another machine, a This computer press writes to `-partner-here` alone,
  opening it and bringing it into view first, and types once its shell is up;
  it never takes the machine's partner's connection gate. On a tab on this
  computer every button runs in the one partner.
- **A secret follows the shell, not the button.** A secret may be typed only
  into a shell on this computer: on a tab on another machine a secret button
  set to the machine is greyed (this computer only). Main's rule for which
  spawn carries the secrets is unchanged.
- **Windows' GUI probe runs where the program will.** For a This computer
  button the probe and the captured run use the home folder here (point 7's
  `app:homeDir`), never the session's folder on the machine.
- **Downgrade.** Going back to 2.1.3-beta.35 runs a This computer button in
  the machine's partner; the changelog says so.

Decided in the review's fix round (2026-12-12):

- **Any shell on this computer is waited for.** A press into a partner on
  this computer waits for its shell's first output whether the press opened
  it or it was already in view and still starting, so nothing is typed into
  a PTY that is not there yet; the machine's partner keeps its connection
  gate. A partner that has not started by the cap gets nothing, and the
  toast says Not typed: partner not up.
- **A Not typed names its partner.** On a tab with two partners the toast's
  where chip names the one the press was for: the machine by its given name,
  or This computer.
- **A This terminal button stays one.** A line for a terminal-only tab's own
  shell, edited from Settings or an agent tab, keeps its This terminal row,
  so a save never moves it to a partner.

The surfaces PR 2 adds are listed for the pre-stable ADR-009 round in its
CONTEXT.d fragment (2026-12-12-b36-command-buttons-pr2.md).
