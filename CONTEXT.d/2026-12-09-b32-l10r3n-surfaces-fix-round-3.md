## 2026-12-09 -- beta.32 lane L10 pass 1, fix round 3: the second recheck's four findings

Branch docs/b32-l10-surfaces, on top of fix round 2 (817464be1). The owner approved the beta.32
scope on 2026-12-08 ("Yes") and said "Dont worry just get on with it i trust your judgement" to
the build. The owner's rule for UI text (2026-12-08): no explanatory sentences; a state plus 1-3
word actions (#565). The owner's standing rule for bugs that were already there (2026-11-01):
"pre existing issues need to be fixed ... not left". An independent Opus recheck of round 2 found
two MINOR and two NIT findings. All four are fixed here; none was judged wrong.

### What changed

- MINOR 2, a real bug in the page the surfaces describe (pre-existing, fixed here by the owner's
  rule): `MachinesPage.tsx` hid every open tab that any held row named. A partner terminal's held
  row names the tab BESIDE it (its session's tab), so with the plain-terminals preview on and the
  sessions preview off, a local agent tab whose partner terminal the helper holds had no row of
  its own: Running showed only "<name>, partner terminal", and the tab's account did not count as
  in use. The set of tabs a held row already shows is now built from the held rows that are not
  partner terminals. The agent tab and its partner terminal each have a row, and the tab's
  account counts as in use. A tab the helper holds as a session still has one row, not two.
  `heldTabIds` in `machines/model.ts` is still unused (it was before this round) and is left as
  it was; it is not part of this fix.
- MINOR 1, the README said each Running row names "the account it runs on", which is wrong for a
  terminal row (it gets the Terminal or Partner terminal pill). The sentence now says a terminal
  on no account says Terminal or Partner terminal instead, as the Feature Guide and the card do.
- NIT 3, the tip said a row's menu has Go to tab, Re-attach and End, which asks first. A tab the
  helper does not hold has Go to tab only, and an agent session has no Re-attach. The tip now says
  where each applies, and that a tab the helper does not hold has Go to tab only; End asks first.
- NIT 4, the earlier-copy words (`MACHINE_TEXT.earlierKept` and `earlierRemoved`) are pinned by
  several unit tests in `tests/unit/remote-helper/machines.test.ts`, not one: the kept words at
  :999, :1121 and :1147, the removed words at :999, :1013, :1132, :1158, :1192, :1208 and :1241 (plus
  `tests/live/remote-helper-device.live.ts` :1884 and :1928). The pass-1 fragment and the round 2 fragment
  said one test and cited :1147. Both are corrected in place; the owning lane changes every one of
  those pins with the words.

### Tests

- New in `tests/unit/renderer/machines-page-518.test.tsx`, beside the Running list's tests: plain
  terminals on, sessions preview off, a local agent tab whose partner terminal the helper holds,
  and a second tab the helper holds as a session with its partner terminal held too. Four rows
  are listed: the first partner terminal, the second tab's held session, its partner terminal, and
  the first tab's own row (the second tab has one row, not two). The first tab's row names its
  account, a partner terminal's names none, and each account shows one session in use. Red
  without the fix, and red with no filter at all (a held row's own tab would be listed twice).
- New pins in `beta32-release-copy.test.ts`: the README's terminal words (with the old sentence
  absent), and the tip's menu sentence (with the old words absent).
- A mutant for each: the page's old line put back, the filter made to hide nothing, the README
  sentence put back, the tip sentence put back; each red, each file put back after and the working
  tree diff unchanged. The log is in the scratch folder of the round.
- The WP1 gate: green first and last. The first run was on the working tree with the edits in it
  and nothing committed yet. No new file and no file the gate does not match today gets the word
  it watches.

### ADR-009 notes for #320

This round touches no security-sensitive path. The one code change is a Set built from the
renderer's own held-row list, in a React component; it reads no new input, crosses no IPC channel
and touches nothing in preload, the Conductor MCP server, PTY argv construction, credentials, the
updater or `webPreferences`. The rest is a README sentence, a tip, two fragments and tests. Nothing
about an unfixed vulnerability is in this change.

### Open points

- The pass-1 fragment's open points stand, with the earlier-copy pins counted correctly.
- CI for this round is one dispatch on its pushed tip; its run is in the round's report, since a
  fragment cannot name a run that starts after it is committed.
