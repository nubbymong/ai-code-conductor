## 2026-12-08 -- beta.32 lane L9bn, the independent recheck of lane L9b: four findings (planning #550, #568)

Plan v3.3 lane L9bn, on branch fix/b32-l9b-followups, base de04cfad1. The owner approved the
beta.32 scope on 2026-12-08 ("Yes") and said "Dont worry just get on with it i trust your
judgement" to the build. The owner's standing rule for bugs that were already there, quoted
exactly (2026-11-01): "pre existing issues need to be fixed ... not left ... we dont just leave
things as issues what are they - if they need to be fixed we fix them". An independent recheck of
lane L9b found a MINOR and a NIT in the marked-link label rule (lane L9), a MINOR in lane L18b's
fragment and a NIT in its tests. All four are fixed here, and the sentence in lane L9n's fragment
that claimed more than the rule did is corrected.

### What changed

- MINOR, the link label (A10): two ways past the rule that were already there before lane L9n.
  - A host inside a word that is no bare address as a whole. The word scan read a word only when
    the whole word matched BARE_ADDRESS; any other word was skipped. A label `claude.ai` followed
    by cells drawn hidden (SGR 8) that hold `@x` reads `claude.ai@x` in the buffer, so the word was
    skipped and the link opened. So did any trailing character that is no address character
    (`claude.ai_`, `claude.ai~`, a hyphen), and one in front (`x_claude.ai`). Now a word that is no
    bare address as a whole is scanned for the hosts in it: each run of address characters
    (letters, digits, dots, hyphens), cut at any other character, read as BARE_ADDRESS reads a host
    (hyphens at a label's ends cut off, the last label letters first), and every host in it is
    compared with the target's. The file-type names (`.json`, `.js`) are still no host. The scan is
    linear in the word (labels are tested one by one, no nested backtracking); a 100,000-character
    label is read at once in the tests. A hidden cell is read as the character it holds, not as a
    space (the recheck's option of reading invisible cells as spaces was not taken: the character
    is in the text, so the host beside it fails closed).
  - The same hole around an address with a scheme. A word holding `://` was skipped whole, so
    `claude.ai_https://example.org/` over `https://example.org/` opened. Each address with a scheme
    is now taken out of the text once (one pass, only when the text holds `://`), and what stands
    round it is read as words. That guard also keeps the old quadratic cost of the scheme pattern
    off a long label with no `://` in it.
  - A look-alike dot that is a letter or a symbol, which neither NFKC nor the browser's host
    mapping turns into a full stop: U+A4F8 (Lisu letter tone mya ti), U+00B7, U+0387, U+2027,
    U+2219, U+22C5, U+0701, U+0702, U+16EB and U+2E31. The browser parses `claude` + U+A4F8 + `ai`
    as one punycode label, so the dotted-host check failed and the word was skipped. Each is now
    turned into a `.` right after NFKC, before either rule. The slash and colon look-alikes the
    recheck offered are in too, so a path or a scheme written with them is compared as drawn:
    U+2215, U+2044, U+29F8 for a slash, U+2236, U+A789, U+02D0 for a colon. U+0387 reaches the list
    as U+00B7 (NFKC folds it first); it stays listed in case that folding changes.
- NIT, a bare label with a path that is not ASCII. `ja.wikipedia.org/wiki/<kanji>` over the same
  address percent-encoded was refused: the shown path was compared as raw text with the encoded
  target. The path check now also compares with the target decoded (a guarded `decodeURI`). The
  schemed form already passed through the href comparison.
- MINOR, lane L18b's hand-over to L10 (its fragment, edited in place). It said the length that
  breaks beta.31 is "any name longer than the row less eleven characters". beta.31's rule
  (201610e8d:src/shared/claude-screen.ts:127 and :140) refuses a name for either of two reasons:
  more than 80 characters (BORDER_NAME's `{0,78}` between two end characters), or a run of fewer
  than eight rules, which is more than the row less 11. So it breaks at the shorter of the two:
  69 characters at 80 columns, 80 at 120 columns and at any width from 91 up. The owner's
  108-character name on 160 columns is under 149 and was refused for the 80 cap. The bullet now
  says so; the suggested user-facing words are unchanged. The fragment has four open points, not
  five; none of them says this.
- NIT, lane L18's border shape: two or more spaces between the name and the rule after it were
  unpinned, in the short form (zero to seven rules before the name) and in the eight-or-more
  form. Three rows added: four rules and a name of the row less 10, two spaces, one rule; no
  rule before a name of the row less 4, two spaces, one rule; twenty rules, the name, two spaces,
  one rule. No source change: the rule already refuses all three.
- Lane L9n's fragment (edited in place): its ADR-009 note said a label cannot show an address the
  reader sees and the rule does not. That was not true. The note now says what that round fixed,
  points here, and no longer lists what is not read; the list is below.

### ADR-009 notes for #320 (no adversarial pass in this beta)

- A10, links. What a remote machine's output can make the app open is unchanged: a marked link,
  https only, on a plain left click, never from a right click, and only when no word of its text
  reads as another web address. The rule reads, in this order: the text with the characters the
  eye cannot see (category Cf) taken out and NFKC applied; the dot, slash and colon look-alikes
  above turned into the character they look like; each address with a scheme, which must be the
  target itself or its start on the target's own host; then every word, either as a whole bare
  address (host, port, path; a word with a character outside ASCII by the browser's own parse,
  in punycode) or, when it is none, every host inside it. A host that is not the target's, or
  whose path is not in the target (raw or percent-decoded), is refused; so is a text that does
  not parse to a target. It fails closed, and an honest label can be refused where its words
  read as a host (`README.md`, and now a name written with a middle dot such as `col` + U+00B7
  + `legi`).
- Still NOT read, so a label that shows an address the reader sees can still open over another
  target in these three cases. (1) A dot, slash or colon look-alike that is in none of the lists:
  U+30FB (the katakana middle dot, which is the ordinary separator of Japanese words, so listing
  it would refuse honest Japanese labels), its halfwidth form, U+2E33 and U+1427 are known
  examples, and there may be others. (2) A bare address with no scheme whose host has no dot or
  ends in digits: `localhost:3000`, `192.0.2.1`. The schemed form is read (its host is compared
  whatever it is). (3) What is not in the link's own cells: the rule reads the cells of the link's
  range and the rows xterm wrapped round it, not text a program draws next to or over the link.
  In every case the hover and "Copy link address" give the real target.
- No other security-sensitive path is touched: no IPC, preload, main-process handler or
  credential code changed. The one source file is renderer code.

### Tests

`tests/unit/renderer/terminal-marked-links.test.ts`: the label over another host with a hidden or
stray character after, before or inside the word (`claude.ai_`, `~`, `@x`, `-`, a leading `-` or
`x_`, U+FFFC, a second host after the target's, a host before an address with a scheme), each dot
look-alike alone (ten rows), each slash and colon look-alike (six rows, each over the target's own
host with another path or address, so the mapping decides it), and the honest counterparts: the
same characters beside the target's own host, each look-alike drawn for the target's own dot,
slash or colon, words that hold no host (`snake_case_name`, `v2.1.3-beta.32`, a middle dot
between spaces), an address with a scheme whose query holds a host, and the kanji path over its
percent-encoded target. One row reads very long labels in under a second.
`terminal-marked-links-f11.test.ts`: the real xterm, `claude.ai` + ESC[8m + `@x` + ESC[28m in the
label opens nothing and its row text is `claude.ai@x`; a hidden underscore, tilde or hyphen the
same; a hidden underscore after the target's own host opens; U+A4F8 and U+00B7 as the dot open
nothing. `tests/unit/shared/claude-screen-border-name.test.ts`: the three rows of the last
finding.

Each pin goes red under its own mutant (run by a script that applies one mutant to the source,
runs the two or three test files, and restores the file byte for byte, checked by hash; the
logs are in the lane's scratch folder). Of the 153 tests in the two marked-link files, 36 are
red on the unchanged rule (lane L9n's tip). Per mutant, tests red: host scan inside words off,
12; a word with a scheme skipped again, 1; the schemed tokens left in the words, 2; all dot
look-alikes off, 15; each dot taken out alone, 3 (U+A4F8), 5 (U+00B7), 2 (U+2027), 1 each
(U+2219, U+22C5, U+0701, U+0702, U+16EB, U+2E31); all slash look-alikes off, 3, each alone 1;
all colon look-alikes off, 4, each alone 1 (U+2236 2); the decoded path off, 1; hyphens not
trimmed, 3; the underscore counted as an address character, 5; the host scan as one unanchored
regex (quadratic), 1; the scheme guard off, 1; a one-character last label, 3. U+0387 alone
taken out is an equivalent mutant (NFKC folds it to U+00B7 first); with U+00B7 also out its row
is red. The border rows: the short form widened to take two spaces, 2 red (rows 1 and 2); the
eight-or-more form widened, 1 (row 3); both, 3.

### Open points

- The recheck's optional change, reading invisible cells as spaces in `markedLinkShownText`, was
  not taken (see above): it would need the buffer's cell attributes, and the text with the host
  in it already fails closed.
- The README of this folder says never to edit another entry's fragment. Two were edited in
  place because the findings name them as the place a reader (lane L10) or a later review would
  read the wrong sentence.
- Not measured here: how a real terminal draws hidden cells (the recheck's account, xterm 6.0's
  DOM renderer draws them as blanks, its WebGL addon draws no glyph, is taken as given). The
  tests use the real xterm buffer, which is where the text is read.
