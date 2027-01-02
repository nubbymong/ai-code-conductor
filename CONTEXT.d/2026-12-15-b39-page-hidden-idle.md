## 2026-12-15 -- PAGE39 PR 1: a page that is not on screen does no work (beta.39, two visible changes)

Branch `feat/b39-one-page-tab`, base `e1d6ef5e0`. PR 1 of two. It changes how
every kept page pane is hosted. Two things the user can see change: a dialog a
page had open (Add account, Add profile, the external sign-out question) is
hidden with its page and back with it (it used to stay over the tab in front),
and the identity editor (Settings > Accounts) closes when its page is left,
keeping a name typed. Nothing else is visible in a normal session; the one page
tab, pins, the menu and the strip are PR 2.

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
3. A portal onto `document.body` is hidden with the page: NO (React hides the
   page's own boxes; where the portal stands in the tree decides, and a page
   has a root box, so its portals are left alone). The portal's effects are
   torn down (Escape, focus trap, overlay count) but its DOM stays on screen.

### What fact 3 costs, and what PR 1 does about it

A menu, a popover or a dialog a page portals to the body and leaves open while
the page is hidden would stay on screen with nothing listening. Two parts, both
in the host (`page-host-layers.test.tsx`):

- A hide takes two steps. `TabOnScreen` leaves the screen first, so a menu the
  page had open closes by its own rule ("its tab left the screen"), its hold on
  the native panes is released, and the identity editor (Settings > Accounts)
  closes, keeping a name typed and not yet committed; the Activity is hidden in
  the step after. A show is one step.
- `PortalOnScreen`, inside a page, draws its content in a box (`PageLayer`,
  `display: contents`) that is hidden by a layout effect's cleanup in the very
  commit that hides the page and shown again by its setup. A dialog (Add
  account, Add profile) is hidden with its page and back with it, what was typed
  in it kept. Outside a page (sessions, the sidebar) it draws as it always did.

The first build guarded the tab chords instead (nothing changed tab while any
overlay was held). That is gone: it also stopped Ctrl+Tab under an in-page
drawer, the expanded walkthrough and every session dialog, and with the layer
there is nothing left on screen for it to guard. This also settles the residual
the first build named (a tab change the app makes itself while a modal is open):
the modal goes with its page whatever changed the tab.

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
  `HooksGatewaySection` status, `TokenomicsSettings`, `useWindowedTurns` new
  messages. Stay plain. The account sign-in's output listener (`AddProviderAccountDialog`)
  is NOT one of them: the address and the device code the sign-in prints while its
  page is hidden are for the dialog, so it is registered once and released by
  `usePageCloseEffect`.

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
- The tab chords guard of the first build is removed (above).
- Found in review, each with a red test first (`page-close-effect.test.tsx`,
  `page-host-layers.test.tsx`, `page-hidden-idle.test.tsx`):
  - The two Machines hooks (`useRemoteMachines`, `useThisComputer`) cleared a
    `mounted` flag in a plain cleanup and skipped the setState that ends Check,
    Remove, Rename, Sign out, End kept, the connect and the self test: an answer
    that landed while the page was hidden left it busy. Set in setup, cleared by
    `usePageCloseEffect`.
  - Effects that reset the page's own state ran again at every show. Logs: the
    first read cleared the loaded pages, put follow back on and read the tail
    (the reader was sent to the end behind a loading row); it is now tied to
    the scope key it landed for, so a show keeps the window and, while
    following, reads the tail again to catch up; a search hit's jump is armed
    once per jump (round two: the latch itself was armed at every show, so the
    transcript was scrolled back to the row and flashed again; it is on
    `useOnChangeLayout` now). Insights: the report is read again quietly, the
    help stays as it is, an open confirmation closes only when the account
    choice changes. Feature Guide: the card asked for is scrolled to once per
    ask. The Add machine panel and a name being written take the focus once.
  - Timers a hide lets go, and the state that was waiting on them: the page
    toast keeps the rest of its time (one that had all of it is gone); Copied
    and an armed Delete (Memory) end with their timer; a search typed in the last
    300 ms before leaving is applied at the show (Tokenomics); a Rescan that
    ended while the page was hidden is settled from main's status at the start.
  - `MachinesPage` clears its toast and a pending Remove question when it is
    left (an effect keyed on `active`, MachinesPage.tsx:136-140). That still
    runs: the two-step hide keeps the Activity visible for the first commit of a
    hide, with `active` false, so the clear happens before the effects are let
    go, and its show-time run finds nothing to clear. The file is CON39's and is
    not edited here.

### One hook for an effect that resets, fills, focuses or scrolls (round two)

The class behind most review findings: under `Activity` EVERY effect of a page
runs again at each show, whatever its deps, so an effect meaning "when X changes,
reset, fill, focus or scroll" also ran at each show and put back what the reader
had written. Round one fixed each with its own hand-written ref. Round two
replaces them with one hook beside `usePageCloseEffect`: `useOnChange(effect,
keys)` / `useOnChangeLayout` (`paneOcclusionStore.ts`) run at first set-up and
when a key changes, never because a hidden page was shown. The effect returns
nothing; one that has a cleanup (a timer, a listener, a ResizeObserver) or waits
for data is not what the hook is for.

Instances found by parsing every file the ten pages import (261 files) and reading
each effect whose own body calls a setter, `focus`, `select`, `scrollIntoView`
or `scrollTo`; moved onto the hook: `AddMachinePanel` (focus, and the fill from
`initial`, keyed by config), `ChatTranscriptView` (the jump latch), `ViewEditor`,
`AddAccount` (name from the suggestion, and the name field's focus and select),
`AccountDetails` (focus, name, name from outside, the line's message, the machine
notice), `MachinesRow` (opened list, signing, menu), `machines/Bars` (name
draft), `machines/Cards` (name field focus and select, written name),
`AccountIsolationNotice`, `GitHubConfigTab` (the refusal is cleared once; the
config is read at every show; the scroll is once per refusal), `IdentityEditor`
(name, focus), `ProvidersCard` (in-use line), `AccountsPage` (saved context),
`accounts-ui` AccountsModal (autofocus per step), and the hand-written refs of round
one: `InsightsPage`, `tokenomics/FilterBar`, `SettingsPage` (two),
`FeatureGuidePage`. Flags that said "the screen is still there" now end through
`usePageCloseEffect`: `PathHintNotice` (a refusal of Add it to PATH landing while
hidden is shown, Adding ends), `useMemoryMap` (a reading that lands while hidden
is kept). The account sign-in's output listener is registered once.

The scan `tests/unit/architecture/page-effects-run-once.test.ts` walks the same
closure and fails any effect of that kind that is neither on the hook nor named
in its allow-list with a one-line reason (a timer, a measure, a subscription whose
show is its catch-up, a consistency check, an effect already guarded by its own
state, a menu that closes at a hide). The list has 51 entries and only shrinks:
an entry that no longer matches fails, and `MAX_ALLOWED` goes down with it.

The hook's limit, found in round three. It compares a key with the key of its
LAST RUN, and a hidden page runs no effect, so a key that leaves and comes back
while the page is hidden is no change. That is right for a value the effect
mirrors, and wrong for an ASK a parent takes back and hands again with the same
value. Settings was the one such effect: App clears the pending tab when the view
leaves Settings, so after a hide the next use of a link that names the same tab
looked like no change and Settings stayed on the tab the reader had pressed (it
worked in beta.38 and at the round-one tip, where the effect was plain). Fixed
the way the other asks already are: an ask carries its own identity.
`SettingsTabRequest { tab, n }` (`SettingsPage.tsx`), `n` a counter App bumps for
every ask (`askSettingsTab`, one function behind the app:openSettings listener
and the three GitHub-tab links), and the effect is keyed on `n`, not on the tab's
name. So the same tab asked again opens it again, whether Settings is on screen
on another tab (which beta.38 did not do either) or comes back from a hide, and
a show that carries no ask, or the ask it last had, changes nothing. The hook's
comment and the conventions bullet say it: key an effect on what it mirrors,
never on an ask.

Every other effect moved onto the hook in round two, checked for the same
mistake (a key that is a request and can repeat), by reading each of the 31
sites:
 - asks that carry their own identity, so a repeat is a new key: the Feature Guide
   card (`FeatureGuidePage` openCard: a new `{ id }` object per ask in App, cleared
   when shown), the Logs jump (`ChatTranscriptView` jumpNonce: `++jumpNonceRef`
   in `useWindowedTurns`, a counter that is never reset), the Accounts rename
   (`AccountDetails` focusName: `Date.now()` taken on a page that is on screen, so
   two asks cannot share it);
 - the fill of Add machine (`AddMachinePanel` `[initial?.configId]`): a repeat
   ask for the config the open panel is already filled with did not refill it in
   beta.38 either (same keys), and the panel is a new part after a close;
 - values the effect mirrors, where a key that goes and comes back while hidden
   is rightly no change (the thing shown is the same): the saved Accounts
   context, the account or view shown (`AccountDetails` item key and name,
   `MachinesRow` accountKey, `ViewEditor` view id, `AccountIsolationNotice`
   profileId, `machines/Cards` label, `machines/Bars` name, `IdentityEditor`
   initial name, `ProvidersCard` snapshot object, `AddAccount` suggestion and
   provider, `FilterBar` search, `InsightsPage` choice, `CheckForUpdatesField`
   channel, `accounts-ui` focusKey), the `GitHubConfigTab` refusal text, and the
   `MachinesRow` signing flag;
 - once-only effects (no keys): `AddMachinePanel` focus, `Cards` NameField focus,
   `CodexRunConfirm` focus, `GitHubConfigTab` refusal clear.
The one repeat that can still be missed is the `MachinesRow` signing flag (a
second sign-in started and ended while the page is hidden, after the reader had
closed the list): the list stays closed, one click opens it.

Also round two: a page's dialog layer is rendered hidden and shown by its layout
effect (a hidden page runs no layout effect, so a dialog opened by an answer that
lands while hidden was drawn over the page in front); a focus trap set up again at
a show takes focus back where it was in the dialog and keeps the element it first
came from.

### The page inventory as built

Ten pages, each in `PageHost`: settings, logs, insights, cloud agents,
tokenomics, machines, agent tools (`vision`), memory, accounts, feature guide
(`help`). `page-hidden-idle.test.tsx` mounts thirteen cases of them (Settings on
four tabs; Logs with a transcript open) in a jsdom with a recording bridge and
fake timers, and asserts for each: no listener left live at the hide, no call
into the bridge, no timer, interval, frame, resize observer or canvas context,
no React commit of the page (even while its parent re-renders and every store
in `src/renderer/stores` is changed: references made again, flags, counts and
words flipped), and its reads again at show. The list is closed against
`ViewType` (read from the type): a view with no case or no tab meta fails, and
`PageBody`'s switch is exhaustive, so a view with no page fails the typecheck.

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
`closePageTab` / `openPageTabs`, which are untouched here. Also removing the
`active` props and the `useSurfaceOnScreen` gates named above (they cost nothing
beside the host and are in files other lanes change in this beta).

### ADR-009 note (betas skip the pass; for the pre-stable round)

No ADR-009 path is touched: nothing in `src/main/`, `src/preload/`, the IPC
channel list, the Conductor MCP server, PTY argv, credentials, the updater or
`webPreferences`. Two renderer cleanups that cancel a GitHub device sign-in and
undo an account sign-in move to a hook that runs them at the page's real close;
a sign-in left running while a page is hidden is the same sign-in the user
started, with the same limits main already puts on it. Betas skip the pass
(owner rule); none was run. A new pass is owed before stable if this is read
as touching a credential flow.

Listed for the pre-stable round, the two touches a reader could take as a
credential flow:

- `OAuthDeviceFlow.tsx`: the GitHub device sign-in's cancel now runs at the
  page's real close (`usePageCloseEffect`), no longer at every hide.
- `AddProviderAccountDialog.tsx`: `useSignInRun`, the account sign-in's undo,
  runs at the real close of the page too.

### Proof

Mutants, each turned red by its named test: Activity always visible and a page
drawn outside the boundary (`page-hidden-idle.test.tsx`); an inline arrow prop
handed to the page body (`page-hidden-idle.test.tsx`, App text pin); the GitHub
sign-in cancel back in a plain cleanup, the account sign-in undo back in a plain
cleanup, the `alive` flag not set in setup and the `mounted` flag not set in
setup (`page-close-effect.test.tsx`); the Tokenomics reset at every setup
(`page-hidden-idle.test.tsx`). Review round: a one-step hide and a layer that is
never hidden (`page-host-layers.test.tsx`); the chord guard back in
(`keyboard-tab-cycle.test.tsx`); the Machines flags cleared in a plain cleanup
(`page-close-effect.test.tsx`); each place-kept fix undone in turn
(`page-hidden-idle.test.tsx`, `memory-page.test.tsx`,
`insights-codex-page.test.tsx`). Round two: the hook running at every set-up
(18 cases red across `page-place-kept`, `page-close-effect`, `page-hidden-idle`
and `page-on-change`); a migrated effect put back on `useEffect` (the scan names
it); the dialog layer starting visible, the focus trap forgetting where focus was,
and the identity editor not committing at the hide (`page-host-layers.test.tsx`).

Round three: the Settings link keyed on the tab's name (two cases red in
`page-hidden-idle.test.tsx`: the link asked again after a hide, and the same tab
asked again while Settings is on screen on another tab); the effect on a plain
`useEffect` keyed on the ask (the case that a show carrying the ask it last had
changes nothing goes red). The red test was committed first, against the tip.
