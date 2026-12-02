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
  and services popovers, the account overflow, the identity editor, the resume prompt, the
  Insights confirm, the cloud agents and remote-resumable menus, the rail's config-load notice.
  Full-window layers that had no registration now hold the dialog flag: the Freeze (Excalidraw)
  modal and the Memory and Tokenomics drawers.
- **A guard so a new menu cannot forget.** `tests/unit/architecture/menus-register-over-native-panes.test.ts`
  parses every `.tsx` under `src/renderer` and fails a component that draws `role="menu"`,
  `role="dialog"`, a `fixed` class or `position: 'fixed'` without calling either hook (or rendering
  a component that does). Allowed, with reasons: an off-screen measuring span, a submenu inside a
  registered menu, the unmounted debug panel, and setup's "back to setup" status card.
- **No flicker.** Under menus alone, WebviewPane photographs the view (the Freeze capture for the
  browser view; a new `accountWeb:paneCapture` for the account view), shows the photo in the
  placeholder, and only then hides the view. A capture that fails or takes over 150 ms hides
  without the photo. When the last menu closes, bounds go first, then the view, and the photo goes
  100 ms after main answers. Dialogs and page tabs keep the plain hide.
- **One new IPC channel**, `accountWeb:paneCapture`: app-window main frame only (the same sender
  check as every `accountWeb:*` pane control), session-keyed, captures only the view that session
  holds and only while attached; listed for the pre-stable security round (#320).
