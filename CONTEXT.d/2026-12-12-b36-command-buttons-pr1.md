## 2026-12-12 -- beta.36 lane CBB1, PR 1: a far session's second partner terminal (Command buttons v1)

Lane CBB1 (branch feat/b36-command-buttons). The owner approved the Command
buttons mockup v1 with no notes ("Approved v1, canvas
b02fbd202cb3fb4394897d10", 2026-12-11). This is PR 1 of the brief: parts 1
and 2 (the second partner and its view) and their share of the user-facing
surfaces. PR 2 (the buttons' place, their secrets, the GUI probe) is the next
lane's. The decision is ADR-040.

### What was built

- **Main**: the id rule for both partners (shared/multi-spawn-rule.ts:
  partnerPtyIdOf, partnerPlaceOfPtyId, isHerePartnerOverSsh); the launch gate
  and the pty:spawn door refuse this computer's partner with an ssh block;
  the Machines page's Re-attach result names the place; one invoke,
  app:homeDir (main/ipc/app-home-handlers.ts).
- **Renderer**: hooks/usePartnerView.ts (the view per session, not
  persisted); PartnerTerminalPane.tsx (the header: PARTNER, the places, the
  folder, the way back; each open partner's terminal); the Partner tool and
  its menu (CommandBar.tsx, command-bar/menus.tsx PartnerMenu); every site
  that named a partner id now asks partnerPtyIdOf.
- **Surfaces**: the changelog line, app-knowledge (the sessions topic, the
  two SSH partner known issues), the partner tip, the Combined Mode card,
  README and USER_GUIDE.
- **e2e**: remote-app-machine.spec.ts E6 picks the machine from the Partner
  menu; E17 opens This computer's partner and switches between the two.

### For the pre-stable ADR-009 round

The security surfaces this lane adds, each to be attacked in that round:

1. The second partner id class (`-partner-here`): the multi-spawn rule, the
   launch gate and the pty:spawn door.
2. Command-button secrets now serve a shell of a remote tab (this computer's
   partner): main's rule is unchanged (shell-only, no ssh block, no local
   sign-in).
3. The new IPC channel app:homeDir.
4. The Re-attach result's place (a closed set).
5. (PR 2) The GUI probe's home folder.

### Review round 2 (fixer)

- **The bar's connection.** The command bar's key for the machine's partner
  connection is now the session's createdAt and that partner's own restart
  count (`partnerConnectionKey`), so a Retry or a restart of that partner
  alone is a new connection to the bar: a press says "partner connecting"
  until main reports the new shell, and a latch from the old connection is
  not carried over (before this, a restart that moved only the count left the
  old latch in place and a press would have typed into a connecting ssh
  process). This computer's partner has its own count and is no part of it.
  Pinned by three cases in commandbar-ssh-partner-connecting.test.tsx.
- **A name.** The one part of a This computer tab's header carries the
  mockup's `cb-partner-switch-local`, as the far tab's button does.
- **A file outside the list.** `PaneFade.tsx` takes an optional `uxId` (round
  1's answer to the mockup's `cb-partner` on the pane); the file is not on the
  lane's list and the change is that one prop.

### Review round 1 (fixer)

An independent review of the build found no blocker; every finding was fixed
in new commits, or carried below with its reason.

- **Surfaces.** The session helper text (app-knowledge, the Plain terminals
  bullet of the Feature Guide) now says This computer's partner of a session
  on another machine starts inside the local helper, and that only the
  machine's partner does not. The sentence that promised a Restart of the
  partner in view is gone: no control restarts a partner in view except the SSH
  connection screen's Retry (and a Disconnected toast's Reconnect), so the text says that, and that a session's
  Restart ends both partners. The second-partner paragraph of USER_GUIDE has
  its own bullet.
- **Restart semantics.** Every restart of one partner is that partner's alone
  (its own count), so restarting the machine's partner no longer mounts the
  tab, the assistant's view or this computer's partner again; the dead place
  branch of `useRestartSession` is gone. The review's second point (a session
  lost together with its machine's partner ending this computer's shell) does
  not occur: only a tab on this computer waits for its conversation to be read
  (heldTerminalLost.ts startSessionAgain), so a session on another machine
  starts at once, keeping both partners. Pinned by tests, with no code change.
- **Proof of the rule.** The new partner id is now pinned by a test at each
  site that reads `isPartnerPtyId` and had none: the image key, the helper's
  hand-the-Reconnect rule, and the two SSH flow refusals.
- **Parts.** The Partner menu's connection mark is the sidebar card's own
  (`CardConnMark`, one part for both). The header's switch and its parts, and
  the partner pane, carry the mockup's data-ux-ids. The tool's right-click menu
  says Partner terminal and Back to the assistant's name.
- **Shots.** E17 now photographs the Partner menu, the tool, and the header
  with each partner in view into the run's readings (`REMOTE_HELPER_OUT`),
  at the e2e window's own size (1280 by 800).

Carried to PR 2 (named, not dropped):

1. The real-machine proof of this computer's partner's command secrets (the
   variable present there, absent on the machine's side). It needs a button
   with a secret, which only the buttons' dialog of PR 2 makes. PR 1 holds it
   by the unit tests in tests/unit/main/pty-handlers-command-secrets.test.ts
   (main's rule is unchanged: shell-only, no ssh block, no local sign-in).
2. A command press that opens a partner not yet shown still writes after a
   fixed 100 ms (CommandBar.tsx typeIntoPty), as it always did; main drops a
   write for a terminal whose spawn has not started. PR 2 makes this path the
   one for every This computer button (brief 3.2), and writes once the shell
   is up.
3. The shots of the buttons' own surfaces (row, dialog) at 1600 by 1000 and
   1280 by 720: PR 2's command-buttons.spec.ts. Two more from PR 1's own
   surfaces, which E17 does not take: the Partner tool at rest (no partner in
   view) and the header of a This computer tab's partner.
