## 2026-12-08 -- beta.32 step L0.1: the approved mockup's words in the two words files

Plan v3.3, section 4 and D4: step L0.1 compares the approved mockup's words with D54's table
and section 3.4's two tables, and edits `src/shared/account-state-words.ts` and
`src/shared/machine-reason-words.ts` only where they differ, keeping every key, code and
type. The gate opened when the owner approved the Accounts and Machines mockup v3 on the
Agent Canvas on 2026-12-08 (review R3, decision approved). Base f673e1e8f, the beta.32
integration branch.

### What changed

- `lastCheckLine(time)` now reads "Last seen 08:15", not "Last Check 08:15". The mockup
  draws a remote machine's Software row "Last seen" with its time and Check, in every
  state, so under Not reachable as well. The time is when the machine last answered
  (`RemoteMachineView.lastSeen`). The function keeps the plan's name.
- The code `added-already` now reads "Already added", with Open, not "Added already". The
  mockup draws Connect's duplicate "Already added as <name>", Open. The word order fits all
  four slots of the code, so it needs no new key; Connect's slot adds " as <name>" from
  `RemoteConnectAnswer.existing.name` (L6). The key, place and action are unchanged.
- Each has a test that pins the new words and fails on the old ones (red against the old
  line, green after).

### Compared and unchanged

- D54 (`account-state-words.ts`): the mockup draws "Signed in" (a Machines bar account
  row's hover, and the notices), "Sign out" (the menu of another machine's account row; see
  the open points for This computer), "Sign in" (the Accounts bar's "Sign in on" items,
  which add the machine's name) and "Switch" (the dialog's button). All four match. The
  other five states, Adopt and its question are not drawn, so the plan's words stand. No
  change to the file.
- Section 3.4: the machine states (Ready, Reachable, Needs Check, Not reachable), the four
  contexts, the actions the mockup draws (Refresh, Check, Add a machine, Open Accounts, Go
  to tab, End, Remove, Sign out), "Self-test: Passed" with its time, and "Seen <time>" on
  the state dot's hover all match.
- Apart from Self-test: Passed, the other-helper state Needs Check with its Check action, and
  Connect's duplicate (above), no reason code's line is drawn. "Kept", "Usual path", the Add
  refusals, "Other system" and "Not visible" are not drawn. The plan's words stand.

### Left as they are, with the reason

- End's notice: the mockup shows "<name> ended" as a notice; `MACHINE_WORDS.done.end` is
  "Ended". A fixed string cannot carry the name, and the name needs a new key, which L0.1
  does not add.
- `accountsSignedInLine(n)` ("13 accounts signed in") is what the card's count button is
  named for a screen reader in the mockup, and what the Remove question uses. The visible
  short forms ("13 signed in" under Accounts in the bar, "13 accounts" on the card) have no
  key.

### Open points for the gated lanes

- Words the mockup draws that the files have no key for. L6, L7 and L8 draw them from the
  mockup, unless the orchestrator adds keys first: "Checking", "No machines match", "2 tabs
  open" (Remove not offered), "in use" (Sign out not offered), "Open in Accounts", "Run
  self-test", "Running", "Passed now", "Self-test passed", "Answered" and "Not answered
  yet" (Add's address mark), "Fill from config" and "inactive".
- L6, This computer's account rows: the mockup's rows there offer "Open in Accounts" only,
  with no Sign out. Sign out is drawn on the other machines' rows (disabled, with "in use",
  where the account has a session). D54's machines action is `sign-out` for signed-in-here,
  machine-own and someone-else on every machine, and the plan's line 403 gives This
  computer the same rows. The mockup wins (D4): L6 gates Sign out on the machine not being
  This computer, or the orchestrator adds a place for it first. L0.1 adds no place key.
- L8: the dialog and the menu list only the accounts signed in on that machine, in three
  groups, and keep "Sign in another account..." (four words). D46 and D47 said otherwise.
  The mockup wins (D4), but the four words break the rule of one to three words per action
  (#565): the orchestrator decides. The dialog and the menu also name This computer
  "Local", where the carry note asks for the machine's own name on every surface.
- L6 and L10: the mockup keeps "How it works" in the Other machines menu, where the plan
  moved it to the Feature Guide, and adds a "preview" tag beside "Other machines".
- For L5.5: the Add panel draws a key-file field with Browse beside "Saved password", so
  D41's gated step applies. Add has no separate Connect press: the machine is read as the
  address and user are typed.

### Security (ADR-009, for #320)

Nothing security-sensitive is touched: two words in a shared words file, and its test.
