## 2026-12-09 -- beta.32 lane L10, pass 2 recheck: which card has which action, which card turns the pill amber

Branch docs/b32-l10-pass2, on top of 28d0e5a9a. The owner approved the beta.32 scope on
2026-12-08 ("Yes") and said "Dont worry just get on with it i trust your judgement" to the
build. The owner's rule for UI text (2026-12-08): no explanatory sentences; a state plus 1-3
word actions (#565). The independent Opus recheck of pass 2 found four things; each was true
in the code and is fixed here, in the words only (no behaviour changed).

### What the recheck found, and what changed

1. The amber pill is for a machine you added. This computer's failed or not installed helper
   makes the helper row crashed (`sessionHelperRow`), the worst service reads red Down, and
   `worst()` in the pill keeps red over amber, so only a card of a machine you added can turn
   the pill amber with no word. The changelog entry and `CHANGELOG.md`, the Services tip, the
   Settings card, the README and the user guide now say "the helper on a machine you added";
   the user guide also says a failed helper on this computer reads Down in red. The Feature
   Guide's own sentence (where the services alone would leave it green or grey) was already
   true and is unchanged.
2. Which card has which action. `helperCards` gives This computer a lead (and Start) only
   while its helper has failed (lead also while it starts); a card that reads off, not
   installed or reading leads with Check now, and a not installed card has no action. A
   machine's lead is Reconnect while it needs you or is reconnecting. The Feature Guide now
   says exactly that; the changelog and the user guide say "a failed helper on this computer
   has Start, a machine that needs you has Reconnect" in place of "its one action".
3. The changelog line for VMs and containers had lost two spaces of indent in the last edit;
   it is back to the six its neighbours have, and a test now holds every change line of the
   entry to that indent.
4. The test that pins This computer's card reads failed or not installed had its old title
   (Session helper card reads crashed); it is retitled to say what it pins.

### Tests

- `tests/unit/renderer/beta32-release-copy.test.ts`: the amber pins in the changelog, tip,
  Settings card and README moved to the new words; three new tests (the changelog's Start
  and Reconnect and amber words, the Feature Guide's menu lead, the entry's indent) and two
  new pins in the user guide test (the Down in red and Reconnect sentence, and no "one
  action").
- `tests/unit/shared/app-knowledge.test.ts`: one retitled test.
- 11 mutants, one for each changed pin (the amber sentence in the changelog, in the tip, in
  the Settings card, in the README and in the guide; the Start and Reconnect sentence in the
  changelog; the guide's old sentence and its missing Down; the Feature Guide's lead; the
  indent; `CHANGELOG.md` out of step), each red in exactly the tests that hold it and each
  file put back byte for byte (hash checked); the tree's diff hash was the same after.

### ADR-009 notes for #320

This change touches no security-sensitive path: the changelog, the Feature Guide text, tips,
cards, the README, the user guide, tests and this fragment. No IPC, preload, MCP, PTY,
credential, updater or webPreferences file is in it.

### Open points

- Pass 1 and pass 2's open points stand (a recapture of the Services overlay and the Add
  panel from a CI run with stand-in data).
