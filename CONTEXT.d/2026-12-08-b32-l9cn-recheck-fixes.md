## 2026-12-08 -- beta.32 lane L9cn, the independent recheck of lane L9c: four findings (planning #550, #562, #568)

Plan v3.3 lane L9cn, on branch fix/b32-l9c-followups, base a9a3f06a5. The owner approved the
beta.32 scope on 2026-12-08 ("Yes") and said "Dont worry just get on with it i trust your
judgement" to the build. The owner's standing rule for bugs that were already there, quoted
exactly (2026-11-01): "pre existing issues need to be fixed ... not left ... we dont just leave
things as issues what are they - if they need to be fixed we fix them". An independent recheck of
lane L9c found two MINOR findings and two NITs. All four are fixed here. This is the last round on
the marked-link label check in beta.32: anything a further recheck finds on it goes to the private
pre-stable security round (#320), not to another beta round.

### What changed

- MINOR 1, the link label (A10): a cell drawn as nothing is a space. Lane L9bn read a cell the
  terminal draws as nothing (SGR 8) as the character it holds, so a label whose visible part was
  one host and whose hidden part extended it, or held another, was read as the other host and
  could open over a target the reader never saw. `LinkTextBuffer` now gives per-cell access
  (`LinkTextLine.getCell`, `length`; xterm's own cell satisfies it) and `markedLinkShownText`
  reads every row it touches cell by cell, with a cell that `isInvisible()` as a space: in the
  link's own range, in the rows joined on below it and in the rows joined back above it. A wide
  character's second cell is skipped and an empty cell is a space, as xterm's own row text does.
  The word scan (`hostsWithin`) is unchanged; it no longer sees the hidden characters.
  Shapes the tests now refuse, through the real xterm buffer: a visible host with a hidden
  suffix that extends it (bare, with a scheme, and in a sentence), a hidden prefix that holds
  the real host, a hidden user name with a letter outside ASCII, and the suffix and the prefix
  when xterm wrapped the link over two rows. An honest label with hidden cells after the
  target's own host still opens; one with a hidden cell in front of it opens too (it was
  refused before, the hidden character glued to the host).
- MINOR 2, the link label: the userinfo of a word outside ASCII. The browser's parse of such a
  word drops the user name, so the hosts before the last at sign were never read:
  `claude.ai@` plus a word whose host has a non-ASCII letter returned "honest". Its ASCII twin
  was already refused. Now the part of such a word before the last at sign of its authority (the
  text up to the first slash, question mark, hash or backslash) is read for hosts, each against
  the target's. The rest of the word is still read as a whole, so an honest name with a
  non-ASCII letter is not cut into pieces, and an at sign in the path is no user name.
- NIT 3, the link label: an honest label was refused. A label of an address with a scheme whose
  look-alike dot, slash or colon was mapped (lane L9bn) no longer equalled a target that holds
  the same character percent-encoded. The schemed comparison now also accepts the label when it
  is the start of the target read the same way: its escapes decoded (`decodeURI`, guarded) and
  the look-alikes mapped. The label's host is still compared first, whatever the path says.
- NIT 4 (from lane L13, the Watchdog): the task block must open with a blank row, as every
  recorded screen draws it (footer, blank row, block). A status line of two lines or more, whose
  later line opens with a circle and holds a minute count, with no footer under it, was read as a
  task row (its time moves once a minute, so a card held its working mark). A run that opens with
  a circle row right under a row that is neither blank nor a circle row is not a block. The same
  six recorded screens, the status-line probes and the shared-key cases read the same rows as
  before. The cost, named in lane L13's fragment (edited in place): a task row straight under the
  footer, with no blank row between, is no longer read. That layout was never recorded, and
  missing it fails safe (the session reads as it did before the flag).
- Docs: the `markedLinkShownText` and `markedLinkMisleads` docblocks, lane L9bn's fragment (the
  "cannot hide the host" sentence, the open point and the list of what is not read) and lane
  L9n's pointer to that list are corrected to say what the code does.

### ADR-009 notes for #320 (no adversarial pass in this beta)

- A10, links. What a remote machine's output can make the app open is unchanged: a marked link,
  https only, on a plain left click, never from a right click, and only when no word of its text
  reads as another web address. This round changes what the rule reads: the cells drawn as nothing
  are spaces, the part before the last at sign of a word outside ASCII is read for hosts, and the
  target is read with its escapes decoded and its look-alikes mapped when a label with a scheme is
  compared. The check is best effort and is not a proof that a label shows what its target is;
  its known gaps are tracked privately (#320), and this fragment names none of them. The hover and
  "Copy link address" always give the real target. No IPC, preload, main-process handler or
  credential code changed; the one source file for the link check is renderer code.
- A13, the Watchdog flag (lane L13). The change makes the task-row read stricter (it reads fewer
  rows on a layout nobody recorded). The flag is cosmetic as before: it types nothing and starts
  no retry. Nothing in the SSH statusline blast radius is touched.

### Tests

`tests/unit/renderer/terminal-marked-links-f11.test.ts` (the real xterm): the three hidden
shapes of MINOR 1 over their targets, in a loop for the bare, schemed and in-a-sentence forms and
four prefixes, the hidden user name, the two wrapped cases (suffix on the row below, prefix on
the row above), and the honest counterparts. `terminal-marked-links.test.ts`: the fake buffer now
holds cells (with hidden ranges and a wide character), seven rows on the shown text (a hidden
suffix and prefix in the range, at the head of the row below, at the tail of the row above, a
hidden cell cutting a word, a wide character, an honest hidden suffix); five misleading rows for
MINOR 2 (the word, its punycode target, in a sentence, with a password, the last at sign) and a
bounded pair for NIT 3; honest rows for NIT 3 (dot, slash and colon look-alikes over their
encoded targets) and MINOR 2 (an internationalised name with a user name, at the target's own
form and in punycode, an at sign in the path). `tests/unit/main/watchdog/subflow-rows.test.ts`:
four rows for NIT 4 (nothing, blank rows or a second circle row under the two-line status line;
the footer, a blank row and a task under it still read; a task straight under the footer not
read). `tests/unit/renderer/terminalview-marked-links.test.tsx`: its fake buffer now holds cells
(the first CI dispatch of this lane, run 48166422421 on 14701a832, was red on its one test of a
misleading link, in the two Windows legs of part 2: the old fake had no cells, so the text read
as empty and the link opened. The lane's own test run had not included that file; the repo-wide
search for users of the marked-link handler found it).

Red without the change, measured two ways, logged in the lane's scratch folder. Against the lane
base's `terminalLinks.ts` with these two test files: 27 of 181 red. Of those, 14 are the new
behaviour rows (six real-xterm rows, five MINOR 2 rows and three NIT 3 rows); the other 13 read
the new cell buffer and fail on the old source for that reason, so they do not count as
evidence. Per mutant of the new source (one at a time, the file restored byte for byte and
checked by hash), tests red: all cells read as characters 10; the range read as characters 6;
the row above 2; the row below 2; a wide character's second cell kept 2; an empty cell not a
space 4; the userinfo hosts not read 5; the hosts read over the whole word 6; the first at sign
instead of the last 1; the authority taken as the whole word 1; the decoded target not accepted
3; its look-alikes not mapped 3; its escapes not decoded 3. For NIT 4, with the blank-row
requirement taken out: 3 red of 76 in the rows file (the 18 in the Watchdog file stay green; none
of them draws that layout).

### Open points

- Lane L9c's recheck asked for one more case in the list of what the check does not read. The
  orchestrator's rule for this round (public repo, last round) is that no tracked file names a
  shape that still gets past the check, so none is added and the list is not kept; the tracked
  text says only that the check is best effort and its known gaps are tracked privately.
- The README of this folder says never to edit another entry's fragment. Three were edited in
  place (lane L9bn, lane L9n, lane L13), because the findings name them as the place a reader
  would read the wrong sentence.
- Not measured here: how a real terminal draws a hidden cell. The tests use the real xterm
  buffer, where the text is read, and its cell attribute.
