## 2026-12-15 -- PAGE39 PR 1: a page that is not on screen does no work (beta.39, no visible change)

Branch `feat/b39-one-page-tab`, base `e1d6ef5e0`. PR 1 of two. It changes how
every kept page pane is hosted and nothing the user can see in a normal
session; the one page tab, pins, the menu and the strip are PR 2.

### What it does

Every open page tab is wrapped in `PageHost` (`src/renderer/components/PageHost.tsx`).
It keeps the page's state and DOM, but while the tab is not on screen the page
is inside a React `Activity` boundary in `hidden` mode: every effect of it,
layout and passive, is cleaned up, so its timers, intervals, animation frames,
resize observers and push listeners are released, and nothing of it renders
again until it is shown. Shown again, its effects run again, which is where it
reads again (the same reads a page does when it opens). The pane in App is one
`PageHost` > `PageBody` per open page; `PageBody` is memoised and is handed
only stable props (App's `setView` and update callback are `useCallback`, the
page actions are one `useMemo` object), because React renders a hidden subtree
at low priority when its props change and an arrow made on every App render
would defeat the boundary.

### What the probe found (tests/unit/renderer/activity-probe.test.tsx, React 19.2.7)

1. Cleanups run at hide and effects run again at show: yes. State is kept.
2. A zustand selector inside a hidden boundary does not re-render on a store
   change, and picks up the current value at show: yes.
3. A portal onto `document.body` is hidden with the page: NO. The portal's
   effects are torn down (Escape, focus trap, overlay count) but its DOM stays
   on screen. The brief asked for this to be recorded, not worked around.

### What fact 3 costs, and what PR 1 does about it

A modal a page portals to the body and leaves open while the page is hidden
stays on screen with nothing listening. A modal has a scrim over the window, so
a click cannot reach the tab strip under it; the keys could, so
`useKeyboardShortcuts.ts` (`switchTab`, `overlayHeld`) now takes Ctrl+Tab,
Ctrl+Shift+Tab and Ctrl+1-9 and changes no tab while the overlay count is above
zero (`keyboard-tab-cycle.test.tsx`). What is left: a tab change the app makes
itself while a modal is open (a jump from a toast or a pushed event). That is
PR 2's to settle (close it, or hold the page shown); it is not new in kind.

### The close-only hook

`usePageCloseEffect(fn)` (`paneOcclusionStore.ts`, beside `TabOnScreen`, with
`PageCloseScope`, which `PageHost` wraps each page in outside its Activity).
`fn` runs when the component goes away while its page is shown, or when the page
closes with the component hidden; never at a hide, never at a show. Outside a
page it is a plain unmount effect. It exists because a cleanup that ENDS
something the user started would otherwise fire at the hide.

Moved onto it: the GitHub device sign-in's cancel (`OAuthDeviceFlow.tsx`), and
the account sign-in's undo (`useSignInRun` in `AddProviderAccountDialog.tsx`)
with its mounted flag, plus the Add machine panel's mounted flag
(`AddMachinePanel.tsx`) so a connect or install the user started while it was
open still lands when they come back. The device flow's own poll cleanup now
only stops listening, and cancels the old flow when the card is handed a new
one.

### Every effect cleanup under a page that calls main, and its kind

Found by parsing every file the ten pages import (260 files) and reading each
effect's cleanup; the listener releases below call no main (`onChannel` is
`ipcRenderer.removeListener`).

- `OAuthDeviceFlow` cancel of the flow: ENDS the user's operation. Moved to the
  hook. The sign-in goes on while hidden and its answer is taken at show.
- `useSignInRun` cancelSignIn and abandonSetup: ENDS the user's operation. Moved
  to the hook.
- `useAccountsPageData` `usageStreamStop` for the live usage stream of the signed-in accounts: stops
  the page's OWN reading. Stays a plain cleanup: a hidden Accounts page asks
  main for nothing, and the show reads again.
- `TokenomicsPage` `dispose()` of the store: the page's OWN subscriptions and
  pending start, renderer side only. Stays plain.
- Listener releases (no call to main): `useAccountsPageData` pane state,
  `HooksGatewaySection` status, `TokenomicsSettings`, `AddProviderAccountDialog`
  sign-in output, `useWindowedTurns` new messages. Stay plain.

A cleanup that cancels a read in flight (`cancelled = true`) is a plain flag and
stays. The `active` props of the Machines and Agent tools pages and the
Accounts page's `useSurfaceOnScreen` gates stay as they were: they cost
nothing beside the host and are a later simplification (PR 2 or after).

### Behaviour fixes found on the way (each its own red test, then its own commit)

- Two refs a cleanup cleared and nothing set again: `alive` in
  `useAccountSessions.ts` and `mounted` in `AddMachinePanel.tsx`. After a
  hide and a show every answer those hooks read was dropped. Both are set in
  setup now.
- The Tokenomics start effect cleared the open session detail every time it
  ran, so a hide and a show closed the drawer the user was reading. It clears it
  when the page opens or Tokenomics is switched on, not at a show. A detail
  that holds an account left out in the meantime is still read again, and let
  go, by the left-out effect.
- The tab chords while a modal holds the overlay (above).

### The page inventory as built

Ten pages, each in `PageHost`: settings, logs, insights, cloud agents,
tokenomics, machines, agent tools (`vision`), memory, accounts, feature guide
(`help`). `page-hidden-idle.test.tsx` mounts twelve cases of them (Settings on
four tabs; Logs with a transcript open) in a jsdom with a recording bridge and
fake timers, and asserts for each: no listener left live at the hide, no call
into the bridge, no timer, interval, frame, resize observer or canvas context,
no React commit of the page (even while its parent re-renders and every store
is touched), and its reads again at show. A closed-list test fails when
`PAGE_TAB_META` gains a page without a case.

### Open page tabs are not saved

`openPageTabs` is plain component state in App: nothing is written to the
config for it, so nothing needs migrating when PR 2 changes it to one tab.

### Simpler design taken, and what was dropped

Taken: one `Activity` per page and one small hook for the two things that must
survive a hide. Dropped: a per-page "paused" prop for every page (the existing
`active` props are the proof it does not scale), a registry that pages enrol in
to be paused, unmounting hidden pages (loses what the user had open), and
closing a portaled modal automatically at hide (loses what they typed).

### What PR 1 leaves for PR 2

One shared page tab anchored right, pins, the page menu, the strip changes, and
`closePageTab` / `openPageTabs`, which are untouched here. Also the gates in
the first section and the programmatic tab change over an open modal.

### ADR-009 note

No ADR-009 path is touched: nothing in `src/main/`, `src/preload/`, the IPC
channel list, the Conductor MCP server, PTY argv, credentials, the updater or
`webPreferences`. Two renderer cleanups that cancel a GitHub device sign-in and
undo an account sign-in move to a hook that runs them at the page's real close;
a sign-in left running while a page is hidden is the same sign-in the user
started, with the same limits main already puts on it. Betas skip the pass
(owner rule); none was run. A new pass is owed before stable if this is read
as touching a credential flow.

### Proof

Mutants, each turned red by its named test: Activity always visible and a page
drawn outside the boundary (`page-hidden-idle.test.tsx`); an inline arrow prop
handed to the page body (`page-hidden-idle.test.tsx`, App text pin); the GitHub
sign-in cancel back in a plain cleanup, the account sign-in undo back in a plain
cleanup, the `alive` flag not set in setup and the `mounted` flag not set in
setup (`page-close-effect.test.tsx`); the chord guard removed
(`keyboard-tab-cycle.test.tsx`); the Tokenomics reset at every setup
(`page-hidden-idle.test.tsx`).
