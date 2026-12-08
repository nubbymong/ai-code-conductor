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
   own width: one card to a row under 570 px, two from 570, the spark dropped and the padding
   tighter from 570 to 610. `AccountLine.tsx` is deleted. A card's figure starts with the
   mockup's usage mark (`UsageMeter.tsx`, two rails: the 5h window over the week, red from 90),
   its name carries its role (Primary, or a provider's Default), and a sign-in that has ended
   shows a "sign in" button in place of the dot: a Claude Code profile whose sign-in here is
   missing, incomplete or past its end, or any account waiting on a sign-in; a registry
   account only while it waits on one AND the bar's own rule (canOfferSignInAgain) lets the
   app sign it in again, so never this computer's own sign-in, a blocked or an archived
   account (second fix round).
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
   openHostSignInTab (`src/renderer/utils/hostSignIn.ts`); a refusal shows under the row as one
   short line (D57), the whole reason its hover and marked as data. Adopt asks hostAccountsStore.askAdopt, and the app root's HostSignInNotice asks the
   question. The page reads the machines once it is on screen (hostAccountsStore.load).
8. The Add account panel and the view editor lost their sentences ("Name" placeholders, "Not
   added", "Not saved", "Not deleted"); the panel's provider buttons carry the harness pill's
   logo. The bar's windows have a "Resets in" head row and a one-rail mark beside each figure.

Words: the page's new and cut words are in `components/accounts/words.ts`. Not every word on
the page is there: beta.31's inline literals stay where they were, among them the Active
switch's "Active" / "Inactive", the credits words in `usage-parts.tsx` ("Out of credits",
"Off"), the bar's row labels (Email, Plan, Roles, Name, Colour, Links) and its buttons' names.

Undrawn elements kept, words cut: Claude Code off reads "Claude Code off" (the sentence is its
tooltip); the page's rate-limit line "Rate limited", a middle dot, "retries in" (its tooltip "Background check
rate limited"); a card's words in place of a figure ("Not read", "Off", "No limits", "Waiting",
"No reading", "Unavailable", "No session", "Per token"), each with its reason as its tooltip;
the bar's Sign-in row "Same account" / "Other account" with its note as the tooltip; the
"Rate limited" row ("Next check in"); the account isolation notice; the weekly curve, only with
points; Links "None"; the provider token; the sign-in layers' hints and phase words; the load
error "Accounts not loaded" with Try again.

### Decisions taken inside the lane

- The split is 570 px, not the mockup's 500, and it still needs the owner's acceptance.
  Measured in the app's Inter, two cards with the usage mark at its narrowest (20 px), the
  widest figure ("~100 %"), the widest reset ("Resets 168 h") and the sign-in need a 567 px
  list (accounts-widths.test.ts is red at 550 and at 500). Before the fix round drew the
  mockup's mark in place of the dot the split was 550. A 1280 px window with the bar open gives
  a 624 px list, so it keeps its two (the e2e measures it).
- The bar's window rows keep the mockup's 28 px rows and 44 px hours track; the middle track is
  122 px, not the mockup's 112: the mark (30), its gap and "~100% used" need 120 in Inter.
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

### Fix round (independent review, 2026-12-08)

- F1: Open on a Machines row did nothing (nothing heard its event). AccountsRoute takes an
  optional onOpenMachine; with it each machine's name is an Open, without it plain text.
- F2: the mockup's pieces built as drawn: the card's usage mark, the role word, the "sign in"
  button (signs in, never opens the card), the bar's "Resets in" row and one-rail marks, the
  Add panel's provider pills. The motion the mockup shows on the button is not built.
- F3: the sentences the review named cut to a state and a few words, each sentence its hover;
  main's own words drawn as data (D57). It did not reach every beta.31 row the mockup does
  not draw: the second round below cut the rest.
- F4: "N signed in" counts only machines where the account is signed in as itself.
- F5: a folder the app on another computer made is a "Used elsewhere" row, D54's reason its
  hover, never counted.
- F6: the dead line-figure cell and How readings work's text are deleted; the figure's tests
  drive the card.
- F7: the page's words moved into words.ts.
- F8: this fragment (the sign-in tab helper's path, the 624 px list, the split's status).
- Every regression test the round added was turned red by removing its fix.
- tests/e2e/accounts-page.spec.ts measures the cards on the built app at a 1280 px window
  with the bar open and at list widths 400 to 1200 px, and saves three screenshots.

### Second fix round (independent recheck, 2026-12-08)

- F1 (card's "sign in"): `cards.ts` needsSignIn takes the registry case first: the button
  only while the account waits on a sign-in and canOfferSignInAgain holds. The first round
  showed it on this computer's own sign-in (the population stable users bring from the
  legacy connectivity) and on a blocked account, and Sign in again was then refused by main.
  The bar's Usage section had the same button for those two since beta.31; it now says
  "Signed out" there, with no button (the Sign-in rows offer "Sign in via CLI" or "Still my
  account").
- F2 (sentences): each beta.31 row the mockup does not draw that still said one is a state in
  one to three words, the sentence its hover: the name or colour conflict ("Name differs" /
  "Colour differs", the two values beside it as data, Keep / Use unchanged, a refusal drawn as
  data); a sign-in on another account than its label's ("Other account"); the Reviews row
  ("Cannot run reviews", the Feature Guide's own words for it); this computer's own sign-in
  signed out ("Sign in via CLI") and being retired ("Being retired", its Add account button
  kept); an old sign-in left ("Old sign-in left"); the bar's Sign-in line ("Needs attention",
  "Can't check here"); Check sign-in's answer ("Checked: signed in" and the like); the SSO
  browser note ("No extension needed", "Needs SSO extension"); a duplicate's button ("Sign in
  again", what it does its hover); a web record a newer app wrote (main's words, data). The
  no-sentence check now draws each of these states, and every account of the trouble seed,
  the page and its bar.
- F3 (Machines count): with rows but none signed in it says "0 signed in", never "None" over
  a list that opens.
- F4: a per-model window's label in the bar is beta.31's small, quiet one again (#564).
- F5: the Add panel's chosen provider is raised by the app's top highlight, as drawn.
- F6: this fragment's words line, F3 line and the card's sign-in rule corrected.
- Every pin the round changed was turned red by removing its fix (20 mutants).

### Security (ADR-009, #320)

Renderer only, both fix rounds too. No IPC, preload, main or PTY argv change: Sign in on a
machine and Adopt call the existing hostAccountsStore and hostSignIn actions, and the card's
"sign in" button calls the page's existing sign-in action. The second round only narrows
where that button and the Usage section's Sign in again are offered (the store's existing
canOfferSignInAgain), and changes words and hovers. The e2e seeds a placeholder sign-in (a refresh token
with no access token) into its own temporary data folder, so nothing is ever sent for it.

### Left for other lanes

- App.tsx passes onOpenMachine to AccountsRoute since follow-up round F2n (see
  2026-12-08-b32-f2n-followups.md): a Machines row's Open shows that machine on the Machines
  page.
- app-knowledge, tips, the tour and the changelog still describe beta.31's lines, tiles, the
  "Usage read" row and "Background check rate limited" (L10). Since the second round the
  bar's Sign-in line reads "Needs attention" alone (the Feature Guide, the tips library
  (tips-library.ts, the registry sign-in tip) and the guided tour (training-steps.ts, the step on
  "This is still my account") all quote the whole sentence after it as what the line reads,
  which is now the hover; none of the three has a CI guard), and Check sign-in's answer is a
  few words.
