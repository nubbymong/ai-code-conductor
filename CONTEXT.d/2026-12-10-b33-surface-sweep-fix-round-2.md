## 2026-12-10 -- beta.33 lane SWP, the second review fix round

The second fix round of lane SWP (branch docs/b33-surface-sweep, base 41d4a6a50), after an
independent recheck of the first fix round (tip 1d8370113) found 2 MINOR and 4 NIT findings.
Each is fixed in new commits on top. Earlier fragments are left as they are.

### By finding

- 1 (MINOR), the Feature Guide's Accounts section still said the details "show every limit the
  account reports". The details hide the 5-hour row unless it is the blocker (UsageCell.tsx
  barBuckets, judgedWindow), and the same section already said so for the card. It now says
  "each limit the account reports (the 5-hour one only while it is used up and the week is
  not)". The pin in the knowledge test moves with it, and the beta.33 test pins it too.
- 2 (MINOR), the README's Multi-account usage strip bullet still described the beta.32
  details: "every limit the account reports, each with the time to its reset (in 2h 14m)".
  v2 draws the hours as one whole number and hides the 5-hour row unless it is the blocker. It
  now says each limit as a pie with its share and the hours to its reset as one number (the
  5-hour one only while it is used up and the week is not), with the exact day and time when
  you point at it. The beta.33 test pins the new words and that "in 2h 14m" is gone.
- 3 (NIT), the Account usage tip (tip.account-usage-reuse) said "its details show every limit,
  with the time to its reset". It now says each limit as a pie with the hours to its reset,
  the 5-hour one only while it is the blocker. The beta.33 test pins it.
- 4 (NIT), the beta.33 test's header said no tip, card, guide or Feature Guide text names the
  usage mark, the rails, the 7-day spark or the 8-day window, but only the Feature Guide was
  checked against all of them. One expression, BETA32_ACCOUNTS_CARD, is now checked against the
  Feature Guide, the tips, the cards, the user guide and the README (the header says all five).
  The first fix round's fragment said "every tip" for the same claim; this is what makes it
  true.
- 5 (NIT), the subject of commit e71682855 is sentence-case, which commitlint refuses. Nothing
  is rewritten (the lane never amends or rebases). CI lints the squash PR's title only, and the
  lane-to-aggregate-to-beta path ends in a squash, so the subject does not reach beta's
  history. Reword it only if lane history is ever kept.
- 6 (NIT), docs/USER_GUIDE.md was not in the lane's scope; the first fix round took it on its
  own call. The edits are correct. This round does not change it, and it is for the
  orchestrator to ratify or record. See Open.

### Tests

Each changed pin was run against a mutant that restores the old words, and each is red
without its words: the Feature Guide sentence (knowledge test and beta.33 test, 2 failures),
the README clause, the tip body, and the shared expression on a tip, a card, the user guide
and the README (one failure each). The files were restored from copies and compared byte for
byte. The touched tests, 7 files, pass (399 tests); the WP1 gate is green before and after.

### Open

- docs/USER_GUIDE.md, "Codex usage" section, says "its details show every limit with the time
  to its reset", the same stale claim as findings 1 to 3. It is in the file finding 6 asks the
  orchestrator to ratify, so this round left it alone. Suggested wording, once the file is the
  lane's: "its details show each limit as a pie with the hours to its reset (the 5-hour one
  only while it is used up and the week is not)", with a beta.33 pin that the guide does not
  say "show every limit".

### ADR-009 note for #320

No IPC, preload, MCP server, PTY argv, credential, updater or webPreferences path was touched,
and no file in the SSH statusline blast radius. The round changed user-facing words and tests,
so there is nothing to add to the pre-stable security round.
