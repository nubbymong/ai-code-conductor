## 2026-12-22 -- The forced splash check counts the splash's time from its first frame

**The red.** The forced splash check of the Snap e2e job: "the still splash stood at least its 1.6 s", about 1122 ms read. The check counted from the moment it
first saw the splash page, on the note that this is a little before the first frame. A launch on a slow runner can return well into the splash's time, so the
reading was short while the app's own timer (never earlier than 1.6 s from the first frame, `handOverAt`) had not changed.

**What changed (the check only).** It asks the splash page for its first paint on the clock (or, with none recorded yet, when its load began) and counts from
there to the window's close. The bounds are as they were.
