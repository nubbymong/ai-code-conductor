## 2026-12-07 -- beta.31 lane L2: the Accounts page as a dashboard with a right bar (planning #534)

Premise: the owner approved the Accounts dashboard design v3 on 2026-12-06, the beta.31 scope
("Yes") and plan v4 ("Approved") on 2026-12-07. Built from plan v4, section 3.1, on lane L1's
data (`src/shared/account-views.ts`, the settings' `accountContext` and `accountViews`) and
lane L14's parts (`RightBar`, the usage dots, `DateField`).

### The page

- Three focus areas: the overview (one tile per provider that is on: "N available now" and a
  column per account, as tall as its week left), the list (one 40 px line per account in its
  group), and the right bar (an account's details, Add account, a saved view's editor).
- Contexts, saved as settings: Availability (the Available and In use groups; "Hide in use"
  leaves In use out), All, and saved views. A pressed tile narrows any context to its provider;
  a saved provider that is not on now shows every line and is kept for when it is back.
- The saved view editor shows its rules' matches on the list as they are built, with a live
  count.
- A line: colour chip and provider mark in the 34 px gutter, the name, a throwaway's days left
  (from 7 days out, red at 1, "Free plan" on the day), the sessions pill, the 7-day spark (one
  fixed scale: 30% of the week in a day fills it), the one figure (or a word saying why there
  is none, the full sentence as its tooltip), the sign-in dot. Click opens the details;
  right-click, the ContextMenu key or Shift+F10 opens the line menu.
- "Not in use" is "Available".
- A session with no tab here (held, kept, left running), and an SSH or helper tab whose account
  only main's record names (an SSH tab carries no account id of its own), counts as In use on
  the band, the tile, the pill and the bar's Running list alike. The figure of an account whose
  session has no tab here does not wait for that session's first reading.
- An inactive account's Usage in the bar says "Inactive: not read."; the Active switch above it
  is the one control (no second Make active).
- The line menu offers only what the details bar allows (one rule, `accountAbilities`): no
  Make inactive for a provider default while another of its accounts is active, no Make active
  for a blocked account, no Rename before an account has a name to change.
- One right bar stays mounted across its three modes; the page draws its head (title, colour,
  the details' "..."), each mode is its body, and its entrance plays once per opening.
- Escape from anywhere on the page closes the bar when nothing else (a menu, a dialog, a field)
  took the key; the focus goes back to the line. The line menu gives the focus back to its line
  on Escape, Tab or a choice.
- An account the app named by default ("Claude Code 3") asks for a better name in the bar ("A
  default name: give it one you will know it by.") and selects the name when its field takes
  the focus. Main marks such a name (`nameIsDefault`); a rename clears the mark.
- The view editor offers plan 3.1's five rule kinds (a saved Active rule still shows), says why
  a view could not be deleted, and the empty list says "No account matches.".
- The spark's tooltip names its days in the page's short date ("1 Dec"); a line with no figure
  draws its spikes muted.

### The rule a redesign follows

A redesign moves an ability, it never drops one. Everything the ledger's open line held is in
the details bar: rename and recolour in place (through the identity when there is one), the
identity editor (group and links) from the Links / Linked with row, Reviews, Other machines
with the setup token and Lend slots (`AccountDetailsSlots`, which replaces `LedgerRowSlots`),
a refusal that names each holding tab with Go to, Check sign-in's answer until the record
moves on, the isolation notice under a profile's line, and the rare actions in the bar's "...".
A single account's details open by themselves; Escape or the close button gives the focus
back to its line.

### Removed

The ledger columns and `LedgerRow.tsx` / `OpenPart.tsx`, the Provider and Sort controls with
`resolveUsageSort` and `resolveUsageProviderFilter` (the tiles and the room order replace them),
the usage bars and their colour helper, and the "Most room now" summary line with its unread
helpers (`mostRoom`, `countStates`, the arrangement's `best`).

The Add account dialog is NOT removed. The bar's add mode picks the provider, a name, a colour
and the throwaway mark. A Claude Code account is made from it directly (then its sign-in tab).
A provider that keeps its own account list still goes through its own sign-in dialog
(`AddProviderAccountDialog`, its key-safe path), which asks for a name and a colour again; the
bar's name and colour are applied to the added account only where the dialog was left at its
own defaults, and never to an identity the dialog linked to. The bar's throwaway mark always
goes to the added account.

### Layout fixes found by measuring

The name sat 6 px right of the headings (chip and mark now fill exactly the gutter); with the
right bar open on a narrow page the spark took all the room and left the name none (the name
now keeps 112 px); "Sessions" overflowed its 44 px track (now 48 px); "Other machines" was cut
in the bar's 76 px label track (now 88 px). `accounts-widths.test.ts` pins each heading and
label in the page's font, and the e2e layout check measures the page from 860 to 1600 px with
the bar open.

### Scope matrix of what was built and tried

- Built: one renderer page for every provider that is on (Claude Code profiles and the
  registry's accounts), every tab kind (local, held, kept, left running, SSH, helper) and every
  host OS. The page branches on the OS in two places only: on macOS (one Claude Code account)
  Add account offers no Claude Code profile and a note says why, and the Reviews row words
  macOS's refusal plainly. The unit tests draw the macOS case.
- Tried in jsdom unit tests: the page, its data and actions hooks, `useAccountSessions`, the
  usage cell, the ledger, the grid rules, the widths in the page's font. Sessions: local tabs,
  held and kept records, and an SSH tab whose account comes from main's record (no live SSH).
  The add path: the Claude Code profile path and the sign-in dialog path of the second
  provider, against a stubbed store and dialog.
- Tried in CI (the lane's dispatched runs): the unit suite in the Windows parts (x64 and Arm),
  the build and native tests, and the e2e layout check on Windows x64 (860 to 1600 px, the bar
  open) in the Snap e2e job. The macOS and Linux unit legs run on the aggregate PR, not in
  these runs.
- Not tried: the app itself on Windows, macOS or Linux; a live SSH or helper session; a live
  sign-in through the dialog.

### ADR-009 (#320)

No security-sensitive path: renderer components, a renderer util and tests only. No IPC,
preload, main, MCP, PTY argv, credential, updater or `webPreferences` change. The review fix
round kept to the same files.

### For lane L11 (the user-facing surfaces)

- The Accounts page is a dashboard: the overview's tiles, the list in groups (In use,
  Available, Not usable now), and a right bar for an account's details, Add account and a saved
  view's editor. "Not in use" is now "Available"; there is no Sort or Provider control.
- Click a line for its details; right-click it (or the ContextMenu key, or Shift+F10) for its
  menu; Escape closes the bar.
- Contexts: Availability (with "Hide in use"), All, and saved views built from rules (In use,
  Weekly left, Provider, Throwaway, Expires within). A tile narrows any context to its provider.
- A throwaway account shows its days left, and "Free plan" on the day it drops.
- A session over SSH counts its account as In use, as a local one does.
- An inactive account's usage says "Inactive: not read."; turn it on with the Active switch.
- A default name asks for a better one: "A default name: give it one you will know it by."
- The spark is the last 7 days of use, one fixed scale for every account.

### Follow-ups

- The tips, Feature Guide, guided tour, USER_GUIDE and README still describe the ledger's open
  line, the sort and the "Not in use" group; the release's copy lane carries them.
- The WP1 legacy gate lists `LedgerRow.tsx`, which this lane deleted; its manifest and ledger
  are the orchestrator's to update.
- `MachineRows.tsx` (useRowAccounts) still passes `sort` and `provider` in an
  `AccountsPageData`; the two unread fields stay until it stops.
- `rows/RowParts.tsx` still names the removed `titleOfCutUnder` and the line toggle in
  `titleWhenCut`'s comment.
- The sign-in dialog could take the bar's name and colour as props and skip its own name step;
  the dialog is not this lane's file.
