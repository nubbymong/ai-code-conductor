## 2026-12-09 -- beta.32 lane L10 pass 1, fix round 1: the independent review's twelve findings

Branch docs/b32-l10-surfaces, on top of pass 1 (d8b7d6829; lane base 871996ffc). The owner
approved the beta.32 scope on 2026-12-08 ("Yes") and said "Dont worry just get on with it i
trust your judgement" to the build. The owner's rule for UI text (2026-12-08): no explanatory
sentences; a state plus 1-3 word actions (#565). An independent Opus review of pass 1 found one
MAJOR, six MINOR and five NIT findings. All twelve are fixed here; none was judged wrong.

### What changed

- MAJOR, the Linux machine tip (tips-library.ts, "on a Linux machine"): it still said to sign
  in under Accounts on the machine's card, which lanes L6 and L7 removed. It now says to open the
  account on the Accounts page and choose Sign in on the machine in its Machines row's menu; its
  focus hint names the machine's bar for Check and the account's details for Machines.
- MINOR, the Running row: the bar draws its name, a dot (solid while a tab shows it, its state
  words on hover: BarParts.tsx RunningSection, parts.tsx Chip) and the account, or a terminal's
  connection (Terminal, Partner terminal, SSH, SSH Persistent). The Machines card no longer says
  the row shows when it started or which assistant it is; two tips no longer say the page lists
  sessions by the assistant's name; the Feature Guide says the dot and the connection.
- MINOR, the resources folder tip, all three systems' words: `screenshots/` holds the pictures
  earlier versions kept, until Clear in Settings, Custom Commands, Snap.
- MINOR, the coverage the earlier betas' tests cited: `beta32-release-copy.test.ts` now pins
  that 2.1.3-beta.32 is the top entry above beta.31, dated, with highlights, warnings and valid
  change types, and that package.json and its lockfile agree at beta.31 or beta.32 until the cut.
  The beta.31 test's comment says what that test pins.
- MINOR, ADR-036: L5.5 does not wait for a mockup (the approved v3 Add panel draws its fields);
  it merged after the record's base, and pass 2 adds it.
- MINOR, open points: `REMOTE_OTHER_HELPER` and the Settings switch text are now named in the
  pass-1 fragment's open points, with the true sentence (below).
- MINOR, focus hints: four hints that pointed at a machine's card for Check or Accounts point at
  the bar, or at the account's details on the Accounts page.
- NIT, the README's sidebar shot predates round F3's Quick Start and switch: said in the pass-1
  fragment, with a recapture in its open points.
- NIT, the Feature Guide cards' shots of the old sidebar (Tokenomics, Insights, Logs, Memory,
  the combined shot and the session options): listed for that recapture. Each was looked at.
- NIT, the VMs and containers known issue: Refresh, and if it still reads Not read, reinstall the
  app. The tools reading answers the same Not read for a missing file and a failed run
  (main/machine-tools.ts), so the user cannot tell them apart.
- NIT, the three dots: a prompt or announcement not sent and a canvas decision have them, and
  so does Helper update failed when it carries the machine's own words (TabToast.tsx draws
  them where a notice has a line to copy; helperUpdate.ts sets one when the data differs from
  the reason line). The changelog line, the Feature Guide and the toast tip name the first two
  (the third is left out of them); the Feature Guide adds that Dismiss waits for Copy line on a
  canvas decision and an announcement (CommandBar.tsx keepCopy).
- NIT, card against bar: the logind and Mac known issues, the WSL line, a tip's CLI versions and
  the Settings card's SSH Persistent clause name the bar's Connection or Software.

Two pins of earlier tests moved with the words they pin, each with a dated comment:
`beta30-release-copy.test.ts` (the WSL line, the Settings card) and `machines-nav.test.tsx`
(the Running row's words). CHANGELOG.md was regenerated.

### Tests

- The new pins: 8 of 18 red against pass 1's tree, each on the stale words (the changelog's three
  dots, the card sign-in, the assistant labels, captured by Snap, the card sentences, the
  Feature Guide's three dots, the VMs workaround, ADR-036). With the base changelog.ts in place,
  the top-entry and changelog three-dots pins went red; with package.json at beta.30, the
  version pin went red. Each file was put back and git status was clean after.
- After the fixes: the 70 test files that read the touched surfaces (2 quarantined left out) all
  green, 1713 tests.
- The WP1 gate and traceability: 46 green first and last. No file of this round holds the word
  the gate watches, unless it already did.

### ADR-009 notes for #320

This round touches no security-sensitive path: tips, cards, the Feature Guide text, the
changelog, an ADR's consequence line, fragments and tests.

### Open points

- The pass-1 fragment's open points stand, with the two added this round: the recapture list,
  and `src/shared/remote-machines.ts` (`REMOTE_OTHER_HELPER` at :59, four sentences of
  `REMOTE_SWITCH_TEXT`) for the follow-up round's text fix. Neither file is this lane's.
- CI for this round is one dispatch on its pushed tip; its run is in the round's report, since a
  fragment cannot name a run that starts after it is committed.
