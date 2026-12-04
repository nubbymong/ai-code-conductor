## 2026-12-04 -- beta.29: the context meter reads against Claude Code's auto-compact level

Premise (aicc_planning#525): after #524 the meter showed the share of the full window (258k of
1.0m = 26%), which hides when Claude Code compacts. Claude Code 2.1.336 compacts Fable 5.2 at 400k
under an experiment (and at CLAUDE_CODE_AUTO_COMPACT_WINDOW for any model), and its status line
JSON names that level nowhere: `used_percentage` is `round(tokens / level * 100)`, held to 0-100.

Decision (owner, Agent Canvas, 4 Dec 2026): version 1 drew a line on a 1M scale at the level. The
owner's note on it: "I think we should just say 258k/400k (1m) and have the percentage work of the
auto compact level". Version 2 did that and was approved with no notes. In chat the owner added
"dont forget the % on the side panel as well".

What changed:

- `src/renderer/components/terminal/autoCompactLevel.ts` (new, pure): each update with tokens above
  0 and a whole share u from 1 to 99 puts the level from `tokens*100/(u+0.5)` to
  `tokens*100/(u-0.5)`; u = 100 gives only the top; u = 0, a share that is not a whole number, or
  no tokens, says nothing. A session keeps the overlap and starts again from the newest update's
  range when the overlap is empty or the window or the model (the id where sent, else the name)
  changes. The level is the roundest value in the range (the one multiple of 100k, else 50k, 10k,
  5k; else the middle rounded to 1k). No level when the range holds the window or the level is 98%
  of the window or more: Claude Code 2.1.335 and older, auto-compact off, and the other provider's
  shares (the tokens over the window, whole or not).
- Two calls the ticket left open, decided here: two or more multiples at the first step that has
  one means the range is too wide to name a level yet (8,000 tokens at 2 fit 400k and 500k), so
  the meter reads against the window until a later update narrows it; and a range with no lower
  end (shares of 100 only) names none.
- Where the bounds live: on the session record (`autoCompactBounds`, beside `autoCompactLevel`),
  set by the status subscription in the same update as the share, the tokens and the window, so
  the strip and the card read one reading (planning #508). A Restart and an Ask Conductor revive
  clear both; neither is persisted.
- `statusContextReading` takes the level: the share is tokens over the level where there is one,
  else over the window. The strip's figure reads "258k / 400k (1.0m)" with a level, else
  "258k / 1.0m". The strip's bar, its percentage and the sidebar card's percentage and meter, and
  the 70/85 colour steps on the shown figure, all read that share. The strip's context bar keeps a
  48 px minimum (`min-w-12`, was 24 px). No tooltip was added: the strip had none on the figure.
- The status line entry in `src/shared/app-knowledge.ts` now describes the level and the figure.

Tests: `auto-compact-level.test.ts` (new) and `context-meter-one-reading.test.tsx` cover the
worked case (257,958 at 64: about 399,935 to 406,233, level 400k), narrowing, a 350k level, u = 100
and u = 0, an emptied overlap, a new window and model, the old CLI's shares, the other provider's
whole and fractional shares, the strip's "258k / 400k (1.0m)" with 64%, the card's 64% and its
meter at 64.5%, "150k / 1.0m" with 15% when there is no level, and 290k/345k of 400k as 73% warning
and 86% danger. Two #524 cases changed by design: the owner's 2.1.336 moment and the helper's
2.1.336 line now read 64% of 400k, not 26% of 1.0m. Each new behaviour test was shown red with the
old expression put back (the hook without the level, the reading over the window, the old figure,
the 24 px floor, the Restart without the new fields; the card read 29% for 290k), and the
derivation's rules each red under a named mutant.

Open: the 1280 px e2e layout spec (`tests/e2e/session-strip-1280.spec.ts`, not in CI, not runnable
on the build machine) now checks the 48 px floor. By the bundled Inter's metrics (the digit 0 is
0.631 em, so the note's 3ch is 22.7 px at 12 px) its release-smoke case needs the track to give
19.7 px and the floor now lets it give 16, so that case's "nothing in the row is cut" is expected
to fail by about 4 px (the end of the duration). That is the trade-off of the approved floor; the
owner decides whether to accept it or choose a floor near 44 px.
