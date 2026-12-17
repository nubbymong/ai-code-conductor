## 2026-12-17 -- b40 ACCH: the Accounts card's harness pill names its assistant, and two chips list one assistant's accounts

Lane ACCH of 2.1.3-beta.40 (planned for beta.39, built here), one PR, built on 2b6856d61 (the
beta.40 integration branch with the single page tab merged). Source: the owner on the Accounts page,
10 Dec 2026 ("on accounts page its not super clear to differentiate between claude and codex the
icons are very small"), and on 2.1.3-beta.38, 15 Dec 2026: the primary address's Claude Code card and
the same address's Codex card read as one account shown twice with different numbers, then "Wait
ignore me thatys codex" and "the UX isnt clea till though". No new mockup: after an approved design a
follow-up change skips canvas review (owner, 30 Nov 2026). The card stays Accounts page v2 (canvas
ba7f756c), its pill takes Sidebar and title bar v8's harness pill (flat dark, the logo in the harness
colour, no gradient), here with the assistant's name as its words.

### What the card and the contexts show now

1. Every card's head leads with the one shared harness pill, named: the logo at 12 px, then the
   assistant's one word (Claude or Codex, `harnessName`, Badges.tsx; the sidebar's own words), 11 px
   semibold, `--text-secondary`. The pill is still 18 px tall like every pill on the head row. It is a
   picture to a screen reader (`decorative`) and has no hover: the word is on screen, and the card's
   accessible name says it ("Claude, Work, Primary: open details", `cardLabel` in words.ts, a
   screen reader reads that name in place of what is inside the card). The fill, ring and colours stay
   `.hpill`'s and `[data-harness]`'s, so light and dark come from the tokens: no light-theme rule.
   `AccountsHarnessMark` (the logo alone, 18 px) stays for the Add panel's provider buttons and for
   the chips; the Machines bar's `HarnessMark` is unchanged.
2. Two chips, Claude and Codex, go where beta.31's provider token stood: after the views, outside the
   scrolling row so a long row of views never hides them, in their own group (`role="group"`,
   `aria-label="Assistant"`). Each is the row's own `Chip` holding the logo and the word. A chip is
   pressed while `context.providerId` is its provider; a press sets it, a press on the pressed one
   clears it, so both show again. No chip of its own for All: All is already a context. The group is
   drawn only while two assistants are on and hold an account (plus the one the context filters by,
   so a pressed chip can always be let go, even with nothing left under it, where the list says
   `No account matches`). The token and its x are gone. A hairline (`--border-subtle`) before the
   group sets it apart from the views: it is a second choice, not another view, and All with a chip
   pressed lists that assistant's accounts only.
3. The chips and the rest of the page (the review round): a chip for the other assistant than the
   open account's closes that account's details, so no bar is headed by a card that is not on the
   list (on a pair on one address the bar would have shown the other card's figures under the same
   name and colour); an account added for another assistant than the pressed chip lets the chip go
   where that account is there (through the page's own context save: a Claude Code profile as it is
   made, before the bar closes; a provider's own sign-in, Codex today, when its account is found in
   the registry, not when the sign-in dialog opens, so a sign-in cancelled or failed before an
   account existed keeps the chip), so the new card joins the top of its group and is not filtered
   out; and letting go of the last chip, which takes the group with it, moves the focus to the row's
   last chip (New view) instead of dropping it to the window's body (only when the focus was lost to
   the body: the effect is `useOnChangeLayout`, keyed on the group being open, because the
   page-effects guard refuses an effect that focuses and runs at every show).

### The decisions, and why

- A NAMED PILL, not a bigger mark. The code already drew each card's own harness; it drew it as a
  10 px logo alone. A linked Claude Code / Codex pair shares one identity (providerAccountsStore.ts),
  so one name and one colour: the logo and the role word were all that differed. The v2 canvas drew
  that very pair with the Claude logo on both cards, so the approved design never set the two
  harnesses side by side. Saying the word is what makes them read as two.
- A FILTER, not a split. The context already holds `providerId`: saved, read back (`accountContextOf`),
  applied first (`contextShows`), dropped while its provider is off, kept by `setContext`, and Add
  account and the view editor follow it. Only its control had gone with beta.31's tiles. A split
  inside In use and Available would rearrange the bands and their weekly order, add a heading per
  assistant per group where v2 heads a group by its title and count alone, and split the counts. The
  filter is about 30 lines with no new state. It does not tell the pair apart on All, where the owner
  was looking: the named pill does that.
- PRIMARY AND DEFAULT KEPT. In the code both words name the account a harness's new work runs on when
  none is named. Primary is Claude Code's, fixed (the profile cloned from the default ~/.claude,
  always active, the account a local tab with no profile runs on, a default that cannot be moved);
  Default is a registry provider's, chosen with Make default. They already differ for a reason (one
  fixed, one chosen), and with the assistant named before the name, "Claude ... Primary" and "Codex
  ... Default" read as each assistant's own. Changing either would reach the Switch account and Start
  session rows, the Machines tray, the bar's Roles row and the Feature Guide.

### Owner questions not yet answered: the default built, and the other reading

1. The pill's word: Claude and Codex (`harnessName`), the same on the pill and the chips. Other reading:
   Claude Code and Codex (`PROVIDER_NAMES`), about 30 px wider on every Claude card.
2. The pill's size: 18 px tall, logo 12 px, words 11 px semibold. Other reading: the v8 pill's own
   10 px and 10 px, about 6 px narrower.
3. Primary and Default: both kept. Other reading: Claude's Primary reads Default too (one word for one
   role on the cards, the Switch account and Start session rows, the Machines tray, the bar's Roles
   row and the Feature Guide).
4. The Machines bar's Accounts tray (same part, same logo-alone mark): not in this PR. Other reading:
   its `HarnessMark` (machines/parts.tsx) takes the named pill, one line and its test.
5. The details bar's head: unchanged (the open card stays lit beside it and names its assistant; the
   bar's Linked with row names the other assistant). Other reading: the named pill as the bar's lead.
6. An e2e case for the pair: none added; the pair is proven on the real page in jsdom, and the Snap
   e2e accounts shot shows the named pill on real cards (four Claude Code cards). Other reading: one
   Codex account on Work's identity in tests/e2e/accounts-page.spec.ts (its count of 4 becomes 5).

### Checked and left alone

- Switch account and Start session: one assistant per list (useSwitchList.ts, startRows.tsx), so no
  pair and no change.
- The Machines bar's Accounts tray (BarParts.tsx, machines/parts.tsx `HarnessMark`): the same part and
  the same ambiguity, on another page with its own design (question 4).
- The right-click menu's label ("Actions for <name>") and the bar's head (the name and the colour
  chip): the menu opens on its card and the bar beside the lit card, so they stay (question 5).
- Add account's provider buttons keep the logo alone beside the provider's own name.
- The page tab lane's `usePageKeep` calls (AddAccount.tsx, useAccountsPageData) are untouched.
- The `Chip` of Contexts.tsx keeps its name, props and look; the two new chips use it. At this base it
  is a file-local function (not exported); LOGS40 PR 1 exports it in its own change.

### Width budget (accounts-widths.test.ts, measured in the app's own Inter)

Card content 326 px (CARD_WIDTH_PX less 1 px border and 16 px padding each side). Widest named pill
69.1 px (Claude: 6 + 12 + 5 + 38.1 + 8), colour chip 8, widest role (Primary) 43.6, a "10 sessions" pill
74.3, five gap-2 gaps 40: the name keeps 91.0 px, the test asks for at least 88. That is the card
with no throwaway mark. A throwaway in its last 7 days also draws its mark ("Free plan", or "7d left"
at 11 px) and a sixth gap: with the widest role and a "10 sessions" pill, the name keeps 34.5 px (a
few letters; the whole name is on its hover and in the details bar), about 50 px less than before the
lane. The test pins that worst stack at 30 px and says in its title that 88 px is not the claim there.
It is rare (a throwaway close to its day, with sessions running, on a Primary or Default account);
if it is judged too small, the role word should give way before the name, a change to the card's
head the plan does not name.

### Tests, with the commit each went red in and green in

Commits on the lane branch, in order: 27df07a5f (red), 4438096e6 (the named pill), e4bae3b56 (the
chips), 2ed3f4011 (the page data cases), 359944b2b (red, the surfaces), 21a3cd8e8 (the surfaces),
2f986c34c (this fragment), 1394f6cac (the page's header comment); then the review round: e851dd027
(red), 77a5206f0 (the fixes), 5bd99c84b (the changelog wording, this section), 4412fb284 (the focus
effect keyed on the group, as the page-effects guard requires) and the commit that names it here.

- harness-pill.test.tsx, two new cases (the named pill's markup; its rules: room and type only, no
  fill, ring or height, a 12 px logo, 11 px words, no light-theme rule): red at 27df07a5f (no
  `AccountHarnessPill`, no `.hpill--named` rule), green at 4438096e6.
- accounts-cards-page.test.tsx: the card's name carries the assistant (changed), every card's pill
  names its assistant, and the pair on one address (Build on Work's identity: same name and colour,
  pills Claude and Codex, heads differ without the role, names "Claude, Work, Primary: open details"
  and "Codex, Work, Default: open details"): red at 27df07a5f, green at 4438096e6.
- accounts-page.test.tsx: the saved provider context shows as the pressed chip (rewritten), the two
  chips in their own group outside the scrolling row, the Claude chip and All keeping the filter, Add
  account opening on the pressed assistant (Codex pressed, the real proof, since Claude is the
  first choice anyway), the filter whose assistant holds no account: red at 27df07a5f, green at
  e4bae3b56. Green at red on purpose, a guard: no chips while one assistant holds every account.
- accounts-widths.test.ts: the head row's budget read from the stylesheet's own rules: red at
  27df07a5f, green at 4438096e6. Green at red, a guard: the head row's words are all in the font.
- accounts-page-data.test.tsx, two cases changed (the saved context is the pressed chip; a provider
  switched off shows no chip): they pinned the old token and went red at e4bae3b56, which only ran
  the four files the lane's own tests live in; green at 2ed3f4011.
- The surfaces (three cases in accounts-page.test.tsx: the Feature Guide's Accounts paragraph, the
  user guide's, What's New's 2.1.3-beta.40 entry; and beta33-release-copy.test.ts's user guide pin,
  moved to the words after the assistant): red at 359944b2b, green at 21a3cd8e8.

### The review round (an independent Opus review of 1394f6cac)

Fixed, each with its test: a chip that leaves the open card out closes its details (accounts-cards-
page.test.tsx, the pair; red at e851dd027, green at 77a5206f0); an add for the other assistant lets
the chip go, one for the pressed assistant keeps it, a failed add keeps both (accounts-page.test.tsx;
red, then green at 77a5206f0); the focus after letting go of the last chip, and a press that keeps
the group leaves the focus alone (same file); the hairline and the group's place after the views'
row (same file, red at e851dd027). Pinned, green on purpose, and shown red by a mutation of the
code (not committed): an assistant needs an account to have a chip (dropping the `holding` filter
in AccountsPage.tsx turns the archived-Codex case and the focus case red), and the group's order
(moving it before the row turns the group case red). The worst-stack width and the header comment
of accounts-widths.test.ts now say what they measure. The changelog line says "easy to tell apart",
the cards test paraphrases the owner instead of quoting altered words (the exact words are above),
and three edited paragraphs are re-wrapped.

The recheck round (Opus, PASS with three nits), taken in the merge into beta.40: for a registry
provider (Codex today) `addWith` answers null as soon as its sign-in dialog opens, so the chip had
been let go before any account existed, and a cancelled or failed sign-in cleared the saved filter
for nothing (the mocked case covered only a refusal `addWith` itself returns). `addWith` now takes a
third argument, `onAdded`, the page's step that lets the chip go (useAccountsPageActions.ts,
AccountsPage.tsx `onAdd`): a Claude Code profile calls it as the profile is made, before the add
answers; a registry provider's own sign-in keeps it in the pending add and calls it when the
account it added is found (the match `pendingAdd` already makes for the bar's name, colour and
throwaway choices), and a sign-in left without an account never calls it, so the pressed chip and
the saved filter stay. Through the page's real `onAdd` and the real actions
(accounts-row-actions.test.tsx, "the bar's add with an assistant's chip pressed"): red at
0087e6852, green at 217840154; accounts-page.test.tsx's fake actions follow the new call shape and
one case there answers before its account is there. The other two nits: the "below" in a test
comment is now "above", and the two lines of list item 3 above are indented with it.

Not changed, with the reason:
- An e2e case for the pair and the chips in both themes (owner question 6): the lane's default is
  none, and tests/e2e/accounts-page.spec.ts is not a file this lane was given. The chips, the pair
  and the light theme are proven in jsdom and by tokens only; the Snap e2e shot shows four Claude
  Code cards with the named pill, dark. Their picture waits for question 6's other reading.
- The chip group's width at the 1280 px minimum window with the bar open (about 175 px, shrink-0,
  outside the scrolling row on purpose so it is never hidden): the contexts row starts to scroll
  sideways from two saved views instead of four. The row already scrolls with many views (open
  point 11 of beta.31); the cost is the plan's, named here.
- The group's accessible name "Assistant", against the Add panel's and the view editor's visible
  "Provider" (and "Claude" on the chip against "Claude Code" in the panel): the plan names the group
  "Assistant", and the pill's word is owner question 1. If the owner picks the other reading, the
  chip, the pill and the two Provider labels are renamed together in one change. The view editor's
  Provider rule is the same filter a second time: with the Claude chip pressed, a view with Provider
  set to Codex counts 0 while it is built. Left for the pre-stable sweep.
- A second account of another assistant arriving from outside the page (signed in in a terminal,
  or a late registry read) while a saved chip is pressed on a page that was drawing no chips: the
  chips come back pressed on the old assistant, which says why the new card is not listed, and one
  press lists both. Letting the page clear a saved choice on any arrival would also clear it at
  start-up, when the registry's accounts can arrive after the first drawing, so only the page's
  own add, once its account is there, lets the chip go.

### User-facing surfaces

What's New (one improvement line in the existing 2.1.3-beta.40 entry, CHANGELOG.md regenerated); the
Feature Guide's Accounts paragraph (src/shared/app-knowledge.ts; the sentence beta33-release-copy
pins, "A card has the account's name with its role ...", is whole); the user guide's Accounts
paragraph. Swept and left (not given to this lane, and the chips show their own words in the row they
extend): the contexts tip (tips-library.ts, "Above the list on the Accounts page, Availability ...")
and the guided tour's Accounts step (training-steps.ts, "Availability (with Hide in use), All and
your own saved views choose what is listed") do not mention the chips; neither names the pill or the
old token, so nothing there is wrong. The README shows no Accounts screenshot, and its prose line
about the page stays true. Open for the surface sweep before the cut: a clause in each.

### ADR-009

Paths touched: none. Renderer and stylesheet only: no IPC handler or channel, no preload, no shared
channel list, no Conductor MCP server, no PTY argument, no credential, keychain or account-profile
code (the page draws account data it already holds; ledger.ts and the stores are read, not changed),
no updater path, no webPreferences, no dependency bump. `src/shared/account-views.ts` gets two
comments only. The chips set `AccountContext.providerId` through the page's existing
`actions.setContext`; the saved context already holds that field and `accountContextOf` already
validates it with `isProviderId`. The follow-up of the recheck round (the pressed chip is let go where
the added account is found) also changed `src/renderer/components/accounts/useAccountsPageActions.ts`
(`addWith` and the pending add): it only gained a callback, `onAdded`, which `addWith` takes as a third
argument and the pending add calls once the added account is found. It makes no new call to main: no
new IPC, no new channel, no new preload entry. No new setting key. No SSH status line file. Betas defer
the pass.

### What this PR leaves for later runs

Nothing planned: the lane is one PR. Left to the owner's answers above: the other readings of
questions 1 to 6. The Snap e2e accounts shot (the named pill on four real Claude Code cards) is for
Fable's review: Snap e2e run 50090955128 on 1394f6cac passed, and its artifact
snap-e2e-windows-2025 holds accounts-1432-two-columns.png. The run of the review round's tip is
named in the PR.
