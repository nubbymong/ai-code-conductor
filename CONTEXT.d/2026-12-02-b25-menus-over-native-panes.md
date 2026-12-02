## 2026-12-02 -- Menus and popovers draw over the browser and artifacts panes

aicc_planning#501, planned for 2.1.3-beta.25. Owner's report: with the artifacts pane open, the
sidebar's session menu (Switch Account, Open artifacts, Close Session) was cut off at the pane's
edge. Both panes are native views that main paints above all HTML; the occlusion store only knew
about page tabs and dialogs, so a menu never asked the pane to step aside.

- **One flag for menus.** `paneOcclusionStore` gains a `menus` count beside `overlays`, held by
  `useMenuOccludesNativePanes(open)` from each menu's own component, and `nativePaneCover()` says
  what covers the session area: `none`, `menu` (menus only) or `full` (a page tab or a dialog).
  `overlays` is untouched, so what waits on dialogs (the onboarding takeover) does not wait on menus.
- **Every menu registers.** The shared primitives (`ui/RowMenu`, the command bar's `Menu`) and
  every hand-rolled menu, context menu and popover: the sidebar's session, config, group and dock
  menus, the Multi Spawn popover, the + New menu, the tab strip's menu, the terminal's right-click
  menu, the command bar's arguments, overflow, notes and section-name popovers, the toolbar
  pickers, the Snap menu, the canvas queue and history popovers, the tip card's overflow, the usage
  and services popovers, the account overflow, the identity editor, the Insights confirm, the
  cloud agents and remote-resumable menus, the rail's config-load notice. Full-window layers that
  had no registration now hold the dialog flag: the Freeze (Excalidraw) modal, the Memory and
  Tokenomics drawers, and setup's Loading frame. The startup resume card is NOT registered: it is
  a card the user may leave up while they work, and holding the flag would freeze every pane as a
  still image (and park a pane opened meanwhile) until it was answered.
- **A guard so a new menu cannot forget.** `tests/unit/architecture/menus-register-over-native-panes.test.ts`
  parses every `.tsx` under `src/renderer` and decides per LAYER (`role="menu"`, `role="dialog"`,
  a `fixed` class, `position: 'fixed'`): covered by its component's hook with no argument, by a
  registering component that wraps it or sits inside its element, or by a hook called with a state.
  That last kind is PINNED to the number of layers resting on it (11 components), so a layer added
  to, say, the Sidebar fails until someone checks it is drawn only while the hook's state holds.
  A registering component elsewhere in the same component no longer covers a layer (that is how
  setup's Loading frame passed with no flag). Allowed, with reasons: an off-screen measuring span,
  a submenu inside a registered menu, the unmounted debug panel, setup's "back to setup" status
  card, the startup resume card, and the tokenomics drawer's scrim (its panel holds the flag).
- **No flicker.** Under menus alone, WebviewPane photographs the view (the Freeze capture for the
  browser view; a new `accountWeb:paneCapture` for the account view), shows the photo in the
  placeholder, and only then hides the view. The photo is decoded off screen first, so the
  placeholder is never empty between the view leaving and the image painting. A capture or decode
  that fails or takes over 150 ms (together) hides without the photo. A view a dialog or a page tab
  already hid is not photographed (main leaves it a 1x1 speck). When the last menu closes, bounds
  go first, then the view, and the photo goes 100 ms after main answers, unless another menu opened
  meanwhile. Dialogs and page tabs keep the plain hide.
- **A hold counts only while it can be seen.** Page tabs and sessions stay mounted while another
  tab shows (display: none), so a drawer, modal or popover left open in one stayed mounted after a
  keyboard tab switch (Ctrl+Tab, Ctrl+1-9) and kept holding: the Memory drawer left open, then
  Ctrl+1 to a session, blanked that session's artifacts pane and parked a pane opened there; a
  Freeze modal in session A did the same to session B. App.tsx now marks the session area, each
  session and each page tab with `<TabOnScreen shown>`, using the same condition its display uses,
  and both hooks hold only while their tab is on screen. A portal onto document.body leaves its
  tab's box and stays on screen when the tab is hidden, so its hold stays: the account and GitHub
  dialogs and the usage popover wrap their portal in `<PortalOnScreen>`, and RowMenu and the
  identity editor register with `{ onBody: true }`. The guard checks both: every `createPortal`
  is covered one of those two ways, and `{ onBody: true }` is accepted only from a component that
  portals.
- **Escape follows the same rule.** `useDialogEscape` is a window-level capture listener, so a
  drawer or dialog left open in a hidden, kept-mounted tab still swallowed Escape: with the Memory
  drawer left open, Ctrl+1 to a running session and Escape did not interrupt the run (the drawer
  ate the key and closed itself unseen). The hook now asks `useSurfaceOnScreen()` (the same
  context the pane flags use) and listens only while its tab is on screen; it listens again when
  the tab comes back. A dialog portalled onto document.body stays on screen, so the component that
  calls the hook and renders the portal passes `{ onBody: true }` as the hook's fourth argument:
  `AddProviderAccountDialog`, `SignInAgainDialog` and the external-sign-in `ExternalAckDialog`
  (all drawn by `AccountsModal`, whose `<PortalOnScreen>` sits below the hook, so the hook cannot
  read it). `OAuthDeviceFlow` is drawn in its tab (`AddProfileModal` returns it before its portal;
  `AccountPanel` renders it inline), so it correctly stops hearing Escape with the tab. The guard
  checks these callers: a component whose OWN surface is portalled (it calls `createPortal`
  itself, or renders, directly, a wrapper that portals its `children`, which today is only
  `AccountsModal`) must pass `{ onBody: true }`, and only such a component may. Rendering a
  component that portals only its own content (a `RowMenu`, the usage chip) does not count: an
  earlier version of the rule followed portals to any depth, so an in-tab drawer that gained a
  `RowMenu` would have been told to pass `{ onBody: true }` and taken Escape from a hidden tab.
- **Every key listener follows the rule, not only Escape through the shared hook.** Hand-written
  window and document key listeners of in-tab layers had the same fault, and two did worse than
  swallow Escape: the status strip's Switch account picker (`ToolbarPopup`) also picks on the
  digits 1 to 9, so with it open, Ctrl+Tab to a page and a 1 typed into a page's field switched
  the session to account 1 (a respawn and resume) with nothing on screen to say why; and the
  send-to-every-session chooser answered an Enter typed into a page's field by sending the prompt
  to every session. Each of these now asks `useSurfaceOnScreen()` and adds no listener while it is
  false: `ToolbarPopup` (which also ignores a digit pressed with Ctrl, Alt or Cmd, so Ctrl+3 jumps
  to a tab without picking item 3), the command bar's `ConfirmCard`, `ArgsPopover`,
  `BroadcastChooser`, `CommandDialog`, `NoteDialog`, `GuiExeDialog` and `CapturedRunModal`, the
  terminal's right-click menu, the usage popover, the Cloud Agents page's agent menu, the Replay
  Training walkthrough the Settings page draws inline (`TrainingWalkthrough`, help mode: it is not
  modal, so Ctrl+1 to a session left it open and hidden, and an Escape meant for the terminal
  closed it unseen), and the shared `useClickOutside` (the Insights run confirm) and
  `useFocusTrap` (the Freeze modal, the GitHub setup dialog; `AccountsModal` and `AddProfileModal`
  pass `{ onBody: true }`, being portalled). The trap reads the flag at the key, so hiding a tab
  moves no focus. App draws a second `TrainingWalkthrough` outside every tab, where the context
  says "on screen", so that one is unchanged. `AddProfileModal` switches its trap OFF while it
  shows the device-flow sign-in: that flow is returned inline in the Settings tab, before the
  portal, and has its own Escape (`useDialogEscape`, which follows its tab and runs the cancel that
  releases the device code). With the trap left on, its `{ onBody: true }` made it hear Escape from
  a hidden Settings tab, close the dialog unseen and leave the sign-in polling. Focus around that
  switch is owned in one place each. The dialog's trap passes `returnFocusOnUnmount`
  (`useFocusTrap`'s new option): it takes the button that opened the dialog once, when it first
  arms, and gives focus back to it once, when the dialog closes, whichever way (Close, Escape on
  the form, a sign-in that succeeds, after any number of cancelled sign-ins), as the trap did when
  it stayed on throughout. Switching off for the card gives no focus back, and switching on again
  after a cancel keeps the opener. Before this, switching off handed focus to the opener, behind
  the card, and switching on again took the page body as the place to return to, so closing the
  dialog after a cancel, or by a successful sign-in, left focus on the body. `OAuthDeviceFlow`
  takes focus on its own primary button ("Open GitHub") the first time it is on screen (not in a
  hidden tab: Ctrl+1 while the sign-in starts leaves the terminal in front its focus), and when it
  goes it gives focus back to what had it then, if focus went with it and it is on screen: the
  re-sign-in button in AccountPanel, the setup step's sign-in button (before this, focus was left
  on the body when those cards closed). In the dialog that return point is the body, so the
  dialog's own return is the one that counts. App's Escape that
  closes the active session's browser pane now acts only while the session area is the tab in
  front (behind a page tab the pane is already hidden, and an Escape in a page's field closed it).
  The guard parses every `.ts` and `.tsx` under `src/renderer` for `addEventListener('keydown' |
  'keyup' | 'keypress')`: the component or hook that adds one must ask `useSurfaceOnScreen()`, or
  portal itself with `{ onBody: true }` (`RowMenu`, the identity editor), or be listed, with why
  and how many listeners, as drawn outside every tab (the sidebar, tab strip, footer, window-level
  overlays and onboarding pages) or not drawn anywhere (the unused debug panel), or as not resting
  on where it is mounted (the keyboard shortcuts, Ctrl+/ for the GitHub panel, which the tips
  library says works from anywhere, the terminal's copy and paste chords, already gated on the
  active terminal, the Snap overlay's own window, and the four Agent Canvas entries, which this
  change may not touch: their five listeners are two that check focus or the pointer themselves
  and three known gaps, below). Each listed entry is also accounted for by where it is mounted, so the listing cannot
  rest on a wrong premise again (the first one had put the walkthrough outside every tab on the
  premise that App draws it, and missed the Settings page's own). An entry that says "drawn outside
  every tab" is pinned in `DRAWN_FROM`: every file that can draw it (the files that render it,
  those that render them, up to App; today 12 entries), so a mount in a new file fails the guard
  until someone has looked, and the guard also reads App.tsx to keep each pinned component, and
  everything that draws it, out of `TabOnScreen`, `renderPage` and `renderSessions` (matched
  by name). An entry that makes no such claim is named in `MOUNT_INDEPENDENT` with why (today 10:
  the root `App`, the app-wide shortcuts, `GitHubPanel`, `useContainFocus`, the terminal chords,
  the Snap overlay and the four canvas entries, which add five listeners), and an entry in neither
  table fails. Not checked:
  that a `MOUNT_INDEPENDENT` reason is true (a person reads those), and the mounts of a component
  the scan cannot see (one not drawn as a JSX element). Left as they are, by
  instruction (this change may not touch the Agent Canvas): the canvas pane's Escape and ArrowUp,
  the evidence recall's arrow keys and the history menu's Escape still act from a canvas in a
  hidden session; they are listed in the guard as such and are a follow-up for a canvas change.
  (No longer open: aicc_planning#505 gates all three, and the canvas zoom chord, on
  `useSurfaceOnScreen()` and takes them off the guard's list; see
  `2026-12-02-b26-small-bugs.md`.)
- **Three older faults in the GitHub sign-in dialogs, fixed where they start.** They were there
  before this branch, in code it changed. (1) `useFocusTrap` re-armed whenever it was handed a new
  `onEscape`, and every caller passes an inline arrow, so each parent re-render moved focus to the
  dialog's first control. In the Renew dialog that is its Close button: the account panel
  re-renders on every statusline update while a session works, so focus left the token field every
  few seconds, and the next Enter or Space closed the dialog and lost the typed token. The trap now
  holds `onEscape` in a ref, arms only when `active` or the container changes, and Escape calls the
  one passed last. (2) `OAuthDeviceFlow` cancels its device flow when it goes mid sign-in (its
  Settings tab closed, the setup step left), once, and never after a sign-in that succeeded.
  Before, main kept polling GitHub until the code expired, and a sign-in finished in the browser
  saved, or replaced, an account with nothing on screen to say so. The cancel waits one turn of
  the event loop, and React StrictMode's rehearsal remount (every development run) takes it back,
  so the rehearsal cancels nothing. The card also asks main once per flow and reuses that answer on
  the rehearsal's run: it used to start a second poll and then ignore the answer, so in development
  a sign-in that succeeded stayed on Waiting. Cancel and Escape still cancel exactly once. (3) The
  card keeps Tab inside it while it is on screen (`useContainFocus`): Copy, Cancel and Open GitHub
  go round, where Tab used to walk out to the Settings controls behind the scrim or to the button
  that opened the card. On the setup step the card is drawn inside the onboarding shell, whose own
  containment did not see it (a dialog inside the shell counts as the shell's own, which the
  introduction's page needs), so `useContainFocus` now gives way to an active containment drawn inside
  its own surface: the innermost one wins, and Tab is never left uncontained.
- **Each sign-in test owns its timers (follow-up 7, tests only).** The card's cancel on unmount
  waits one turn of the event loop, and `account-panel.test.tsx` took each card down as the last
  line of its test, so a cancel put off by one test fired inside the next, after that test's
  `beforeEach` had cleared the shared `oauthCancelMock`. The check that Cancel sends a cancel then
  passed even when Cancel sent nothing. Now an `afterEach` takes down whatever a test left up and
  lets the put-off work run before the next test clears any mock; a test that fails half way can
  no longer leave a dialog or a key listener mounted for the next one; a guard at the end of
  `beforeEach` fails the test that finds a cancel left over from the one before; and the Cancel
  check counts, exactly one cancel for the flow. `github-sign-in-card.test.tsx` and
  `tab-on-screen.test.tsx` got the same drain in their teardowns (tab-on-screen takes the card
  down while its bridge is still there, then drops the bridge). No product code changed.
- **One new IPC channel**, `accountWeb:paneCapture`: app-window main frame only (the same sender
  check as every `accountWeb:*` pane control), session-keyed, captures only the view that session
  holds and only while attached; listed for the pre-stable security round (#320).
