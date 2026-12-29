## 2026-12-28 -- 2.2.0-rc.1: at 1280 px the Copilot meter no longer takes room from the context percentage (#922)

- As the strip tightens, this gives way in order: the words "Copilot" and then "GitHub" in the meter (its number, bar, warning mark and "Fix auth" stay; the hover and the accessible name still say the whole name), then the limits' reset times, then the limits' bars (64 px, or 40 px with the GitHub Copilot figure on, down to 24 px each), then the age of an old reading, then the text row, the token figure last. Where the Copilot meter still does not fit, it is left out whole, with no gap, and it is drawn above the strip while it has the keyboard's focus. The order is written at the head of `session-strip-layout.ts`, and it holds with the context meter turned off too.
- With the GitHub Copilot figure on, the limits' bars are a little shorter, so the reset days keep their place.
- The limits' bars are of one length, whichever of their readings are old.
- Words are drawn whole or not at all, never with dots: a reset time is "resets" with its day and then its time of day (one piece for a reset today), the meter's name its two words, an age one piece. The room a piece leaves stays blank, and the meter's title keeps the whole.
- The context meter's title, and the row's with the meter off, name the token figure, the cost, the lines changed and the duration, so a figure that is not drawn is one hover away.
- In a 1280 px window with the sidebar shown, three limits, Reconnect and model and effort names as short as "Fable 5.2" and "Extra high", at the normal text size the context percentage and the limits' percentages are whole with an account address of up to about 30 characters (the strip layout check holds one of 28). A longer address, or a larger Status bars size or app Size, can still cut a percentage once everything else has given way.
- The Copilot figure is drawn wherever it fits beside them: the account address, the model's and effort's names and Reconnect together decide, and with a long account address it is left out at that width.
- The extra usage and credits figures keep their width, so where the row shows them a 1280 px window can still cut the context percentage, with the meter on or off.
- Only the strip's form of a limit's meter gives way. The footer's meters and every other place that draws one keep their widths, and so do the waiting and not-read forms.
- With a review count, the readings and the count are one item of the strip: the count is left out whole, after the meter.
- With room to spare, at every Status bars size and app Size, the strip is drawn as before, but for those shorter bars.
- While a helper tab's note or a control's note still has width to give, no reset time or age is left out.
- The strip layout check holds the frames, and draws the strip with room at other Status bars sizes and app Sizes. Its fourth case stated the old rule (the meter gives way first, to nothing) and is renewed, in two cases of half the time each, as is its third case's reading of an age as always whole; its two working-row cases read their row on a narrower strip, by what the two bars now give first.

Lines for the 2.2.0-rc.1 entry:

- What is new (fix): In a small window the status line no longer cuts the context percentage to make room for the Copilot meter. The meter's name, the reset times, the limit bars and the age of an old reading give way first, each word shown whole or left out, and where there is still no room the meter is left out.
- app-knowledge (GitHub): one sentence on the Copilot meter where the status line is narrow; Troubleshooting basics: larger text in the smallest windows. Both changed in this pull request.
- app-knowledge (The status line): changed in this pull request.
- Tips: none.
- README: none.
