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
