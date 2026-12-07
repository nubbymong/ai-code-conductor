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
- A session with no tab here (held, kept, left running) counts as In use on the band, the tile
  and the pill, and its figure does not wait for it.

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
the usage bars and their colour helper, the "Most room now" summary line, and the Add account
dialog as the page's add path (the bar's add mode replaces it).

### Layout fixes found by measuring

The name sat 6 px right of the headings (chip and mark now fill exactly the gutter); with the
right bar open on a narrow page the spark took all the room and left the name none (the name
now keeps 112 px); "Sessions" overflowed its 44 px track (now 48 px); "Other machines" was cut
in the bar's 76 px label track (now 88 px). `accounts-widths.test.ts` pins each heading and
label in the page's font, and the e2e layout check measures the page from 860 to 1600 px with
the bar open.

### ADR-009 (#320)

No security-sensitive path: renderer components, a renderer util and tests only. No IPC,
preload, main, MCP, PTY argv, credential, updater or `webPreferences` change.

### Follow-ups

- The tips, Feature Guide, guided tour, USER_GUIDE and README still describe the ledger's open
  line, the sort and the "Not in use" group; the release's copy lane carries them.
- The WP1 legacy gate lists `LedgerRow.tsx`, which this lane deleted; its manifest and ledger
  are the orchestrator's to update.
