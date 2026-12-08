## 2026-12-08 -- beta.32 lane L7: the Accounts page as cards, and Sign in on a machine from its bar

Planning #534 and #540 (plan D37, D54; #564 for the order; #565 for the words). Base b8abe4691.
The owner approved the "Accounts page" mockup v1 (canvas 583a78fb501131b78882fb78) on
2026-12-08 with no notes; where the mockup and the plan differ, the mockup wins (D4). The page
starts from beta.31's and makes the mockup's eight changes; everything the mockup does not draw
keeps beta.31's behaviour with its words cut to a state and one to three words.

### What changed

1. The overview tiles and their graphs are gone (`Overview.tsx` deleted, the tile helpers out of
   `dashboard.ts`); nothing takes their place.
2. Lines became cards, two to a row (`AccountCard.tsx`, `layout.ts` CARD_*), with no column
   header row. The list is a container (`@container/accts`), so the cards answer to the list's
   own width: one card to a row under 550 px, two from 550, the spark dropped and the padding
   tighter from 550 to 600. `AccountLine.tsx` is deleted.
3. Each card's reset is one big number of hours, rounded up ("Resets 100 h"; a used-up
   window's hours until it is back); a reset that has passed reads "Reset 22h ago"
   (`cards.ts` cardReset).
4. The groups keep beta.31's order (In use, Available, Not usable now); inside each, the
   weekly order (`cards.ts` weeklyOrder): the states first, then the least of the week used.
   The figure a card judges by is the week; the 5h window only while it is at 100 and the
   week is not (the blocker, #564); a per-model window never while an account-wide one is
   there.
5. A group heading is its title and its count.
6. The bar: no default-name ask; "Always active" for the primary; the "Usage read" row is the
   Usage heading's aside ("Live" and its age for an open session's reading, "Last reading" and its age
   otherwise; the source and meaning are its tooltip); the web row shows the e-mail;
   Running says "None" when empty; "Throwaway account" with a "Drops to free" date row and no
   warning; the sign-in menu's detail sentence is gone.
7. "Other machines" became the Machines row (`bar/MachinesRow.tsx`, `machineRows.ts`): a count
   ("2 signed in") that opens the list of machines where the account is signed in or used
   (each named by machineLabel, each with Open), This computer among them while it is signed
   in here or a session runs here; a machine whose sign-in tab is open says "Signing in" and is
   not counted. Its menu offers D54's actions in the Accounts place: Sign in on a machine where
   the account is not signed in or another account is ("Other account"), Adopt on one holding
   an earlier install's folder ("Earlier install"), nothing for a folder the app on another
   computer made or a machine not read. Sign in opens the sign-in tab through
   hostAccountsStore.openHostSignInTab; a refusal's reason shows under the row, marked as
   data. Adopt asks hostAccountsStore.askAdopt, and the app root's HostSignInNotice asks the
   question. The page reads the machines once it is on screen (hostAccountsStore.load).
8. The Add account panel and the view editor lost their sentences ("Name" placeholders, "Not
   added", "Not saved", "Not deleted").

Words: one module, `components/accounts/words.ts`.

Undrawn elements kept, words cut: Claude Code off reads "Claude Code off" (the sentence is its
tooltip); the page's rate-limit line "Rate limited", a middle dot, "retries in" (its tooltip "Background check
rate limited"); a card's words in place of a figure ("Not read", "Off", "No limits", "Waiting",
"No reading", "Unavailable", "No session", "Per token"), each with its reason as its tooltip;
the bar's Sign-in row "Same account" / "Other account" with its note as the tooltip; the
"Rate limited" row ("Next check in"); the account isolation notice; the weekly curve, only with
points; Links "None"; the provider token; the sign-in layers' hints and phase words; the load
error "Accounts not loaded" with Try again.

### Decisions taken inside the lane

- The split is 550 px, not the mockup's 500. Measured in the app's Inter, two cards with the
  widest figure ("~100 %"), the widest reset ("Resets 168 h") and the sign-in need a 544 px
  list (accounts-widths.test.ts is red at 500). A 1280 px window with the bar open gives a
  list of about 600 px, so it keeps its two (the e2e measures it).
- Providers mix within a group: the weekly order runs over every account in it, the list's own
  order breaking ties.
- Nothing stored changed shape. The page reads what beta.31 read; the Machines row reads
  hostAccountsStore (main's held answer), and with no machines (a stable user arriving from
  the legacy connectivity, or the machines switch off) it shows This computer alone or None.
  A legacy SSH session is in Running and is never counted as a machine.

### Tests

- New: accounts-cards-page.test.tsx (each of the eight changes, the order with a 5h at 100
  case, the past reset, the Machines count and its names, D54 per state, the no-sentence check
  on the page, the bar, the Add panel and the view editor, the grid classes and the keyboard
  order), accounts-cards.test.ts, accounts-machine-rows.test.ts, no-sentence-harness.ts; in
  accounts-page-data.test.tsx the bar's Machines row through the real stores with
  HostSignInNotice mounted (Adopt asks and the question shows; Sign in with and without a
  saved SSH config).
- Each D54 action, the Adopt press and the weekly order were removed in turn from the code:
  each removal turned its tests red.
- tests/e2e/accounts-page.spec.ts measures the cards on the built app at a 1280 px window
  with the bar open and at list widths 400 to 1200 px, and saves three screenshots.

### Security (ADR-009, #320)

Renderer only. No IPC, preload, main or PTY argv change: Sign in on a machine and Adopt call
the existing hostAccountsStore actions. The e2e seeds a placeholder sign-in (a refresh token
with no access token) into its own temporary data folder, so nothing is ever sent for it.

### Left for other lanes

- App.tsx does not yet listen for `app:openMachines`, the event a Machines row's Open sends
  (`machineRows.ts` OPEN_MACHINES_EVENT, with the machine's did): until it does, Open does
  nothing.
- app-knowledge, tips, the tour and the changelog still describe beta.31's lines, tiles, the
  "Usage read" row and "Background check rate limited" (L10).
