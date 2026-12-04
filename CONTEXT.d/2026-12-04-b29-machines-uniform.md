## 2026-12-04 -- planning #518 step 1: the Machines page in the approved row language, and a Resets column on the Accounts page

Premise: the owner approved the Machines mockup "machines-uniform" v4 on 4 Dec 2026 (the canvas
verdict is recorded). Step 1 of its design note is this change; step 2 (the accounts fold on other
machines, Adopt, the sign-in controls) waits for planning #443 and #500 and is not in it.

What changed:

- Shared parts. LineButton, Segmented, titleWhenCut, ROW_RULE, the list heading and the colour chip
  move from components/accounts to components/rows. The Accounts page renders as before.
- Marks. A machine's mark is its system's shape as a low relief in the card's own surface, 44 px at
  the card's top left. The coloured tiles go. machine-mark.test.tsx holds the size rule for all
  nine kinds.
- Cards. This computer and each other machine are full-width cards: mark, name, a state pill, one
  facts line, then the sessions in columns of 392 px (as many as fit, rows shared down the columns).
- Session rows. Each row says first whether a tab shows it ("In a tab", "No tab", ...), names the
  account it runs on by the Accounts page's own name and colour (the same ledgerItems lookup), and
  offers Go to tab when the app has that tab open (machines-session-goto, remote-kept-goto).
- Removed. The "Accounts here" block on This computer goes, as v4 drops it, and with it the test
  ids machines-accounts-here, machines-account, machines-account-state and machines-accounts-manage.
  The accounts fold on other machines keeps its shipped shape until step 2.

HeldSession.tabId and HeldSession.accountId (ADR-009 path, recorded for the pre-stable round):

- Main sets both in toHeld; the renderer only reads them, and no door takes either back. Preload
  and electron.d.ts carry the shared type unchanged.
- tabId is set only while a tab shows the session, and only in the shape of the app's own session
  ids.
- accountId comes from the app's last save of its tabs (noteSavedTabs). It keeps a profile id and a
  registry account id per tab, each only in its own id shape, and passes on the registry id when
  the tab has one, else the profile id. Main compares no provider name (the provider-name ratchet
  holds it to that): the page looks the id up under the session's own provider, so an id of the
  other provider's accounts names nothing. A first cut compared the provider in main; the guards
  caught it (the ratchet's ceiling, and a comment that named the retired settings tab).
- Minimal by design: two optional strings on an answer the page already reads, no new channel.

Resets column (the owner, on beta.27: the reset date and time had no column of their own):

- The Accounts ledger gets a "Resets" heading in its header row, on the meters' own tracks, so it
  stands over every usage line's reset.
- The reset always reads as a day and a time ("Today 8:50 pm", "Tomorrow 8:50 pm", "10 Dec 8:00
  am"), in the locale's own 12- or 24-hour clock, at the line's 12 px and normal text colour, not
  muted. The word "resets" goes. A reset that has passed ("reset today 1:05 pm") and a used-up
  window ("back at tomorrow 9:00 am", red) keep their words.
- Width budget. The reset track widens from 128 to 164 px and the bar's floor drops from 132 to 96
  px, so the Usage column's floor (402 px) and the wide layout's start (1150 px) do not move.
  Measured from the bundled Inter at 12 px with tabular figures: the longest reset text, "back at
  tomorrow 12:00 pm", is 158.8 px.

Open points:

- PageFrame is not changed for every page: the Machines page's Refresh sits in a 30 px box of its
  own.
- The page-wide rate-limit wait now shares the Usage column with the Resets heading: three tracks,
  228 px at the column's floor, against up to 258 px of words. It wraps at the right end there
  instead of being cut, so the header row is two lines tall while a wait shows at that width.
- On a closed line whose last window is the hot model ("Opus 92% used"), that note still takes the
  line's reset cell, as before.
- Machines rows show no reset, so they have no Resets column.
