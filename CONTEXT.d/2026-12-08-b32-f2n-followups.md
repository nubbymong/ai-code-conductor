## 2026-12-08 -- beta.32 round F2n, the independent recheck of F2 (lanes L6 and L7): eight findings (planning #540, #534, #550, #565)

Branch fix/b32-f2-followups, base a55f91770. The owner approved the beta.32 scope on 2026-12-08
("Yes") and said "Dont worry just get on with it i trust your judgement" to the build. The
owner's standing rule for bugs that were already there, quoted exactly (2026-11-01): "pre existing
issues need to be fixed ... not left ... we dont just leave things as issues what are they - if
they need to be fixed we fix them". The owner's rule for UI text (2026-12-08): no explanatory
sentences; a state plus 1-3 word actions (#565). An independent Opus recheck of F2 found two
MINOR findings and four NITs; the orchestrator added two MINOR items from the L6 and L7 open
points. All eight are fixed here.

### What changed

- MINOR 1, the Machines bar's count (L6). F2 dropped a signed-out account with no session from
  the list but the bar still counted every listed row as "signed in". An account a session runs
  on is listed even when its sign-in is known to be gone, so the bar read "3 signed in" over
  Work (signed in), Old (signed out, in use) and Unread (not read). Each Accounts row now
  carries the sign-in the page judged (`AccountRow.signedIn`: true, false, or null for not
  known). The count (`signedInRows`) is every row not known signed out, so that example reads
  "2 signed in". The choice, pinned: an account not known either way is counted, as it is
  listed (with no door for the sign-ins, or before they are read, every account is null, and a
  count of 0 over a full list would be wrong). The hover "Signed in" on a row is only for a row
  known signed in (true), no longer for an unknown one. Another machine's rows carry it too, by
  D54's state: an account with Sign out offered (signed in there, the machine's own, or signed
  in as another) is true; one listed only for a session on it is false, or null where that
  machine's reading says not read. So a remote bar no longer counts a not-signed-in account that
  a session runs on. The card's "N accounts" is still the number listed.
- MINOR 2, the registry half of F2 had no test. `tests/unit/renderer/machines-sign-ins.test.ts`
  pins `registrySignedIn` (signed in true; signed out and expired false; unknown, error and
  unsupported null; an account the snapshot does not hold, one of another provider and no
  snapshot null) and `localAccountRows` over a snapshot (signed in kept; signed out or expired
  with no session dropped; unknown, error and absent kept; a signed-out account a session runs
  on kept and judged false), and `remoteAccountRows`'s `signedIn`. It uses a neutral provider id,
  since the reader compares the id string only.
- NIT 3, this fragment trail. The L6 fragment's e2e bullet is back under Tests, above Fix
  round; its open point 4 (the count) is fixed by MINOR 1 and is not carried.
- NIT 4, the sign-in sentence on the Accounts card. The drawn words of a registry sign-in were
  cut to "Needs attention" or "Can't check here" in F2, with the store's sentence in
  `CellText.title`, but only the bar read the title. The card's dot (its hover and its screen
  reader name) and the card's sign-in cell now read `title ?? text`, so a blocked card's dot
  says "Sign-in: Needs attention: signed in a different way than before" again, and the old
  sign-in left and "unsupported" cases keep their detail.
- NIT 5, the SSO browser note's hover. The note's words and hover are pinned as literals now:
  "No extension needed" / "Handles SSO without an extension" and "Needs SSO extension" /
  "Needs your policy's SSO extension" (the test no longer compares the text with the constant it
  was built from).
- NIT 6, the L7 fragment's L10 handoff now names the tips library and the guided tour beside
  the Feature Guide: all three quote "Needs attention: signed in a different way than before"
  as what the line reads.
- MINOR 7, Open on a machine. App.tsx now passes `onOpenMachine` to AccountsRoute, so each
  machine name in an Accounts bar's Machines row is a button. `useMachineFocus` (in
  `components/machines/`) holds the request (`{ did, seq }`: did null is This computer, seq is
  new for each press so the same machine twice opens twice), brings the Machines page to the
  front, and is cleared when the Machines tab is closed so a tab opened later opens on its
  default. MachinesPage takes `focusMachine` and acts on each request once: its card selected
  and its bar open, the accounts fold folded, as a press on the card does; This computer for
  null; a machine the page does not hold opens nothing, and the bar stays as it was. A request
  that arrives before the list is read waits for it (so a machine not held is told from one not
  loaded yet); with no bridge for the list it opens nothing and does not wait. No new IPC, no
  main change.
- MINOR 8, the Group and links sentence. The identity editor drew "Name, colour and group show
  on every linked account." (#565: no explanatory sentences). It is the hover of the Group and
  links button and of the editor's heading now (`IDENTITY_SHARED_TITLE`), and not drawn. The
  no-sentence walker (`sentencesIn`) runs over the open editor in the cards page test, which
  draws into the page's body beside the bar and was not walked before.
- Also fixed, red at the base (a55f91770), found by running the neighbouring Accounts tests:
  `accounts-page-data.test.tsx`, "Sign in on a machine with no saved SSH config", expected the
  refusal for a key machine. Since D41 (lane L5) a sign-in tab for a key machine starts from its
  own record, so no refusal came and the test could not pass. The refusal is now pinned where it
  still holds, on a machine that signs in with its saved password; the key machine's tab from its
  record is pinned in `host-signin-notice.test.tsx`. Test only; no source change.

### Tests

- New: `machines-sign-ins.test.ts` (9 tests) and `machines-focus.test.tsx` (9 tests: the hook,
  the page's request handling over the real page, and the app root's three lines read as source,
  as sidebar-nav-usage-rule.test.tsx reads it).
- Extended: accounts-page-data (the stale test above), settings-select-focus (its source pin of the
  Group and links button now carries the title), machines-nav (its source pin of the app root's
  Machines page line now carries the request), machines-page (the bar's count and the row hover over Work, Old and Unread, and
  after Refresh), remote-machines-accounts (a not-signed-in account in use is listed and not
  counted), accounts-cards-page (the sign-in sentence on the card, its dot and the bar; the
  editor walked for sentences), accounts-line-parity (the SSO note's literals; the editor's hover
  on the button and the heading).
- Every pin was turned red by a mutant of its fix, and green again with the file put back byte
  for byte (22 mutants: the always-null registry reader, `expired` read as signed in, the count
  of every listed row, the hover on every idle row, a row's sign-in dropped, the remote rows
  always signed in, the dot and the card hover on the drawn words only, the SSO title removed or
  fixed to one browser, the sentence drawn again, the button and heading hovers removed, the app
  root's three lines, the page not waiting for the list, acting on a request twice, opening a
  machine it does not hold, null not opening This computer, the hook repeating seq and not
  showing the page).

### CI

- Run 48183179893 on 34656f150 (ci.yml dispatched once, windows_tests on): red at attempt 1, on one
  test, machines-nav's source pin of the App.tsx line, on both Windows part 2 jobs (windows-2025 and
  windows-11-arm); the other 15 jobs were green. The pin matched the old Machines page line byte
  for byte and this round changed that line. Fixed in 9a0da8509 and not re-run: the 44 test files that
  read App.tsx and the 11 that read the other changed sources now pass on their own here.

### Security (ADR-009, #320)

Renderer only. No IPC, preload, main, PTY argv, credential or updater change. The Machines page
reads the same sign-ins it did (accountProfiles.authInfo, quiet, and the app's account
snapshot); the request for a machine is a value in the app root's state and moves no data.

### Open points

- None new. L10 still has the user-facing surface sweep: the Feature Guide, the tips library and
  the guided tour quote the longer sign-in sentence (NIT 6); the changelog entry is the cut's.
