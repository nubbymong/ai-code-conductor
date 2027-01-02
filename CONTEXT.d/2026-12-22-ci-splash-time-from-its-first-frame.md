## 2026-12-22 -- The forced splash check counts the splash's time from its first frame

**The red.** The forced splash check of the Snap e2e job: "the still splash stood at least its 1.6 s", about 1122 ms read. The check counted from the moment it
first saw the splash page, on the note that this is a little before the first frame. A launch on a slow runner can return well into the splash's time, so the
reading was short while the app's own timer (never earlier than 1.6 s from the first frame, `handOverAt`) had not changed.

**What changed (the check only).** It asks the splash page for its first paint on the clock (or, with none recorded yet, when its load began) and counts from
there to the window's close. The lower bounds are as they were. The still form's upper bound is now the splash's 15 s backstop (18 s with room), the same as
the other form's: its 5 s was set for a count from the first sight of the page, and the splash stands until the app is ready, however long that takes, so a
slow start of the app on a runner could fail that line with nothing wrong.
