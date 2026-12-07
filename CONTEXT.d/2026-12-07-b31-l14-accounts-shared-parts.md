## 2026-12-07 -- beta.31 lane L14: the Accounts dashboard's shared parts (planning #534)

Premise: the owner approved the v3 Accounts mockup on 2026-12-06 and the beta.31 scope on
2026-12-07; plan v4 (approved on the canvas the same day) splits the dashboard into three lanes,
and this one builds the parts the page (lane L2) and, next beta, the Machines page share. Before
this lane the dots were private to the bottom bar, each right bar had its own shell, there was no
date field in the app's grammar, and every colour swatch read its frozen stored key aloud
("indigo" for a green). Built from plan section 3.1 ("Shared parts"), section 4 (L14's files),
section 5 (L14's tests) and screens S19, S20 and D22.

### What changed

- `src/shared/identity-hue-names.ts` (new): the hue name of each colour key (Sky, Orange, Green,
  Purple, Gold, Blue, Rose, Teal, Violet, Lime, the mockup's row, in `IDENTITY_COLOR_KEYS`
  order), `identityHueName` (an unknown key reads "Colour", never itself; only the map's own keys
  count, so "constructor" is not a hue), and `swatchWords`, the accessible name and tooltip any
  picker can share ("Set colour to Green", " (current)", and "used by ..." for the add mode).
  Stored keys and `identity-colors.ts` are unchanged.
- `settings/accounts/IdentityEditor.tsx`: the swatches take those words (screen S20). The key is
  still the value written and the swatch's test id.
- `components/usage-dots.tsx` (new): `PendingDot`, `UsageDot`, `NoReadingDot`, with `ragFor`,
  `RagState`, `RAG_TOKEN`, `RAG_WORD` and `DOT_SIZE`, moved out of `MultiAccountStatusline.tsx`,
  which imports them and re-exports `ragFor` and `RagState` for its callers. `NoReadingDot`
  takes an optional `label` (the bar's "no web session"); the bottom bar passes none and keeps
  its words.
- `components/RightBar.tsx` (new): `RightBar` and `RightBarSection`. The GitHub panel's shell
  (raised surface, hairline, the identity colour down the left edge, the `gh-panel-in` entrance)
  at 352 px, fixed, no drag handle. Three modes: `details` (colour chip, title, the head's own
  controls, "Close details"), `add` (chip of the colour picked, "Close"), `view` (the bookmark
  mark, no colour, "Close"). Escape from inside the bar closes it unless a control inside
  already marked the key handled. `GitHubPanel.tsx` is not touched (D22, S19).
- `components/DateField.tsx` (new): writes "9 Dec 2026"; reads that grammar, the month written
  out, a dot or comma after the month, a leading zero, and the day as stored (`YYYY-MM-DD`,
  `THROWAWAY_DATE_RE`); a day with no year is the next one, today included. Refusals, each with
  its own reason: a date in numbers alone day first ("reads two ways"), a date in numbers with
  the year first (its own reason: it is read only as 2026-12-09), a year outside 2000 to 2100
  (typed or picked), a day its month does not have, a word that is not a month, anything else.
  A refused text stays for correction and nothing is given. The calendar is the platform's own
  date input behind a button (`showPicker`), opened on the day in the field; with none, the text
  field takes focus; a pick is read as a typed day is. A day is given once, on blur, Enter,
  Escape (a readable text) or a pick; Escape on an unreadable text, or on a field emptied of the
  day it showed, puts the last day back and stops there (clearing is a blur or Enter). A field
  that showed no day (none, or a stored value it cannot write) clears nothing on a focus and a
  blur. A stored day outside 2000 to 2100 (a hand-edited config; the stored-day pattern checks
  the shape only) shows as written, and a focus, a blur or an Escape leave it alone until the
  person changes the text, which is then read and refused as any other. The input draws the
  dialogs' own style (`DIALOG_INPUT_STYLE`).
- `tests/unit/renderer/dialog-palette-retired.test.ts`: `MultiAccountStatusline.tsx` leaves its
  exclusion list. Its three hits were the dots' colour tokens that moved, so the guard's own
  stale-entry check asked for it; the file is now policed in full.
- `tests/unit/renderer/accounts-identity-lifecycle.test.tsx`: its `config.save` mock resolved
  undefined, which the config saver reads as a failed write, so every swatch click logged
  "change is NOT persisted" (seen on both Windows legs of the lane's first CI run). It answers
  true, as the app's save does, and the file runs with no stderr.

### Proof

- The bottom bar writes the same HTML before and after the move: a one-off test (not
  committed) rendered the base commit's `MultiAccountStatusline.tsx` beside this lane's across
  three footers (dots with all three states, pending and no-reading rings; bars) and compared
  the whole markup: equal.
- New tests: `tests/unit/shared/identity-hue-names.test.ts`,
  `tests/unit/renderer/usage-dots.test.tsx` (each bottom-bar dot equals the module's dot drawn
  alone and drawn inside the right bar; the bottom bar keeps no dot of its own; the markup
  pinned), `tests/unit/renderer/right-bar.test.tsx`, `tests/unit/renderer/date-field.test.tsx`;
  one new case in `accounts-identity-lifecycle.test.tsx`.
- Every regression test went red under a mutant: the swatch title back to the key; a hue name
  changed; a private dot copy in the bottom bar; a dot's pixels changed in the module; the
  bar's width, its Escape, its "already handled" check, a rail on a view; the field writing the
  locale's date, accepting a locale date, giving a day twice, opening the calendar on no day.
- Review round (an independent review of the first build): a year below 1000
  ("9 Dec 0226") was kept as year 226, written back as an empty field, and erased the
  stored day on the next blur. The field now takes 2000 to 2100 only, counts the days of a year
  below 100 as that year (`setUTCFullYear`, not `Date.UTC`), and writes years in four digits; a
  pick is read like a typed day. Each fix but the shared dialog input style (a drift guard, red
  only under its mutant) has a test that was red without it, and each has a mutant that turns
  its test red: the year window off (5 tests), `Date.UTC` back (1), Escape clearing an
  emptied field (1), an emptied field that showed no day erasing (1), the year-first reason
  removed (1), the pick skipping the reader (1), a drifted copy of the dialog input style (1), a
  clock year outside the window (1), an inherited name read as a hue (1). One mutant survives
  by design: writing the year unpadded inside `stored()`, which cannot show while the window
  keeps every year four digits.
- Recheck round (a second independent review): the first round made the field write a stored
  day it then refused to read back. A stored "2150-01-01" or "1999-06-01" showed as written,
  a blur refused it as if typed, and Escape was held back and put the same text back, so
  Escape from that field never closed the bar. The text the field wrote for the day it holds
  is now not an edit: blur and Escape let it through, nothing is given, and a changed text is
  read and refused as before. New test over both years (red on the code before the fix). One
  test line was vacuous: the second half of the Escape test checked the first draw's
  `onChange`; it checks the new one. Mutants, each red under its pin: the check removed, the
  check skipping the read for any day outside the window (a changed text never refused), the
  check answering false (Escape held back), Escape giving a day on a field with none (the old
  assertion stays green under that one, the new one goes red). No data was ever lost.

### ADR-009

No security-sensitive path is touched: renderer and one pure shared module only; no IPC,
preload, PTY argv, credential, updater or webPreferences change. Nothing for #320.

### Follow-ups

- Two other pickers still read a stored key aloud and are not this lane's files:
  `SessionDialog.tsx` (`title={k}` on the session colour swatches) and
  `settings/accounts/AddProviderAccountDialog.tsx` (`aria-label` and `title`). Each is one call of
  `swatchWords(k, { current })` and one test line like the identity editor's. (The command bar's
  `title={k}` is its icon picker, not a colour key, and needs nothing.)
- For lane L2: build the bar's swatches with `swatchWords` (with `usedBy` in add mode) so the
  bar and Settings say the same names; keep one `RightBar` mounted across modes so the entrance
  plays once per opening; key each `DateField` by its account (`key={accountKey}`), because the
  field keeps a refused text until its value changes; Escape from elsewhere on the page (the
  mockup closes menus first, then the bar) is the page's to route.
- The tip, Feature Guide and changelog words belong to lane L11.

### Scope matrix of what was built and tried

- Built: renderer parts with no provider or session branch, so they are the same for both
  providers and for every tab kind (This computer, a held tab, a tab through the helper on
  another machine, the usual SSH path): none of them reads a session.
- Host systems: not applicable (nothing runs on a host).
- The app: tested in jsdom unit tests (local run) and in the CI suite on its legs; not tried in
  the running app on any system. The platform calendar (`showPicker`) is stubbed in jsdom; it
  has not been opened in a real Chromium window, on Windows, macOS or Linux.
