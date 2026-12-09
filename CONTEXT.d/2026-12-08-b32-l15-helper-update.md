## 2026-12-08 -- beta.32 lane L15: the session helper updates itself (planning #566, #532's automatic slice)

Owner, on pulling this into beta.32: "Yes ok". The words it answers: "the user shouldnt have to
deal with this"; "if the helper needs upgrading it should happen seamlessly"; "clicking check to
repair it doesnt make sense - this should happen automatically". Screens: the approved "Notices and
dialogs" mockup v1 (its re-attaching, Restart, Update and restart, Close the app).

What changed:

- route.ts: another helper file on the machine no longer sends a tab the usual way, nor stops a
  kept or helper-only tab with "press Check". A tab the helper takes there is marked
  `otherHelper` and waits for the update. Only a failed update sends a tab with the usual path
  that way (`otherHelperFailed`, said on screen, with no step for the user). The build's hash is
  asked once per route.
- machines.ts: `updateHelper` is the Check's own install (probe, hash check, commit, self-test,
  sweep) with no user press: it does not retry a saved password the machine refused (that is the
  Check button's job). It waits for a Check already running there, and answers a state and a
  reason by the D57 codes, never a sentence. The record keeps `earlierKept`: how many earlier
  copies the sweep kept for a session there. `sweepEarlier` runs that sweep again with no user
  step. The sweep script itself keeps every copy a kept session's files still name.
- helper-update.ts (new): one update per machine at a time, bounded at 300 s (as the Check door).
  The tab gets a quiet terminal that shows nothing, then main's word on the new channel
  REMOTE_HELPER_UPDATE: updating, updated, failed, or usual-path. The end of a session there
  sweeps the earlier copy 5 s later, where one was kept.
- index.ts: the route's `otherHelper` hands the tab to the wait (not the L9 sign-in handler).
  A helper tab's end and an End from the Machines page trigger the sweep. A closed tab forgets
  a pending usual-path fallback.
- Renderer: utils/helperUpdate.ts acts on main's word. Updating: the screen is held back and
  the toast says "Updating helper", with no time on it. Updated: the tab's own Restart
  (restartSessionNow, keeping the partner; a partner alone by restartPartnerNow), the path a
  manual Check and Restart took, with nothing said. Failed: "Helper update failed", one reason
  line, Retry (the tab's Restart, which runs the update again).
  - stores/tabLinkStore.ts: the held-back screen. TerminalView takes it on its pane: .34 and
    nearly grey, .1 while restarting, back on the first output, a fade with no pulse, none
    with reduced motion.
  - KeepRunningDialog replaces CloseDialog in App, in the mockup's words: the title (with the
    version for an update), running and kept counts, a chip per tab (counts when many), and
    Close all, Cancel, Keep running (focused).
  - ReattachGoneToast replaces SshReattachGoneNotice (removed): "Remote session ended",
    Start new.
- Both starting points: a machine a beta.31 build put its helper on is updated by the first tab
  there. A stable user's legacy SSH tab (no machine added, or a session kept under tmux) keeps
  the usual path and runs no update. Each has a test.

Tests: tests/unit/remote-helper/helper-update.test.ts and
tests/unit/renderer/helper-update-view.test.tsx (with the section 5 no-sentence walker). Each is
red under its mutant: the base route.ts (8 red), the update pressing the user's retry (1 red), and
the renderer not restarting on updated (4 red). Existing tests that pinned `oldHelper` on a hash
mismatch now pin the wait; the App order checks name KeepRunningDialog.

Not done here, for the owning lanes: the ring lamps on the tab, header and row (TabBar,
SessionHeader, sidebar rows) and the one Restart button that reads Restarting (SessionStatusStrip,
RemoteRestartControl). The state they read is in tabLinkStore. The Machines page line
REMOTE_OTHER_HELPER (shared/remote-machines.ts) still says to press Check. CloseDialog.tsx stays,
with its own tests, but App no longer mounts it.

ADR-009 (for #320, the pre-stable round; betas skip it by the owner's rule): this lane adds one
main-to-renderer channel (REMOTE_HELPER_UPDATE, read strictly in the preload by
readHelperUpdateNotice). It also runs the Check's existing install scripts with no user press, on
a tab's start, for a machine the user already added and checked. No new script, no new argv.
