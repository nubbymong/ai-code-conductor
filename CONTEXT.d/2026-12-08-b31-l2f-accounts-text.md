## 2026-12-08 -- beta.31 lane L2f: the Accounts page drops its explanatory text (planning #534)

Premise: the owner, looking at the beta.30 Accounts page on 2026-12-08: "Whats all of this fluff
text at bottom of accounts" ... "It reads like a word document not a dashboard." On the beta.31
integration branch (lane L2's approved v3 dashboard, base 3ce896323) the same text was still
there: a foot block under the list (`accounts-foot`) and an isolation box under an account's
line (`accounts-isolation`). Lane L2f removes it and changes nothing else on the page.

### What changed

- The foot goes whole (`AccountsPage.tsx`): "Allowances only. Token use and estimated cost are
  in Tokenomics.", the Claude Code accounts note (the email is the account, the name a label,
  memory, settings and history shared), the macOS one-account line, the archived and unfinished
  line, How readings work (its popover and the constants behind it), and What account isolation
  changed. `ACCOUNTS_RENEWAL_LINE`, `MAC_ONE_ACCOUNT_LINE`, `CLAUDE_ACCOUNTS_NOTE`,
  `READINGS_NOTE_ROOM_PX` and `ReadingsNote` are deleted with it.
- What the foot pointed to stays as quiet links in the page's header strip, before Add account
  (`AccountsPage.tsx`, `headerLink`): "2 archived, 1 unfinished setup in Settings" (opens
  Settings, Accounts; only while there is something there, and first, so Tokenomics keeps its
  place) and Tokenomics (its tooltip says token use and estimated cost). The strip now shows
  when there is no Add account as well (macOS with only Claude Code on).
- The isolation notice is ONE short line in the account's details, at the end of the Running
  section (`bar/AccountDetails.tsx`), and nothing under the line in the list. It says whether
  the session started ("A session did not start" or "A session started unchecked") and has one
  button, What to do (aria-expanded, aria-controls, the strong focus ring), that opens each
  finding in full: its title, its detail and what to do. Only blocked and warning findings
  draw it: those carry what to do. An info finding (a launch that did not check the settings
  copy, what the sanitiser or the ambient pass removed) draws nothing
  (`settings/AccountIsolationNotice.tsx`).
- The details stay mounted when the bar moves to another account, so the notice now keeps the
  account each reading was made for and draws it only under that account. Without that, one
  account's refusal showed under the next until the next one's reports arrived. A mutant
  without the guard fails the new account-switch case. What to do, opened for one account, is
  closed for the next and when the details come back.
- What account isolation changed (`AccountIsolationChanges`, `isolationChangeGroups`,
  `ALL_CLAUDE_ACCOUNTS`) is deleted with its tests: no page drew it once the foot was gone.

### Superseded: WP1 round 2's info findings behind a toggle

WP1 round 2 (docs/wp1/evidence/claude-settings-isolation-2026-09-21.md, mutant M21) made the
info findings visible behind a "what account isolation changed" toggle, so the ambient strip
was "no longer silent" in the product as well as the log; #517 moved that toggle to the
Accounts page's foot. The owner's 2026-12-08 direction took the foot's text off the page, and
this lane's scope keeps a line in an account's details only for what the user must act on. So
from 2.1.3-beta.31 the per-launch info findings are in the app log and on the per-account
channel only, and the Feature Guide's settings-scope entry says in general what isolation
leaves out. This is deliberate, not a regression of M21. If the owner wants the per-launch
list back somewhere off the page, the deleting commit reverts alone.

### Where the explanations live now

Checked against `src/shared/app-knowledge.ts` (the Feature Guide), not edited here:

- allowances only, token use and cost in Tokenomics: in the accounts entry;
- memory and history shared between accounts, the account picked in the New Session picker or
  from the account pill: in the accounts entry (it says "memory, projects, and history", not
  settings);
- one account on a Mac (the login Keychain): in the accounts entry and in Known issues;
- what Settings, Accounts keeps (archived accounts with Restore, setups that did not finish):
  in the accounts entry;
- how readings work (live, last reading, ~, the slow background check, no renewal by the app):
  in the accounts entry;
- NOT there: "the email is the account and the name is only a label", and that settings are
  shared. Handed to the orchestrator as open points with a sentence each.

### Tests

The page tests pin that no foot test id and none of the foot's sentences render, the header's
order and words, both links' actions, and that the Settings link shows only while Settings has
something; the notice tests pin the short line (its lead by the worst severity, What to do),
the button (focusable, its state, the list it controls, no title attribute anywhere), each
finding in full once opened, that info draws nothing, and the account switch for both the
reading and the open state. A new case pins that every component the notice's module exports
is drawn by another renderer file. Red first: the changed tests run on the base source fail
17 cases; the review round's run on the previous tip's source fails 9 of 139, then 2 of 34.

### Review round (one, independent)

- MINOR: the line repeated itself, ran to three lines and kept what to do in a mouse-only
  tooltip. Now the short line and What to do, above.
- MAJOR: `AccountIsolationChanges` was exported and tested behind no screen. Deleted, with the
  supersession recorded above.
- NITs: comments that still said "the foot", and two ragged comment blocks, fixed in the
  lane's files. The rest of that review's findings sit in files this lane does not own and are
  handed to the orchestrator below.

### ADR-009

No security-sensitive path is touched: renderer only (the Accounts page, the bar's details and
the isolation notice); no IPC, preload, PTY argv, credential, updater or webPreferences change.
The notice still reads only its own account's reports through the existing per-account
channel; the behaviour changes on that surface are the per-account guard above and the open
state kept per account, both of which narrow what is drawn, and the deletion of a list no page
drew. Nothing for #320.

### Open points (for the orchestrator)

- The Feature Guide's settings-scope entry still says What account isolation changed is at the
  foot of the Accounts page and that a refused session says why under its account's line, and
  `tests/unit/shared/app-knowledge.test.ts` pins that sentence; `docs/USER_GUIDE.md` says the
  same. Both describe surfaces that are gone; the lane's report carries replacement text.
- Comments outside the lane that still name the foot: `accounts/ledger.ts` (leftoversLine),
  `settings/accounts/AccountsSurface.tsx` and `settings/accounts/ManagedAccountsSection.tsx`;
  `accounts/usage-parts.tsx` keeps `RENEWAL_BODY`, which nothing uses now, and a comment naming
  How readings work.
- A refused or unchecked launch now shows only while that account's details are open; its line
  in the list carries no mark.
