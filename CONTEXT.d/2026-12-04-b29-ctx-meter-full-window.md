## 2026-12-04 -- beta.29: the context meter shows the share of the full window, never Claude Code's auto-compact share

Premise (aicc_planning#524): on 2.1.3-beta.27 the owner saw a Claude Code session on Fable 5.2
show 64% on its card and strip, beside the strip's own "258k / 1.0m". The true share is about 26%.
Claude Code 2.1.336 changed `context_window.used_percentage` in the status line JSON: it is now
the share of the auto-compact window, not of `context_window_size`, and an experiment flag sets
Fable 5.2's auto-compact window to 400k, so 257,958 tokens came as 64. The app passed that figure
through unchanged. Sub-agents and workflows played no part: the main transcript held exactly
257,958 tokens, and adding the workflow agents' tokens would give 65.

Decision (orchestrator ruling, under the owner's rule to decide data and wording without option
rounds): the meter shows the share of the session's FULL window, tokens over window, the same
reading as the "N / window" figure beside it.

What changed:

- `statusContextReading` (`src/renderer/components/terminal/contextPercent.ts`): when an update
  carries tokens above 0 and a window, the share is `Math.min(100, tokens / window * 100)` and the
  share it sent is not read. With no tokens it reads the sent share under the guards it had (0-100,
  no share against a guessed window, a 0 share needs no window). Up to Claude Code 2.1.335 the
  sent share was these same tokens over this same window, rounded, so the meter reads as it did
  then.
- No producer changed. The local bridge, both SSH shim paths and the session helper send the
  current usage (input + cache creation + cache read) and `context_window_size`, which 2.1.336
  still reports as the full window. No shim needs a redeploy. The other provider's two producers
  already send that same quotient as their share, so its reading is unchanged to the last digit.
- The strip and the card colour the meter by the whole percent they show, not the unrounded share,
  so 69.6 shows as 70% in the 70% colour (the colour a whole percent from Claude Code gave before).
  The colour-by-shown-figure rule applies to every provider, so a session of the other provider
  whose share is from 69.5 up to 70, or above 85 up to 85.5, now takes the colour of the whole
  percent it shows (an 85.3 that was danger is now warning, beside its "85%"; a 69.6 that was
  muted is now warning, beside its "70%"). That is deliberate: the colour now matches the shown
  figure and the stated thresholds (above 85 danger, 70 and above warning), and needs no producer
  change.

Tests (`tests/unit/renderer/context-meter-one-reading.test.tsx`): the owner's moment gives 25.8 and
renders "258k / 1.0m" with 26% in the strip and the card; the 2.1.336 status line through the
session helper gives the same; tokens past the window cap at 100; an update with no tokens reads
its sent share; the colour follows the shown figure at 70 and 85. The new-behaviour tests were
shown failing against the old source (64% rendered); the two that keep behaviour were shown failing
against named mutants. One existing case changed meaning on purpose: an update with tokens and a
window but no share is now a reading (the tokens over the window); no producer sends that shape.
