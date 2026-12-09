## 2026-12-09 -- beta.32 lane L10 pass 1, fix round 2: the independent recheck's four findings

Branch docs/b32-l10-surfaces, on top of fix round 1 (037a34d0c). The owner approved the beta.32
scope on 2026-12-08 ("Yes") and said "Dont worry just get on with it i trust your judgement" to
the build. The owner's rule for UI text (2026-12-08): no explanatory sentences; a state plus 1-3
word actions (#565). An independent Opus recheck of round 1 found one MINOR and three NIT
findings. All four are fixed here; none was judged wrong.

### What changed

- MINOR, Running lists more than the helper holds: MachinesPage.tsx builds This computer's rows
  from the helper's held sessions plus every live local tab the helper does not hold (shell-only
  tabs included), so with the helper's previews off Running still lists every open local tab.
  The Feature Guide, the Machines card, the tip and the README now say Running lists the
  terminals and sessions on this computer: each open tab, and what the helper holds that no tab
  shows. The empty line now reads: when nothing runs there, Running says No sessions; while the
  helper is starting or has failed, Not available (the code's own rule: listKnown). The card no
  longer says each held terminal names the account its tab runs on: a held row that is not an
  agent session gets the Terminal or Partner terminal pill, and the card says each agent
  session names its account. A tab the helper does not hold has Go to tab only (no Re-attach,
  no End): the Feature Guide says so. The README had the same sentence as the
  surfaces the recheck named and is fixed with them.
- NIT, one pin could never fail: the tip's old text had bold markers (the **Machines** page) and
  the pin was written without them. It now pins the old text as it was written.
- NIT, the three dots: round 1's fragment said only two kinds of notice have them. Helper update
  failed does too, when it carries the machine's own words (helperUpdate.ts sets a line to copy
  when the data differs from the reason line; TabToast.tsx draws the dots for any notice with
  one). The fragment is corrected. The user surfaces never said only, and name the first two.
- NIT, the open points: the pass-1 fragment now names `MACHINE_TEXT.earlierKept` and
  `earlierRemoved` (main/remote-helper/machines.ts:852-853), no longer drawn since a Check says
  Checked, their words stale since L15's sweep, pinned by the live device test and by several
  unit tests in `tests/unit/remote-helper/machines.test.ts` (round 3 corrects the count: this
  line first said one unit test; see the round 3 fragment for the lines).

Two earlier fragments (this lane's own) were corrected in place: the pass-1 fragment's open points
and round 1's three-dots line. One pin of an earlier test moved with the words it pins:
`machines-nav.test.tsx` (the sentence that opens the Running row's words).

### Tests

- The new pins in `beta32-release-copy.test.ts`: a mutant for each changed pin, each red without
  its words (the two Feature Guide sentences, the Go to tab line, the card's two lines, the
  tip, the README, and the tip text of the NIT 2 pin put back as it was written), the file put
  back after each and the working tree diff unchanged. The log is in the scratch folder of the
  round.
- The WP1 gate: green first and last. No new file and no file the gate does not match today
  holds the word it watches.

### ADR-009 notes for #320

This round touches no security-sensitive path: the Feature Guide text, a card, a tip, the README,
two fragments and tests.

### Open points

- The pass-1 fragment's open points stand, with the earlier-copy words added this round.
- CI for this round is one dispatch on its pushed tip; its run is in the round's report, since a
  fragment cannot name a run that starts after it is committed.
